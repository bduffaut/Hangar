import { z } from 'zod'

// App widgets (D74): a reading from an app's own API on the home screen, with a token the owner
// makes in that app. Each kind is a catalog app; core asks the app over the account network.

export const APP_WIDGET_KINDS = ['jellyfin', 'immich', 'home-assistant', 'uptime-kuma'] as const
export type AppWidgetKind = (typeof APP_WIDGET_KINDS)[number]

export const isAppWidgetKind = (catalogId: string | null | undefined): catalogId is AppWidgetKind =>
  (APP_WIDGET_KINDS as readonly string[]).includes(catalogId ?? '')

export const APP_WIDGET_MAX_ENTITIES = 8
/** A Home Assistant entity id, like `light.kitchen` or `sensor.outside_temperature`. */
export const HA_ENTITY_PATTERN = /^[a-z_]+\.[a-z0-9_]+$/

export const appWidgetSetup = z.object({
  token: z.string().trim().min(8, 'Paste the whole token.').max(1000),
  /** Home Assistant only: the entities to show, in order. */
  entities: z
    .array(z.string().trim().regex(HA_ENTITY_PATTERN, 'Use entity ids like light.kitchen.'))
    .max(APP_WIDGET_MAX_ENTITIES)
    .default([]),
})
export type AppWidgetSetup = z.input<typeof appWidgetSetup>

const playing = z.object({
  user: z.string(),
  title: z.string(),
  series: z.string().nullable(),
  paused: z.boolean(),
  /** 0 to 1, or null when the item has no length. */
  progress: z.number().min(0).max(1).nullable(),
})

export const MONITOR_STATES = ['up', 'down', 'pending', 'maintenance'] as const

export const appWidgetReading = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('jellyfin'), playing: z.array(playing), sessions: z.number().int() }),
  z.object({
    kind: z.literal('immich'),
    photos: z.number().int(),
    videos: z.number().int(),
    /** Null when the token can only see its own user's library (not an admin's key). */
    usageBytes: z.number().nullable(),
  }),
  z.object({
    kind: z.literal('home-assistant'),
    entities: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        state: z.string(),
        unit: z.string().nullable(),
      }),
    ),
    /** Lights on right now, shown when no entities are chosen. */
    lightsOn: z.number().int(),
    total: z.number().int(),
  }),
  z.object({
    kind: z.literal('uptime-kuma'),
    monitors: z.array(z.object({ name: z.string(), state: z.enum(MONITOR_STATES) })),
  }),
])
export type AppWidgetReading = z.infer<typeof appWidgetReading>

export const appWidgetView = z.object({
  kind: z.enum(APP_WIDGET_KINDS),
  configured: z.boolean(),
  entities: z.array(z.string()),
  reading: appWidgetReading.nullable(),
  /** Why there is no reading: not running, a refused token, an answer it could not read. */
  problem: z.string().nullable(),
  at: z.string().nullable(),
})
export type AppWidgetView = z.infer<typeof appWidgetView>

/** Where the owner makes the token in each app, for the setup form. */
export const appWidgetCopy: Record<
  AppWidgetKind,
  { title: string; description: string; where: string; tokenLabel: string }
> = {
  jellyfin: {
    title: 'Now playing',
    description: 'What people are watching on Jellyfin right now.',
    where: 'In Jellyfin, open Dashboard, then API Keys, and add a key named Hangar.',
    tokenLabel: 'API key',
  },
  immich: {
    title: 'Photo library',
    description: 'How many photos and videos Immich keeps, and the space they take.',
    where:
      'In Immich, open Account Settings, then API Keys, and make a new key. An admin key also shows the space used.',
    tokenLabel: 'API key',
  },
  'home-assistant': {
    title: 'Home',
    description: 'The Home Assistant entities you pick, or how many lights are on.',
    where:
      'In Home Assistant, open your profile, then Security, and create a long-lived access token.',
    tokenLabel: 'Long-lived access token',
  },
  'uptime-kuma': {
    title: 'Monitors',
    description: 'Which Uptime Kuma monitors are up and which are down.',
    where: 'In Uptime Kuma, open Settings, then API Keys, and add a key that does not expire.',
    tokenLabel: 'API key',
  },
}
