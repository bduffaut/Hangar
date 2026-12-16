<script setup lang="ts">
// The app frame: a cockpit side rail on the left (a bottom bar and a slim top bar on phones), and
// the page on the chart to its right. Each navigation is one moment: the page fades in while a
// magenta course line draws across the top of it (the chart itself pans in ChartBackdrop).
import { alertsCopy, navCopy, paletteCopy } from '@hangar/shared'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BrandMark from '../brand/BrandMark.vue'
import { IS_SITE } from '../demo/mode.ts'
import { useAlerts } from '../composables/useAlerts.ts'
import { useCurrentInView } from '../composables/useCurrentInView.ts'
import { useLiveStore } from '../stores/live.ts'
import { MODULE_ROUTES, useModulesStore } from '../stores/modules.ts'
import { useProjectsStore } from '../stores/projects.ts'
import { useSessionStore } from '../stores/session.ts'
import { type ThemePreference, useTheme } from '../theme/useTheme.ts'
import type { Command } from '../lib/palette.ts'
import { BaseIcon, type IconName } from '../ui/index.ts'
import DemoSignUp from './DemoSignUp.vue'
import AlertsDialog from './alerts/AlertsDialog.vue'
import CommandPalette from './CommandPalette.vue'
import ConnectionBanner from './ConnectionBanner.vue'
import PageErrorBoundary from './PageErrorBoundary.vue'
import TourOverlay from './TourOverlay.vue'

const session = useSessionStore()
const modules = useModulesStore()
const live = useLiveStore()
const projects = useProjectsStore()
/** The first-steps checklist, until there is an app. */
const showStart = computed(() => projects.loaded && projects.projects.length === 0)
const router = useRouter()
const route = useRoute()
/** Project and deployment pages belong under Overview; a new project is started from Publish. */
const inProjects = computed(() => ['project', 'deployment'].includes(String(route.name)))
const inPublish = computed(() => route.name === 'new-project')
const theme = useTheme()
const mainNav = ref<HTMLElement | null>(null)
const showCurrent = useCurrentInView(mainNav)
// Module pages join the menu once they are known.
watch(() => modules.loaded, showCurrent)

// Alerts (D66): a bell with the count of new ones, opening the list.
const alertsState = useAlerts()
const alertsOpen = ref(false)
onMounted(() => {
  alertsState.start()
  void modules.load()
})
onBeforeUnmount(() => alertsState.stop())
const alertsLabel = computed(() => alertsCopy.open(alertsState.unread.value))

// The command palette (Ctrl K or ⌘K): every page, app, setting and Guide chapter by name.
const paletteOpen = ref(false)
const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
const paletteShortcut = paletteCopy.shortcut(isMac)
function onShortcut(event: KeyboardEvent) {
  if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    paletteOpen.value = !paletteOpen.value
  }
}
onMounted(() => window.addEventListener('keydown', onShortcut))
onBeforeUnmount(() => window.removeEventListener('keydown', onShortcut))
const paletteActions = computed<Command[]>(() => [
  {
    id: 'action-add',
    label: paletteCopy.actions.addApp,
    group: paletteCopy.groups.actions,
    keywords: 'publish deploy new project github',
    to: { name: 'publish' },
  },
  {
    id: 'action-install',
    label: paletteCopy.actions.installApp,
    group: paletteCopy.groups.actions,
    keywords: 'catalog jellyfin immich',
    to: { name: 'apps' },
  },
  {
    id: 'action-alerts',
    label: paletteCopy.actions.alerts,
    group: paletteCopy.groups.actions,
    keywords: 'notifications bell',
    run: () => (alertsOpen.value = true),
  },
  {
    id: 'action-theme',
    label: paletteCopy.actions.theme,
    group: paletteCopy.groups.actions,
    keywords: 'dark light mode appearance',
    run: cycleTheme,
  },
  {
    id: 'action-signout',
    label: paletteCopy.actions.signOut,
    group: paletteCopy.groups.actions,
    keywords: 'log out logout',
    run: () => void signOut(),
  },
])

