import { marked } from 'marked'

/**
 * The help panel's short help for each page: docs/manual/help/<topic>.md, next to the manual so
 * the two are written and checked together (D94). Each ends with one "Read more in the Guide" link
 * to a manual chapter, which the panel shows as its own link.
 */

export interface HelpTopic {
  id: string
  title: string
  html: string
  /** The manual chapter the snippet points to, and the heading in it. */
  more: { slug: string; hash: string } | null
}

const files = import.meta.glob('../../../docs/manual/help/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

const MORE = /^\[[^\]]+\]\(\.\.\/([a-z0-9-]+)\.md(#[a-z0-9-]+)?\)\s*$/m

export function renderHelp(id: string, text: string, base: string): HelpTopic {
  const title = /^#\s+(.+)$/m.exec(text)?.[1] ?? id
  const link = MORE.exec(text)
  const body = text.replace(/^#\s+.+$/m, '').replace(MORE, '')
  const html = marked
    .parse(body, { async: false })
    .replace(
      /href="\.\.\/([a-z0-9-]+)\.md(#[^"]*)?"/g,
      (_, page: string, hash: string | undefined) => `href="${base}/${page}${hash ?? ''}"`,
    )
    .replace(/href="(https?:\/\/[^"]+)"/g, 'href="$1" rel="noopener" target="_blank"')
  return {
    id,
    title,
    html,
    more: link ? { slug: link[1]!, hash: link[2] ?? '' } : null,
  }
}

export const helpSources = () =>
  Object.entries(files)
    .map(([path, text]) => ({ id: path.split('/').pop()!.replace(/\.md$/, ''), text }))
    .filter((f) => f.id !== 'README')

/** Every page's help, by topic id, with links under `base` (/guide, or /tour/guide). */
export function helpTopics(base: string): Map<string, HelpTopic> {
  return new Map(helpSources().map((f) => [f.id, renderHelp(f.id, f.text, base)]))
}
