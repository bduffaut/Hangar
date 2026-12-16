// The server end of a WebSocket (RFC 6455) for a Fastify route, with no dependency (D91). Node
// hands an upgrade request to Fastify like any other when nothing listens for `upgrade`, so the
// route's hooks and checks run first, and only then is the connection taken over here.
import { createHash } from 'node:crypto'
import type { Socket } from 'node:net'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { UserError } from '../errors.ts'

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
/** The largest message either side may send. */
export const MAX_MESSAGE = 1024 * 1024
/** Proxies (Cloudflare, Traefik) close a connection that says nothing for about 100 seconds. */
const PING_EVERY_MS = 25_000

/** The most pieces one message may come in. */
const MAX_PARTS = 1024
/** A peer that lets this much pile up unread is dropped. */
const MAX_WAITING = 16 * 1024 * 1024

const OP = { continuation: 0, text: 1, binary: 2, close: 8, ping: 9, pong: 10 } as const

export interface WebSocketConnection {
  send(data: string | Buffer): void
  /** Ends the connection. A code from 4000 up, with a short reason, tells the other end why. */
  close(code?: number, reason?: string): void
  readonly closed: boolean
  /** Bytes still waiting to go out, which grows when the other end reads slowly. */
  readonly buffered: number
  onMessage(listener: (data: Buffer, binary: boolean) => void): void
  onClose(listener: (code: number, reason: string) => void): void
}

export const isWebSocketRequest = (request: FastifyRequest) =>
  request.headers.upgrade?.toLowerCase() === 'websocket' &&
  typeof request.headers['sec-websocket-key'] === 'string'

/** Answers the handshake and hands back the connection. Fastify no longer touches the reply. */
export function acceptWebSocket(request: FastifyRequest, reply: FastifyReply): WebSocketConnection {
  const key = request.headers['sec-websocket-key']
  if (!isWebSocketRequest(request) || request.headers['sec-websocket-version'] !== '13') {
    throw new UserError(426, 'websocket_only', 'This address only takes a WebSocket connection.')
  }
  reply.hijack()
  const socket = request.raw.socket
  const accept = createHash('sha1')
    .update(String(key) + GUID)
    .digest('base64')
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
  )
  // Node's HTTP parser still listens on this socket. Left there, it would read what the client sends
  // next as a fresh request that never passed the proxy, with whatever headers the client likes.
  socket.removeAllListeners('data')
  return serverConnection(socket)
}

/** A frame from the server, which never masks what it sends. */
export function serverFrame(opcode: number, payload: Buffer): Buffer {
  const length = payload.length
  let header: Buffer
  if (length < 126) header = Buffer.from([0x80 | opcode, length])
  else if (length < 65536) {
    header = Buffer.alloc(4)
    header[0] = 0x80 | opcode
    header[1] = 126
    header.writeUInt16BE(length, 2)
  } else {
    header = Buffer.alloc(10)
    header[0] = 0x80 | opcode
    header[1] = 127
    header.writeBigUInt64BE(BigInt(length), 2)
  }
  return Buffer.concat([header, payload])
}

