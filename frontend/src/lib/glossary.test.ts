import { glossary } from '@hangar/shared'
import { describe, expect, it } from 'vitest'
import copySource from '../../../packages/shared/src/copy.ts?raw'

// One word for each thing (D94). The old theme words and the synonyms of the glossary's terms must
// not come back in anything people read: the copy, the dashboard's components, and the manual.
// Code names (project, deployment, routes, api calls) are left alone; only text is checked.

const components = import.meta.glob('../**/*.vue', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>
const manual = import.meta.glob(['../../../docs/manual/**/*.md', '../../../docs/guides/*.md'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

/** Drops the code inside `${…}`, minding nested braces. */
function dropInterpolations(text: string): string {
  let out = ''
  let depth = 0
  for (let i = 0; i < text.length; i++) {
    if (depth === 0 && text[i] === '$' && text[i + 1] === '{') {
      depth = 1
      i++
      out += ' '
      continue
    }
    if (depth > 0) {
      if (text[i] === '{') depth++
      else if (text[i] === '}') depth--
      continue
    }
    out += text[i]
  }
  return out
}

/** String literals in TypeScript that read as words (have a space or start with a capital). */
function stringsOf(source: string): string[] {
  const code = source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`])\/\/.*$/gm, '$1')
    // Search keywords are for matching what people type, old words included; the glossary itself
    // lists the retired words.
    .replace(/keywords:\s*'[^']*'/g, '')
    .replace(/export const glossary = \{[\s\S]*?\} as const/, '')
  const out: string[] = []
  for (const m of code.matchAll(
    /'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`|"((?:[^"\\\n]|\\.)*)"/g,
  )) {
    const text = dropInterpolations(m[1] ?? m[2] ?? m[3] ?? '')
    // Paths and addresses are code, not words.
    if (text.startsWith('/') || text.includes('/api/')) continue
    if (text.includes(' ') || /^[A-Z]/.test(text)) out.push(text)
  }
  return out
}

/** What a component shows: text between tags, plain text attributes, and its script's strings. */
function visibleOf(source: string): string[] {
  const template = /<template>([\s\S]*)<\/template>/.exec(source)?.[1] ?? ''
  const plain = template.replace(/<!--[\s\S]*?-->/g, '').replace(/\{\{[\s\S]*?\}\}/g, ' ')
  const out: string[] = []
  for (const m of plain.matchAll(
    /\s(?:label|title|subtitle|body|aria-label|placeholder|description|alt)="([^"]*)"/g,
  )) {
    out.push(m[1]!)
  }
  out.push(
    ...plain
      .replace(/<(?:[^>"']|"[^"]*"|'[^']*')*>/g, '\n')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean),
  )
  const script = /<script[^>]*>([\s\S]*?)<\/script>/.exec(source)?.[1]
  if (script) out.push(...stringsOf(script))
  return out
}

/** The prose of a manual page: code blocks and code spans hold commands, which keep their names. */
function proseOf(source: string): string[] {
  return source
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`[^`]*`/g, ' ')
    .replace(/\]\([^)]*\)/g, ']')
    .split('\n')
}

const retired = new RegExp(`\\b(${glossary.retired.join('|')})\\b`)
const synonyms = new RegExp(`\\b(${glossary.synonyms.join('|')})\\b`, 'i')

function offenders(texts: Record<string, string[]>, pattern: RegExp): string[] {
  const found: string[] = []
  for (const [file, lines] of Object.entries(texts)) {
    for (const line of lines) {
      const m = pattern.exec(line)
      if (m) found.push(`${file}: “${m[1]}” in “${line.trim().slice(0, 90)}”`)
    }
  }
  return found
}

const dashboardTexts: Record<string, string[]> = {
  'copy.ts': stringsOf(copySource),
  ...Object.fromEntries(
    Object.entries(components).map(([file, source]) => [file, visibleOf(source)]),
  ),
}
const manualTexts = Object.fromEntries(
  Object.entries(manual).map(([file, source]) => [file, proseOf(source)]),
)

describe('the glossary', () => {
  it('has something to check', () => {
    expect(Object.keys(components).length).toBeGreaterThan(50)
    expect(Object.keys(manual).length).toBeGreaterThan(20)
  })

  it('keeps the old theme words out of the dashboard', () => {
    expect(offenders(dashboardTexts, retired)).toEqual([])
  })

  it('calls an app an app and a deploy a deploy in the dashboard', () => {
    expect(offenders(dashboardTexts, synonyms)).toEqual([])
  })

  it('keeps the old theme words out of the manual and the guides', () => {
    expect(offenders(manualTexts, retired)).toEqual([])
  })

  it('calls an app an app and a deploy a deploy in the manual and the guides', () => {
    expect(offenders(manualTexts, synonyms)).toEqual([])
  })
})
