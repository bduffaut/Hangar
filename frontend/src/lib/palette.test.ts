import { describe, expect, it } from 'vitest'
import { type Command, moveHighlight, rankCommands } from './palette.ts'

const list: Command[] = [
  { id: 'home', label: 'Overview', group: 'Pages' },
  { id: 'settings-backups', label: 'Backups', group: 'Settings', keywords: 'restore snapshot' },
  { id: 'app-photos', label: 'photos', group: 'Apps', keywords: 'immich' },
  { id: 'guide-backups', label: 'Backups and moves', group: 'Guide' },
  { id: 'computers', label: 'Computers', group: 'Pages', keywords: 'pc terminal cluster' },
]

const ids = (query: string) => rankCommands(list, query).map((c) => c.id)

describe('rankCommands', () => {
  it('lists everything for an empty query', () => {
    expect(ids('')).toHaveLength(list.length)
  })

  it('finds by the start of a word, best match first', () => {
    expect(ids('back')).toEqual(['settings-backups', 'guide-backups'])
  })

  it('finds by keywords', () => {
    expect(ids('terminal')).toEqual(['computers'])
    expect(ids('immich')).toEqual(['app-photos'])
  })

  it('needs every word', () => {
    expect(ids('backups moves')).toEqual(['guide-backups'])
    expect(ids('backups zebra')).toEqual([])
  })

  it('ignores case and accents', () => {
    expect(ids('OVÉR')).toEqual(['home'])
  })

  it('finds by group', () => {
    expect(ids('guide')).toEqual(['guide-backups'])
  })
})

describe('moveHighlight', () => {
  it('wraps around both ways', () => {
    expect(moveHighlight(0, -1, 3)).toBe(2)
    expect(moveHighlight(2, 1, 3)).toBe(0)
    expect(moveHighlight(0, 1, 0)).toBe(0)
  })
})
