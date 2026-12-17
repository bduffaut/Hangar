// Numbers for the UX review (docs/ux): how much each page asks of a reader. Only runs when asked,
// with the review pictures:
//   HANGAR_REVIEW_SHOTS=1 pnpm test:site review
// Writes .cache/review/<project>/metrics.json: per page, the words on the first screen and in
// all, text set under 16px, controls under 24px and under 40px, primary buttons, typefaces, and
// commands the page asks the reader to type.
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { expect, test } from '@playwright/test'

const OUT = path.resolve(import.meta.dirname, '../../.cache/review')

test.skip(!process.env.HANGAR_REVIEW_SHOTS, 'Set HANGAR_REVIEW_SHOTS=1 to measure the pages')
test.use({ reducedMotion: 'reduce' })
test.setTimeout(600_000)

const DEPLOYMENT = '00000000-0000-4000-8000-000000040001'

const PAGES: [string, string][] = [
  ['home', '/tour'],
  ['apps', '/tour/apps'],
  ['apps-jellyfin', '/tour/apps/jellyfin'],
  ['start', '/tour/start'],
  ['publish', '/tour/publish'],
  ['projects-new', '/tour/projects/new'],
  ['project-overview', '/tour/projects/immich'],
  ['project-logs', '/tour/projects/immich/radio'],
  ['project-settings', '/tour/projects/immich/settings'],
  ['deployment', `/tour/deployments/${DEPLOYMENT}`],
  ['settings-network', '/tour/settings/network'],
  ['settings-backups', '/tour/settings/backups'],
  ['computers', '/tour/m/cluster'],
  ['people', '/tour/people'],
  ['account', '/tour/account'],
  ['guide', '/tour/guide'],
  ['metrics', '/tour/m/instruments'],
  ['security', '/tour/m/radar'],
]

interface PageMetrics {
  words: number
  wordsFirstScreen: number
  textElements: number
  textUnder16: number
  textUnder13: number
  controls: number
  controlsUnder24: number
  controlsUnder40: number
  primaryButtons: number
  families: string[]
  commands: number
}

test('review metrics', async ({ page }, info) => {
  await page.setViewportSize(
    info.project.name === 'phone' ? { width: 390, height: 844 } : { width: 1440, height: 900 },
  )
  await page.goto('/tour')
  const skip = page.getByRole('button', { name: 'Skip tour' })
  if (await skip.isVisible().catch(() => false)) await skip.click()

  const results: Record<string, PageMetrics> = {}
  for (const [name, url] of PAGES) {
    await page.goto(url)
    await expect(page.locator('body')).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    await page.waitForLoadState('networkidle').catch(() => {})
    await page.waitForTimeout(500)
    results[name] = await page.evaluate(() => {
      const main = document.querySelector('main') ?? document.body
      const visible = (el: Element) => {
        const r = el.getBoundingClientRect()
        const s = getComputedStyle(el)
        return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'
      }
      const count = (text: string) => text.split(/\s+/).filter((w) => /\w/.test(w)).length
      const words = count((main as HTMLElement).innerText)
      // Words whose box starts on the first screen.
      let wordsFirstScreen = 0
      const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT)
      const families = new Set<string>()
      let textElements = 0
      let textUnder16 = 0
      let textUnder13 = 0
      const seen = new Set<Element>()
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const el = node.parentElement
        if (!el || !node.textContent?.trim() || !visible(el)) continue
        if (el.getBoundingClientRect().top < window.innerHeight) {
          wordsFirstScreen += count(node.textContent)
        }
        if (seen.has(el)) continue
        seen.add(el)
        const s = getComputedStyle(el)
        if (el.closest('pre, code, kbd, .hg-console, .xterm')) continue
        textElements++
        const size = parseFloat(s.fontSize)
        if (size < 15.5) textUnder16++
        if (size < 12.5) textUnder13++
        families.add(s.fontFamily.split(',')[0]!.replace(/["']/g, '').trim())
      }
      const controls = [
        ...main.querySelectorAll('a[href], button, input, select, textarea, [role="button"]'),
      ].filter(visible)
      const small = (limit: number) =>
        controls.filter((el) => {
          const r = el.getBoundingClientRect()
          return r.height < limit
        }).length
      const primaryButtons = [...main.querySelectorAll('.p-button')]
        .filter(visible)
        .filter(
          (el) =>
            !el.matches(
              '.p-button-secondary, .p-button-text, .p-button-outlined, .p-button-danger, .p-button-link',
            ),
        ).length
      const commands = [...main.querySelectorAll('code, pre')]
        .filter(visible)
        .filter((el) =>
          /^\s*(sudo|ssh|docker|curl|systemctl|ufw|hangar|pnpm|wsl|powershell|bash|sh |cd |apt)/i.test(
            el.textContent ?? '',
          ),
        ).length
      return {
        words,
        wordsFirstScreen,
        textElements,
        textUnder16,
        textUnder13,
        controls: controls.length,
        controlsUnder24: small(24),
        controlsUnder40: small(40),
        primaryButtons,
        families: [...families].sort(),
        commands,
      }
    })
  }
  const dir = path.join(OUT, info.project.name)
  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, 'metrics.json'), JSON.stringify(results, null, 2))
})
