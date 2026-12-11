import { type AppWidgetKind, type AppWidgetReading, MONITOR_STATES } from '@hangar/shared'
import { z } from 'zod'

// How each app widget (D74) asks its app. Every answer is parsed with a schema that keeps only
// what the widget shows, so nothing else an app returns reaches the dashboard.

export class WidgetProblem extends Error {}

const TIMEOUT_MS = 4_000
const MAX_BYTES = 2 * 1024 * 1024

export interface AskApp {
  (path: string, headers: Record<string, string>): Promise<{ status: number; body: string }>
}

/** Asks the app at `origin` itself; never follows a redirect, caps the answer's size. */
export function askAppAt(origin: string): AskApp {
  const base = new URL(origin)
  return async (path, headers) => {
    const url = new URL(path, base)
    if (url.origin !== base.origin) throw new WidgetProblem('That path leaves the app.')
    const response = await fetch(url, {
      headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }).catch(() => {
      throw new WidgetProblem('The app did not answer.')
    })
    return { status: response.status, body: await cappedText(response) }
  }
}

/**
 * The answer's text, stopping at MAX_BYTES. An answer sent in pieces has no length up front, so
 * the cap is counted as it arrives rather than after it is all in memory.
 */
async function cappedText(response: Response): Promise<string> {
  const tooBig = () => new WidgetProblem('The app answered with more than a widget needs.')
  if (Number(response.headers.get('content-length') ?? 0) > MAX_BYTES) {
    await response.body?.cancel()
    throw tooBig()
  }
  if (!response.body) return ''
  const parts: Uint8Array[] = []
  let total = 0
  const reader = response.body.getReader()
  for (;;) {
    const { done, value } = await reader.read().catch(() => {
      throw new WidgetProblem('The app stopped answering partway.')
    })
    if (done) break
    total += value.byteLength
    if (total > MAX_BYTES) {
      await reader.cancel()
      throw tooBig()
    }
    parts.push(value)
  }
  return Buffer.concat(parts).toString('utf8')
}

function refused(status: number, app: string): never {
  if (status === 401 || status === 403) {
    throw new WidgetProblem(`${app} refused the token. Make a new one and save it again.`)
  }
  throw new WidgetProblem(`${app} answered with an error (${status}).`)
}

function json<T>(schema: z.ZodType<T>, body: string, app: string): T {
  let value: unknown
  try {
    value = JSON.parse(body)
  } catch {
    throw new WidgetProblem(`${app}'s answer could not be read.`)
  }
  const parsed = schema.safeParse(value)
  if (!parsed.success) throw new WidgetProblem(`${app}'s answer was not what Hangar expected.`)
  return parsed.data
}

const TICKS_PER_SECOND = 10_000_000

const jellyfinSessions = z.array(
  z.object({
    UserName: z.string().nullish(),
    NowPlayingItem: z
      .object({
        Name: z.string().nullish(),
        SeriesName: z.string().nullish(),
        RunTimeTicks: z.number().nullish(),
      })
      .nullish(),
    PlayState: z
      .object({ PositionTicks: z.number().nullish(), IsPaused: z.boolean().nullish() })
      .nullish(),
  }),
)

export function readJellyfin(body: string): AppWidgetReading {
  const sessions = json(jellyfinSessions, body, 'Jellyfin')
  const playing = sessions.flatMap((s) => {
    const item = s.NowPlayingItem
    if (!item?.Name) return []
    const length = item.RunTimeTicks ?? 0
    const at = s.PlayState?.PositionTicks ?? 0
    return [
      {
        user: s.UserName ?? 'Someone',
        title: item.Name,
        series: item.SeriesName ?? null,
        paused: Boolean(s.PlayState?.IsPaused),
        progress: length > TICKS_PER_SECOND ? Math.min(1, Math.max(0, at / length)) : null,
      },
    ]
  })
  return { kind: 'jellyfin', playing, sessions: sessions.length }
}

const immichServer = z.object({ photos: z.number(), videos: z.number(), usage: z.number() })
const immichUser = z.object({ images: z.number(), videos: z.number() })