interface NavItem {
  to: string
  label: string
  icon: IconName
  tour?: string
  /** Also current on these pages. */
  section?: boolean
}
const nav = computed<NavItem[]>(() =>
  [
    { to: 'home', label: navCopy.overview, icon: 'home', section: inProjects.value } as NavItem,
    {
      to: 'publish',
      label: navCopy.publish,
      icon: 'upload',
      tour: 'publish',
      section: inPublish.value,
    } as NavItem,
    {
      to: 'apps',
      label: navCopy.apps,
      icon: 'grid',
      section: route.name === 'app-install' || route.name === 'compose-import',
    } as NavItem,
    showStart.value && ({ to: 'start', label: navCopy.getStarted, icon: 'flag' } as NavItem),
    session.isAdmin && ({ to: 'users', label: navCopy.users, icon: 'people' } as NavItem),
    session.isAdmin &&
      ({
        to: 'settings',
        label: navCopy.settings,
        icon: 'settings',
        section: route.name === 'settings',
      } as NavItem),
    // Pages of the modules that are on (D77), when this dashboard has a view for them.
    ...modules.pages.flatMap((page) => {
      const name = MODULE_ROUTES[page.path]
      return name ? [{ to: name, label: page.title, icon: page.icon as IconName } as NavItem] : []
    }),
    { to: 'guide', label: navCopy.guide, icon: 'book', tour: 'guide' } as NavItem,
  ].filter((item): item is NavItem => Boolean(item)),
)

const themes: { value: ThemePreference; icon: IconName; label: string }[] = [
  { value: 'dark', icon: 'moon', label: navCopy.themeDark },
  { value: 'light', icon: 'sun', label: navCopy.themeLight },
  { value: 'system', icon: 'monitor', label: navCopy.themeSystem },
]
const currentTheme = computed(
  () => themes.find((t) => t.value === theme.preference.value) ?? themes[0]!,
)
function cycleTheme() {
  const index = themes.findIndex((t) => t.value === theme.preference.value)
  theme.setPreference(themes[(index + 1) % themes.length]!.value)
}

const liveLabel = computed(() => (live.connected ? navCopy.liveLong : navCopy.reconnectingLong))

/** The page fades in again only when it is a different page, not a different tab of one. */
const pageKey = computed(() => String(route.name ?? route.path))
/** The course line draws again for every place, including another app's page. */
const courseKey = computed(() => `${pageKey.value}/${String(route.params.name ?? '')}`)

async function signOut() {
  // The site's tour has no sign-in page: back to the front page.
  if (IS_SITE) return window.location.assign('/')
  live.disconnect()
  await session.logout()
  await router.push({ name: 'login' })
}
</script>

<template>
  <a class="hg-skip" href="#main">Skip to content</a>
  <div class="hg-shell">
    <aside class="hg-rail">
      <RouterLink :to="{ name: 'home' }" class="hg-rail-brand" aria-label="Hangar home">
        <BrandMark :size="28" />
      </RouterLink>

      <nav ref="mainNav" class="hg-rail-nav" aria-label="Main">
        <RouterLink
          v-for="item in nav"
          :key="item.to"
          :to="{ name: item.to }"
          class="hg-rail-item"
          :class="{ 'is-section': item.section }"
          :data-tour="item.tour"
        >
          <BaseIcon :name="item.icon" :size="19" />
          <span class="hg-rail-label">{{ item.label }}</span>
        </RouterLink>
      </nav>

      <div class="hg-rail-tools">
        <button
          type="button"
          class="hg-rail-item"
          :aria-label="`${paletteCopy.open} (${paletteShortcut})`"
          aria-haspopup="dialog"
          @click="paletteOpen = true"
        >
          <BaseIcon name="search" :size="19" />
          <span class="hg-rail-label" aria-hidden="true">{{ paletteCopy.open }}</span>
          <kbd class="hg-rail-kbd" aria-hidden="true">{{ paletteShortcut }}</kbd>
        </button>
        <span
          v-hint.right="liveLabel"
          class="hg-rail-item hg-rail-status"
          role="status"
          :aria-label="liveLabel"
        >
          <span class="hg-rail-dot" :class="{ 'is-up': live.connected }" aria-hidden="true" />
          <span class="hg-rail-label" aria-hidden="true">{{
            live.connected ? navCopy.live : navCopy.reconnecting
          }}</span>
        </span>
        <button
          type="button"
          class="hg-rail-item"
          :aria-label="alertsLabel"
          :aria-haspopup="'dialog'"
          @click="alertsOpen = true"
        >
          <span class="hg-rail-bell">
            <BaseIcon name="bell" :size="19" />
            <span v-if="alertsState.unread.value" class="hg-rail-count" aria-hidden="true">{{
              alertsState.unread.value > 9 ? '9+' : alertsState.unread.value
            }}</span>
          </span>
          <span class="hg-rail-label" aria-hidden="true">{{ alertsCopy.title }}</span>
        </button>
        <button
          type="button"
          class="hg-rail-item"
          :aria-label="currentTheme.label"
          @click="cycleTheme"
        >
          <BaseIcon :name="currentTheme.icon" :size="19" />
          <span class="hg-rail-label" aria-hidden="true">{{ currentTheme.label }}</span>
        </button>
        <RouterLink
          :to="{ name: 'account' }"
          class="hg-rail-item"
          :aria-label="`${navCopy.account}: ${session.username}`"
        >
          <BaseIcon name="user" :size="19" />
          <span class="hg-rail-label hg-rail-user" aria-hidden="true">{{ session.username }}</span>
        </RouterLink>
        <button type="button" class="hg-rail-item" :aria-label="navCopy.signOut" @click="signOut">
          <BaseIcon name="logout" :size="19" />
          <span class="hg-rail-label" aria-hidden="true">{{ navCopy.signOut }}</span>
        </button>
      </div>
    </aside>

    <div class="hg-shell-body">
      <ConnectionBanner />
      <DemoSignUp v-if="session.demo" />
      <main id="main" class="hg-shell-main" tabindex="-1">
        <div :key="courseKey" class="hg-course" aria-hidden="true">
          <span class="hg-course-line" />
          <span class="hg-course-track"><span class="hg-course-head" /></span>
        </div>
        <div :key="pageKey" class="hg-page">
          <PageErrorBoundary><slot /></PageErrorBoundary>
        </div>
      </main>
    </div>
  </div>
  <TourOverlay />
  <AlertsDialog v-model:visible="alertsOpen" />
  <CommandPalette v-model:visible="paletteOpen" :nav="nav" :actions="paletteActions" />
