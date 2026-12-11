import type { CatalogApp } from '@hangar/shared'
import { CATEGORIES } from './catalog.ts'

// Each catalog app's glyph: a 24×24 stroke drawing of what the app is for, drawn here in one
// style (round caps, no fills), so the catalog never fetches a logo from anyone's site. These are
// pictures of the job, not the projects' own marks. An app without one gets its category's symbol.
export const APP_GLYPHS: Record<string, string> = {
  // Photos and media
  immich: 'M4 8h3l2-3h6l2 3h3v11H4z M8.5 13.5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0 -7 0',
  jellyfin: 'M3 5h18v12H3z M8 21h8 M12 17v4 M10 8.5l5 2.5-5 2.5z',
  navidrome:
    'M9 18V6l11-2v12 M3 18a3 3 0 1 0 6 0a3 3 0 1 0 -6 0 M14 16a3 3 0 1 0 6 0a3 3 0 1 0 -6 0',
  audiobookshelf: 'M4 16v-4a8 8 0 0 1 16 0v4 M4 15h3v5H4z M17 15h3v5h-3z',
  kavita: 'M3 5h6a3 3 0 0 1 3 3v12a2 2 0 0 0-2-2H3z M21 5h-6a3 3 0 0 0-3 3v12a2 2 0 0 1 2-2h7z',
  // Files and documents
  nextcloud: 'M7 18a4 4 0 0 1-.6-8A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9z',
  'paperless-ngx': 'M6 3h8l4 4v14H6z M14 3v4h4 M3.5 13h17 M9 9h3 M9 17h6',
  filebrowser: 'M3 6h6l2 2h10v11H3z M12 17v-5 M9.5 14.5L12 12l2.5 2.5',
  syncthing: 'M20 12a8 8 0 0 1-14 5.3 M4 12a8 8 0 0 1 14-5.3 M18.5 3v4h-4 M5.5 21v-4h4',
  'stirling-pdf': 'M8 3h8l4 4v11H8z M16 3v4h4 M4 7v13h11 M11 12h6 M11 15h4',
  // Passwords
  vaultwarden: 'M5 11h14v10H5z M8 11V7a4 4 0 0 1 8 0v4 M12 15v2',
  // Everyday
  mealie: 'M7 3v7a2 2 0 0 0 4 0V3 M9 12v9 M17 21V3c-2 0-3.5 3-3.5 7.5H17',
  'adguard-home': 'M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z M8.5 12l2.5 2.5 4.5-5',
  actual: 'M3 6.5A1.5 1.5 0 0 1 4.5 5H17v3 M3 6.5V19h17V8H4.5A1.5 1.5 0 0 1 3 6.5z M15 13.5h2',
  linkding: 'M6 3h12v18l-6-4.5L6 21z',
  freshrss: 'M4 19a1 1 0 1 0 2 0a1 1 0 1 0 -2 0 M5 11a8 8 0 0 1 8 8 M5 5a14 14 0 0 1 14 14',
  memos: 'M4 4h16v10l-6 6H4z M14 20v-6h6 M8 9h8 M8 12.5h3',
  trilium: 'M9 3h6v4H9z M3 15h6v4H3z M15 15h6v4h-6z M12 7v4 M6 11h12 M6 11v4 M18 11v4',
  homebox: 'M3 8l9-4 9 4v9l-9 4-9-4z M3 8l9 4 9-4 M12 12v9 M7.5 6l9 4',
  // Smart home
  'home-assistant': 'M3 11l9-7 9 7 M5 9.5V20h14V9.5 M10 13a2 2 0 1 0 4 0a2 2 0 1 0 -4 0 M12 15v5',
  mosquitto:
    'M11 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0 M8.5 8.5a5 5 0 0 0 0 7 M15.5 8.5a5 5 0 0 1 0 7 M5.6 5.6a9 9 0 0 0 0 12.8 M18.4 5.6a9 9 0 0 1 0 12.8',
  zigbee2mqtt:
    'M4 7a2 2 0 1 0 4 0a2 2 0 1 0 -4 0 M16 7a2 2 0 1 0 4 0a2 2 0 1 0 -4 0 M10 18a2 2 0 1 0 4 0a2 2 0 1 0 -4 0 M8 7h8 M7 8.8l4 7.4 M17 8.8l-4 7.4',
  esphome:
    'M7 7h10v10H7z M10 3v4 M14 3v4 M10 17v4 M14 17v4 M3 10h4 M3 14h4 M17 10h4 M17 14h4 M10 10h4v4h-4z',
  'node-red': 'M3 4h6v4H3z M3 16h6v4H3z M15 10h6v4h-6z M9 6c3 0 3 6 6 6 M9 18c3 0 3-6 6-6',
  // Monitoring
  'uptime-kuma': 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0 M6.5 12h2.5l1.5-3 3 6 1.5-3h2.5',
  ntfy: 'M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15z M10 20.5a2 2 0 0 0 4 0',
  umami: 'M3 20h18 M6 20v-5 M10.5 20v-9 M15 20v-6 M19.5 20V5',
  grafana: 'M4 17a8 8 0 1 1 16 0 M12 17l4-5 M4 17h2 M18 17h2 M12 9v2 M6.3 11.3l1.4 1.4',
  // Games
  minecraft: 'M3.5 9.5c5-5 12-5 17 0 M3.5 9.5c5-2.5 12-2.5 17 0 M12 7.6L7.5 21',
  'minecraft-bedrock': CATEGORIES.games.symbol,
  // Developer tools
  forgejo:
    'M4 5a2 2 0 1 0 4 0a2 2 0 1 0 -4 0 M4 19a2 2 0 1 0 4 0a2 2 0 1 0 -4 0 M16 7a2 2 0 1 0 4 0a2 2 0 1 0 -4 0 M6 7v10 M18 9c0 4.5-12 2.5-12 8',
  'code-server': 'M3 4h18v16H3z M3 8h18 M9 12l-2.5 2.5L9 17 M15 12l2.5 2.5L15 17 M13 11.5l-2 6',
  'it-tools': 'M3 9h18v10H3z M8 9V6h8v3 M3 13h18 M10 13v2h4v-2',
  n8n: 'M13 3L5 13h6l-1 8 8-10h-6z',
  'open-webui': 'M4 5h16v11H9l-5 4z M12 7.5l.9 1.8 1.8.9-1.8.9L12 13l-.9-1.9-1.8-.9 1.8-.9z',
}

/** The drawing on an app's plate: its own glyph, or its category's symbol. */
export function glyphOf(app: Pick<CatalogApp, 'id' | 'category'>): string {
  return APP_GLYPHS[app.id] ?? CATEGORIES[app.category].symbol
}
