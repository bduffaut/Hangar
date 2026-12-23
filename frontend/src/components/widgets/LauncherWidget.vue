<script setup lang="ts">
import { catalogApp, dashboardCopy, type ProjectView } from '@hangar/shared'
import { computed, reactive } from 'vue'
import { RouterLink } from 'vue-router'
import type { DashboardWidgetProps } from '../../dashboard/index.ts'
import { IS_SITE } from '../../demo/mode.ts'
import { useClipboard } from '../../composables/useClipboard.ts'
import AppPlate from '../apps/AppPlate.vue'
import { hueOf } from '../apps/catalog.ts'
import { glyphOf } from '../apps/glyphs.ts'

// A tile per app and project, like a folder of bookmarks: its icon, its name, and a dot for its
// status. A live one opens its address in a new tab; anything else opens its page in Hangar.
// Apps from the catalog come first, then images, then projects, each by name.
const props = defineProps<DashboardWidgetProps>()
const copy = dashboardCopy.launcher

type Light = 'live' | 'busy' | 'failed' | 'stopped' | 'none'

const order = (p: ProjectView) => (p.catalogId ? 0 : p.kind === 'image' ? 1 : 2)
const tiles = computed(() =>
  [...props.data.projects.value]
    .sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name))
    .map((project) => {
      const running = !!project.current && project.desiredState === 'running'
      // An app that is not a web page (a game server, D51): the tile copies where to connect.
      const address = !project.web && running ? (project.ports[0]?.address ?? null) : null
      // Reached only by other apps (Mosquitto): live once it runs; its tile opens its page.
      const live = running && (project.web ? !!project.url : true)
      // Your own devices reach the private address; a public one is the fallback.
      const href = live && project.web ? (project.url ?? project.publicUrls[0] ?? null) : null
      const app = catalogApp(project.catalogId ?? '')
      return {
        project,
        app,
        href,
        address,
        label: app?.name ?? project.name,
        light: light(project, live),
      }
    }),
)

function light(project: ProjectView, live: boolean): Light {
  if (project.desiredState === 'stopped') return 'stopped'
  const status = project.latest?.status
  if (status === 'queued' || status === 'building' || status === 'deploying') return 'busy'
  if (live) return 'live'
  if (status === 'failed') return 'failed'
  return 'none'
}

// The icon is the app's own, which Hangar fetches from the running app (D45). Catalog apps without
// one (or not running) get their plate, like on the Apps page; anything else its first letter. The public site's tour has no real apps to ask.
const broken = reactive(new Set<string>())
const clip = useClipboard()
const copyAddress = (address: string) => clip(address, copy.copied(address))
const iconOf = (href: string | null, id: string) =>
  href && !IS_SITE && !broken.has(id) ? `/api/projects/${id}/icon` : null
</script>

