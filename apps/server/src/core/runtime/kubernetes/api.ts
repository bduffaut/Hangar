// The few calls the Kubernetes runtime makes (D86), over the cluster's own REST API with nothing
// but Node: plain HTTPS for reads and writes, a streamed GET for logs, and a minimal WebSocket
// for exec. No client library, so the server gains no dependency for a runtime most installs
// never turn on.
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import https from 'node:https'
import type { Socket } from 'node:net'
import { PassThrough, type Readable } from 'node:stream'

export interface KubeResponse {
  status: number
  body: unknown
}

export interface KubeApi {
  /** A JSON request. `body` is sent as JSON; a merge patch with `patch: true`. */
  request(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    body?: unknown,
    options?: { patch?: boolean },
  ): Promise<KubeResponse>
  /** A GET whose body keeps coming, such as `log?follow=true`. Abort `signal` to end it. */
  stream(path: string, signal: AbortSignal): Promise<Readable>
  /** Runs a command in a pod's container, as `kubectl exec` does. */
  exec(
    namespace: string,
    pod: string,
    command: string[],
    timeoutMs: number,
  ): Promise<{ exitCode: number; output: string }>
}

export interface KubeConnection {
  /** Like https://10.43.0.1:443. */
  server: string
  token: string
  /** The cluster's CA in PEM, when it is not one the system trusts. */
  ca?: string
}

const REQUEST_TIMEOUT_MS = 15_000

const SERVICE_ACCOUNT = '/var/run/secrets/kubernetes.io/serviceaccount'

/**
 * Where to reach the cluster: `HANGAR_KUBE_SERVER`, `HANGAR_KUBE_TOKEN` and `HANGAR_KUBE_CA`
 * (a file), or the service account Kubernetes mounts into a pod. Null when neither is there.
 */
export function kubeConnectionFromEnv(env: NodeJS.ProcessEnv = process.env): KubeConnection | null {
  const read = (file: string) => {
    try {
      return readFileSync(file, 'utf8').trim()
    } catch {
      return null
    }
  }
  if (env.HANGAR_KUBE_SERVER && env.HANGAR_KUBE_TOKEN) {
    const ca = env.HANGAR_KUBE_CA ? read(env.HANGAR_KUBE_CA) : null
    return { server: env.HANGAR_KUBE_SERVER, token: env.HANGAR_KUBE_TOKEN, ...(ca ? { ca } : {}) }
  }
  const token = read(`${SERVICE_ACCOUNT}/token`)
  if (!token || !env.KUBERNETES_SERVICE_HOST) return null
  const ca = read(`${SERVICE_ACCOUNT}/ca.crt`)
  return {
    server: `https://${env.KUBERNETES_SERVICE_HOST}:${env.KUBERNETES_SERVICE_PORT ?? '443'}`,
    token,
    ...(ca ? { ca } : {}),
  }
}

/** The exit code in exec's status message: `Success`, or a failure naming its `ExitCode`. */
export function exitCodeOf(status: unknown): number {
  const s = status as {
    status?: string
    details?: { causes?: { reason?: string; message?: string }[] }
  } | null
  if (s?.status === 'Success') return 0
  const cause = s?.details?.causes?.find((c) => c.reason === 'ExitCode')
  const code = Number(cause?.message)
  return Number.isInteger(code) ? code : 1
}

/** Reads WebSocket frames from a server (which never masks them), one whole frame at a time. */
export function frameReader(onFrame: (opcode: number, payload: Buffer) => void) {
  let buffer = Buffer.alloc(0)
  return (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, chunk])
    for (;;) {
      if (buffer.length < 2) return
      const opcode = buffer[0]! & 0x0f
      let length = buffer[1]! & 0x7f
      let offset = 2
      if (length === 126) {
        if (buffer.length < 4) return
        length = buffer.readUInt16BE(2)
        offset = 4
      } else if (length === 127) {
        if (buffer.length < 10) return
        length = Number(buffer.readBigUInt64BE(2))
        offset = 10
      }
      if (buffer.length < offset + length) return
      onFrame(opcode, buffer.subarray(offset, offset + length))
      buffer = buffer.subarray(offset + length)
    }
  }
}

/** A frame from the client, which must mask what it sends. */
export function clientFrame(opcode: number, payload: Buffer = Buffer.alloc(0)): Buffer {
  const mask = randomBytes(4)
  const length = payload.length
  const header =
    length < 126
      ? Buffer.from([0x80 | opcode, 0x80 | length])
      : Buffer.from([0x80 | opcode, 0x80 | 126, length >> 8, length & 0xff])
  const masked = Buffer.from(payload.map((byte, i) => byte ^ mask[i % 4]!))
  return Buffer.concat([header, mask, masked])
}