</template>

<style scoped>
.hg-skip {
  position: absolute;
  left: var(--hg-space-3);
  top: -3rem;
  z-index: 50;
  padding: var(--hg-space-2) var(--hg-space-3);
  background: var(--hg-accent-fill);
  color: var(--hg-on-accent);
  border-radius: var(--hg-radius-md);
}
.hg-skip:focus {
  top: var(--hg-space-3);
}

.hg-shell {
  display: grid;
  grid-template-columns: var(--hg-width-rail) minmax(0, 1fr);
  min-height: 100dvh;
}

/* The rail: a cockpit side panel of glass, full height, beside the page. */
.hg-rail {
  position: sticky;
  top: 0;
  z-index: 5;
  height: 100dvh;
  display: flex;
  flex-direction: column;
  gap: var(--hg-space-5);
  padding: var(--hg-space-5) var(--hg-space-3) var(--hg-space-4);
}
/*
 * The glass is a layer of its own: a backdrop filter on the rail would trap the phone bottom bar
 * (position: fixed) inside it.
 */
.hg-rail::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  background: var(--hg-glass);
  border-right: 1px solid var(--hg-glass-edge);
  -webkit-backdrop-filter: blur(14px) saturate(1.2);
  backdrop-filter: blur(14px) saturate(1.2);
}
.hg-rail-brand {
  display: flex;
  align-items: center;
  padding: var(--hg-space-1) var(--hg-space-3);
  text-decoration: none;
}
.hg-rail-nav {
  display: grid;
  gap: 2px;
  align-content: start;
}
.hg-rail-tools {
  margin-top: auto;
  display: grid;
  gap: 2px;
  padding-top: var(--hg-space-3);
  border-top: 1px solid var(--hg-glass-edge);
}

