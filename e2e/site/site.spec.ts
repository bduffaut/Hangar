// The public site: the front page leads to the guides and the tour, the tour shows the real
// dashboard with sample data, and anything that would change something leads to the install guide.
import { expect, test } from '@playwright/test'

test('the front page leads to the install guide and the tour', async ({ page }) => {
  await page.goto('/')
  await expect(
    page.getByRole('heading', { name: 'Deploy from GitHub to a computer you own' }),
  ).toBeVisible()
  await expect(
    page
      .getByText(
        'curl -fsSL https://github.com/bduffaut/Hangar/releases/latest/download/install.sh | sudo bash',
      )
      .first(),
  ).toBeVisible()

  await page.getByRole('button', { name: 'Install Hangar' }).first().click()
  await expect(page).toHaveURL(/\/docs\/install$/)
  await expect(page.getByRole('heading', { name: 'Install Hangar', level: 1 })).toBeVisible()
  // Links between guides stay on the site.
  // Followed from the keyboard: on a phone the link wraps over two lines, so a click aimed at
  // the middle of its box lands between them.
  await page.getByRole('link', { name: 'Why Tailscale?' }).press('Enter')
  await expect(page).toHaveURL(/\/docs\/tailscale$/)
})

test('the app guides show their pictures and link to each other', async ({ page }) => {
  await page.goto('/docs/apps')
  const catalog = page.getByRole('img', { name: /The Apps page/ })
  await catalog.scrollIntoViewIfNeeded()
  await expect
    .poll(() => catalog.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
    .toBeGreaterThan(0)
  await page.getByRole('link', { name: 'Photos' }).first().press('Enter')
  await expect(page).toHaveURL(/\/docs\/apps-photos$/)
  // A link to a section of another guide lands on that section.
  await page.getByRole('link', { name: 'New versions' }).press('Enter')
  await expect(page).toHaveURL(/\/docs\/apps#new-versions$/)
  await expect(page.getByRole('heading', { name: 'New versions' })).toBeInViewport()
})

test('the tour shows the dashboard and sends actions to the install guide', async ({ page }) => {
  await page.goto('/tour')
  // Phones show the short version of the banner.
  await expect(page.locator('.hg-demo-strip')).toContainText(
    /Sample hangar|This is a sample hangar/,
  )
  await expect(page.getByRole('dialog', { name: 'Server at a glance' })).toBeVisible()
  await page.getByRole('button', { name: 'Skip tour' }).click()
  await expect(page.getByText('recipes-api').first()).toBeVisible()
  // Your apps: a table with headers, the app whose last deploy failed first.
  const apps = page.locator('[data-widget="hangar.projects"] table')
  await expect(apps.getByRole('columnheader', { name: 'Status' })).toBeVisible()
  await expect(apps.locator('tbody tr').first()).toContainText('recipes-api')
  await page.screenshot({ path: 'test-results/tour-home.png', fullPage: true })

  // An app made of several parts: Logs list them and plays any one's output.
  await page.goto('/tour/projects/immich')
  await expect(page.getByText('Version v3.5.0 is out. This app runs v3.4.2.')).toBeVisible()
  await page.getByRole('region', { name: 'Update available' }).screenshot({
    path: 'test-results/tour-update.png',
  })
  await page.getByRole('tab', { name: /Logs/ }).click()
  const parts = page.getByRole('group', { name: 'Parts of this app' })
  await parts.getByRole('button', { name: /^database/ }).click()
  await expect(page.getByText(/checkpoint/).first()).toBeVisible()
  await page.screenshot({ path: 'test-results/tour-logs-parts.png' })

  // An app that is not a web page (D51): its address to connect to, ready to copy.
  await page.goto('/tour/projects/minecraft')
  await expect(page.getByText('hangar.tail1234.ts.net:25565').first()).toBeVisible()
  await expect(page.getByRole('link', { name: /sslip\.io/ })).toHaveCount(0)
  await page.goto('/tour')
  await expect(page.locator('[data-project="minecraft"]')).toContainText(
    'hangar.tail1234.ts.net:25565',
  )
  // The admin's list of every port an app holds on the computer.
  await page.goto('/tour/settings/network')
  const ports = page.locator('table.hg-ports')
  await expect(ports).toContainText('25565')
  await expect(ports).toContainText('minecraft')

  await page.goto('/tour/projects/blog')
  await page.getByRole('button', { name: 'Deploy', exact: true }).click()
  const prompt = page.getByRole('dialog', { name: 'Ready to run your own?' })
  await expect(prompt).toBeVisible()
  await expect(
    prompt.getByText('To deploy, install Hangar on a computer of your own.'),
  ).toBeVisible()
  await prompt.getByRole('button', { name: 'Read the install guide' }).click()
  await expect(page).toHaveURL(/\/docs\/install$/)
})

test('the tour shows visitor numbers for a public site (D59)', async ({ page }) => {
  await page.goto('/tour/projects/portfolio/visitors')
  await expect(page.getByRole('status').filter({ hasText: 'on it now' })).toBeVisible()
  await expect(page.getByText('Top pages')).toBeVisible()
  await expect(page.getByText('news.ycombinator.com')).toBeVisible()
  await page.getByRole('button', { name: 'Last 7 days' }).click()
  await expect(page.getByText('Visitors', { exact: true }).first()).toBeVisible()
  await page.screenshot({ path: 'test-results/tour-visitors.png', fullPage: true })
  // A private app has no Visitors tab.
  await page.goto('/tour/projects/jellyfin')
  await expect(page.getByRole('tab', { name: /Logs/ })).toBeVisible()
  await expect(page.getByRole('tab', { name: /Visitors/ })).toHaveCount(0)
  // The admin's switch, with every public site.
  await page.goto('/tour/settings/visitors')
  const sites = page.locator('table.hg-visitors-sites')
  await expect(sites).toContainText('portfolio')
  await expect(page.getByText(/Counting, with/)).toBeVisible()
  await page.screenshot({ path: 'test-results/tour-visitors-settings.png', fullPage: true })
})

test('the guided tour walks through the sample hangar and can be resumed', async ({ page }) => {
  await page.goto('/tour')
  const card = page.locator('.hg-tour-card')
  await expect(page.getByRole('dialog', { name: 'Server at a glance' })).toBeVisible()
  await expect(card).toContainText('Step 1 of 7')
  await card.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByRole('dialog', { name: 'Deploys in progress' })).toBeVisible()
  await card.getByRole('button', { name: 'Back' }).click()
  await expect(page.getByRole('dialog', { name: 'Server at a glance' })).toBeVisible()
  // Keyboard: arrows move between steps.
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  // A step on another page flies there first.
  await expect(page).toHaveURL(/\/tour\/projects\/portfolio\/visitors$/)
  await expect(page.getByRole('dialog', { name: 'One app up close' })).toBeVisible()
  await card.getByRole('button', { name: 'Next' }).click()
  await expect(page).toHaveURL(/\/tour\/apps$/)

  // Escape closes it; the strip offers to pick it up where it was left.
  await card.focus()
  await page.keyboard.press('Escape')
  await expect(card).toHaveCount(0)
  await page.getByRole('button', { name: /Resume the tour \(5 of 7\)/ }).click()
  await expect(page.getByRole('dialog', { name: 'Ready-made apps' })).toBeVisible()
  await card.getByRole('button', { name: 'Next' }).click()
  await expect(page).toHaveURL(/\/tour\/settings\/public$/)
  await card.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByRole('dialog', { name: 'Deploy a repository' })).toBeVisible()
  await card.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByRole('dialog', { name: 'Ready to run your own?' })).toBeVisible()
})

