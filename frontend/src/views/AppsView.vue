<script setup lang="ts">
import {
  type CatalogApp,
  catalogApp,
  catalogApps,
  type ProjectView,
  addCopy,
  navCopy,
} from '@hangar/shared'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppPlate from '../components/apps/AppPlate.vue'
import AppTile from '../components/apps/AppTile.vue'
import {
  CATEGORIES,
  CATEGORY_ORDER,
  type CategoryId,
  CODE_SYMBOL,
  COMPOSE_SYMBOL,
  MOVE_SYMBOL,
  IMAGE_HUE,
  IMAGE_SYMBOL,
  matchesQuery,
  NEED_FILTERS,
  needsNothing,
  needsOf,
  RECOMMENDED,
} from '../components/apps/catalog.ts'
import PageHeader from '../components/PageHeader.vue'
import { useDocumentTitle } from '../composables/useDocumentTitle.ts'
import { IS_SITE } from '../demo/mode.ts'
import { useProjectsStore } from '../stores/projects.ts'
import { useSessionStore } from '../stores/session.ts'
import { BaseButton, BaseIcon, BaseMessage } from '../ui/index.ts'

// The catalog (D42, D43): browse by category, search, and filter by who can install an app and
// what it needs. The choices live in the address (?q=&category=&only=), so Back returns to them.
useDocumentTitle('Apps')
const route = useRoute()
const router = useRouter()
const projects = useProjectsStore()
const session = useSessionStore()
void projects.ensureLoaded().catch(() => {})

/** Apps that read a folder or use hardware are an admin's to install (the server enforces it). */
const locked = (app: CatalogApp) => app.tier !== 'standard' && !session.isAdmin
const installedOf = computed(() => {
  const map = new Map<string, ProjectView[]>()
  for (const p of projects.projects) {
    if (!p.catalogId) continue
    map.set(p.catalogId, [...(map.get(p.catalogId) ?? []), p])
  }
  return map
})
const installedNames = (id: string) => (installedOf.value.get(id) ?? []).map((p) => p.name)
/** A running install's own icon (D45); the tour has no real apps to ask. */
function iconOf(id: string): string | null {
  if (IS_SITE) return null
  const live = (installedOf.value.get(id) ?? []).find(
    (p) => p.current && p.desiredState === 'running' && p.web && p.url,
  )
  return live ? `/api/projects/${live.id}/icon` : null
}

// Filters, read from and written to the address.

type Only = 'anyone' | 'easy' | 'installed' | (typeof NEED_FILTERS)[number]['id']
const ONLY_VALUES = new Set<string>([
  'anyone',
  'easy',
  'installed',
  ...NEED_FILTERS.map((f) => f.id),
])
const str = (v: unknown) => (typeof v === 'string' ? v : '')
const query = ref(str(route.query.q))
const category = ref<CategoryId | null>(
  str(route.query.category) in CATEGORIES ? (str(route.query.category) as CategoryId) : null,
)
const only = ref<Set<Only>>(
  new Set(
    str(route.query.only)
      .split(',')
      .filter((v) => ONLY_VALUES.has(v)) as Only[],
  ),
)
watch([query, category, only], () => {
  const next = {
    ...(query.value.trim() ? { q: query.value.trim() } : {}),
    ...(category.value ? { category: category.value } : {}),
    ...(only.value.size ? { only: [...only.value].join(',') } : {}),
  }
  void router.replace({ query: next })
})
function toggle(value: Only) {
  const next = new Set(only.value)
  if (next.has(value)) next.delete(value)
  else next.add(value)
  only.value = next
}
function clearAll() {
  query.value = ''
  category.value = null
  only.value = new Set()
}

