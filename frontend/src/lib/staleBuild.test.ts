import { describe, expect, it } from 'vitest'
import { isStaleBuildError, reloadOnce } from './staleBuild.ts'

describe('stale build', () => {
  it('knows the errors each browser gives for a missing code file', () => {
    for (const message of [
      'Failed to fetch dynamically imported module: https://hangar.local/assets/AppWidget-3f2a.js',
      'error loading dynamically imported module: https://hangar.local/assets/AppWidget-3f2a.js',
      'Importing a module script failed.',
      'Unable to preload CSS for /assets/GaugeWidget-91bc.css',
    ]) {
      expect(isStaleBuildError(new Error(message))).toBe(true)
    }
    expect(
      isStaleBuildError(new TypeError("Cannot read properties of undefined (reading 'cpu')")),
    ).toBe(false)
    expect(isStaleBuildError('nope')).toBe(false)
  })

  it('reloads a page once, then leaves it alone', () => {
    const kept = new Map<string, string>()
    const storage = {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
    }
    const visits: string[] = []
    const go = (path: string) => void visits.push(path)
    expect(reloadOnce('/', storage, go)).toBe(true)
    expect(reloadOnce('/', storage, go)).toBe(false)
    // Another page may still need its own fresh load.
    expect(reloadOnce('/apps', storage, go)).toBe(true)
    expect(visits).toEqual(['/', '/apps'])
  })
})