.hg-rail-item {
  position: relative;
  display: flex;
  align-items: center;
  gap: var(--hg-space-3);
  min-height: 2.5rem;
  width: 100%;
  padding: 0 var(--hg-space-3);
  border: 0;
  border-radius: var(--hg-radius-sm);
  background: transparent;
  color: var(--hg-ink-muted);
  font: inherit;
  font-size: var(--hg-size-sm);
  text-align: left;
  text-decoration: none;
  cursor: pointer;
  transition:
    color var(--hg-motion-fast) var(--hg-motion-easing),
    background-color var(--hg-motion-fast) var(--hg-motion-easing);
}
.hg-rail-item:hover {
  color: var(--hg-ink);
  background: color-mix(in srgb, var(--hg-raised) 70%, transparent);
}
.hg-rail-status {
  cursor: default;
}
.hg-rail-status:hover {
  background: transparent;
  color: var(--hg-ink-muted);
}
.hg-rail-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* The current page sits on the magenta course line. */
.hg-rail-nav .hg-rail-item::before {
  content: '';
  position: absolute;
  left: calc(-1 * var(--hg-space-3));
  top: 0.5rem;
  bottom: 0.5rem;
  width: 2px;
  background: var(--hg-accent);
  transform: scaleY(0);
  transition: transform var(--hg-motion-base) var(--hg-motion-easing);
}
.hg-rail-nav .hg-rail-item.router-link-exact-active,
.hg-rail-nav .hg-rail-item.is-section {
  color: var(--hg-ink);
  background: color-mix(in srgb, var(--hg-accent) 10%, transparent);
}
.hg-rail-nav .hg-rail-item.router-link-exact-active::before,
.hg-rail-nav .hg-rail-item.is-section::before {
  transform: scaleY(1);
}
.hg-rail-nav .hg-rail-item.router-link-exact-active .hg-icon,
.hg-rail-nav .hg-rail-item.is-section .hg-icon {
  color: var(--hg-accent);
}
.hg-rail-tools .hg-rail-item.router-link-active {
  color: var(--hg-ink);
}
.hg-rail-kbd {
  margin-left: auto;
  padding: 0 0.4em;
  border: 1px solid var(--hg-line);
  border-radius: 4px;
  font-family: inherit;
  font-size: var(--hg-size-xs);
  line-height: 1.5;
  color: var(--hg-ink-muted);
}
.hg-rail-bell {
  position: relative;
  display: grid;
  place-items: center;
}
.hg-rail-count {
  position: absolute;
  top: -6px;
  right: -8px;
  min-width: 1rem;
  height: 1rem;
  padding: 0 4px;
  display: grid;
  place-items: center;
  border-radius: 999px;
  background: var(--hg-accent-fill);
  color: var(--hg-on-accent);
  font-size: 0.625rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  box-shadow: 0 0 0 2px var(--hg-canvas);
  animation: hg-count-in var(--hg-motion-base) var(--hg-motion-easing);
}
@keyframes hg-count-in {
  from {
    transform: scale(0.4);
    opacity: 0;
  }
}
.hg-rail-dot {
  flex: none;
  width: 19px;
  display: grid;
  place-items: center;
}
.hg-rail-dot::after {
  content: '';
  width: 0.45rem;
  height: 0.45rem;
  border-radius: 50%;
  background: var(--hg-status-building);
}
.hg-rail-dot.is-up::after {
  background: var(--hg-status-ready);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--hg-status-ready) 20%, transparent);
}

/* The page, on the chart. Left aligned beside the rail, as wide as it needs up to 90rem. */
.hg-shell-body {
  min-width: 0;
  overflow-x: clip;
  display: flex;
  flex-direction: column;
}
.hg-shell-main {
  position: relative;
  width: 100%;
  max-width: var(--hg-width-max);
  padding: var(--hg-space-6) clamp(var(--hg-space-4), 3.5vw, 3.5rem) var(--hg-space-7);
  outline: none;
}

/*
 * The course line: on each navigation a magenta line draws across the top of the page with the
 * aircraft symbol at its head, then settles away. With reduced motion it never shows.
 */
.hg-course {
  position: absolute;
  top: 0;
  left: clamp(var(--hg-space-4), 3.5vw, 3.5rem);
  right: clamp(var(--hg-space-4), 3.5vw, 3.5rem);
  height: 2px;
  pointer-events: none;
  /* The aircraft flies to the end of the line and stays there: never let it widen the page. */
  overflow-x: clip;
  opacity: 0;
  animation: hg-course-fade var(--hg-motion-route) linear;
}
.hg-course-line {
  position: absolute;
  inset: 0;
  background: linear-gradient(90deg, transparent, var(--hg-accent) 18%);
  transform-origin: left;
  animation: hg-course-draw var(--hg-motion-route) var(--hg-motion-glide) both;
}
.hg-course-track {
  position: absolute;
  inset: 0;
  /* Not held at the end: parked past the right edge it would widen the page. */
  animation: hg-course-fly var(--hg-motion-route) var(--hg-motion-glide) backwards;
}
.hg-course-head {
  position: absolute;
  left: -5px;
  top: -4px;
  width: 0;
  height: 0;
  border-top: 5px solid transparent;
  border-bottom: 5px solid transparent;
  border-left: 9px solid var(--hg-accent);
}
@keyframes hg-course-draw {
  from {
    transform: scaleX(0);
  }
  to {
    transform: scaleX(1);
  }
}
@keyframes hg-course-fly {
  from {
    transform: translateX(0);
  }
  to {
    transform: translateX(100%);
  }
}
@keyframes hg-course-fade {
  0%,
  70% {
    opacity: 1;
  }
  100% {
    opacity: 0;
  }
}
.hg-page {
  animation: hg-page-in 200ms var(--hg-motion-easing) backwards;
}
@keyframes hg-page-in {
  from {
    opacity: 0;
    transform: translateY(4px);
  }
}
@media (prefers-reduced-motion: reduce) {
  .hg-course {
    display: none;
  }
  .hg-page {
    animation: none;
  }
}

