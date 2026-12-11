// The parts of app widgets (D74) that need no schema library, so pages that only list widget
// kinds stay light.

export const APP_WIDGET_KINDS = ['jellyfin', 'immich', 'home-assistant', 'uptime-kuma'] as const
export type AppWidgetKind = (typeof APP_WIDGET_KINDS)[number]

export const isAppWidgetKind = (catalogId: string | null | undefined): catalogId is AppWidgetKind =>
  (APP_WIDGET_KINDS as readonly string[]).includes(catalogId ?? '')

export const APP_WIDGET_MAX_ENTITIES = 8
/** A Home Assistant entity id, like `light.kitchen` or `sensor.outside_temperature`. */
export const HA_ENTITY_PATTERN = /^[a-z_]+\.[a-z0-9_]+$/

export const MONITOR_STATES = ['up', 'down', 'pending', 'maintenance'] as const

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
