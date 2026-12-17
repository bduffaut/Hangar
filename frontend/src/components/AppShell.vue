<script setup lang="ts">
// The app frame: a side nav on the left (a bottom bar and a slim top bar on phones), and the page
// to its right on the plain canvas (D94). Each navigation fades the page in.
import { alertsCopy, helpCopy, menuCopy, navCopy, paletteCopy } from '@hangar/shared'
import {
  computed,
  defineAsyncComponent,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
  watchEffect,
} from 'vue'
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
import ConnectionBanner from './ConnectionBanner.vue'
import PageErrorBoundary from './PageErrorBoundary.vue'
import { useHelp } from '../composables/useHelp.ts'
import { useTour } from '../composables/useTour.ts'

const session = useSessionStore()
const modules = useModulesStore()
const live = useLiveStore()
const projects = useProjectsStore()
/** The first-steps checklist, until there is an app. */
const showStart = computed(() => projects.loaded && projects.projects.length === 0)
const router = useRouter()
const route = useRoute()
/** An app's pages belong under Your apps; every way of adding one under Add an app. */
const inProjects = computed(() => ['project', 'deployment'].includes(String(route.name)))
const inAdd = computed(() =>
  ['publish', 'new-project', 'apps', 'app-install', 'compose-import', 'move-import'].includes(
    String(route.name),
  ),
)
const theme = useTheme()
const help = useHelp()
// Loaded the first time someone opens Help, with its snippets.
const HelpPanel = defineAsyncComponent(() => import('./HelpPanel.vue'))
// Search, Alerts and the tour load the first time they open, and then stay, so the first page
// carries less. Each stays mounted after that so it can hand focus back when it closes.
const CommandPalette = defineAsyncComponent(() => import('./CommandPalette.vue'))
const AlertsDialog = defineAsyncComponent(() => import('./alerts/AlertsDialog.vue'))
const TourOverlay = defineAsyncComponent(() => import('./TourOverlay.vue'))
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

// The command palette (Ctrl K or ⌘K): every page, app, setting and Guide chapter by name.
const paletteOpen = ref(false)
const tourState = useTour()
const used = ref({ palette: false, alerts: false, tour: false })
watchEffect(() => {
  if (paletteOpen.value) used.value.palette = true
  if (alertsOpen.value) used.value.alerts = true
  if (tourState.current.value) used.value.tour = true
})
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
    keywords: 'publish deploy new project github install catalog',
    to: { name: 'add' },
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
  /** Also in the bar along the bottom on phones; the rest is under Menu. */
  phone?: boolean
  /** Current only when `section` says so (two items on one page). */
  only?: boolean
  /** Route params, for a link into a section of a page. */
  params?: Record<string, string>
}
interface NavGroup {
  id: string
  label?: string
  items: NavItem[]
}
const present = <T,>(list: (T | false | undefined)[]) => list.filter((x): x is T => Boolean(x))
/** Module pages (D77) that this dashboard has a view for, by route name. */
const modulePage = (route: string): NavItem | null => {
  const page = modules.pages.find((p) => MODULE_ROUTES[p.path] === route)
  return page ? { to: route, label: page.title, icon: page.icon as IconName } : null
}
// The side nav in groups of a few (D94): Overview, Apps, Server, Team, Help.
const groups = computed<NavGroup[]>(() =>
  present<NavGroup>([
    {
      id: 'top',
      items: present<NavItem>([
        { to: 'home', label: navCopy.overview, icon: 'home', phone: true },
        showStart.value && { to: 'start', label: navCopy.getStarted, icon: 'flag' },
      ]),
    },
    {
      id: 'apps',
      label: navCopy.groups.apps,
      items: [
        {
          to: 'projects',
          label: navCopy.projects,
          icon: 'grid',
          section: inProjects.value,
          phone: true,
        },
        {
          to: 'add',
          label: navCopy.addApp,
          icon: 'plus',
          tour: 'publish',
          section: inAdd.value,
          phone: true,
        },
      ],
    },
    {
      id: 'server',
      label: navCopy.groups.server,
      items: present<NavItem>([
        modulePage('instruments') ?? false,
        modulePage('radar') ?? false,
        !!modulePage('cluster') && {
          ...modulePage('cluster')!,
          section: route.name === 'terminal',
        },
        session.isAdmin && {
          to: 'settings',
          params: { section: 'backups' },
          label: navCopy.backups,
          icon: 'database',
          only: true,
          section: route.name === 'settings' && route.params.section === 'backups',
        },
        session.isAdmin && {
          to: 'settings',
          label: navCopy.settings,
          icon: 'settings',
          only: true,
          section: route.name === 'settings' && route.params.section !== 'backups',
        },
      ]),
    },
    session.isAdmin && {
      id: 'team',
      label: navCopy.groups.team,
      items: [{ to: 'users', label: navCopy.users, icon: 'people' }],
    },
    {
      id: 'help',
      label: navCopy.groups.help,
      items: [{ to: 'guide', label: navCopy.guide, icon: 'book', tour: 'guide', phone: true }],
    },
  ]).filter((group) => group.items.length > 0),
)
/** Every place in the menu, for the command palette. */
const nav = computed<NavItem[]>(() => groups.value.flatMap((group) => group.items))
const navKey = (item: NavItem) => `${item.to}:${item.params?.section ?? ''}`
const isCurrent = (item: NavItem) =>
  item.only ? Boolean(item.section) : Boolean(item.section) || route.name === item.to