@media (max-width: 72rem) {
  .hg-rail-kbd {
    display: none;
  }
}

/* Mid-size screens: the rail keeps only its icons; names show as hints and to screen readers. */
@media (max-width: 72rem) and (min-width: 44.01rem) {
  .hg-shell {
    grid-template-columns: 4.5rem minmax(0, 1fr);
  }
  .hg-rail {
    padding-inline: var(--hg-space-2);
    align-items: center;
  }
  .hg-rail-brand {
    padding: var(--hg-space-1) 0;
  }
  .hg-rail-brand :deep(.hg-brand-name),
  .hg-rail-label {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
  }
  .hg-rail-item {
    justify-content: center;
    width: 3rem;
    min-height: 2.75rem;
    padding: 0;
  }
  .hg-rail-nav .hg-rail-item::before {
    left: calc(-1 * var(--hg-space-2));
  }
}

/* Phones: a slim bar at the top, the navigation in a bar along the bottom within thumb reach. */
@media (max-width: 44rem) {
  .hg-shell {
    display: block;
  }
  .hg-rail {
    height: 3.25rem;
    flex-direction: row;
    align-items: center;
    gap: 0;
    padding: 0 var(--hg-space-2) 0 var(--hg-space-3);
  }
  .hg-rail::before {
    border-right: 0;
    border-bottom: 1px solid var(--hg-glass-edge);
  }
  .hg-rail-brand {
    padding: 0;
  }
  .hg-rail-tools {
    margin: 0 0 0 auto;
    padding: 0;
    border: 0;
    display: flex;
    gap: 0;
  }
  .hg-rail-tools .hg-rail-label {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
  }
  .hg-rail-tools .hg-rail-item {
    width: 2.75rem;
    min-height: 2.75rem;
    justify-content: center;
    padding: 0;
  }
  .hg-rail-nav {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 5;
    display: flex;
    gap: 0;
    padding: 0 var(--hg-space-1) env(safe-area-inset-bottom);
    overflow-x: auto;
    background: var(--hg-glass);
    border-top: 1px solid var(--hg-glass-edge);
    -webkit-backdrop-filter: blur(14px) saturate(1.2);
    backdrop-filter: blur(14px) saturate(1.2);
    scrollbar-width: none;
  }
  .hg-rail-nav .hg-rail-item {
    flex: 1 0 4rem;
    flex-direction: column;
    justify-content: center;
    gap: 0.15rem;
    min-height: 3.5rem;
    padding: 0 var(--hg-space-1);
    font-size: var(--hg-size-xs);
    text-align: center;
  }
  .hg-rail-nav .hg-rail-item:hover {
    background: transparent;
  }
  .hg-rail-nav .hg-rail-item::before {
    left: 25%;
    right: 25%;
    top: 0;
    bottom: auto;
    width: auto;
    height: 2px;
    transform: scaleX(0);
  }
  .hg-rail-nav .hg-rail-item.router-link-exact-active::before,
  .hg-rail-nav .hg-rail-item.is-section::before {
    transform: scaleX(1);
  }
  .hg-rail-nav .hg-rail-item.router-link-exact-active,
  .hg-rail-nav .hg-rail-item.is-section {
    background: transparent;
  }
  .hg-shell-main {
    padding: var(--hg-space-5) var(--hg-space-4) calc(5.5rem + env(safe-area-inset-bottom));
  }
  .hg-course {
    left: var(--hg-space-4);
    right: var(--hg-space-4);
  }
}
</style>
