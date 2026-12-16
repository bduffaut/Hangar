import { describe, expect, it } from 'vitest'
import { backupCheckDue, backupDue } from './backups.ts'

const schedule = { time: '03:00', timezone: 'UTC' }

describe('backupDue', () => {
  it('makes one backup on the night an hour repeats', () => {
    const night = { time: '00:30', timezone: 'America/New_York' }
    const first = new Date('2026-11-01T04:30:00Z')
    expect(backupDue(night, first, new Date('2026-11-01T06:00:00Z'))).toBe(false)
    expect(backupDue(night, first, new Date('2026-11-02T05:30:00Z'))).toBe(true)
  })

  it('waits for the time of day', () => {
    expect(backupDue(schedule, null, new Date('2026-12-11T02:59:00Z'))).toBe(false)
    expect(backupDue(schedule, null, new Date('2026-12-11T03:00:00Z'))).toBe(true)
  })

  it('runs once a day, and catches up after the computer was off', () => {
    const ranToday = new Date('2026-12-11T03:00:05Z')
    expect(backupDue(schedule, ranToday, new Date('2026-12-11T09:00:00Z'))).toBe(false)
    expect(backupDue(schedule, ranToday, new Date('2026-12-12T03:00:30Z'))).toBe(true)
    const ranLastWeek = new Date('2026-12-04T03:00:00Z')
    expect(backupDue(schedule, ranLastWeek, new Date('2026-12-11T15:00:00Z'))).toBe(true)
  })

  it('reads the time in the chosen time zone', () => {
    const paris = { time: '03:00', timezone: 'Europe/Paris' }
    expect(backupDue(paris, null, new Date('2026-12-11T01:59:00Z'))).toBe(false)
    expect(backupDue(paris, null, new Date('2026-12-11T02:00:00Z'))).toBe(true)
  })
})

describe('backupCheckDue', () => {
  it('checks the repository every 30 days', () => {
    const at = new Date('2026-12-11T03:00:00Z')
    expect(backupCheckDue(null, at)).toBe(true)
    expect(backupCheckDue(new Date('2026-11-20T03:00:00Z'), at)).toBe(false)
    expect(backupCheckDue(new Date('2026-11-10T03:00:00Z'), at)).toBe(true)
  })
})
