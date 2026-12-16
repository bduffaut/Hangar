// Schedules for an app's jobs (D65): the five fields of cron (minute hour day month weekday), read
// in the time zone the schedule was made in, so "every day at 3:00" means 3:00 where you live.

export interface Cron {
  minute: Set<number>
  hour: Set<number>
  day: Set<number>
  month: Set<number>
  weekday: Set<number>
  /** Cron's rule: when both day and weekday are restricted, either one matching is enough. */
  dayOrWeekday: boolean
}

const FIELDS = [
  { name: 'minute', min: 0, max: 59 },
  { name: 'hour', min: 0, max: 23 },
  { name: 'day', min: 1, max: 31 },
  { name: 'month', min: 1, max: 12 },
  { name: 'weekday', min: 0, max: 7 },
] as const

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']

const SHORTCUTS: Record<string, string> = {
  '@hourly': '0 * * * *',
  '@daily': '0 0 * * *',
  '@midnight': '0 0 * * *',
  '@weekly': '0 0 * * 0',
  '@monthly': '0 0 1 * *',
  '@yearly': '0 0 1 1 *',
  '@annually': '0 0 1 1 *',
}

function parseField(text: string, field: (typeof FIELDS)[number]): Set<number> | null {
  const names = field.name === 'month' ? MONTHS : field.name === 'weekday' ? DAYS : null
  const value = (part: string): number | null => {
    const named = names?.indexOf(part.toLowerCase()) ?? -1
    if (named >= 0) return field.name === 'month' ? named + 1 : named
    if (!/^\d+$/.test(part)) return null
    const n = Number(part)
    return n >= field.min && n <= field.max ? n : null
  }
  const out = new Set<number>()
  for (const item of text.split(',')) {
    const [range = '', stepText] = item.split('/')
    const step = stepText === undefined ? 1 : Number(stepText)
    if (!Number.isInteger(step) || step < 1) return null
    let from: number | null
    let to: number | null
    if (range === '*') {
      from = field.min
      to = field.max
    } else if (range.includes('-')) {
      const [a = '', b = ''] = range.split('-')
      from = value(a)
      to = value(b)
    } else {
      from = value(range)
      // `5/15` means from 5 to the end, every 15.
      to = stepText === undefined ? from : field.max
    }
    if (from === null || to === null || from > to) return null
    for (let n = from; n <= to; n += step) out.add(field.name === 'weekday' && n === 7 ? 0 : n)
  }
  return out.size ? out : null
}

/** Reads a schedule, or returns null when it is not a valid one. */
export function parseCron(expression: string): Cron | null {
  const text = SHORTCUTS[expression.trim().toLowerCase()] ?? expression.trim()
  const parts = text.split(/\s+/)
  if (parts.length !== 5) return null
  const sets = parts.map((part, i) => parseField(part, FIELDS[i]!))
  if (sets.some((s) => s === null)) return null
  const [minute, hour, day, month, weekday] = sets as Set<number>[]
  return {
    minute: minute!,
    hour: hour!,
    day: day!,
    month: month!,
    weekday: weekday!,
    dayOrWeekday: parts[2] !== '*' && parts[4] !== '*',
  }
}

export function isValidTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone })
    return true
  } catch {
    return false
  }
}

const formatters = new Map<string, Intl.DateTimeFormat>()
/** The wall clock in a time zone at an instant. */
export function zonedParts(date: Date, zone: string) {
  let format = formatters.get(zone)
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      minute: 'numeric',
      hour: 'numeric',
      day: 'numeric',
      month: 'numeric',
      weekday: 'short',
    })
    formatters.set(zone, format)
  }
  const parts = Object.fromEntries(format.formatToParts(date).map((p) => [p.type, p.value]))
  return {
    minute: Number(parts.minute),
    hour: Number(parts.hour),
    day: Number(parts.day),
    month: Number(parts.month),
    weekday: DAYS.indexOf(String(parts.weekday).toLowerCase().slice(0, 3)),
  }
}

