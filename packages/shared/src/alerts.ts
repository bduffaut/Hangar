// Alerts (D66): one notice for each thing worth knowing, kept in the dashboard and, if the person
// set any up, sent to their phone or chat. Shared so the dashboard and the server agree on the
// kinds, the channels, and when quiet hours apply.

import { zonedParts } from './cron.ts'

/** What an alert is about. Admins also get the ones about the computer itself. */
export const ALERT_KINDS = [
  'deploy_failed',
  'job_failed',
  'app_down',
  'app_recovered',
  'disk_nearly_full',
  'temperature_high',
  'backup_failed',
  'config_invalid',
  'security_finding',
] as const
export type AlertKind = (typeof ALERT_KINDS)[number]

/** Alerts about the whole computer, sent to admins only. */
export const COMPUTER_ALERT_KINDS: readonly AlertKind[] = [
  'disk_nearly_full',
  'temperature_high',
  'backup_failed',
  'config_invalid',
]

/** Where alerts can go besides the dashboard. */
export const ALERT_CHANNEL_KINDS = ['ntfy', 'discord', 'slack', 'webhook', 'email'] as const
export type AlertChannelKind = (typeof ALERT_CHANNEL_KINDS)[number]

export const MAX_ALERT_CHANNELS = 5
/** Disk use, in percent, above which admins hear about it. */
export const DISK_ALERT_PERCENT = 90
/** The hottest sensor, in °C, at or above which the computer counts as running hot. */
export const TEMPERATURE_ALERT_CELSIUS = 90
/** How many minutes it must stay that hot before admins hear about it (D89). */
export const TEMPERATURE_ALERT_MINUTES = 10
/** How many minutes an app must be down before its owner hears about it. */
export const APP_DOWN_MINUTES = 3

export interface QuietHours {
  /** HH:MM, in `timezone`. When `start` is after `end`, the quiet hours cross midnight. */
  start: string
  end: string
  timezone: string
}

export const QUIET_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/

const minutesOf = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number)
  return h! * 60 + m!
}

/** Whether `at` falls inside the quiet hours. Equal start and end means no quiet hours. */
export function inQuietHours(quiet: QuietHours | null, at: Date): boolean {
  if (!quiet) return false
  const start = minutesOf(quiet.start)
  const end = minutesOf(quiet.end)
  if (start === end) return false
  const parts = zonedParts(at, quiet.timezone)
  const now = parts.hour * 60 + parts.minute
  return start < end ? now >= start && now < end : now >= start || now < end
}

/** An email address as a channel's link: `mailto:` and the address (D69). */
export const EMAIL_CHANNEL_PATTERN = /^mailto:[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/i
const BARE_EMAIL = /^[^\s@<>,;:/]+@[^\s@<>,;/]+\.[^\s@<>,;/]+$/

/** What a person typed in a channel's link field, as stored: a bare email gets `mailto:`. */
export function channelLink(typed: string): string {
  const value = typed.trim()
  return BARE_EMAIL.test(value) ? `mailto:${value}` : value
}

/**
 * The kind of channel a link points at, guessed from its address so people only paste a link:
 * an email address is an email, Discord and Slack webhooks have their own shapes, ntfy topics are
 * any other link whose host has "ntfy" in it, and everything else gets a plain JSON post.
 */
export function guessChannelKind(url: string): AlertChannelKind {
  if (/^mailto:/i.test(url.trim()) || BARE_EMAIL.test(url.trim())) return 'email'
  // The host, without URL (this package runs without the DOM or Node types).
  const host = /^https?:\/\/(?:[^@/]*@)?([^/:?#]+)/i.exec(url.trim())?.[1]?.toLowerCase() ?? ''
  if (/(^|\.)discord(app)?\.com$/.test(host)) return 'discord'
  if (host === 'hooks.slack.com') return 'slack'
  if (host.includes('ntfy')) return 'ntfy'
  return 'webhook'
}
