import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import type { AlertChannel } from '@hangar/shared'
import { sendMail, type SmtpConfig } from '../../platform/smtp.ts'

// Sending one message to one channel (D66). Each channel kind wants its own shape; all of them get
// a short title and a plain body, and none gets anything about the person beyond what the alert
// says.

const SEND_TIMEOUT_MS = 10_000

export interface OutgoingAlert {
  title: string
  body: string
  /** An alert kind, or `summary` for alerts held through quiet hours. */
  kind: string
  app: string | null
  at: Date
}

/** The request for one channel: where it goes, and what is sent. */
export function channelRequest(channel: AlertChannel, alert: OutgoingAlert) {
  const text = `${alert.title}\n${alert.body}`.trim()
  switch (channel.kind) {
    case 'ntfy':
      // ntfy takes the message as the body and the title as a header (ASCII only).
      return {
        url: channel.url,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          Title: alert.title.replace(/[^\x20-\x7e]/g, ''),
          Tags: alert.kind === 'app_recovered' ? 'white_check_mark' : 'warning',
        },
        body: alert.body || alert.title,
      }
    case 'discord':
      return {
        url: channel.url,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'Hangar', content: text.slice(0, 2000) }),
      }
    case 'slack':
      return {
        url: channel.url,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      }
    case 'webhook':
      return {
        url: channel.url,
        headers: { 'Content-Type': 'application/json', 'User-Agent': 'Hangar' },
        body: JSON.stringify({
          title: alert.title,
          body: alert.body,
          kind: alert.kind,
          app: alert.app,
          at: alert.at.toISOString(),
        }),
      }
    case 'email':
      throw new Error('Email channels are sent with sendMail, not fetch')
  }
}

/** The email for one alert: the title as the subject, the body, and where to change it. */
export function alertMail(channel: AlertChannel, alert: OutgoingAlert) {
  return {
    to: [channel.url.replace(/^mailto:/i, '')],
    subject: alert.title,
    text: [
      alert.body || alert.title,
      '',
      '--',
      'Sent by Hangar. Change where alerts go in Settings, under Alerts.',
    ].join('\n'),
  }
}

/** Sends one alert to one channel. Returns null when it went, or what went wrong. */
export async function sendToChannel(
  channel: AlertChannel,
  alert: OutgoingAlert,
  mail: SmtpConfig | null = null,
): Promise<string | null> {
  if (channel.kind === 'email') {
    if (!mail) return 'Email is not set up on this computer yet. An admin can add a mail server.'
    try {
      await sendMail(mail, alertMail(channel, alert))
      return null
    } catch (error) {
      return error instanceof Error ? error.message : String(error)
    }
  }
  const request = channelRequest(channel, alert)
  const blocked = await internalAddress(request.url)
  if (blocked) return blocked
  try {
    const response = await fetch(request.url, {
      method: 'POST',
      headers: request.headers,
      body: request.body,
      redirect: 'error',
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    })
    if (response.ok) return null
    return `The channel answered ${response.status} ${response.statusText}`.trim()
  } catch (error) {
    if (error instanceof Error && error.name === 'TimeoutError') {
      return 'The channel did not answer within 10 seconds'
    }
    return error instanceof Error ? `Could not reach the channel: ${error.message}` : String(error)
  }
}

const INTERNAL = [
  /^127\./,
  /^0\./,
  /^169\.254\./,
  /^::1$/,
  /^::$/,
  /^fe[89ab][0-9a-f]:/i,
  /^::ffff:(127|0|169\.254)\./i,
]

/**
 * Anyone with an account can add a channel, and core sits on the network beside Hangar's own
 * database and proxy. So a channel may point at the internet or at a computer on the home network,
 * but not at core itself, at a container by its bare name, or at the cloud's metadata address.
 * Returns why, or null when the address is fine.
 */
export async function internalAddress(url: string): Promise<string | null> {
  const refused =
    'That address is inside Hangar itself. Use the address the service has on your network or the internet.'
  let host: string
  try {
    host = new URL(url).hostname.replace(/^\[|\]$/g, '').toLowerCase()
  } catch {
    return 'That link is not a web address.'
  }
  if (!isIP(host) && (!host.includes('.') || host === 'localhost' || host.endsWith('.localhost'))) {
    return refused
  }
  const addresses = isIP(host)
    ? [host]
    : await lookup(host, { all: true })
        .then((found) => found.map((f) => f.address))
        .catch(() => [])
  return addresses.some((a) => INTERNAL.some((pattern) => pattern.test(a))) ? refused : null
}
