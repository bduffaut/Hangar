// Reading and writing hangar.yml as text (D76). Problems name the line they are on, and writing
// over an existing file keeps its comments and key order wherever the keys still exist, so a file
// someone edits by hand stays recognisable after Hangar saves it.
import { Document, isMap, isScalar, isSeq, LineCounter, parseDocument, YAMLMap } from 'yaml'
import type { z } from 'zod'
import { hangarConfigSchema, type HangarConfig } from './schema.ts'

export interface ConfigProblem {
  /** Dotted path, like `apps.blog.advanced.memory`; empty for the file as a whole. */
  path: string
  /** 1-based line of the value, when the file has it. */
  line: number | null
  message: string
}

export type ParseResult<T> =
  { ok: true; config: T; doc: Document } | { ok: false; problems: ConfigProblem[] }

const MAX_CONFIG_BYTES = 1024 * 1024

function pathLabel(path: PropertyKey[]): string {
  return path
    .map((part) => (typeof part === 'number' ? `[${part}]` : String(part)))
    .join('.')
    .replace(/\.\[/g, '[')
}

/** Where a value sits in the file, or its nearest parent that is there. */
function lineOf(doc: Document, counter: LineCounter, path: PropertyKey[]): number | null {
  for (let depth = path.length; depth >= 0; depth--) {
    const node = doc.getIn(path.slice(0, depth) as unknown[], true) as
      { range?: number[] } | undefined
    const offset = node?.range?.[0]
    if (offset !== undefined) return counter.linePos(offset).line
  }
  return null
}

/** One line per problem: `apps.blog.advanced.memory (line 18): must be at least 64`. */
export function formatProblems(problems: ConfigProblem[]): string {
  return problems
    .map((p) => {
      const where = [p.path || 'hangar.yml', p.line ? `(line ${p.line})` : '']
        .filter(Boolean)
        .join(' ')
      return `${where}: ${p.message}`
    })
    .join('\n')
}

interface Issue {
  path: PropertyKey[]
  message: string
  code?: string
  issues?: Issue[]
}

/** A bad map key arrives as one issue wrapping the key's own problems; those say more. */
function flatten(issues: readonly Issue[]): Issue[] {
  return issues.flatMap((issue) =>
    issue.code === 'invalid_key' && issue.issues?.length
      ? flatten(issue.issues).map((inner) => ({ ...inner, path: [...issue.path, ...inner.path] }))
      : [issue],
  )
}

/** Parses and validates the text of a hangar.yml with `schema` (the full one, with modules). */
export function parseConfigText<S extends z.ZodType = typeof hangarConfigSchema>(
  text: string,
  schema?: S,
): ParseResult<z.infer<S>> {
  if (text.length > MAX_CONFIG_BYTES) {
    return { ok: false, problems: [{ path: '', line: null, message: 'is larger than 1 MB' }] }
  }
  const counter = new LineCounter()
  const doc = parseDocument(text, { lineCounter: counter, prettyErrors: false, uniqueKeys: true })
  if (doc.errors.length) {
    return {
      ok: false,
      problems: doc.errors.map((error) => ({
        path: '',
        line: counter.linePos(error.pos[0]).line,
        message: error.message.split('\n')[0]!,
      })),
    }
  }
  let value: unknown
  try {
    value = doc.toJS({ maxAliasCount: 50 }) ?? {}
  } catch (error) {
    // YAML reads a word starting with * as a reference to another part of the file.
    const name = /alias[^:]*: (\S+)/.exec((error as Error).message)?.[1]
    const at = name ? text.indexOf(`*${name}`) : -1
    return {
      ok: false,
      problems: [
        {
          path: '',
          line: at >= 0 ? counter.linePos(at).line : null,
          message: 'a value that starts with * needs quotes, like "*.example.com"',
        },
      ],
    }
  }
  if (typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, problems: [{ path: '', line: 1, message: 'must be a map of settings' }] }
  }
  const parsed = (schema ?? hangarConfigSchema).safeParse(value)
  if (!parsed.success) {
    return {
      ok: false,
      problems: flatten(parsed.error.issues).map((issue) => ({
        path: pathLabel(issue.path),
        line: lineOf(doc, counter, issue.path),
        message: issue.message,
      })),
    }
  }
  return { ok: true, config: parsed.data as z.infer<S>, doc }
}

type Plain = string | number | boolean | null | Plain[] | { [key: string]: Plain | undefined }

/** Brings `node` in `doc` to `value` in place, so comments on keys that stay are kept. */
function sync(doc: Document, parent: YAMLMap, key: string, value: Plain): void {
  const current = parent.get(key, true)
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    if (!isMap(current)) {
      parent.set(key, doc.createNode(value))
      return
    }
    syncMap(doc, current, value)
    return
  }
  if (Array.isArray(value)) {
    // Lists are replaced whole unless they are equal, keeping the list's own comment.
    const same = isSeq(current) && JSON.stringify(current.toJSON()) === JSON.stringify(value)
    if (!same) {
      const node = doc.createNode(value)
      if (isSeq(current)) {
        node.commentBefore = current.commentBefore
        node.comment = current.comment
        if (current.flow && value.length <= 6) node.flow = true
      }
      parent.set(key, node)
    }
    return
  }
  if (isScalar(current)) {
    if (current.value !== value) current.value = value
    return
  }
  parent.set(key, doc.createNode(value))
}

function syncMap(doc: Document, map: YAMLMap, value: { [key: string]: Plain | undefined }): void {
  for (const pair of [...map.items]) {
    const key = isScalar(pair.key) ? String(pair.key.value) : String(pair.key)
    if (value[key] === undefined) map.delete(key)
  }
  for (const [key, child] of Object.entries(value)) {
    if (child !== undefined) sync(doc, map, key, child)
  }
}

const HEADER = `Hangar's desired state. The dashboard and the hangar command edit this file; you can too.
Hangar applies it within seconds of a save. Env values you type in plain text are sealed
(encrypted with this server's key) on the next apply. Docs: hangar.benduffaut.com/docs/config`

/**
 * The YAML text for `value`, written over `previous` when given so that its comments, key order,
 * and layout survive wherever the keys still exist.
 */
export function renderConfigText(value: object, previous?: string): string {
  const doc = previous ? parseDocument(previous) : null
  if (doc && !doc.errors.length && isMap(doc.contents)) {
    syncMap(doc, doc.contents, JSON.parse(JSON.stringify(value)) as { [key: string]: Plain })
    return doc.toString({ lineWidth: 0, flowCollectionPadding: false })
  }
  const fresh = new Document(JSON.parse(JSON.stringify(value)))
  fresh.commentBefore = ` ${HEADER.split('\n').join('\n ')}`
  return fresh.toString({ lineWidth: 0, flowCollectionPadding: false })
}

export type { HangarConfig }
