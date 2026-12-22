import { marked } from 'marked'

/**
 * The written guides: docs/guides/*.md (the public guides, also on GitHub) and docs/manual/*.md
 * (the operations manual, read in the dashboard's Guide). Both are rendered here, once, so the
 * site's /docs and the dashboard's /guide read the same.
 */

export interface GuideSection {
  id: string
  title: string
}

export interface Guide {
  slug: string
  title: string
  html: string
  sections: GuideSection[]
  /** Each part of the page as plain text, for search: the lede first, then one per h2. */
  parts: { id: string; title: string; text: string }[]
}

export interface GuideGroup {
  title: string
  guides: Guide[]
}

const guideFiles = import.meta.glob('../../../docs/guides/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

const manualFiles = import.meta.glob('../../../docs/manual/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

/** Pictures in the guides, written as `../images/guides/x.png` so they show on GitHub too. */
const images = import.meta.glob('../../../docs/images/guides/*.png', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>
const imageUrl = (name: string) => images[`../../../docs/images/guides/${name}`]

/** A heading's anchor, as GitHub makes it, so `apps.md#new-versions` works in both places. */
export const anchor = (text: string) =>
  text
    .replace(/<[^>]+>/g, '')
    .replace(/&[#a-z0-9]+;/gi, '')
    .toLowerCase()
    .replace(/[^a-z0-9 -]/g, '')
    .trim()
    .replace(/ /g, '-')

export const stripTags = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, '’')
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim()

const slugOf = (path: string) => path.split('/').pop()!.replace(/\.md$/, '')

/**
 * Renders one page. Links between pages are written as `x.md`, `../guides/x.md` or
 * `../manual/x.md`, so they work on GitHub; here they become `<base>/x`.
 */
export function renderGuide(slug: string, text: string, base: string): Guide {
  const title = /^#\s+(.+)$/m.exec(text)?.[1] ?? slug
  const sections: GuideSection[] = []
  const html = marked
    .parse(text, { async: false })
    .replace(
      /href="(?:\.\/|\.\.\/(?:guides|manual)\/)?([a-z0-9-]+)\.md(#[^"]*)?"/g,
      (_, page: string, hash: string | undefined) => `href="${base}/${page}${hash ?? ''}"`,
    )
    .replace(/href="(https?:\/\/[^"]+)"/g, 'href="$1" rel="noopener" target="_blank"')
    .replace(/<img src="\.\.\/images\/guides\/([a-z0-9-]+\.png)"/g, (tag, name: string) => {
      const url = imageUrl(name)
      return url ? `<img loading="lazy" decoding="async" src="${url}"` : tag
    })
    .replace(/<h([23])>([\s\S]*?)<\/h\1>/g, (_, level: string, inner: string) => {
      const id = anchor(inner)
      if (level === '2') {
        sections.push({ id, title: stripTags(inner).replace(/^\d+\.\s+/, '') })
      }
      return `<h${level} id="${id}">${inner}</h${level}>`
    })
    // Numbered steps ("## 1. Run the installer") get the waypoint mark the front page uses.
    .replace(
      /<h2 (id="[^"]*")>(\d+)\.\s+([\s\S]*?)<\/h2>/g,
      '<h2 $1 class="hg-step"><span class="hg-step-mark" aria-hidden="true">$2</span><span><span class="hg-visually-hidden">Step $2: </span>$3</span></h2>',
    )
  const chunks = html.split(/(?=<h2 )/)
  const parts = chunks.map((chunk, i) => {
    const section = i === 0 ? null : sections[i - 1]
    return {
      id: section?.id ?? '',
      title: section?.title ?? title,
      text: stripTags(chunk.replace(/<h1[\s\S]*?<\/h1>/, '')),
    }
  })
  return { slug, title, html, sections, parts }
}

/** Groups pages in menu order. A page not listed (a new one) still shows, under "More". */
export function groupGuides(
  pages: Guide[],
  order: { title: string; slugs: string[] }[],
): GuideGroup[] {
  const bySlug = new Map(pages.map((g) => [g.slug, g]))
  const listed = new Set(order.flatMap((g) => g.slugs))
  return [
    ...order.map((g) => ({
      title: g.title,
      guides: g.slugs.map((s) => bySlug.get(s)).filter((g): g is Guide => Boolean(g)),
    })),
    {
      title: 'More',
      guides: pages.filter((g) => !listed.has(g.slug)).sort((a, b) => a.slug.localeCompare(b.slug)),
    },
  ].filter((g) => g.guides.length > 0)
}

/** The public guides' menu, in reading order. */
export const GUIDE_ORDER = [
  { title: 'Get started', slugs: ['getting-started', 'install', 'how-it-works', 'github'] },
  { title: 'Reach and share', slugs: ['tailscale', 'go-public', 'visitors', 'sharing'] },
  {
    title: 'Apps',
    slugs: [
      'apps',
      'apps-media',
      'apps-photos',
      'apps-passwords',
      'apps-documents',
      'apps-home',
      'apps-notes',
      'apps-adblock',
      'apps-smart-home',
      'apps-games',
      'apps-developer',
    ],
  },
  { title: 'Keep it running', slugs: ['config', 'updating', 'troubleshooting', 'security'] },
]

/**
 * The manual's menu, in reading order. Every feature has a chapter here; the test in
 * guides.test.ts fails when a tab, a settings section or a module has none.
 */
export const MANUAL_ORDER = [
  { title: 'Start here', slugs: ['manual', 'home-screen'] },
  {
    title: 'Your apps',
    slugs: ['catalog-apps', 'publish-code', 'app-page', 'app-settings', 'jobs', 'previews'],
  },
  {
    title: 'Running the server',
    slugs: [
      'people-and-teams',
      'alerts',
      'backups-and-moves',
      'computers',
      'claude-code',
      'modules',
      'server-settings',
    ],
  },
  { title: 'Reference', slugs: ['command-line', 'account', 'under-the-hood'] },
]

export const guideSources = () =>
  Object.entries(guideFiles).map(([path, text]) => ({ slug: slugOf(path), text }))
export const manualSources = () =>
  Object.entries(manualFiles).map(([path, text]) => ({ slug: slugOf(path), text }))

/** The public guides, linked under `base` (the site's /docs). */
export function publicGuides(base: string): GuideGroup[] {
  return groupGuides(
    guideSources().map((s) => renderGuide(s.slug, s.text, base)),
    GUIDE_ORDER,
  )
}

/**
 * The dashboard's Guide: the manual first, then the public guides under their own headings, all
 * linked under `base` (/guide, or /tour/guide on the site).
 */
export function dashboardGuide(base: string): GuideGroup[] {
  const manual = groupGuides(
    manualSources().map((s) => renderGuide(s.slug, s.text, base)),
    MANUAL_ORDER,
  ).map((g) => (g.title === 'More' ? { ...g, title: 'More of the manual' } : g))
  const guides = publicGuides(base).map((g) =>
    g.title === 'More' ? { ...g, title: 'More guides' } : g,
  )
  return [...manual, ...guides]
}

export interface SearchHit {
  slug: string
  page: string
  section: GuideSection | null
  snippet: string
}

/**
 * Finds the parts of the pages that hold every word of the query. Hits in a section's title
 * come first, then hits in the page's title, then the rest, in menu order.
 */
export function searchGuides(groups: GuideGroup[], query: string, limit = 20): SearchHit[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  const scored: { hit: SearchHit; score: number; order: number }[] = []
  let order = 0
  for (const guide of groups.flatMap((g) => g.guides)) {
    for (const part of guide.parts) {
      order++
      const haystack = `${part.title} ${part.text}`.toLowerCase()
      if (!words.every((w) => haystack.includes(w))) continue
      const inTitle = words.filter((w) => part.title.toLowerCase().includes(w)).length
      const inPage = words.filter((w) => guide.title.toLowerCase().includes(w)).length
      scored.push({
        hit: {
          slug: guide.slug,
          page: guide.title,
          section: part.id ? { id: part.id, title: part.title } : null,
          snippet: snippetOf(part.text, words),
        },
        score: inTitle * 2 + inPage,
        order,
      })
    }
  }
  return scored
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, limit)
    .map((s) => s.hit)
}

/** About 160 characters around the first word found. */
function snippetOf(text: string, words: string[]): string {
  const lower = text.toLowerCase()
  const at = Math.min(...words.map((w) => lower.indexOf(w)).filter((i) => i >= 0))
  if (!Number.isFinite(at)) return text.slice(0, 160)
  const start = Math.max(0, at - 60)
  const end = Math.min(text.length, start + 160)
  return `${start > 0 ? '…' : ''}${text.slice(start, end).trim()}${end < text.length ? '…' : ''}`
}
