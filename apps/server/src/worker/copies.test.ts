import { describe, expect, it } from 'vitest'
import { appCopyName, copyNumberOf } from '../platform/names.ts'
import type { WorkloadSummary } from '../core/runtime/types.ts'
import { readingsByApp } from './copies.ts'
import { runningCopies } from './reconciler.ts'

const workload = (over: Partial<WorkloadSummary>): WorkloadSummary => ({
  id: over.name ?? 'x',
  name: 'x',
  kind: 'app',
  projectId: 'p1',
  deploymentId: 'd3',
  service: null,
  module: null,
  running: true,
  ...over,
})

describe('copy names (D84)', () => {
  it('names the first copy as before and numbers the others', () => {
    expect(appCopyName('blog', 3, 1)).toBe('hangar-app-blog-3')
    expect(appCopyName('blog', 3, 2)).toBe('hangar-app-blog-3-r2')
  })

  it('reads a copy number back, and never mistakes another app for a copy', () => {
    expect(copyNumberOf('hangar-app-blog-3', 'blog', 3)).toBe(1)
    expect(copyNumberOf('hangar-app-blog-3-r4', 'blog', 3)).toBe(4)
    expect(copyNumberOf('hangar-app-blog-3-r2-5', 'blog', 3)).toBeNull()
    expect(copyNumberOf('hangar-app-blog-30', 'blog', 3)).toBeNull()
    expect(copyNumberOf('hangar-app-blog-3-rx', 'blog', 3)).toBeNull()
  })
})

describe('runningCopies', () => {
  it('lists the running other copies of the deployment, in order', () => {
    const list = [
      workload({ name: 'hangar-app-blog-3-r3' }),
      workload({ name: 'hangar-app-blog-3' }),
      workload({ name: 'hangar-app-blog-3-r2' }),
      workload({ name: 'hangar-app-blog-3-r4', running: false }),
      workload({ name: 'hangar-app-blog-2-r2', deploymentId: 'd2' }),
      workload({ name: 'hangar-app-blog-3-r5', projectId: 'p2' }),
    ]
    expect(runningCopies(list, 'p1', 'blog', 3, 'd3')).toEqual([
      'hangar-app-blog-3-r2',
      'hangar-app-blog-3-r3',
    ])
  })
})

describe('readingsByApp', () => {
  const reading = (cpuPercent: number, memoryUsedBytes: number) => ({ cpuPercent, memoryUsedBytes })

  it('adds the copies of an app together', () => {
    const list = [workload({}), workload({}), workload({ projectId: 'p2', deploymentId: 'e1' })]
    const byApp = readingsByApp(list, [reading(10, 100), reading(5, 50), reading(1, 1)])
    expect(byApp.get('p1')).toEqual(reading(15, 150))
    expect(byApp.get('p2')).toEqual(reading(1, 1))
  })

  it('counts only the current deployment during a rolling deploy', () => {
    const list = [workload({ deploymentId: 'd2' }), workload({}), workload({})]
    const stats = [reading(50, 500), reading(10, 100), reading(10, 100)]
    expect(readingsByApp(list, stats, new Map([['p1', 'd3']])).get('p1')).toEqual(reading(20, 200))
    // The current one has no reading yet: every container still counts.
    expect(
      readingsByApp(list, [reading(50, 500), null, null], new Map([['p1', 'd3']])).get('p1'),
    ).toEqual(reading(50, 500))
  })
})
