import { describe, expect, it } from 'vitest'
import {
  cronDue,
  cronMatches,
  describeCron,
  isValidTimeZone,
  nextCronRun,
  parseCron,
} from './cron.ts'

describe('cron', () => {
  it('reads common schedules and refuses broken ones', () => {
    expect(parseCron('*/15 * * * *')?.minute.size).toBe(4)
    expect(parseCron('0 3 * * mon-fri')?.weekday).toEqual(new Set([1, 2, 3, 4, 5]))
    expect(parseCron('0 0 1 jan *')?.month).toEqual(new Set([1]))
    expect(parseCron('0 0 * * 7')?.weekday).toEqual(new Set([0]))
    expect(parseCron('@daily')).not.toBeNull()
    for (const bad of ['', '* * * *', '60 * * * *', '* 24 * * *', '5-1 * * * *', '*/0 * * * *']) {
      expect(parseCron(bad)).toBeNull()
    }
  })

  it('matches in the time zone the schedule was made in', () => {
    const cron = parseCron('0 3 * * *')!
    // 03:00 in New York in winter is 08:00 UTC.
    expect(cronMatches(cron, new Date('2026-01-15T08:00:00Z'), 'America/New_York')).toBe(true)
    expect(cronMatches(cron, new Date('2026-01-15T03:00:00Z'), 'America/New_York')).toBe(false)
    expect(cronMatches(cron, new Date('2026-01-15T03:00:00Z'), 'UTC')).toBe(true)
  })

  it('treats a restricted day and weekday as either one', () => {
    const cron = parseCron('0 0 13 * fri')!
    expect(cronMatches(cron, new Date('2026-02-13T00:00:00Z'), 'UTC')).toBe(true) // Friday the 13th
    expect(cronMatches(cron, new Date('2026-02-06T00:00:00Z'), 'UTC')).toBe(true) // a Friday
    expect(cronMatches(cron, new Date('2026-03-13T00:00:00Z'), 'UTC')).toBe(true) // the 13th
    expect(cronMatches(cron, new Date('2026-02-10T00:00:00Z'), 'UTC')).toBe(false)
  })

  it('finds the next run', () => {
    const from = new Date('2026-01-15T10:20:30Z')
    expect(nextCronRun(parseCron('*/15 * * * *')!, from, 'UTC')?.toISOString()).toBe(
      '2026-01-15T10:30:00.000Z',
    )
    expect(nextCronRun(parseCron('0 3 * * *')!, from, 'UTC')?.toISOString()).toBe(
      '2026-01-16T03:00:00.000Z',
    )
    expect(nextCronRun(parseCron('0 9 * * 1')!, from, 'UTC')?.toISOString()).toBe(
      '2026-01-19T09:00:00.000Z',
    )
    expect(nextCronRun(parseCron('0 0 30 2 *')!, from, 'UTC')).toBeNull()
  })

  it('says common schedules in words', () => {
    expect(describeCron('*/15 * * * *')).toBe('Every 15 minutes')
    expect(describeCron('0 * * * *')).toBe('Every hour')
    expect(describeCron('30 3 * * *')).toBe('Every day at 03:30')
    expect(describeCron('0 9 * * 1')).toBe('Every Monday at 09:00')
    expect(describeCron('0 9 * * 1-5')).toBe('Weekdays at 09:00')
    expect(describeCron('0 2 1 * *')).toBe('On day 1 of each month at 02:00')
    expect(describeCron('5 4 * 6 *')).toBe('5 4 * 6 *')
  })

  it('knows real time zones', () => {
    expect(isValidTimeZone('Europe/Paris')).toBe(true)
    expect(isValidTimeZone('Mars/Olympus')).toBe(false)
  })
})

describe('when the clocks change', () => {
  const zone = 'America/New_York'
  const runs = (schedule: string, from: string, hours: number) => {
    const cron = parseCron(schedule)!
    const start = new Date(from).getTime()
    return Array.from({ length: hours * 60 }, (_, i) => new Date(start + i * 60_000))
      .filter((at) => cronDue(cron, at, zone))
      .map((at) => at.toISOString())
  }

  it('runs a nightly job once when an hour repeats', () => {
    expect(runs('30 1 * * *', '2026-11-01T04:00:00Z', 6)).toEqual(['2026-11-01T05:30:00.000Z'])
    expect(runs('0 * * * *', '2026-11-01T04:00:00Z', 4)).toHaveLength(4)
  })

  it('runs a job whose time is skipped right after the gap', () => {
    expect(runs('30 2 * * *', '2026-03-08T05:00:00Z', 5)).toEqual(['2026-03-08T07:00:00.000Z'])
    expect(runs('30 2 * * *', '2026-03-09T05:00:00Z', 5)).toEqual(['2026-03-09T06:30:00.000Z'])
  })
})
