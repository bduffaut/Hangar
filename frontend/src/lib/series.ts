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
