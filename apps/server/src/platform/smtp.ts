import { randomUUID } from 'node:crypto'
import net from 'node:net'
import tls from 'node:tls'

// A small SMTP client for alert emails (D69): one message, one or a few recipients, over implicit
// TLS (port 465), STARTTLS (587), or plain (a mail relay on the same network). Written here rather
// than pulled in, since sending a short text message needs only a handful of commands.

export const SMTP_SECURITY = ['tls', 'starttls', 'none'] as const
export type SmtpSecurity = (typeof SMTP_SECURITY)[number]

export interface SmtpConfig {
  host: string
  port: number
  security: SmtpSecurity
  username: string | null
  password: string | null
  /** The sender, like `Hangar <hangar@example.com>`. */
  from: string
}

export interface Mail {
  to: string[]
  subject: string
  text: string
}

export class SmtpError extends Error {}

const TIMEOUT_MS = 15_000

/** The address part of `Name <address>` or a bare address. */
export function addressOf(mailbox: string): string {
  return /<([^>]+)>/.exec(mailbox)?.[1]?.trim() ?? mailbox.trim()
}

/** A header value, MIME-encoded when it is not plain ASCII. */
export function encodeHeader(value: string): string {
  const flat = value.replace(/[\r\n]+/g, ' ')
  return /^[\x20-\x7e]*$/.test(flat)
    ? flat
    : `=?UTF-8?B?${Buffer.from(flat, 'utf8').toString('base64')}?=`
}

/** The message as sent after DATA: headers, a blank line, a base64 body, dot-stuffing not needed. */
export function buildMessage(config: SmtpConfig, mail: Mail, at = new Date()): string {
  const domain = addressOf(config.from).split('@')[1] ?? 'hangar.local'
  const body = Buffer.from(mail.text.replace(/\r?\n/g, '\r\n'), 'utf8')
    .toString('base64')
    .replace(/.{76}/g, '$&\r\n')
  return [
    `From: ${encodeHeader(config.from)}`,
    `To: ${mail.to.join(', ')}`,
    `Subject: ${encodeHeader(mail.subject)}`,
    `Date: ${at.toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${randomUUID()}@${domain}>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    'Auto-Submitted: auto-generated',
    '',
    body,
  ].join('\r\n')
}

/** Reads SMTP replies line by line, resolving each complete (possibly multi-line) reply. */
class Replies {
  private buffer = ''
  private lines: string[] = []
  private waiting: ((reply: { code: number; text: string }) => void) | null = null
  private failed: ((error: Error) => void) | null = null
  private error: Error | null = null
  private socket: net.Socket

  constructor(socket: net.Socket) {
    this.socket = socket
    this.attach(socket)
  }

  attach(socket: net.Socket) {
    this.socket = socket
    socket.setEncoding('utf8')
    socket.on('data', (chunk: string) => this.feed(chunk))
    socket.on('error', (error) => this.fail(error))
    socket.on('close', () => this.fail(new SmtpError('The mail server closed the connection')))
  }

  private feed(chunk: string) {
    this.buffer += chunk
    let index: number
    while ((index = this.buffer.indexOf('\n')) !== -1) {
      const line = this.buffer.slice(0, index).replace(/\r$/, '')
      this.buffer = this.buffer.slice(index + 1)
      this.lines.push(line)
      // A reply ends with a line whose fourth character is a space ("250 OK", not "250-SIZE").
      if (/^\d{3}( |$)/.test(line)) {
        const code = Number(line.slice(0, 3))
        const text = this.lines.map((l) => l.slice(4)).join('\n')
        this.lines = []
        const resolve = this.waiting
        this.waiting = null
        this.failed = null
        resolve?.({ code, text })
      }
    }
  }

  private fail(error: Error) {
    this.error ??= error
    const reject = this.failed
    this.waiting = null
    this.failed = null
    reject?.(error)
  }

  next(): Promise<{ code: number; text: string }> {
    if (this.error) return Promise.reject(this.error)
    return new Promise((resolve, reject) => {
      this.waiting = resolve
      this.failed = reject
    })
  }

  async command(line: string | null, expect: number[], what: string) {
    if (line !== null) this.socket.write(`${line}\r\n`)
    const reply = await this.next()
    if (!expect.includes(reply.code)) {
      throw new SmtpError(`The mail server refused ${what}: ${reply.code} ${reply.text}`.trim())
    }
    return reply
  }
}

function connect(config: SmtpConfig): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    const socket =
      config.security === 'tls'
        ? tls.connect({ host: config.host, port: config.port, servername: config.host })
        : net.connect({ host: config.host, port: config.port })
    const ready = config.security === 'tls' ? 'secureConnect' : 'connect'
    socket.once(ready, () => {
      socket.removeListener('error', reject)
      resolve(socket)
    })
    socket.once('error', reject)
  })
}

function upgrade(socket: net.Socket, host: string): Promise<tls.TLSSocket> {
  return new Promise((resolve, reject) => {
    socket.removeAllListeners('data')
    socket.removeAllListeners('error')
    socket.removeAllListeners('close')
    const secure = tls.connect({ socket, servername: host })
    secure.once('secureConnect', () => {
      secure.removeListener('error', reject)
      resolve(secure)
    })
    secure.once('error', reject)
  })
}

/** Sends one message. Throws SmtpError (or a network error) with a sentence for the person. */
export async function sendMail(config: SmtpConfig, mail: Mail): Promise<void> {
  if (mail.to.length === 0) return
  let socket = await connect(config)
  socket.setTimeout(TIMEOUT_MS, () =>
    socket.destroy(new SmtpError('The mail server did not answer within 15 seconds')),
  )
  const replies = new Replies(socket)
  try {
    await replies.command(null, [220], 'the connection')
    let hello = await replies.command('EHLO hangar', [250], 'the greeting')
    if (config.security === 'starttls') {
      if (!/^STARTTLS\b/im.test(hello.text)) {
        throw new SmtpError('The mail server does not offer STARTTLS on this port')
      }
      await replies.command('STARTTLS', [220], 'STARTTLS')
      socket = await upgrade(socket, config.host)
      socket.setTimeout(TIMEOUT_MS, () =>
        socket.destroy(new SmtpError('The mail server did not answer within 15 seconds')),
      )
      replies.attach(socket)
      hello = await replies.command('EHLO hangar', [250], 'the greeting')
    }
    if (config.username) {
      if (config.security === 'none') {
        throw new SmtpError('Hangar signs in to a mail server only over TLS or STARTTLS')
      }
      const plain = Buffer.from(`\0${config.username}\0${config.password ?? ''}`).toString('base64')
      if (/^AUTH\b.*\bPLAIN\b/im.test(hello.text)) {
        await replies.command(`AUTH PLAIN ${plain}`, [235], 'the user name or password')
      } else {
        await replies.command('AUTH LOGIN', [334], 'signing in')
        await replies.command(Buffer.from(config.username).toString('base64'), [334], 'the user')
        await replies.command(
          Buffer.from(config.password ?? '').toString('base64'),
          [235],
          'the user name or password',
        )
      }
    }
    await replies.command(`MAIL FROM:<${addressOf(config.from)}>`, [250], 'the sender')
    for (const to of mail.to) {
      await replies.command(`RCPT TO:<${addressOf(to)}>`, [250, 251], `the address ${to}`)
    }
    await replies.command('DATA', [354], 'the message')
    await replies.command(`${buildMessage(config, mail)}\r\n.`, [250], 'the message')
    await replies.command('QUIT', [221], 'goodbye').catch(() => undefined)
  } finally {
    socket.destroy()
  }
}
