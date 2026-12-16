import http from 'node:http'
import net from 'node:net'
import Fastify, { type FastifyInstance } from 'fastify'
import { afterEach, describe, expect, it } from 'vitest'
import { acceptWebSocket, type WebSocketConnection } from './websocket.ts'

let app: FastifyInstance | null = null
afterEach(async () => {
  await app?.close()
  app = null
})

/** A server whose one route echoes what it gets, and the connection it holds. */
async function echoServer(options: http.ServerOptions = {}) {
  app = Fastify({
    forceCloseConnections: true,
    serverFactory: (handler) => http.createServer(options, handler),
  })
  const held: WebSocketConnection[] = []
  app.get('/ws', (request, reply) => {
    const ws = acceptWebSocket(request, reply)
    held.push(ws)
    ws.onMessage((data, binary) => ws.send(binary ? data : `echo ${data.toString()}`))
  })
  await app.listen({ port: 0, host: '127.0.0.1' })
  const { port } = app.server.address() as { port: number }
  return { url: `ws://127.0.0.1:${port}/ws`, held }
}

function open(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url)
    ws.binaryType = 'arraybuffer'
    ws.onopen = () => resolve(ws)
    ws.onerror = () => reject(new Error('could not connect'))
  })
}

const next = (ws: WebSocket) =>
  new Promise<string | ArrayBuffer>((resolve) => {
    ws.onmessage = (e) => resolve(e.data as string | ArrayBuffer)
  })

describe('the WebSocket server end', () => {
  it('does not read a second HTTP request off the same connection', async () => {
    const { url } = await echoServer()
    let reached = 0
    app!.server.on('request', (request) => {
      if (request.url === '/secret') reached++
    })
    const { port } = new URL(url)
    const socket = net.connect(Number(port), '127.0.0.1')
    const upgraded = new Promise((resolve) => socket.once('data', resolve))
    socket.write(
      'GET /ws HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n' +
        'Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n',
    )
    await upgraded
    socket.write('GET /secret HTTP/1.1\r\nHost: x\r\nX-Hangar-Entrypoint: private\r\n\r\n')
    await new Promise((resolve) => setTimeout(resolve, 100))
    socket.destroy()
    expect(reached).toBe(0)
  })

  it('answers text and binary messages, small and large', async () => {
    const { url } = await echoServer()
    const ws = await open(url)
    const reply = next(ws)
    ws.send('hello')
    expect(await reply).toBe('echo hello')
    for (const size of [10, 300, 70_000]) {
      const sent = new Uint8Array(size).map((_, i) => i % 251)
      const back = next(ws)
      ws.send(sent)
      expect(new Uint8Array((await back) as ArrayBuffer)).toEqual(sent)
    }
    ws.close()
  })

  it('tells the other end why it closed', async () => {
    const { url, held } = await echoServer()
    const ws = await open(url)
    const closed = new Promise<CloseEvent>((resolve) => (ws.onclose = resolve))
    held[0]!.close(4404, 'That computer is gone.')
    const event = await closed
    expect(event.code).toBe(4404)
    expect(event.reason).toBe('That computer is gone.')
    expect(held[0]!.closed).toBe(true)
  })

  it('notices when the browser closes', async () => {
    const { url, held } = await echoServer()
    const ws = await open(url)
    const seen = new Promise<number>((resolve) => held[0]!.onClose((code) => resolve(code)))
    ws.close(1000)
    expect(await seen).toBe(1000)
  })

  it('stays open past the server’s time limit for a request', async () => {
    const { url } = await echoServer({
      requestTimeout: 300,
      headersTimeout: 200,
      connectionsCheckingInterval: 50,
    })
    const ws = await open(url)
    await new Promise((resolve) => setTimeout(resolve, 1500))
    const reply = next(ws)
    ws.send('still here')
    expect(await reply).toBe('echo still here')
    ws.close()
  })

  it('turns away a plain request', async () => {
    app = Fastify()
    app.get('/ws', (request, reply) => {
      acceptWebSocket(request, reply)
    })
    const response = await app.inject({ url: '/ws' })
    expect(response.statusCode).toBe(426)
  })
})
