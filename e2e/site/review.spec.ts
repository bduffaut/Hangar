// Pictures of every dashboard page in the tour, at desktop and phone sizes, for a design review.
// Only runs when asked:
//   HANGAR_REVIEW_SHOTS=1 pnpm test:site review
// The pictures land in .cache/review/<project>/.
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'

const OUT = path.resolve(import.meta.dirname, '../../.cache/review')

test.skip(!process.env.HANGAR_REVIEW_SHOTS, 'Set HANGAR_REVIEW_SHOTS=1 to take the review pictures')
test.use({ reducedMotion: 'reduce' })
test.setTimeout(600_000)

// The UX review sizes (docs/ux): 1440 px wide on a computer, 390 px on a phone.
test.beforeEach(async ({ page }, info) => {
  await page.setViewportSize(
    info.project.name === 'phone' ? { width: 390, height: 844 } : { width: 1440, height: 900 },
  )
})

const DEPLOYMENT = '00000000-0000-4000-8000-000000040001'

const PAGES: [string, string][] = [
  ['site-front', '/'],
  ['site-docs-install', '/docs/install'],
  ['site-docs-getting-started', '/docs/getting-started'],
  ['home', '/tour'],
  ['apps', '/tour/apps'],
  ['apps-jellyfin', '/tour/apps/jellyfin'],
  ['apps-compose', '/tour/apps/compose'],
  ['apps-bring-in', '/tour/apps/bring-in'],
  ['start', '/tour/start'],
  ['publish', '/tour/publish'],
  ['projects-new', '/tour/projects/new'],
  ['project-overview', '/tour/projects/immich'],
  ['project-deployments', '/tour/projects/immich/deployments'],
  ['project-radio', '/tour/projects/immich/radio'],
  ['project-environment', '/tour/projects/immich/environment'],
  ['project-jobs', '/tour/projects/immich/jobs'],
  ['project-settings', '/tour/projects/immich/settings'],
  ['project-visitors', '/tour/projects/portfolio/visitors'],
  ['project-portfolio', '/tour/projects/portfolio'],
  ['deployment', `/tour/deployments/${DEPLOYMENT}`],
  ['settings-network', '/tour/settings/network'],
  ['settings-public', '/tour/settings/public'],
  ['settings-storage', '/tour/settings/storage'],
  ['settings-backups', '/tour/settings/backups'],
  ['settings-visitors', '/tour/settings/visitors'],
  ['settings-system', '/tour/settings/system'],
  ['settings-config', '/tour/settings/config'],
  ['settings-claude', '/tour/settings/claude'],
  ['computers', '/tour/m/cluster'],
  ['people', '/tour/people'],
  ['account', '/tour/account'],
  ['guide', '/tour/guide'],
  ['instruments', '/tour/m/instruments'],
  ['radar', '/tour/m/radar'],
  ['not-found', '/tour/nowhere'],
]

async function settle(page: Page) {
  await page.evaluate(() => document.fonts.ready)
  await page.waitForLoadState('networkidle').catch(() => {})
  await page.waitForTimeout(600)
}

test('review pictures', async ({ page }, info) => {
  const dir = path.join(OUT, info.project.name)
  // The tour's welcome, as a new visitor sees it, then marked seen.
  await page.goto('/tour')
  await settle(page)
  await page.screenshot({ path: path.join(dir, 'tour-welcome.jpg'), quality: 70 })
  const skip = page.getByRole('button', { name: 'Skip tour' })
  if (await skip.isVisible().catch(() => false)) await skip.click()

  for (const [name, url] of PAGES) {
    await page.goto(url)
    await expect(page.locator('body')).toBeVisible()
    await settle(page)
    await page.screenshot({ path: path.join(dir, `${name}.jpg`), quality: 70, fullPage: true })
  }
})

// The home screen when its widgets fail to load, as a tab left open across an update sees it.
test('review pictures: widgets that fail to load', async ({ page }, info) => {
  const dir = path.join(OUT, info.project.name)
  await page.route(/\/assets\/[A-Za-z]+Widget-[^/]+\.js$/, (route) => route.abort())
  await page.goto('/tour')
  const skip = page.getByRole('button', { name: 'Skip tour' })
  if (await skip.isVisible().catch(() => false)) await skip.click()
  await settle(page)
  await page.waitForTimeout(1500)
  await settle(page)
  await page.screenshot({
    path: path.join(dir, 'home-widgets-failed.jpg'),
    quality: 70,
    fullPage: true,
  })
})

// Search everywhere, the Configuration page with a mistake in it, and the bar shown while offline.
test('review pictures: search, configuration and connection', async ({ page, context }, info) => {
  const dir = path.join(OUT, info.project.name)
  await page.goto('/tour')
  const skip = page.getByRole('button', { name: 'Skip tour' })
  if (await skip.isVisible().catch(() => false)) await skip.click()
  await settle(page)

  await page.keyboard.press('ControlOrMeta+k')
  await page.keyboard.type('back')
  await settle(page)
  await page.screenshot({ path: path.join(dir, 'search.jpg'), quality: 70 })
  await page.keyboard.press('Escape')

  await page.goto('/tour/settings/config')
  await settle(page)
  const editor = page.getByRole('textbox').first()
  await editor.click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type('\n  broken: [')
  await page.waitForTimeout(1200)
  await settle(page)
  await page.screenshot({
    path: path.join(dir, 'settings-config-mistake.jpg'),
    quality: 70,
    fullPage: true,
  })

  await context.setOffline(true)
  await page.waitForTimeout(800)
  await page.screenshot({ path: path.join(dir, 'offline.jpg'), quality: 70 })
  await context.setOffline(false)
})
