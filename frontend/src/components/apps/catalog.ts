import { CATALOG, type CatalogApp, ENV_KEY_PATTERN } from '@hangar/shared'

// What the Apps pages know about the catalog beyond the templates themselves: how categories are
// named and drawn, which apps are good first installs, what each app needs, and how an app is
// drawn without fetching anyone's logo (the plate: a monogram over its category's symbol).

export type CategoryId = CatalogApp['category']

export interface CategoryInfo {
  label: string
  /** One line under the category's heading. */
  blurb: string
  /** The plate's hue (OKLCH degrees): close for apps of one category, apart between categories. */
  hue: number
  /** A 24×24 stroke drawing, in the style of a chart symbol. */
  symbol: string
}

/** Every category has a label: adding one to `CatalogApp` without a label fails typecheck. */
export const CATEGORIES: Record<CategoryId, CategoryInfo> = {
  photos: {
    label: 'Photos',
    blurb: 'Back up your phone and browse years of pictures.',
    hue: 75,
    symbol: 'M3 6h18v13H3z M3 16l5-5 4 4 3-3 6 6 M15 9.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0 -3 0',
  },
  media: {
    label: 'Media',
    blurb: 'Movies, music, audiobooks, and comics from your own folders.',
    hue: 300,
    symbol: 'M3 5h18v14H3z M10 9l5 3-5 3z M3 9h2 M3 15h2 M19 9h2 M19 15h2',
  },
  files: {
    label: 'Files and documents',
    blurb: 'Store, sync, share, and search your files and paperwork.',
    hue: 240,
    symbol: 'M3 6h6l2 2h10v11H3z M3 11h18',
  },
  passwords: {
    label: 'Passwords',
    blurb: 'One vault for every login, on every device.',
    hue: 170,
    symbol: 'M3 12a4 4 0 1 0 8 0a4 4 0 1 0 -8 0 M11 12h10 M17 12v3 M20 12v3',
  },
  home: {
    label: 'Everyday',
    blurb: 'Recipes, budgets, notes, bookmarks, news, and what you own.',
    hue: 115,
    symbol: 'M3 11l9-7 9 7 M5 9.5V20h14V9.5 M10 20v-6h4v6',
  },
  'smart-home': {
    label: 'Smart home',
    blurb: 'Lights, sensors, and automations that keep working without the internet.',
    hue: 200,
    symbol: 'M9 18h6 M10 21h4 M12 3a6 6 0 0 0-3.5 10.9V16h7v-2.1A6 6 0 0 0 12 3z',
  },
  monitoring: {
    label: 'Monitoring',
    blurb: 'Know when something is down, and see the numbers behind it.',
    hue: 25,
    symbol: 'M3 12h4l2-6 4 12 2-6h6',
  },
  games: {
    label: 'Games',
    blurb: 'Worlds for friends and family to join.',
    hue: 145,
    symbol:
      'M7 8h10a4 4 0 0 1 4 4v1a3 3 0 0 1-5.4 1.8L15 14H9l-.6.8A3 3 0 0 1 3 13v-1a4 4 0 0 1 4-4z M7.5 10v3 M6 11.5h3 M15.5 11h.01 M17.5 13h.01',
  },
  developer: {
    label: 'Developer tools',
    blurb: 'Code, Git, automation, and AI models, on your own machine.',
    hue: 265,
    symbol: 'M8 7l-5 5 5 5 M16 7l5 5-5 5 M14 4l-4 16',
  },
}

/** The order of the category index: the everyday reasons people start, then the rest. */
export const CATEGORY_ORDER: CategoryId[] = [
  'photos',
  'media',
  'files',
  'passwords',
  'home',
  'smart-home',
  'monitoring',
  'games',
  'developer',
]

/** Drawn for "Run any image": a container. */
export const IMAGE_SYMBOL = 'M12 3l8 4.5v9L12 21l-8-4.5v-9z M4 7.5l8 4.5 8-4.5 M12 12v9'
export const IMAGE_HUE = 220
/** Drawn for "Import a compose file": stacked containers, as a compose file runs. */
export const COMPOSE_SYMBOL =
  'M4 5h16v4H4z M4 10h16v4H4z M4 15h16v4H4z M7 7h.01 M7 12h.01 M7 17h.01'

/** Good first installs, in order: each replaces a cloud service most households pay for. */
export const RECOMMENDED = [
  'immich',
  'jellyfin',
  'vaultwarden',
  'nextcloud',
  'home-assistant',
  'paperless-ngx',
  'mealie',
  'actual',
  'uptime-kuma',
]

/** An app's mark: initials of its words (`HA`), or its first two letters (`Im`). */
export function monogram(name: string): string {
  const words = name.replace(/[()]/g, ' ').split(/\s+/).filter(Boolean)
  if (words.length > 1) return (words[0]![0]! + words[1]![0]!).toUpperCase()
  const word = words[0] ?? '?'
  // IT-Tools, Stirling-PDF, Node-RED: capitalised parts give their initials.
  const parts = word.split('-').filter(Boolean)
  if (parts.length > 1 && parts.every((p) => /^[A-Z]/.test(p))) return parts[0]![0]! + parts[1]![0]!
  return word.slice(0, 1).toUpperCase() + word.slice(1, 2).toLowerCase()
}

/** A small, stable shift of the category hue per app, so neighbours are told apart. */
export function hueOf(app: Pick<CatalogApp, 'id' | 'category'>): number {
  let hash = 0
  for (const c of app.id) hash = (hash * 31 + c.charCodeAt(0)) >>> 0
  return CATEGORIES[app.category].hue + ((hash % 25) - 12)
}

// What an app needs beyond a name: the filters on the Apps page and the notes on each tile.