export function readImmichServer(body: string): AppWidgetReading {
  const stats = json(immichServer, body, 'Immich')
  return { kind: 'immich', photos: stats.photos, videos: stats.videos, usageBytes: stats.usage }
}

export function readImmichUser(body: string): AppWidgetReading {
  const stats = json(immichUser, body, 'Immich')
  return { kind: 'immich', photos: stats.images, videos: stats.videos, usageBytes: null }
}

const haStates = z.array(
  z.object({
    entity_id: z.string(),
    state: z.string(),
    attributes: z
      .object({
        friendly_name: z.string().nullish(),
        unit_of_measurement: z.string().nullish(),
      })
      .passthrough()
      .nullish(),
  }),
)

export function readHomeAssistant(body: string, wanted: string[]): AppWidgetReading {
  const states = json(haStates, body, 'Home Assistant')
  const byId = new Map(states.map((s) => [s.entity_id, s]))
  const entities = wanted.map((id) => {
    const s = byId.get(id)
    return {
      id,
      name: s?.attributes?.friendly_name ?? id,
      state: s?.state ?? 'not found',
      unit: s?.attributes?.unit_of_measurement ?? null,
    }
  })
  const lightsOn = states.filter((s) => s.entity_id.startsWith('light.') && s.state === 'on').length
  return { kind: 'home-assistant', entities, lightsOn, total: states.length }
}

/**
 * Uptime Kuma's Prometheus metrics: `monitor_status{monitor_name="…",…} 1`, where 0 is down, 1 up,
 * 2 pending and 3 maintenance.
 */
export function readUptimeKuma(body: string): AppWidgetReading {
  const monitors: { name: string; state: (typeof MONITOR_STATES)[number] }[] = []
  for (const line of body.split('\n')) {
    const match = /^monitor_status\{(.*)\}\s+(\d+)\s*$/.exec(line.trim())
    if (!match) continue
    const name = /(?:^|,)monitor_name="((?:[^"\\]|\\.)*)"/.exec(match[1]!)?.[1]
    const state = MONITOR_STATES[[1, 0, 2, 3].indexOf(Number(match[2]))]
    if (name === undefined || !state) continue
    monitors.push({ name: name.replace(/\\(.)/g, '$1'), state })
    if (monitors.length >= 50) break
  }
  if (!monitors.length && !body.includes('monitor_status')) {
    throw new WidgetProblem("Uptime Kuma's answer had no monitors in it.")
  }
  return { kind: 'uptime-kuma', monitors }
}

/** Asks the app for its reading. */
export async function readWidget(
  kind: AppWidgetKind,
  ask: AskApp,
  token: string,
  entities: string[],
): Promise<AppWidgetReading> {
  switch (kind) {
    case 'jellyfin': {
      const answer = await ask('/Sessions?activeWithinSeconds=960', {
        authorization: `MediaBrowser Token="${token}"`,
      })
      if (answer.status !== 200) refused(answer.status, 'Jellyfin')
      return readJellyfin(answer.body)
    }
    case 'immich': {
      const headers = { 'x-api-key': token, accept: 'application/json' }
      const server = await ask('/api/server/statistics', headers)
      if (server.status === 200) return readImmichServer(server.body)
      // A key that is not an admin's sees only its own library.
      if (server.status !== 403) refused(server.status, 'Immich')
      const mine = await ask('/api/assets/statistics', headers)
      if (mine.status !== 200) refused(mine.status, 'Immich')
      return readImmichUser(mine.body)
    }
    case 'home-assistant': {
      const answer = await ask('/api/states', { authorization: `Bearer ${token}` })
      if (answer.status !== 200) refused(answer.status, 'Home Assistant')
      return readHomeAssistant(answer.body, entities)
    }
    case 'uptime-kuma': {
      const basic = Buffer.from(`:${token}`).toString('base64')
      const answer = await ask('/metrics', { authorization: `Basic ${basic}` })
      if (answer.status !== 200) refused(answer.status, 'Uptime Kuma')
      return readUptimeKuma(answer.body)
    }
  }
}