// Phones: the bar along the bottom holds the four places used most, and Menu opens the rest.
const menuOpen = ref(false)
watch(
  () => route.fullPath,
  () => (menuOpen.value = false),
)
function onMenuKey(event: KeyboardEvent) {
  if (event.key === 'Escape' && menuOpen.value) menuOpen.value = false
}
onMounted(() => window.addEventListener('keydown', onMenuKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onMenuKey))

const themes: { value: ThemePreference; icon: IconName; label: string }[] = [
  { value: 'dark', icon: 'moon', label: navCopy.themeDark },
  { value: 'light', icon: 'sun', label: navCopy.themeLight },
  { value: 'system', icon: 'monitor', label: navCopy.themeSystem },
]
function cycleTheme() {
  const index = themes.findIndex((t) => t.value === theme.preference.value)
  theme.setPreference(themes[(index + 1) % themes.length]!.value)
}

const liveLabel = computed(() => (live.connected ? navCopy.liveLong : navCopy.reconnectingLong))

/** The page fades in again only when it is a different page, not a different tab of one. */
const pageKey = computed(() => String(route.name ?? route.path))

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
        <div
          v-for="group in groups"
          :key="group.id"
          class="hg-rail-group"
          :role="group.label ? 'group' : undefined"
          :aria-labelledby="group.label ? `nav-${group.id}` : undefined"
        >
          <span v-if="group.label" :id="`nav-${group.id}`" class="hg-rail-heading">{{
            group.label
          }}</span>
          <RouterLink
            v-for="item in group.items"
            :key="navKey(item)"
            :to="{ name: item.to, params: item.params }"
            class="hg-rail-item"
            :class="{ 'is-section': isCurrent(item), 'is-phone': item.phone }"
            :aria-current="isCurrent(item) ? 'page' : undefined"
            :data-tour="item.tour"
          >
            <BaseIcon :name="item.icon" :size="19" />
            <span class="hg-rail-label">{{ item.label }}</span>
          </RouterLink>
        </div>
        <button
          type="button"
          class="hg-rail-item hg-rail-menu is-phone"
          :aria-expanded="menuOpen"
          aria-controls="hg-phone-menu"
          @click="menuOpen = !menuOpen"
        >
          <BaseIcon name="layout" :size="19" />
          <span class="hg-rail-label">{{ menuCopy.open }}</span>
        </button>
      </nav>

      <div class="hg-rail-tools">
        <button
          type="button"
          class="hg-rail-item"
          :aria-label="helpCopy.open"
          aria-controls="hg-help"
          :aria-expanded="help.open.value"
          @click="help.toggle($event.currentTarget)"
        >
          <BaseIcon name="help" :size="19" />
          <span class="hg-rail-label" aria-hidden="true">{{ helpCopy.open }}</span>
        </button>
        <button
          type="button"
          class="hg-rail-item"
          :aria-keyshortcuts="isMac ? 'Meta+K' : 'Control+K'"
          aria-haspopup="dialog"
          @click="paletteOpen = true"
        >
          <BaseIcon name="search" :size="19" />
          <span class="hg-rail-label">{{ paletteCopy.rail }}</span>
          <kbd class="hg-rail-kbd">{{ paletteShortcut }}</kbd>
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
          :aria-haspopup="'dialog'"
          @click="alertsOpen = true"
        >
          <span class="hg-rail-bell">
            <BaseIcon name="bell" :size="19" />
            <span v-if="alertsState.unread.value" class="hg-rail-count">{{
              alertsState.unread.value > 9 ? '9+' : alertsState.unread.value
            }}</span>
          </span>
          <span class="hg-rail-label">{{ alertsCopy.title }}</span>
          <span v-if="alertsState.unread.value" class="hg-visually-hidden">{{
            alertsCopy.unreadSuffix
          }}</span>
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

    <!-- Phones: every place in the menu, in its groups, over the page. -->
    <div v-if="menuOpen" class="hg-phone-scrim" aria-hidden="true" @click="menuOpen = false" />
    <div
      v-if="menuOpen"
      id="hg-phone-menu"
      class="hg-phone-menu"
      role="dialog"
      aria-modal="true"
      :aria-label="menuCopy.title"
    >
      <div class="hg-phone-menu-head">
        <strong>{{ menuCopy.title }}</strong>
        <button
          type="button"
          class="hg-phone-menu-close"
          :aria-label="menuCopy.close"
          @click="menuOpen = false"
        >
          <BaseIcon name="x" :size="20" />
        </button>
      </div>
      <nav :aria-label="menuCopy.title">
        <div v-for="group in groups" :key="group.id" class="hg-phone-group">
          <span v-if="group.label" class="hg-rail-heading">{{ group.label }}</span>
          <RouterLink
            v-for="item in group.items"
            :key="navKey(item)"
            :to="{ name: item.to, params: item.params }"
            class="hg-phone-item"
            :aria-current="isCurrent(item) ? 'page' : undefined"
          >
            <BaseIcon :name="item.icon" :size="20" />
            {{ item.label }}
          </RouterLink>
        </div>
      </nav>
    </div>

    <div class="hg-shell-body">
      <ConnectionBanner />
      <DemoSignUp v-if="session.demo" />
      <main id="main" class="hg-shell-main" tabindex="-1">
        <div :key="pageKey" class="hg-page">
          <PageErrorBoundary><slot /></PageErrorBoundary>
        </div>
      </main>
    </div>
    <HelpPanel v-if="help.open.value" />
  </div>
  <TourOverlay v-if="used.tour" />
  <AlertsDialog v-if="used.alerts" v-model:visible="alertsOpen" />
  <CommandPalette
    v-if="used.palette"
    v-model:visible="paletteOpen"
    :nav="nav"
    :actions="paletteActions"
  />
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
  grid-template-columns: var(--hg-width-rail) minmax(0, 1fr) auto;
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
  gap: var(--hg-space-4);
  align-content: start;
  min-height: 0;
  overflow-y: auto;
  margin-inline: calc(-1 * var(--hg-space-3));
  padding-inline: var(--hg-space-3);
  scrollbar-width: thin;
}
.hg-rail-group {
  display: grid;
  gap: 2px;
}
.hg-rail-heading {
  padding: 0 var(--hg-space-3) var(--hg-space-1);
  color: var(--hg-ink-muted);
  font-size: var(--hg-size-sm);
  font-weight: var(--hg-weight-medium);
}
/* Menu lives only in the phone bar. */
.hg-rail-menu {
  display: none;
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
  font-size: var(--hg-size-base);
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
/* The current page is marked with the accent. */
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
.hg-rail-nav .hg-rail-item.is-section {
  color: var(--hg-ink);
  background: color-mix(in srgb, var(--hg-accent) 10%, transparent);
}
.hg-rail-nav .hg-rail-item.is-section::before {
  transform: scaleY(1);
}
.hg-rail-nav .hg-rail-item.is-section .hg-icon {
  color: var(--hg-accent);
}
.hg-rail-tools .hg-rail-item.router-link-active {
  color: var(--hg-ink);
}
.hg-rail-kbd {
  flex: none;
  margin-left: auto;
  white-space: nowrap;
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
  font-size: var(--hg-size-xs);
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
    grid-template-columns: 4.5rem minmax(0, 1fr) auto;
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
  .hg-rail-nav {
    gap: var(--hg-space-2);
    margin-inline: calc(-1 * var(--hg-space-2));
    padding-inline: var(--hg-space-2);
  }
  .hg-rail-heading {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
  }
  .hg-rail-group + .hg-rail-group {
    padding-top: var(--hg-space-2);
    border-top: 1px solid var(--hg-line);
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
    margin: 0;
    padding: 0 var(--hg-space-1) env(safe-area-inset-bottom);
    overflow: visible;
    background: var(--hg-glass);
    border-top: 1px solid var(--hg-glass-edge);
    -webkit-backdrop-filter: blur(14px) saturate(1.2);
    backdrop-filter: blur(14px) saturate(1.2);
    scrollbar-width: none;
  }
  .hg-rail-nav .hg-rail-group {
    display: contents;
  }
  .hg-rail-nav .hg-rail-heading,
  .hg-rail-nav .hg-rail-item:not(.is-phone) {
    display: none;
  }
  .hg-rail-menu {
    display: flex;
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
  .hg-rail-nav .hg-rail-item.is-section::before {
    transform: scaleX(1);
  }
  .hg-rail-nav .hg-rail-item.is-section {
    background: transparent;
  }
  .hg-shell-main {
    padding: var(--hg-space-5) var(--hg-space-4) calc(5.5rem + env(safe-area-inset-bottom));
  }
}

/* The phone menu: a sheet over the page with every place, in its groups. */
.hg-phone-scrim {
  position: fixed;
  inset: 0;
  z-index: 30;
  background: color-mix(in srgb, var(--hg-canvas) 60%, transparent);
}
.hg-phone-menu {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 31;
  max-height: 85dvh;
  overflow-y: auto;
  padding: var(--hg-space-4) var(--hg-space-4) calc(var(--hg-space-5) + env(safe-area-inset-bottom));
  border-top: 1px solid var(--hg-line);
  border-radius: var(--hg-radius-xl) var(--hg-radius-xl) 0 0;
  background: var(--hg-panel);
  box-shadow: var(--hg-shadow-3);
}
.hg-phone-menu-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--hg-space-3);
}
.hg-phone-menu-close {
  display: grid;
  place-items: center;
  width: 2.75rem;
  height: 2.75rem;
  border: 0;
  border-radius: var(--hg-radius-md);
  background: transparent;
  color: var(--hg-ink-muted);
  cursor: pointer;
}
.hg-phone-group {
  display: grid;
  gap: 2px;
  padding: var(--hg-space-2) 0;
}
.hg-phone-group + .hg-phone-group {
  border-top: 1px solid var(--hg-line);
}
.hg-phone-group .hg-rail-heading {
  padding-top: var(--hg-space-2);
}
.hg-phone-item {
  display: flex;
  align-items: center;
  gap: var(--hg-space-3);
  min-height: 2.75rem;
  padding: 0 var(--hg-space-3);
  border-radius: var(--hg-radius-md);
  color: var(--hg-ink);
  text-decoration: none;
}
.hg-phone-item[aria-current='page'] {
  background: color-mix(in srgb, var(--hg-accent) 10%, transparent);
}
.hg-phone-item[aria-current='page'] .hg-icon {
  color: var(--hg-accent);
}
</style>
