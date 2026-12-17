import { tutorials } from '@hangar/shared'
import { describe, expect, it } from 'vitest'
import { dashboardGuide } from './guides.ts'
import { helpSources, helpTopics } from './help.ts'

// The help panel's snippets (docs/manual/help) and tutorials stay short, and every link in them
// works: each page's `help` topic has a snippet, each snippet's "Read more" goes to a real
// heading of the manual, and each tutorial step goes to a real page.

const views = import.meta.glob('../views/*.vue', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>
const routerSource = import.meta.glob('../router.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

const topics = helpTopics('/guide')
const pages = new Map(
  dashboardGuide('/guide')
    .flatMap((g) => g.guides)
    .map((g) => [g.slug, g]),
)
const ids = (slug: string) =>
  new Set([...(pages.get(slug)?.html.matchAll(/<h[23] id="([^"]+)"/g) ?? [])].map((m) => m[1]))

describe('the help panel', () => {
  it('has a snippet for every topic a page asks for', () => {
    const asked = Object.entries(views).flatMap(([path, text]) =>
      [...text.matchAll(/<PageHeader[^>]*?\shelp="([a-z0-9-]+)"/g)].map((m) => [path, m[1]!]),
    )
    expect(asked.length).toBeGreaterThan(10)
    for (const [path, topic] of asked) expect(topics.has(topic!), `${path}: ${topic}`).toBe(true)
  })

  it('keeps every snippet short, with one working link into the Guide', () => {
    for (const { id, text } of helpSources()) {
      const words = text
        .replace(/\[[^\]]*\]\([^)]*\)/g, '')
        .split(/\s+/)
        .filter(Boolean).length
      expect(words, `${id} has ${words} words`).toBeLessThanOrEqual(120)
      const topic = topics.get(id)!
      expect(topic.more, `${id} has no "Read more" link`).not.toBeNull()
      const { slug, hash } = topic.more!
      expect(pages.has(slug), `${id} links to ${slug}`).toBe(true)
      if (hash) expect(ids(slug).has(hash.slice(1)), `${id} links to ${slug}${hash}`).toBe(true)
    }
  })

  it('sends each tutorial step to a page that exists', () => {
    const names = new Set(
      [...Object.values(routerSource)[0]!.matchAll(/name: '([a-z-]+)'/g)].map((m) => m[1]),
    )
    for (const t of tutorials) {
      expect(t.steps.length).toBeGreaterThan(1)
      for (const step of t.steps) {
        if (step.to) expect(names.has(step.to.name), `${t.id}: ${step.to.name}`).toBe(true)
      }
    }
  })
})