const needFilters = computed(() => NEED_FILTERS.filter((f) => only.value.has(f.id)))
/** Everything but the category: the index counts what each category would show. */
function passes(app: CatalogApp): boolean {
  if (!matchesQuery(app, query.value)) return false
  if (only.value.has('anyone') && app.tier !== 'standard') return false
  if (only.value.has('easy') && !needsNothing(app)) return false
  if (only.value.has('installed') && !installedOf.value.has(app.id)) return false
  if (needFilters.value.length) {
    const needs = new Set(needsOf(app).map((n) => n.id))
    if (!needFilters.value.some((f) => needs.has(f.id))) return false
  }
  return true
}
const passing = computed(() => catalogApps().filter(passes))
const countIn = (id: CategoryId) => passing.value.filter((a) => a.category === id).length
const shown = computed(() =>
  category.value ? passing.value.filter((a) => a.category === category.value) : passing.value,
)
/** Browsing: no search or filter, so the page shows recommendations and every category. */
const browsing = computed(() => !query.value.trim() && !only.value.size && !category.value)
const filtered = computed(() => Boolean(query.value.trim() || only.value.size))
const sections = computed(() =>
  (category.value ? [category.value] : CATEGORY_ORDER)
    .map((id) => ({ id, info: CATEGORIES[id], apps: shown.value.filter((a) => a.category === id) }))
    .filter((s) => s.apps.length),
)
const recommended = computed(() =>
  RECOMMENDED.map((id) => catalogApp(id))
    .filter((a): a is CatalogApp => Boolean(a) && !installedOf.value.has(a!.id))
    .slice(0, 4),
)
const resultLine = computed(() => {
  const n = shown.value.length
  const apps = `${n} ${n === 1 ? 'app' : 'apps'}`
  if (!filtered.value)
    return category.value ? `${apps} in ${CATEGORIES[category.value].label}` : apps
  return n ? `${apps} match` : 'No app matches'
})