test('the front page and guides have their own titles and no sideways scroll', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveTitle(/deploy from GitHub to a computer you own/)
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', /og\.png$/)
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  expect(await wide()).toBeLessThanOrEqual(0)
  await page.goto('/docs/tailscale')
  await expect(page).toHaveTitle('Reach your dashboard from anywhere – Hangar')
  expect(await wide()).toBeLessThanOrEqual(0)
  await page.goto('/tour')
  expect(await wide()).toBeLessThanOrEqual(0)
})

test('widgets that cannot load keep their spots on the home screen', async ({ page }) => {
  // A tab left open across an update asks for code files that are gone.
  await page.route(/\/assets\/[A-Za-z]+Widget-[^/]+\.js$/, (route) => route.abort())
  await page.goto('/tour')
  const skip = page.getByRole('button', { name: 'Skip tour' })
  // The page reloads itself once here, which can take the button away before the click lands.
  if (await skip.isVisible().catch(() => false)) await skip.click({ timeout: 2000 }).catch(() => {})

  // Each one says so inside its own frame, under its own title, and offers a fresh page.
  const failed = page.locator('.hg-widget').filter({ has: page.locator('[data-widget-error]') })
  await expect(failed.first()).toBeVisible()
  await expect(failed.filter({ hasText: 'Deploys in progress' })).toContainText(
    'Hangar was updated.',
  )
  await expect(failed.first().getByRole('button', { name: 'Reload page' })).toBeVisible()
  await expect(page.locator('.dg-error')).toHaveCount(0)

  // Nothing on the board overlaps.
  await page.waitForTimeout(500)
  const boxes = await page
    .locator('.dg-item')
    .evaluateAll((items) => items.map((item) => item.getBoundingClientRect().toJSON()))
  expect(boxes.length).toBeGreaterThan(1)
  for (const [i, a] of boxes.entries()) {
    for (const b of boxes.slice(i + 1)) {
      const across = Math.min(a.right, b.right) - Math.max(a.left, b.left)
      const down = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
      expect(across <= 1 || down <= 1, 'two widgets overlap').toBe(true)
    }
  }
})