export function serverConnection(socket: Socket): WebSocketConnection {
  const messageListeners: ((data: Buffer, binary: boolean) => void)[] = []
  const closeListeners: ((code: number, reason: string) => void)[] = []
  let closed = false
  let buffer: Buffer = Buffer.alloc(0)
  let parts: Buffer[] = []
  let partsLength = 0
  let partsBinary = false
  let answered = true

  socket.setTimeout(0)
  socket.setNoDelay(true)

  const write = (opcode: number, payload: Buffer) => {
    if (closed || !socket.writable) return
    socket.write(serverFrame(opcode, payload))
    if (socket.writableLength > MAX_WAITING) socket.destroy()
  }

  const finish = (code: number, reason: string) => {
    if (closed) return
    closed = true
    clearInterval(pinger)
    for (const listener of closeListeners) {
      try {
        listener(code, reason)
      } catch {
        // One listener failing does not stop the others.
      }
    }
  }

  const close = (code = 1000, reason = '') => {
    if (closed) return
    const text = Buffer.from(reason).subarray(0, 123)
    const payload = Buffer.alloc(2 + text.length)
    payload.writeUInt16BE(code, 0)
    text.copy(payload, 2)
    write(OP.close, payload)
    finish(code, reason)
    socket.end()
    // A peer that never answers the close does not keep the socket open.
    setTimeout(() => socket.destroy(), 2000).unref()
  }

  const pinger = setInterval(() => {
    if (!answered) {
      socket.destroy()
      return
    }
    answered = false
    write(OP.ping, Buffer.alloc(0))
  }, PING_EVERY_MS)
  pinger.unref()

  const deliver = (data: Buffer, binary: boolean) => {
    for (const listener of messageListeners) {
      try {
        listener(data, binary)
      } catch {
        // A thrown listener would end the whole process from inside a socket event.
        close(1011, 'Hangar could not handle that message.')
      }
    }
  }

  const onFrame = (fin: boolean, opcode: number, payload: Buffer) => {
    answered = true
    if (opcode === OP.ping) return write(OP.pong, payload)
    if (opcode === OP.pong) return
    if (opcode === OP.close) {
      const code = payload.length >= 2 ? payload.readUInt16BE(0) : 1005
      const reason = payload.subarray(2).toString()
      if (!closed) {
        write(OP.close, payload.subarray(0, 2))
        finish(code, reason)
        socket.end()
        setTimeout(() => socket.destroy(), 2000).unref()
      }
      return
    }
    if (opcode === OP.text || opcode === OP.binary) {
      if (parts.length) return close(1002, 'A new message began before the last one ended.')
      partsBinary = opcode === OP.binary
    } else if (opcode !== OP.continuation || !parts.length) {
      return close(1002, 'That frame was not expected.')
    }
    parts.push(payload)
    partsLength += payload.length
    if (partsLength > MAX_MESSAGE || parts.length > MAX_PARTS)
      return close(1009, 'That message is too large.')
    if (fin) {
      const message = parts.length === 1 ? parts[0]! : Buffer.concat(parts)
      parts = []
      partsLength = 0
      deliver(message, partsBinary)
    }
  }

  socket.on('data', (chunk: Buffer) => {
    if (closed) return
    buffer = buffer.length ? Buffer.concat([buffer, chunk]) : chunk
    while (!closed) {
      if (buffer.length < 2) return
      const fin = (buffer[0]! & 0x80) !== 0
      const opcode = buffer[0]! & 0x0f
      const masked = (buffer[1]! & 0x80) !== 0
      let length = buffer[1]! & 0x7f
      let offset = 2
      if (length === 126) {
        if (buffer.length < 4) return
        length = buffer.readUInt16BE(2)
        offset = 4
      } else if (length === 127) {
        if (buffer.length < 10) return
        const big = buffer.readBigUInt64BE(2)
        if (big > BigInt(MAX_MESSAGE)) return close(1009, 'That message is too large.')
        length = Number(big)
        offset = 10
      }
      if (!masked) return close(1002, 'A client must mask what it sends.')
      if (length > MAX_MESSAGE) return close(1009, 'That message is too large.')
      if (buffer.length < offset + 4 + length) return
      const mask = buffer.subarray(offset, offset + 4)
      const payload = Buffer.from(buffer.subarray(offset + 4, offset + 4 + length))
      for (let i = 0; i < payload.length; i++) payload[i]! ^= mask[i & 3]!
      buffer = buffer.subarray(offset + 4 + length)
      onFrame(fin, opcode, payload)
    }
  })
  socket.on('close', () => finish(1006, ''))
  socket.on('error', () => socket.destroy())

  return {
    send(data) {
      if (typeof data === 'string') write(OP.text, Buffer.from(data))
      else write(OP.binary, data)
    },
    close,
    get closed() {
      return closed
    },
    get buffered() {
      return socket.writableLength
    },
    onMessage(listener) {
      messageListeners.push(listener)
    },
    onClose(listener) {
      closeListeners.push(listener)
    },
  }
}