// "/" jumps to the search, as on most catalogs.
const search = ref<HTMLInputElement | null>(null)
function onKey(e: KeyboardEvent) {
  if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
  const target = e.target as HTMLElement | null
  if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
  e.preventDefault()
  search.value?.focus()
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <PageHeader
    help="catalog"
    :title="navCopy.apps"
    subtitle="Ready-made apps for this server. Each one stays private to your devices unless you choose to make it public."
    :crumbs="[{ label: addCopy.title, to: { name: 'add' } }]"
  />

  <div class="hg-catalog">
    <nav class="hg-catalog-index" aria-label="Categories">
      <ul>
        <li>
          <button
            type="button"
            class="hg-index-item"
            :aria-pressed="category === null"
            @click="category = null"
          >
            <span>All apps</span>
            <span class="hg-index-count">{{ passing.length }}</span>
          </button>
        </li>
        <li v-for="id in CATEGORY_ORDER" :key="id">
          <button
            type="button"
            class="hg-index-item"
            :class="{ 'is-empty': !countIn(id) && category !== id }"
            :aria-pressed="category === id"
            @click="category = category === id ? null : id"
          >
            <svg class="hg-index-symbol" viewBox="0 0 24 24" aria-hidden="true">
              <path :d="CATEGORIES[id].symbol" />
            </svg>
            <span>{{ CATEGORIES[id].label }}</span>
            <span class="hg-index-count">{{ countIn(id) }}</span>
          </button>
        </li>
        <li class="hg-index-image">
          <RouterLink :to="{ name: 'publish' }" class="hg-index-item">
            <svg class="hg-index-symbol" viewBox="0 0 24 24" aria-hidden="true">
              <path :d="CODE_SYMBOL" />
            </svg>
            <span>Deploy from GitHub</span>
          </RouterLink>
        </li>
        <li v-if="session.isAdmin" class="hg-index-image">
          <RouterLink :to="{ name: 'app-install', params: { id: 'image' } }" class="hg-index-item">
            <svg class="hg-index-symbol" viewBox="0 0 24 24" aria-hidden="true">
              <path :d="IMAGE_SYMBOL" />
            </svg>
            <span>Run any image</span>
          </RouterLink>
        </li>
        <li v-if="session.isAdmin" class="hg-index-image">
          <RouterLink :to="{ name: 'compose-import' }" class="hg-index-item">
            <svg class="hg-index-symbol" viewBox="0 0 24 24" aria-hidden="true">
              <path :d="COMPOSE_SYMBOL" />
            </svg>
            <span>Import a compose file</span>
          </RouterLink>
        </li>
        <li v-if="session.isAdmin" class="hg-index-image">
          <RouterLink :to="{ name: 'move-import' }" class="hg-index-item">
            <svg class="hg-index-symbol" viewBox="0 0 24 24" aria-hidden="true">
              <path :d="MOVE_SYMBOL" />
            </svg>
            <span>Bring in an app</span>
          </RouterLink>
        </li>
      </ul>
    </nav>

    <div class="hg-catalog-main">
      <BaseMessage v-if="session.isAdmin && session.localCatalogProblems.length" tone="warn">
        Some of this server’s own app manifests were left out:
        <span v-for="p in session.localCatalogProblems" :key="p.file" class="hg-catalog-problem">
          catalog.d/{{ p.file }} {{ p.message }}.
        </span>
      </BaseMessage>
      <div class="hg-catalog-tools">
        <label class="hg-search">
          <span class="hg-visually-hidden">Search apps</span>
          <svg viewBox="0 0 24 24" aria-hidden="true" class="hg-search-icon">
            <path d="M10.5 4a6.5 6.5 0 1 0 0 13a6.5 6.5 0 1 0 0-13z M15.5 15.5L20 20" />
          </svg>
          <input
            ref="search"
            v-model="query"
            type="search"
            placeholder="Search, like photos or recipes"
            autocomplete="off"
            spellcheck="false"
            aria-describedby="hg-catalog-results"
          />
          <kbd aria-hidden="true">/</kbd>
        </label>
        <div class="hg-filters">
          <span id="hg-show-label" class="hg-filters-label">Show</span>
          <span class="hg-filters-row" role="group" aria-labelledby="hg-show-label">
            <button
              type="button"
              class="hg-chip"
              :aria-pressed="only.has('anyone')"
              @click="toggle('anyone')"
            >
              Anyone can install
            </button>
            <button
              type="button"
              class="hg-chip"
              :aria-pressed="only.has('easy')"
              @click="toggle('easy')"
            >
              Nothing to set up
            </button>
            <button
              type="button"
              class="hg-chip"
              :aria-pressed="only.has('installed')"
              @click="toggle('installed')"
            >
              Installed
            </button>
          </span>
          <span id="hg-needs-label" class="hg-filters-label">Needs</span>
          <span class="hg-filters-row" role="group" aria-labelledby="hg-needs-label">
            <button
              v-for="f in NEED_FILTERS"
              :key="f.id"
              type="button"
              class="hg-chip"
              :aria-pressed="only.has(f.id)"
              @click="toggle(f.id)"
            >
              {{ f.label }}
            </button>
          </span>
        </div>
      </div>

      <p id="hg-catalog-results" class="hg-catalog-results" aria-live="polite">
        <span>{{ resultLine }}</span>
        <button v-if="!browsing" type="button" class="hg-link-button" @click="clearAll">
          Show all apps
        </button>
      </p>

      <section
        v-if="browsing && recommended.length"
        class="hg-featured"
        aria-labelledby="hg-featured-title"
      >
        <h2 id="hg-featured-title" class="hg-section-title">Good first installs</h2>
        <p class="hg-section-blurb">Each one replaces a cloud service many households pay for.</p>
        <div class="hg-featured-grid">
          <AppTile
            v-for="app in recommended"
            :key="app.id"
            :app="app"
            :locked="locked(app)"
            feature
          />
        </div>
      </section>

      <template v-if="shown.length">
        <section
          v-for="section in sections"
          :key="section.id"
          class="hg-section"
          :aria-labelledby="`hg-cat-${section.id}`"
        >
          <header class="hg-section-head">
            <h2 :id="`hg-cat-${section.id}`" class="hg-section-title">
              {{ section.info.label }}
            </h2>
            <p class="hg-section-blurb">{{ section.info.blurb }}</p>
          </header>
          <ul class="hg-grid">
            <li v-for="app in section.apps" :key="app.id">
              <AppTile
                :app="app"
                :installed="installedNames(app.id)"
                :locked="locked(app)"
                :icon="iconOf(app.id)"
              />
            </li>
          </ul>
        </section>
      </template>

      <div v-else class="hg-catalog-empty">
        <p class="hg-section-title">Nothing here matches.</p>
        <p class="hg-muted">
          Try fewer words or filters.
          <template v-if="session.isAdmin">
            If the app you want is not in the catalog, you can run its published image.
          </template>
        </p>
        <div class="hg-catalog-empty-actions">
          <BaseButton variant="primary" label="Show all apps" @click="clearAll" />
          <RouterLink
            v-if="session.isAdmin"
            v-slot="{ navigate }"
            :to="{ name: 'app-install', params: { id: 'image' } }"
            custom
          >
            <BaseButton label="Run any image" @click="navigate" />
          </RouterLink>
        </div>
      </div>

      <RouterLink
        v-if="session.isAdmin && shown.length"
        :to="{ name: 'app-install', params: { id: 'image' } }"
        class="hg-any-image"
      >
        <AppPlate :hue="IMAGE_HUE" :glyph="IMAGE_SYMBOL" size="md" />
        <span class="hg-any-image-text">
          <span class="hg-any-image-title">Run any image</span>
          <span class="hg-muted"
            >Not in the catalog? Run a published Docker image by name, like ghcr.io/owner/app:1.2,
            with storage that survives updates.</span
          >
        </span>
        <BaseIcon name="chevron" :size="18" class="hg-any-image-go" />
      </RouterLink>

      <p class="hg-muted hg-catalog-more">
        Missing something? See what is planned on the
        <a
          href="https://github.com/bduffaut/Hangar/blob/main/docs/ROADMAP.md"
          target="_blank"
          rel="noopener"
          >roadmap</a
        >.
      </p>
    </div>
  </div>
</template>

<style scoped>
.hg-catalog-problem {
  display: block;
  font-family: var(--hg-mono);
}
.hg-catalog {
  display: grid;
  grid-template-columns: 13rem minmax(0, 1fr);
  gap: var(--hg-space-6);
  align-items: start;
}

/* The category index: a column on wide screens, a scrolling row on narrow ones. */
.hg-catalog-index {
  position: sticky;
  top: var(--hg-space-5);
}
.hg-catalog-index ul {
  display: grid;
  gap: 1px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.hg-index-item {
  display: flex;
  align-items: center;
  gap: var(--hg-space-2);
  width: 100%;
  min-height: 2.5rem;
  padding: var(--hg-space-2) var(--hg-space-3);
  border: 0;
  border-left: 2px solid transparent;
  background: none;
  color: var(--hg-ink-muted);
  font: inherit;
  font-size: var(--hg-size-base);
  text-align: left;
  text-decoration: none;
  cursor: pointer;
}
.hg-index-item:hover {
  color: var(--hg-ink);
  background: color-mix(in srgb, var(--hg-raised) 55%, transparent);
}
.hg-index-item[aria-pressed='true'] {
  border-left-color: var(--hg-accent);
  background: color-mix(in srgb, var(--hg-raised) 80%, transparent);
  color: var(--hg-ink);
  font-weight: var(--hg-weight-bold);
}
.hg-index-item[aria-pressed='true']:hover {
  background: var(--hg-raised);
}
.hg-index-item:focus-visible {
  outline: 2px solid var(--hg-accent);
  outline-offset: -2px;
}
.hg-index-item.is-empty {
  opacity: 0.55;
}
.hg-index-symbol {
  width: 1.05rem;
  height: 1.05rem;
  flex: none;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.hg-index-count {
  margin-left: auto;
  font-variant-numeric: tabular-nums;
  font-size: var(--hg-size-xs);
}
.hg-index-image {
  margin-top: var(--hg-space-3);
  padding-top: var(--hg-space-3);
  border-top: 1px solid var(--hg-line);
}
/* The ways to bring your own app sit together, under one line. */
.hg-index-image + .hg-index-image {
  margin-top: 0;
  padding-top: 0;
  border-top: 0;
}

.hg-catalog-main {
  display: grid;
  gap: var(--hg-space-5);
  min-width: 0;
}

/* Search and filters */
.hg-catalog-tools {
  display: grid;
  gap: var(--hg-space-3);
}
.hg-search {
  position: relative;
  display: flex;
  align-items: center;
  max-width: 34rem;
}
.hg-search input {
  width: 100%;
  min-height: 2.875rem;
  padding: 0 2.75rem 0 2.75rem;
  border: 1px solid var(--hg-glass-edge);
  border-radius: var(--hg-radius-sm);
  background: var(--hg-glass);
  color: var(--hg-ink);
  font: inherit;
  font-size: var(--hg-size-base);
  -webkit-backdrop-filter: blur(10px);
  backdrop-filter: blur(10px);
}
.hg-search input::placeholder {
  color: var(--hg-ink-muted);
}
.hg-search input:focus-visible {
  outline: 2px solid var(--hg-accent);
  outline-offset: 1px;
}
.hg-search-icon {
  position: absolute;
  left: 0.9rem;
  width: 1.15rem;
  height: 1.15rem;
  fill: none;
  stroke: var(--hg-ink-muted);
  stroke-width: 1.7;
  stroke-linecap: round;
  pointer-events: none;
  /* Above the input, whose blur makes it a layer of its own. */
  z-index: 1;
}
.hg-search kbd {
  position: absolute;
  right: 0.75rem;
  padding: 0 0.4rem;
  border: 1px solid var(--hg-line);
  border-radius: var(--hg-radius-sm);
  font-family: var(--hg-mono);
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
  pointer-events: none;
}
.hg-search input:not(:placeholder-shown) ~ kbd {
  display: none;
}
/* Two labeled rows: what to show, and what the apps need. The labels share a column. */
.hg-filters {
  display: grid;
  grid-template-columns: auto 1fr;
  align-items: start;
  gap: var(--hg-space-2) var(--hg-space-3);
}
.hg-filters-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--hg-space-2);
}
.hg-filters-label {
  padding-top: 0.45rem;
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
}
.hg-chip {
  min-height: 2rem;
  padding: 0 var(--hg-space-3);
  border: 1px solid var(--hg-glass-edge);
  border-radius: var(--hg-radius-sm);
  background: color-mix(in srgb, var(--hg-panel) 70%, transparent);
  color: var(--hg-ink);
  font: inherit;
  font-size: var(--hg-size-sm);
  cursor: pointer;
}
.hg-chip:hover {
  border-color: var(--hg-ink-muted);
}
.hg-chip[aria-pressed='true'] {
  border-color: var(--hg-accent);
  background: color-mix(in srgb, var(--hg-accent) 16%, var(--hg-panel));
}
.hg-chip[aria-pressed='true']:hover {
  background: color-mix(in srgb, var(--hg-accent) 24%, var(--hg-panel));
}
.hg-chip[aria-pressed='true']::before {
  content: '';
  display: inline-block;
  width: 0.45rem;
  height: 0.45rem;
  margin-right: 0.45rem;
  vertical-align: 0.08em;
  background: var(--hg-accent);
  transform: rotate(45deg);
}
.hg-chip:focus-visible,
.hg-link-button:focus-visible {
  outline: 2px solid var(--hg-accent);
  outline-offset: 2px;
}
.hg-catalog-results {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--hg-space-3);
  margin: 0;
  font-size: var(--hg-size-sm);
  color: var(--hg-ink-muted);
}
.hg-link-button {
  padding: 0;
  border: 0;
  background: none;
  color: var(--hg-link);
  font: inherit;
  text-decoration: underline;
  text-underline-offset: 0.2em;
  cursor: pointer;
}

