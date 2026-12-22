import { ATTACK_KINDS, type AttackKind, trafficSourceCopy, type LiveRequest } from '@hangar/shared'

const names = new Intl.DisplayNames(undefined, { type: 'region' })

/** "NL" as "Netherlands"; Cloudflare says T1 for Tor, which hides where someone is. */
export function countryName(code: string | null): string {
  if (!code) return 'Unknown'
  if (code === 'T1') return 'Tor (hidden)'
  try {
    return names.of(code) ?? code
  } catch {
    return code
  }
}

/** 1234 as "1,234" and 1234567 as "1.2M", the way the browser writes numbers. */
export const count = (n: number) =>
  n < 100_000
    ? n.toLocaleString()
    : n.toLocaleString(undefined, { notation: 'compact', maximumFractionDigits: 1 })

/** How a number compares with the same time before, in words; null when there is nothing to say. */
export function change(now: number, before: number): string | null {
  if (before === 0) return null
  const percent = Math.round(((now - before) / before) * 100)
  if (percent === 0) return 'Same as before'
  if (percent > 999) return 'Far more than before'
  return `${Math.abs(percent)}% ${percent > 0 ? 'more' : 'less'} than before`
}

/** Where a blip sits on the scope: the same place for the same address, nearer when worse. */
export function blipAt(address: string, score: number): { x: number; y: number } {
  let h = 0
  for (const c of address) h = (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0
  const angle = ((h % 3600) / 3600) * Math.PI * 2
  const distance = 88 - Math.min(100, score) * 0.6
  return { x: 100 + Math.cos(angle) * distance, y: 100 + Math.sin(angle) * distance }
}

/** 1 as "once", 12 as "12 times". */
export const times = (n: number) => (n === 1 ? 'once' : `${count(n)} times`)

export const kindNames = (kinds: AttackKind[]) => kinds.map((k) => ATTACK_KINDS[k].name).join(', ')

export const whoOf = (r: Pick<LiveRequest, 'address' | 'source'>) =>
  r.address ?? trafficSourceCopy[r.source]
