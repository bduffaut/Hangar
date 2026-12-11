import { describe, expect, it } from 'vitest'
import { keepTail, runContainerName } from './runs.ts'

describe('job runs', () => {
  it('keeps the end of long output, from a line break', () => {
    const text = Array.from({ length: 1000 }, (_, i) => `line ${i}`).join('\n')
    const { text: kept, cut } = keepTail(text, 100)
    expect(cut).toBe(true)
    expect(Buffer.byteLength(kept)).toBeLessThanOrEqual(100)
    expect(kept.endsWith('line 999')).toBe(true)
    expect(kept.startsWith('line ')).toBe(true)
    expect(keepTail('short', 100)).toEqual({ text: 'short', cut: false })
  })

  it('names a run container after its app and run', () => {
    expect(runContainerName('blog', '1a2b3c4d-0000-4000-8000-000000000000')).toBe(
      'hangar-run-blog-1a2b3c4d',
    )
  })
})
