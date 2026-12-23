// What opens and closes moves both ways and never jumps (D108): each of these is watched frame by
// frame, so a panel that is only added to the page, or only taken off it, fails.
import { expect, test, type Page } from '@playwright/test'

/** Clicks a control and returns one measure of a thing in every frame that follows. */
function watch(page: Page, control: string, target: string, measure: 'x' | 'height' | 'opacity') {
  return page.evaluate(
    async ({ control, target, measure }) => {
      const seen: (number | null)[] = []
      document.querySelector<HTMLElement>(control)!.click()
      const end = performance.now() + 700
      while (performance.now() < end) {
        await new Promise(requestAnimationFrame)
        const el = document.querySelector(target)
        if (!el) seen.push(null)
        else if (measure === 'opacity') seen.push(Number(getComputedStyle(el).opacity))
        else seen.push(Math.round(el.getBoundingClientRect()[measure]))
      }
      return seen
    },
    { control, target, measure },
  )
}
const steps = (seen: (number | null)[]) => new Set(seen.filter((v) => v !== null)).size

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('hangar.tour-done', '1'))
})

test('Help slides over the page from the right and back out', async ({ page }) => {
  await page.goto('/tour/m/cluster')
  await expect(page.getByRole('heading', { name: 'gaming-pc' })).toBeVisible()
  const width = page.viewportSize()!.width
  const main = page.locator('#main')
  const before = await main.boundingBox()

  const opening = await watch(page, '.hg-page-info', '#hg-help', 'x')
  expect(steps(opening)).toBeGreaterThan(4)
  // The page keeps its size: the panel is over it, not beside it.
  expect((await main.boundingBox())!.width).toBe(before!.width)
  const rest = (await page.locator('#hg-help').boundingBox())!
  expect(Math.round(rest.x + rest.width)).toBe(width)

  const closing = await watch(page, '.hg-help-close', '#hg-help', 'x')
  expect(steps(closing)).toBeGreaterThan(4)
  expect(closing.at(-1)).toBeNull()
})

test('a question and "Health and terminal" open and close smoothly', async ({ page }) => {
  for (const [url, item] of [
    ['/', '.hg-faq-item'],
    ['/tour/m/cluster', '.hg-computer-more'],
  ] as const) {
    await page.goto(url)
    await expect(page.locator(item).first()).toBeVisible()
    const opening = await watch(page, `${item} summary`, item, 'height')
    expect(steps(opening), `${item} opening`).toBeGreaterThan(4)
    const closing = await watch(page, `${item} summary`, item, 'height')
    expect(steps(closing), `${item} closing`).toBeGreaterThan(4)
    await expect(page.locator(item).first()).not.toHaveAttribute('open')
  }
})

test('two quick clicks on a question leave it closed, and with reduced motion it opens at once', async ({
  page,
}) => {
  await page.goto('/')
  const item = page.locator('.hg-faq-item').first()
  const closed = (await item.boundingBox())!.height
  await item.locator('summary').dblclick()
  await expect(item).not.toHaveAttribute('open')
  await expect.poll(async () => (await item.boundingBox())!.height).toBe(closed)

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await item.locator('summary').click()
  await expect(item.locator('p')).toBeVisible()
})

test('Search fades in the first time too', async ({ page }) => {
  await page.goto('/tour/m/cluster')
  await expect(page.getByRole('heading', { name: 'gaming-pc' })).toBeVisible()
  const opening = await watch(page, '.hg-rail-search', '.hg-palette-mask', 'opacity')
  expect(steps(opening)).toBeGreaterThan(3)
  // The Guide is read once it is open, and found.
  await page.getByRole('combobox').fill('help beside')
  await expect(page.getByRole('option', { name: /Help beside each page/ })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.hg-palette-mask')).toHaveCount(0)
})