/* Sections */
.hg-section,
.hg-featured {
  display: grid;
  gap: var(--hg-space-3);
}
.hg-section {
  padding-top: var(--hg-space-3);
}
.hg-section-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--hg-space-1) var(--hg-space-4);
  padding-bottom: var(--hg-space-2);
  border-bottom: 1px solid var(--hg-line);
}
.hg-section-title {
  margin: 0;
  font-family: var(--hg-display);
  font-weight: var(--hg-weight-semibold);
  font-size: var(--hg-size-xl);
  line-height: var(--hg-lh-tight);
  letter-spacing: -0.01em;
}
.hg-section-blurb {
  margin: 0;
  font-size: var(--hg-size-base);
  color: var(--hg-ink-muted);
}
.hg-featured > .hg-section-blurb {
  margin-top: calc(var(--hg-space-2) * -1);
}
.hg-featured-grid {
  display: grid;
  /* Four picks: two by two, or one row of four on very wide screens, never one left alone. */
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--hg-space-4);
}
@media (min-width: 110rem) {
  .hg-featured-grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
.hg-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(15.5rem, 1fr));
  gap: var(--hg-space-3);
  margin: 0;
  padding: 0;
  list-style: none;
}
.hg-grid > li {
  display: grid;
}

.hg-catalog-empty {
  display: grid;
  gap: var(--hg-space-3);
  justify-items: start;
  padding: var(--hg-space-6) 0;
}
.hg-catalog-empty p {
  margin: 0;
}
.hg-catalog-empty-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--hg-space-2);
}

