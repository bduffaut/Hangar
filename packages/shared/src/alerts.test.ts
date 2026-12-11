import { describe, expect, it } from 'vitest'
import { guessChannelKind, inQuietHours } from './alerts.ts'

describe('inQuietHours', () => {
  const night = { start: '22:00', end: '07:00', timezone: 'UTC' }
  it('crosses midnight when the start is after the end', () => {
    expect(inQuietHours(night, new Date('2026-12-11T23:30:00Z'))).toBe(true)
    expect(inQuietHours(night, new Date('2026-12-11T03:00:00Z'))).toBe(true)
    expect(inQuietHours(night, new Date('2026-12-11T07:00:00Z'))).toBe(false)
    expect(inQuietHours(night, new Date('2026-12-11T12:00:00Z'))).toBe(false)
  })
  it('reads the time in the chosen time zone', () => {
    const lunch = { start: '12:00', end: '13:00', timezone: 'America/New_York' }
    // 17:30 UTC is 12:30 in New York in December.
    expect(inQuietHours(lunch, new Date('2026-12-11T17:30:00Z'))).toBe(true)
    expect(inQuietHours(lunch, new Date('2026-12-11T12:30:00Z'))).toBe(false)
  })
  it('treats none, or equal times, as no quiet hours', () => {
    expect(inQuietHours(null, new Date())).toBe(false)
    expect(inQuietHours({ start: '08:00', end: '08:00', timezone: 'UTC' }, new Date())).toBe(false)
  })
})

describe('guessChannelKind', () => {
  it('knows Discord, Slack and ntfy links', () => {
    expect(guessChannelKind('https://discord.com/api/webhooks/1/abc')).toBe('discord')
    expect(guessChannelKind('https://hooks.slack.com/services/T/B/x')).toBe('slack')
    expect(guessChannelKind('https://ntfy.sh/my-topic')).toBe('ntfy')
    expect(guessChannelKind('http://ntfy.home.lan:8080/alerts')).toBe('ntfy')
  })
  it('falls back to a plain webhook', () => {
    expect(guessChannelKind('https://example.com/hook')).toBe('webhook')
    expect(guessChannelKind('not a link')).toBe('webhook')
    expect(guessChannelKind('https://evil.com/discord.com')).toBe('webhook')
  })
})