function dayMatches(cron: Cron, clock: ReturnType<typeof zonedParts>): boolean {
  const day = cron.day.has(clock.day)
  const weekday = cron.weekday.has(clock.weekday)
  return cron.month.has(clock.month) && (cron.dayOrWeekday ? day || weekday : day && weekday)
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE

/**
 * Whether a schedule should start in the minute that contains `date`, as people expect on the two
 * days a year the clocks change. A schedule at set hours runs once, not twice, when an hour
 * repeats; and one whose time is skipped runs in the first minute after the gap.
 */
export function cronDue(cron: Cron, date: Date, zone: string): boolean {
  const setHours = cron.hour.size < 24
  const t = Math.floor(date.getTime() / MINUTE) * MINUTE
  if (cronMatches(cron, date, zone)) {
    if (!setHours) return true
    const now = zonedParts(new Date(t), zone)
    const before = zonedParts(new Date(t - HOUR), zone)
    return !(now.hour === before.hour && now.minute === before.minute)
  }
  if (!setHours) return false
  const now = zonedParts(new Date(t), zone)
  const last = zonedParts(new Date(t - MINUTE), zone)
  const skippedFrom = last.hour * 60 + last.minute + 1
  const here = now.hour * 60 + now.minute
  if (now.day !== last.day || here <= skippedFrom) return false
  for (let m = skippedFrom; m < here; m++) {
    const clock = { ...now, hour: Math.floor(m / 60), minute: m % 60 }
    if (cron.minute.has(clock.minute) && cron.hour.has(clock.hour) && dayMatches(cron, clock)) {
      return true
    }
  }
  return false
}

/** Whether a schedule is due in the minute that contains `date`. */
export function cronMatches(cron: Cron, date: Date, zone: string): boolean {
  const clock = zonedParts(date, zone)
  return cron.minute.has(clock.minute) && cron.hour.has(clock.hour) && dayMatches(cron, clock)
}

/** The next minute after `from` when a schedule is due, within a year, or null. */
export function nextCronRun(cron: Cron, from: Date, zone: string): Date | null {
  let t = Math.floor(from.getTime() / MINUTE) * MINUTE + MINUTE
  const end = t + 366 * 24 * HOUR
  while (t < end) {
    const clock = zonedParts(new Date(t), zone)
    if (!dayMatches(cron, clock) || !cron.hour.has(clock.hour)) {
      // Skip to the next hour; zones with half-hour offsets still land on each hour's start.
      t += (60 - clock.minute) * MINUTE
      continue
    }
    if (cron.minute.has(clock.minute)) return new Date(t)
    t += MINUTE
  }
  return null
}

const pad = (n: number) => String(n).padStart(2, '0')
const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** A schedule in words when it is a common one; the expression itself otherwise. */
export function describeCron(expression: string): string {
  const text = SHORTCUTS[expression.trim().toLowerCase()] ?? expression.trim()
  const [m = '', h = '', d = '', mo = '', w = ''] = text.split(/\s+/)
  const num = (s: string) => (/^\d+$/.test(s) ? Number(s) : null)
  if (text === '* * * * *') return 'Every minute'
  const every = /^\*\/(\d+)$/.exec(m)
  if (every && h === '*' && d === '*' && mo === '*' && w === '*') {
    return `Every ${every[1]} minutes`
  }
  const minute = num(m)
  const hour = num(h)
  if (minute !== null && h === '*' && d === '*' && mo === '*' && w === '*') {
    return minute === 0 ? 'Every hour' : `Every hour at ${pad(minute)} past`
  }
  const everyHours = /^\*\/(\d+)$/.exec(h)
  if (minute !== null && everyHours && d === '*' && mo === '*' && w === '*') {
    return `Every ${everyHours[1]} hours`
  }
  if (minute !== null && hour !== null && mo === '*') {
    const at = `${pad(hour)}:${pad(minute)}`
    if (d === '*' && w === '*') return `Every day at ${at}`
    if (d === '*' && w === '1-5') return `Weekdays at ${at}`
    const weekday = num(w)
    if (d === '*' && weekday !== null && weekday <= 7) {
      return `Every ${WEEKDAY_NAMES[weekday % 7]} at ${at}`
    }
    const day = num(d)
    if (day !== null && w === '*') return `On day ${day} of each month at ${at}`
  }
  return text
}
