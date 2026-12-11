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
