import { describe, expect, it } from 'vitest'

// Every size and color in a component comes from the tokens (theme/tokens.ts, D94). A raw font
// size or color in a component's styles drifts from the scale and from the dark and light
// palettes, so this fails on one. Relative sizes in em are allowed: they follow the tokens.

const components = import.meta.glob('../**/*.vue', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

const styles = (source: string) =>
  [...source.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]!).join('\n')

describe('components use the tokens', () => {
  it('has components to check', () => {
    expect(Object.keys(components).length).toBeGreaterThan(50)
  })

  it('sets no raw font sizes', () => {
    const found: string[] = []
    for (const [file, source] of Object.entries(components)) {
      for (const m of styles(source).matchAll(/font-size:\s*([\d.]+(?:px|rem))/g)) {
        found.push(`${file}: ${m[1]}`)
      }
    }
    expect(found).toEqual([])
  })

  it('sets no raw colors', () => {
    const found: string[] = []
    for (const [file, source] of Object.entries(components)) {
      for (const m of styles(source).matchAll(/#[0-9a-fA-F]{3,8}\b|\brgba?\(\s*\d/g)) {
        found.push(`${file}: ${m[0]}`)
      }
    }
    expect(found).toEqual([])
  })
})