.hg-any-image {
  display: flex;
  align-items: center;
  gap: var(--hg-space-4);
  margin-top: var(--hg-space-3);
  padding: var(--hg-space-4);
  border: 1px dashed var(--hg-glass-edge);
  border-radius: var(--hg-radius-sm);
  color: var(--hg-ink);
  text-decoration: none;
  font-size: var(--hg-size-sm);
}
.hg-any-image:hover {
  border-color: var(--hg-accent);
}
.hg-any-image:focus-visible {
  outline: 2px solid var(--hg-accent);
  outline-offset: 2px;
}
.hg-any-image-text {
  display: grid;
  gap: 0.2rem;
}
.hg-any-image-title {
  font-family: var(--hg-display);
  font-weight: var(--hg-weight-semibold);
  font-size: var(--hg-size-lg);
}
.hg-any-image-go {
  margin-left: auto;
  flex: none;
  color: var(--hg-ink-muted);
}
.hg-catalog-more {
  margin: 0;
  font-size: var(--hg-size-base);
}

/* Narrower: the index becomes a row of categories above the results. */
@media (max-width: 60rem) {
  .hg-catalog {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--hg-space-4);
  }
  .hg-catalog-index {
    position: static;
    margin-inline: calc(var(--hg-space-4) * -1);
    overflow-x: auto;
    scrollbar-width: none;
  }
  .hg-catalog-index ul {
    display: flex;
    gap: var(--hg-space-1);
    padding-inline: var(--hg-space-4);
    width: max-content;
  }
  .hg-index-item {
    min-height: 2.75rem;
    border-left: 0;
    border-bottom: 2px solid transparent;
    white-space: nowrap;
  }
  .hg-index-item[aria-pressed='true'] {
    border-bottom-color: var(--hg-accent);
  }
  .hg-index-item.is-empty {
    display: none;
  }
  .hg-index-image {
    margin: 0;
    padding: 0;
    border: 0;
  }
  .hg-index-count {
    margin-left: var(--hg-space-1);
  }
}

