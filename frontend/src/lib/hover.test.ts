import { describe, expect, it } from 'vitest'
import { preprocessCSS, resolveConfig } from 'vite'
import { hoverOnlyWhereItExists } from './hover.ts'

const run = async (css: string) => {
  const config = await resolveConfig(
    { configFile: false, css: { postcss: { plugins: [hoverOnlyWhereItExists()] } } },
    'build',
  )
  return (await preprocessCSS(css, 'test.css', config)).code.replace(/\s+/g, ' ')
}

describe('hover styles', () => {
  it('apply only where something can hover', async () => {
    expect(await run('.a:hover { color: red }')).toMatch(
      /^@media \(hover: ?hover\) ?{ ?\.a:hover ?{ ?color: red;? ?} ?}/,
    )
  })
  it('leave the rest of a shared rule for everyone', async () => {
    const css = await run('.a:hover, .a:focus-visible { color: red }')
    expect(css).toMatch(/^\.a:focus-visible ?{/)
    expect(css.match(/@media/g)).toHaveLength(1)
  })
  it('are left alone when they already ask', async () => {
    const css = await run('@media (hover: hover) { .a:hover { color: red } }')
    expect(css.match(/@media/g)).toHaveLength(1)
  })
})
