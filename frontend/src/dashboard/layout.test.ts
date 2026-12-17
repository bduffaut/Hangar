import { describe, expect, it } from 'vitest'
import { installDashboardPlugins } from './plugins.ts'
import { defaultLayout, restoreLayout } from './layout.ts'

installDashboardPlugins()

const ids = (list: { id: string }[]) => list.map((w) => w.id)
const old = [
  'hangar.departures',
  'hangar.launcher',
  'hangar.visitors',
  'hangar.activity',
  'hangar.outcomes',
  'hangar.projects',
].map((id, i) => ({ id, type: id, x: 0, y: i * 10, w: 12, h: 10 }))

describe('home screen layout', () => {
  it('starts with deploys in progress, your apps and visitors', () => {
    expect(ids(defaultLayout())).toEqual([
      'hangar.departures',
      'hangar.projects',
      'hangar.visitors',
    ])
  })
  it('moves a board nobody rearranged to the new default', () => {
    expect(ids(restoreLayout(old))).toEqual(ids(defaultLayout()))
  })
  it('keeps a board someone changed', () => {
    const mine = old.filter((w) => w.id !== 'hangar.outcomes')
    expect(ids(restoreLayout(mine))).toEqual(ids(mine))
  })
})
