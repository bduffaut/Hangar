// The eight tasks from plan.md (UX overhaul), walked on the sample hangar from the overview with
// clicks only, the way a person would. Each counts its clicks to the step that does the work, so
// a page that makes a task longer shows up here. In the tour that last step asks to install
// Hangar, so each walk stops where the real server would act.
import { expect, type Locator, type Page, test } from '@playwright/test'

test.beforeEach(({ page }, info) => {
  test.skip(info.project.name !== 'desktop' || !page, 'One size is enough')
})

async function start(page: Page) {
  await page.goto('/tour')
  const skip = page.getByRole('button', { name: 'Skip tour' })
  await skip.click()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  let clicks = 0
  return {
    click: async (target: Locator) => {
      await target.click()
      clicks++
    },
    get clicks() {
      return clicks
    },
  }
}

const main = (page: Page) => page.getByRole('main')

test('deploy a GitHub repository in three clicks', async ({ page }) => {
  const walk = await start(page)
  await walk.click(page.getByRole('link', { name: 'Add an app' }).first())
  await walk.click(page.getByRole('link', { name: /Deploy from GitHub/ }))
  await expect(main(page).getByRole('button', { name: 'Deploy' }).first()).toBeVisible()
  await walk.click(main(page).getByRole('button', { name: 'Deploy' }).first())
  expect(walk.clicks).toBeLessThanOrEqual(3)
})

test('install Jellyfin in four clicks', async ({ page }) => {
  const walk = await start(page)
  await walk.click(page.getByRole('link', { name: 'Add an app' }).first())
  await walk.click(page.getByRole('link', { name: /Install a ready-made app/ }))
  await walk.click(
    main(page)
      .getByRole('link', { name: /Jellyfin/ })
      .first(),
  )
  const install = main(page).getByRole('button', { name: 'Install Jellyfin' })
  await expect(install).toBeVisible()
  await walk.click(install)
  expect(walk.clicks).toBeLessThanOrEqual(4)
})

test('find why a deploy failed in one click from the overview', async ({ page }) => {
  const walk = await start(page)
  await walk.click(main(page).getByRole('link', { name: /recipes-api #\d+/ }))
  await expect(main(page).getByRole('heading', { name: 'What went wrong' })).toBeVisible()
  expect(walk.clicks).toBeLessThanOrEqual(1)
})

test('give an app a domain in four clicks', async ({ page }) => {
  const walk = await start(page)
  await walk.click(main(page).locator('[data-project="blog"] a').first())
  await walk.click(main(page).getByRole('tab', { name: 'Settings' }))
  await walk.click(main(page).getByRole('link', { name: 'Addresses', exact: true }))
  const add = main(page).getByRole('button', { name: 'Add an address' })
  await expect(add).toBeVisible()
  await walk.click(add)
  expect(walk.clicks).toBeLessThanOrEqual(4)
})

test('add a computer and queue a job, with no terminal on the server', async ({ page }) => {
  const walk = await start(page)
  await walk.click(page.getByRole('link', { name: 'Computers' }))
  await walk.click(main(page).getByRole('tab', { name: /Add a computer/ }))
  // The steps for the computer itself, nothing for the server.
  await expect(main(page).getByText('sudo hangar-cluster')).toHaveCount(0)
  await walk.click(main(page).getByRole('tab', { name: /Jobs/ }))
  await walk.click(main(page).getByRole('button', { name: 'Queue a job' }).first())
  await expect(main(page).getByRole('heading', { name: 'Queue a job' })).toBeVisible()
  expect(walk.clicks).toBeLessThanOrEqual(4)
})

test('turn on nightly backups in three clicks', async ({ page }) => {
  const walk = await start(page)
  await walk.click(page.getByRole('link', { name: 'Backups' }))
  const nightly = main(page).getByLabel('Back up every night')
  await expect(nightly).toBeVisible()
  await walk.click(nightly)
  await walk.click(main(page).getByRole('button', { name: /^Save/ }).first())
  expect(walk.clicks).toBeLessThanOrEqual(3)
})

test('invite someone in two clicks', async ({ page }) => {
  const walk = await start(page)
  await walk.click(page.getByRole('link', { name: 'People' }))
  const invite = main(page).getByRole('button', { name: 'Create invite link' })
  await expect(invite).toBeVisible()
  await walk.click(invite)
  expect(walk.clicks).toBeLessThanOrEqual(2)
})

test('fix a Security finding from the page, with the change shown first', async ({ page }) => {
  const walk = await start(page)
  await walk.click(page.getByRole('link', { name: 'Security' }))
  await walk.click(main(page).getByRole('button', { name: 'Update now' }))
  const dialog = page.getByRole('alertdialog').or(page.getByRole('dialog'))
  await expect(dialog).toContainText('Deploys the newest version')
  expect(walk.clicks).toBeLessThanOrEqual(2)
  // And no finding tells anyone to block a port in the firewall.
  await page.keyboard.press('Escape')
  await expect(main(page).getByText(/ufw deny/)).toHaveCount(0)
})

test('block an attacker from the Security page', async ({ page }) => {
  const walk = await start(page)
  await walk.click(page.getByRole('link', { name: 'Security' }))
  await walk.click(main(page).getByRole('button', { name: /203\.0\.113\.77/ }))
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('United States')
  await walk.click(dialog.getByRole('button', { name: 'Block', exact: true }))
  expect(walk.clicks).toBeLessThanOrEqual(3)
  await expect(dialog).toHaveCount(0)
  await page.getByRole('tab', { name: 'Blocked' }).click()
  await expect(main(page).getByText('203.0.113.77')).toBeVisible()
})