export type NeedId = 'library' | 'ports' | 'usb' | 'https' | 'gpu' | 'home-network' | 'stack'

export interface Need {
  id: NeedId
  /** A few words for a tile. */
  short: string
}

export const NEED_FILTERS: { id: Exclude<NeedId, 'stack' | 'home-network'>; label: string }[] = [
  { id: 'library', label: 'Reads a folder' },
  { id: 'ports', label: 'Uses a port' },
  { id: 'usb', label: 'USB stick' },
  { id: 'https', label: 'Private HTTPS' },
  { id: 'gpu', label: 'Graphics chip' },
]

export function needsOf(app: CatalogApp): Need[] {
  const needs: Need[] = []
  if (app.library) needs.push({ id: 'library', short: app.library.label })
  if (app.ports?.length) {
    const list = app.ports.map((p) => (p.protocol === 'udp' ? `${p.port}/udp` : p.port)).join(', ')
    needs.push({ id: 'ports', short: `Port ${list}` })
  }
  if (app.device) needs.push({ id: 'usb', short: 'USB stick' })
  if (app.privateHttps) needs.push({ id: 'https', short: 'Private HTTPS' })
  if (app.gpu) needs.push({ id: 'gpu', short: 'Graphics chip, if any' })
  if (app.hostNetwork) needs.push({ id: 'home-network', short: 'Home network, optional' })
  if (app.services?.length) needs.push({ id: 'stack', short: `${app.services.length + 1} parts` })
  return needs
}

/** Whether an app installs with nothing to prepare: no folder, port, stick, or HTTPS. */
export const needsNothing = (app: CatalogApp) =>
  !app.library && !app.ports?.length && !app.device && !app.privateHttps

/** Whether a search matches an app: its name, what it does, its category, or its id. */
export function matchesQuery(app: CatalogApp, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const text = [app.id, app.name, app.summary, app.description, CATEGORIES[app.category].label]
    .join(' ')
    .toLowerCase()
  return words.every((w) => text.includes(w))
}

/** The most memory an app may use, with every part of its stack (MB). */
export const stackMemoryMb = (app: CatalogApp, own = app.memoryLimitMb) =>
  own + (app.services ?? []).reduce((n, s) => n + s.memoryLimitMb, 0)

/** `512 MB`, `1.5 GB`. */
export function memoryLabel(mb: number): string {
  if (mb < 1024) return `${mb} MB`
  const gb = Math.round((mb / 1024) * 10) / 10
  return `${gb} GB`
}

export const catalogById = new Map(CATALOG.map((app) => [app.id, app]))

// Errors from the server name no field, so the install form places them by what they say.

export type FormField =
  | 'name'
  | 'version'
  | 'image'
  | 'memory'
  | 'env'
  | 'publish'
  | 'library'
  | 'storage'
  | 'device'
  | 'questions'
  | 'ports'
  | 'https'

export function fieldOfError(code: string, message: string): FormField | null {
  if (code === 'name_taken') return 'name'
  if (code === 'address_taken') return 'publish'
  if (code === 'port_taken') return 'ports'
  if (code === 'https_unavailable') return 'https'
  const m = message
  if (/^[A-Za-z_][A-Za-z0-9_]* is set by Hangar/.test(m) || /variable|4 KB/i.test(m)) return 'env'
  if (/project name|names can|name is reserved|at most 40/i.test(m)) return 'name'
  if (/version/i.test(m)) return 'version'
  if (/image/i.test(m)) return 'image'
  if (/memory/i.test(m)) return 'memory'
  if (/internet|public address|domain/i.test(m)) return 'publish'
  if (/USB|plugged in|device/i.test(m)) return 'device'
  if (/drive|storage/i.test(m)) return 'storage'
  if (/library|folder/i.test(m)) return 'library'
  if (/port/i.test(m)) return 'ports'
  if (/first\.$/.test(m)) return 'questions'
  return null
}

// Env vars added while installing (D60), checked as they are typed: the server checks the same.

export interface EnvRow {
  key: string
  value: string
}

/** A problem per row (null when fine), and one for the whole list. Empty rows are ignored. */
export function checkEnvRows(
  rows: EnvRow[],
  reserved: Map<string, string>,
  max: number,
): { rows: (string | null)[]; list: string | null } {
  const seen = new Set<string>()
  const problems = rows.map((row) => {
    const key = row.key.trim()
    if (!key && !row.value) return null
    if (!key) return 'Give this variable a name.'
    if (!ENV_KEY_PATTERN.test(key))
      return 'Use letters, digits, and underscores, not starting with a digit.'
    const why = reserved.get(key)
    if (why) return why
    if (seen.has(key)) return `${key} is already in the list.`
    seen.add(key)
    if (new TextEncoder().encode(row.value).length > 4096) return 'A value can be at most 4 KB.'
    return null
  })
  return {
    rows: problems,
    list: seen.size > max ? `At most ${max} variables can be added while installing.` : null,
  }
}

/** The filled rows as env vars. */
export const envOf = (rows: EnvRow[]): Record<string, string> =>
  Object.fromEntries(rows.filter((r) => r.key.trim()).map((r) => [r.key.trim(), r.value]))

/** Lines of a `.env` file (`KEY=value`, `export KEY="value"`, comments) as rows. */
export function parseEnvText(text: string): EnvRow[] {
  const rows: EnvRow[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq <= 0) continue
    const key = line
      .slice(0, eq)
      .replace(/^export\s+/, '')
      .trim()
    let value = line.slice(eq + 1).trim()
    if (value.length >= 2 && /^(['"]).*\1$/.test(value)) value = value.slice(1, -1)
    rows.push({ key, value })
  }
  return rows
}