export function createHttpKubeApi(connection: KubeConnection): KubeApi {
  const base = new URL(connection.server)
  const agent = new https.Agent({
    keepAlive: true,
    ...(connection.ca ? { ca: connection.ca } : {}),
  })
  const headers = { authorization: `Bearer ${connection.token}`, accept: 'application/json' }

  function call(method: string, path: string, extra: Record<string, string>, body?: string) {
    return https.request({
      method,
      agent,
      hostname: base.hostname,
      port: base.port || 443,
      path,
      headers: {
        ...headers,
        ...extra,
        ...(body ? { 'content-length': Buffer.byteLength(body) } : {}),
      },
    })
  }

  return {
    request(method, path, body, options) {
      const text = body === undefined ? undefined : JSON.stringify(body)
      const type = options?.patch ? 'application/merge-patch+json' : 'application/json'
      return new Promise((resolve, reject) => {
        const req = call(method, path, text ? { 'content-type': type } : {}, text)
        // A cluster that accepts and then says nothing must not hold its caller forever.
        const timer = setTimeout(
          () => req.destroy(new Error('Kubernetes did not answer in time')),
          REQUEST_TIMEOUT_MS,
        )
        req.on('close', () => clearTimeout(timer))
        req.on('response', (res) => {
          const chunks: Buffer[] = []
          res.on('data', (c: Buffer) => chunks.push(c))
          res.on('end', () => {
            const raw = Buffer.concat(chunks).toString('utf8')
            let parsed: unknown = raw
            try {
              parsed = raw ? JSON.parse(raw) : null
            } catch {
              // Logs come back as text; keep them so.
            }
            resolve({ status: res.statusCode ?? 0, body: parsed })
          })
          res.on('error', reject)
        })
        req.on('error', reject)
        req.end(text)
      })
    },

    stream(path, signal) {
      return new Promise((resolve, reject) => {
        const req = call('GET', path, {})
        const out = new PassThrough()
        const stop = () => {
          req.destroy()
          out.end()
        }
        signal.addEventListener('abort', stop, { once: true })
        out.on('close', () => req.destroy())
        req.on('response', (res) => {
          if ((res.statusCode ?? 0) >= 400) {
            res.resume()
            reject(
              Object.assign(new Error(`Kubernetes answered ${res.statusCode}`), {
                statusCode: res.statusCode,
              }),
            )
            return
          }
          res.pipe(out)
          resolve(out)
        })
        req.on('error', (error) => (out.listenerCount('data') ? out.destroy(error) : reject(error)))
        req.end()
      })
    },

    exec(namespace, pod, command, timeoutMs) {
      const query = new URLSearchParams({ stdout: 'true', stderr: 'true' })
      for (const part of command) query.append('command', part)
      const path = `/api/v1/namespaces/${namespace}/pods/${pod}/exec?${query}`
      return new Promise((resolve, reject) => {
        const req = call('GET', path, {
          connection: 'Upgrade',
          upgrade: 'websocket',
          'sec-websocket-version': '13',
          'sec-websocket-key': randomBytes(16).toString('base64'),
          'sec-websocket-protocol': 'v4.channel.k8s.io',
        })
        let output = ''
        let socket: Socket | null = null
        let settled = false
        const finish = (exitCode: number) => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          socket?.destroy()
          resolve({ exitCode, output: output.trim().slice(-500) })
        }
        const timer = setTimeout(() => {
          req.destroy()
          finish(124)
        }, timeoutMs)
        req.on('upgrade', (_res, upgraded: Socket) => {
          socket = upgraded
          const read = frameReader((opcode, payload) => {
            if (opcode === 0x8) return finish(1)
            if (opcode === 0x9) return upgraded.write(clientFrame(0xa, payload))
            if (payload.length === 0) return
            const channel = payload[0]
            const data = payload.subarray(1).toString('utf8')
            if (channel === 1 || channel === 2) output += data
            else if (channel === 3) {
              let status: unknown = null
              try {
                status = JSON.parse(data)
              } catch {
                // An unreadable status reads as a failure.
              }
              finish(exitCodeOf(status))
            }
          })
          upgraded.on('data', read)
          upgraded.on('end', () => finish(1))
          upgraded.on('error', () => finish(1))
        })
        req.on('response', (res) => {
          res.resume()
          if (!settled) {
            settled = true
            clearTimeout(timer)
            reject(
              Object.assign(new Error(`Kubernetes refused exec (${res.statusCode})`), {
                statusCode: res.statusCode,
              }),
            )
          }
        })
        req.on('error', (error) => {
          if (!settled) {
            settled = true
            clearTimeout(timer)
            reject(error)
          }
        })
        req.end()
      })
    },
  }
}