<template>
  <div class="hg-launcher-wrap">
    <p
      v-if="props.data.projectsLoaded.value && tiles.length === 0"
      class="hg-muted hg-launcher-empty"
    >
      {{ copy.empty }}
      <RouterLink :to="{ name: 'apps' }">{{ copy.browse }}</RouterLink>
    </p>
    <ul v-else class="hg-launcher">
      <li v-for="tile in tiles" :key="tile.project.id">
        <component
          :is="tile.address ? 'button' : tile.href ? 'a' : RouterLink"
          v-bind="
            tile.address
              ? { type: 'button', onClick: () => copyAddress(tile.address!) }
              : tile.href
                ? { href: tile.href, target: '_blank', rel: 'noopener' }
                : { to: { name: 'project', params: { name: tile.project.name } } }
          "
          v-hint.top="
            tile.address
              ? copy.copyAddress(tile.address)
              : tile.light === 'live' && !tile.href
                ? copy.liveHere
                : copy.lights[tile.light]
          "
          class="hg-launcher-tile hg-press"
          :class="`is-${tile.light}`"
          :data-app="tile.project.name"
        >
          <AppPlate
            v-if="tile.app"
            class="hg-launcher-plate"
            :hue="hueOf(tile.app)"
            :glyph="glyphOf(tile.app)"
            size="sm"
            :icon="iconOf(tile.href, tile.project.id)"
          />
          <span v-else class="hg-launcher-icon" aria-hidden="true">
            <img
              v-if="iconOf(tile.href, tile.project.id)"
              :src="iconOf(tile.href, tile.project.id)!"
              alt=""
              loading="lazy"
              referrerpolicy="no-referrer"
              @error="broken.add(tile.project.id)"
            />
            <span v-else>{{ tile.label.charAt(0).toUpperCase() }}</span>
          </span>
          <span class="hg-launcher-name">{{ tile.label }}</span>
          <span
            v-if="tile.light !== 'live'"
            class="hg-launcher-dot"
            role="img"
            :aria-label="copy.lights[tile.light]"
          />
        </component>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.hg-launcher-wrap {
  padding: var(--hg-space-1) var(--hg-widget-inset, var(--hg-space-3)) var(--hg-space-3);
}
.hg-launcher-empty {
  margin: 0;
  padding: var(--hg-space-2) 0;
  font-size: var(--hg-size-base);
}
.hg-launcher {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(6.75rem, 30%), 1fr));
  gap: var(--hg-space-3);
}
/*
 * Each tile is a small solid pane. A light in the corner shows only when the app is not simply
 * running (starting, failed, stopped), so a row of healthy apps reads quiet. No blur: a dozen
 * blurred panes over the moving chart cost every frame.
 */
.hg-launcher-tile {
  --light: var(--hg-status-cancelled);
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--hg-space-2);
  padding: var(--hg-space-4) var(--hg-space-2) var(--hg-space-3);
  border: 1px solid var(--hg-glass-edge);
  border-radius: var(--hg-radius-md);
  background: color-mix(in srgb, var(--hg-panel) 92%, transparent);
  color: var(--hg-ink);
  text-decoration: none;
  /* Also a button, for apps whose tile copies an address. */
  width: 100%;
  font: inherit;
  cursor: pointer;
  transition:
    border-color var(--hg-motion-fast) var(--hg-motion-easing),
    background-color var(--hg-motion-fast) var(--hg-motion-easing),
    scale var(--hg-motion-snap) var(--hg-motion-spring);
}
.hg-launcher-tile:hover {
  border-color: color-mix(in srgb, var(--hg-accent) 60%, var(--hg-glass-edge));
  background: color-mix(in srgb, var(--hg-raised) 85%, transparent);
}
.hg-launcher-tile:focus-visible {
  outline: 2px solid var(--hg-accent);
  outline-offset: 2px;
}
.hg-launcher-icon {
  display: grid;
  place-items: center;
  width: 2.75rem;
  height: 2.75rem;
  border-radius: var(--hg-radius-md);
  background: color-mix(in srgb, var(--hg-canvas) 55%, transparent);
  border: 1px solid var(--hg-line);
  font-family: var(--hg-display);
  font-weight: var(--hg-weight-semibold);
  font-size: var(--hg-size-lg);
  color: var(--hg-ink-muted);
  overflow: hidden;
}
.hg-launcher-tile .hg-launcher-plate {
  --plate-size: 2.75rem;
}
.hg-launcher-icon img {
  width: 1.9rem;
  height: 1.9rem;
  object-fit: contain;
}
/* A long name wraps to a second line rather than losing its end. */
.hg-launcher-name {
  max-width: 100%;
  font-size: var(--hg-size-base);
  line-height: 1.2;
  text-align: center;
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow-wrap: anywhere;
}
.hg-launcher-dot {
  position: absolute;
  top: var(--hg-space-2);
  right: var(--hg-space-2);
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 50%;
  background: var(--light);
}
.is-live {
  --light: var(--hg-status-ready);
}
.is-busy {
  --light: var(--hg-status-building);
}
.is-failed {
  --light: var(--hg-status-failed);
}
.is-none .hg-launcher-name,
.is-stopped .hg-launcher-name {
  color: var(--hg-ink-muted);
}
</style>
