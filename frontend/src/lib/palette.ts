// The command palette's list and how it is searched: every place and action in the dashboard by
// name, so anything can be reached from the keyboard (Ctrl K or ⌘K) without knowing where it lives.

import type { RouteLocationRaw } from 'vue-router'

export interface Command {
  id: string
  label: string
  /** The group it shows under: Pages, Settings, Apps, Guide, Actions. */
  group: string
  /** Words it can also be found by. */
  keywords?: string
  to?: RouteLocationRaw
  run?: () => void
}

const words = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean)

/**
 * Commands holding every word typed, best first: a label that starts with the query, then labels
 * with a word that starts with each typed word, then matches in the keywords. Empty query: as
 * listed.
 */
export function rankCommands(commands: Command[], query: string, limit = 40): Command[] {
  const typed = words(query)
  if (typed.length === 0) return commands.slice(0, limit)
  const phrase = typed.join(' ')
  const scored: { command: Command; score: number; index: number }[] = []
  commands.forEach((command, index) => {
    const label = words(command.label)
    const all = [...label, ...words(command.keywords ?? ''), ...words(command.group)]
    if (!typed.every((t) => all.some((w) => w.startsWith(t)))) return
    let score = 0
    if (label.join(' ').startsWith(phrase)) score += 100
    score += typed.filter((t) => label.some((w) => w.startsWith(t))).length * 10
    score -= label.length
    scored.push({ command, score, index })
  })
  return scored
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
    .map((s) => s.command)
}

/** Moves the highlighted row by `step`, wrapping around. */
export const moveHighlight = (current: number, step: number, count: number) =>
  count === 0 ? 0 : (current + step + count) % count
