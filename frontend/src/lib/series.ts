/**
 * A reading per time bucket from `from` to `to`, with null where nothing was measured, so a chart
 * shows a gap for time without readings instead of joining the points on either side.
 */
export function fillBuckets<T>(
  points: { at: string; value: T }[],
  { to, count, stepMs }: { to: number; count: number; stepMs: number },
): { at: number; value: T | null }[] {
  const last = Math.floor(to / stepMs) * stepMs
  const byBucket = new Map(
    points.map((p) => [Math.floor(Date.parse(p.at) / stepMs) * stepMs, p.value]),
  )
  return Array.from({ length: count }, (_, i) => {
    const at = last - (count - 1 - i) * stepMs
    return { at, value: byBucket.get(at) ?? null }
  })
}

/** "2:05 PM" or "14:05" (as the browser writes times) for a time today, for chart labels. */
export const clockTime = (at: number) =>
  new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

/** An axis for bytes, in three steps or fewer of a power of two: 0, 32, 64 MB. */
export function binaryScale(max: number): { step: number; max: number } {
  const step = 2 ** Math.ceil(Math.log2(Math.max(max, 3) / 3))
  return { step, max: step * Math.max(1, Math.ceil(max / step)) }
}

/** A value on an axis, without a decimal that says nothing: "50.0%" is "50%", "0.0%" is "0%". */
export const tickWords = (words: string) => words.replace(/\.0(?!\d)/, '')
