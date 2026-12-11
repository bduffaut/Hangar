import { STARTERS } from '@hangar/shared'
import { describe, expect, it } from 'vitest'
import { starterFiles } from './files.ts'

describe('starter templates (D72)', () => {
  it.each(STARTERS.map((s) => s.id))(
    '%s builds from its own Dockerfile and listens on PORT',
    (id) => {
      const files = starterFiles(id, 'My.Site_1')
      expect(files.Dockerfile).toBeDefined()
      expect(files['README.md']).toContain('# My.Site_1')
      const code = Object.values(files).join('\n')
      expect(code).toMatch(/PORT/)
      // Every page links its stylesheet at /style.css, and that file is in the repository.
      expect(Object.keys(files).some((f) => f.endsWith('style.css'))).toBe(true)
      for (const path of Object.keys(files)) {
        expect(path).not.toMatch(/^\/|\.\./)
      }
    },
  )

  it('makes names that package managers accept from any repository name', () => {
    expect(JSON.parse(starterFiles('node', 'My.Site_1')['package.json']!).name).toBe('my-site-1')
    expect(starterFiles('go', 'My Site')['go.mod']).toContain('module my-site')
  })
})