test('the Guide in the dashboard is the manual, with a search across it', async ({ page }) => {
  await page.goto('/tour/guide')
  await expect(page.getByRole('heading', { name: 'The Hangar manual', level: 1 })).toBeVisible()
  // A link between chapters stays in the Guide.
  await page
    .locator('.hg-docs-body')
    .getByRole('link', { name: 'Schedule', exact: true })
    .press('Enter')
  await expect(page).toHaveURL(/\/tour\/guide\/jobs$/)
  await expect(page.getByRole('heading', { name: 'Schedule', level: 1 })).toBeVisible()

  const search = page.getByRole('searchbox', { name: 'Search the guide' })
  await search.fill('restic password')
  await expect(page.getByRole('status').filter({ hasText: 'found' })).toBeVisible()
  await page.locator('.hg-guide-hit').first().press('Enter')
  await expect(page).toHaveURL(/\/tour\/guide\/[a-z-]+#[a-z-]+$/)
  await expect(search).toHaveValue('')
  await page.screenshot({ path: 'test-results/tour-guide.png', fullPage: true })
})

test('the configuration editor asks before an edit is lost, and lets the keyboard out', async ({
  page,
}) => {
  await page.goto('/tour/settings/config')
  const skip = page.getByRole('button', { name: 'Skip tour' })
  if (await skip.isVisible().catch(() => false)) await skip.click({ timeout: 2000 }).catch(() => {})
  const editor = page.locator('#config-text')
  await editor.click()
  await editor.press('End')
  await page.keyboard.type('# mine')

  await page.locator('a[href$="/settings/system"]').first().click()
  const asked = page.getByRole('alertdialog')
  await expect(asked).toContainText('Leave without saving?')
  await asked.getByRole('button', { name: 'Cancel' }).click()
  await expect(asked).toHaveCount(0)
  await expect(page).toHaveURL(/settings\/config$/)
  await expect(editor).toHaveValue(/# mine/)

  await editor.focus()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Tab')
  await expect(editor).not.toBeFocused()
})