@media (max-width: 44rem) {
  /* One scrolling row of filters, so the apps start high on the screen. */
  .hg-filters {
    display: flex;
    align-items: center;
    gap: var(--hg-space-2);
    margin-inline: calc(var(--hg-space-4) * -1);
    padding-inline: var(--hg-space-4);
    overflow-x: auto;
    scrollbar-width: none;
  }
  .hg-filters-row {
    flex-wrap: nowrap;
  }
  .hg-filters-label {
    padding: 0 0 0 var(--hg-space-2);
    white-space: nowrap;
  }
  .hg-filters-label:first-child {
    display: none;
  }
  .hg-search kbd {
    display: none;
  }
  .hg-search input {
    padding-right: var(--hg-space-3);
  }
  .hg-chip {
    min-height: 2.75rem;
    white-space: nowrap;
  }
  .hg-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  /* Recommendations slide sideways instead of filling the first screens. */
  .hg-featured-grid {
    grid-template-columns: none;
    grid-auto-flow: column;
    grid-auto-columns: 82%;
    gap: var(--hg-space-3);
    margin-inline: calc(var(--hg-space-4) * -1);
    padding-inline: var(--hg-space-4);
    overflow-x: auto;
    scroll-snap-type: x mandatory;
    scroll-padding-inline: var(--hg-space-4);
    scrollbar-width: none;
  }
  .hg-featured-grid > * {
    scroll-snap-align: start;
  }
  .hg-any-image-go {
    display: none;
  }
}
</style>
