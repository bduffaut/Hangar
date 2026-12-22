// The measures from plan.md (UX overhaul) that a test can hold, checked on the sample hangar at
// desktop size: no axe-core violations, at most one primary button in a view, the word budgets,
// no control smaller than 24 px but links inside text, and body text at 16 px.
import AxeBuilder from '@axe-core/playwright'
import { expect, type Page, test } from '@playwright/test'

test.beforeEach(({ page }, info) => {
  test.skip(info.project.name !== 'desktop' || !page, 'One size is enough')
})
test.use({ reducedMotion: 'reduce' })

const DEPLOYMENT = '00000000-0000-4000-8000-000000040001'

const PAGES: [string, string][] = [
  ['overview', '/tour'],
  ['your apps', '/tour/projects'],
  ['catalog', '/tour/apps'],
  ['jellyfin', '/tour/apps/jellyfin'],
  ['add an app', '/tour/add'],
  ['deploy from GitHub', '/tour/publish'],
  ['app overview', '/tour/projects/immich'],
  ['app logs', '/tour/projects/immich/radio'],
  ['app settings', '/tour/projects/immich/settings'],
  ['deploy', `/tour/deployments/${DEPLOYMENT}`],
  ['settings', '/tour/settings/network'],
  ['backups', '/tour/settings/backups'],
  ['computers', '/tour/m/cluster'],
  ['computers jobs', '/tour/m/cluster?tab=jobs'],
  ['add a computer', '/tour/m/cluster?tab=add'],
  ['people', '/tour/people'],
  ['account', '/tour/account'],
  ['metrics', '/tour/m/instruments'],
  ['security', '/tour/m/radar'],
  ['security live', '/tour/m/radar?tab=live'],
  ['security addresses', '/tour/m/radar?tab=addresses'],
  ['security blocked', '/tour/m/radar?tab=blocked'],
  ['security connections', '/tour/m/radar?tab=connections'],
  ['security activity', '/tour/m/radar?tab=activity'],
  ['guide', '/tour/guide'],
]

/** Under these, per plan.md. */
const WORD_BUDGETS: Record<string, number> = {
  overview: 250,
  computers: 300,
  'computers jobs': 300,
  'add a computer': 300,
  'app settings': 400,
}

async function open(page: Page, url: string) {
  await page.goto('/tour')
  await page.getByRole('button', { name: 'Skip tour' }).click()
  await page.goto(url)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  await page.waitForLoadState('networkidle').catch(() => {})
}

for (const [name, url] of PAGES) {
  test(`${name}: accessible, one primary button, readable`, async ({ page }) => {
    await open(page, url)

    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze()
    expect(
      axe.violations.map(
        (v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).join(', ')})`,
      ),
    ).toEqual([])

    const found = await page.evaluate(() => {
      const main = document.querySelector('main') ?? document.body
      const visible = (el: Element) => {
        const r = el.getBoundingClientRect()
        const s = getComputedStyle(el)
        return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'
      }
      const label = (el: Element) =>
        (el.getAttribute('aria-label') ?? (el as HTMLElement).innerText ?? '').trim().slice(0, 40)
      const primaries = [...main.querySelectorAll('.p-button')]
        .filter(visible)
        .filter(
          (el) =>
            !el.matches(
              '.p-button-secondary, .p-button-text, .p-button-outlined, .p-button-danger, .p-button-link',
            ),
        )
        .map(label)
      // WCAG 2.5.8 leaves out links inside a sentence, which take the line's height.
      const small = [
        ...main.querySelectorAll('a[href], button, input, select, textarea, [role="button"]'),
      ]
        .filter(visible)
        // A checkbox or radio inside its label is pressed through the whole label.
        .filter((el) => {
          const box = el.matches('input[type="checkbox"], input[type="radio"]')
            ? (el.closest('label') ?? el)
            : el
          return box.getBoundingClientRect().height < 24
        })
        .filter((el) => !(el.matches('a') && getComputedStyle(el).display === 'inline'))
        .filter((el) => !el.closest('.xterm, pre'))
        .map((el) => `${el.tagName.toLowerCase()} "${label(el)}"`)
      // Sentences: paragraphs and list items that are not marked as small print.
      const smallText = [...main.querySelectorAll('p, li')]
        .filter(visible)
        .filter((el) => (el as HTMLElement).innerText.trim().split(/\s+/).length >= 6)
        .filter((el) => !el.closest('.hg-muted, .hg-meta, small, figcaption, .hg-note, pre, code'))
        .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 15.5)
        .map((el) => (el as HTMLElement).innerText.trim().slice(0, 50))
      const words = (main as HTMLElement).innerText.split(/\s+/).filter((w) => /\w/.test(w)).length
      return { primaries, small, smallText, words }
    })
    expect(found.primaries.length, `primary buttons: ${found.primaries.join(', ')}`).toBeLessThan(2)
    expect(found.small, 'controls under 24 px').toEqual([])
    expect(found.smallText, 'sentences under 16 px').toEqual([])
    const budget = WORD_BUDGETS[name]
    if (budget) expect(found.words, 'words on the page').toBeLessThan(budget)
  })
}
