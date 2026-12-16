import http from 'node:http'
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
