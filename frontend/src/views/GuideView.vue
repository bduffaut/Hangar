<script setup lang="ts">
import { guideCopy, helpCopy } from '@hangar/shared'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import GuideReader from '../components/GuideReader.vue'
import PageHeader from '../components/PageHeader.vue'
import { useHelp } from '../composables/useHelp.ts'
import { useTour } from '../composables/useTour.ts'
import { isDemo } from '../demo/mode.ts'
import { dashboardGuide, searchGuides } from '../lib/guides.ts'
import { BaseButton } from '../ui/index.ts'

// The Guide: the operations manual (docs/manual) first, then the setup and app guides
// (docs/guides), read in the dashboard with a search over all of it. On the site's tour it lives
// under /tour/guide, so links are made from wherever the route is.
const router = useRouter()
const route = useRoute()
const base = router.resolve({ name: 'guide' }).path.replace(/\/$/, '')
const groups = dashboardGuide(base)

const query = ref(typeof route.query.q === 'string' ? route.query.q : '')
const hits = computed(() => searchGuides(groups, query.value))
const searching = computed(() => query.value.trim().length > 0)

// Opening a result, or another page, ends the search.
watch(
  () => route.params.slug,
  () => (query.value = ''),
)

const tour = useTour()
const help = useHelp()
async function restartTour(event: MouseEvent) {
  if (!isDemo()) return help.show('tutorials', event.currentTarget)
  await router.push({ name: 'home' })
  tour.start()
}

// "/" jumps to the search, as on the catalog.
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

/** The query's words in a snippet, marked, with everything else escaped. */
function mark(text: string): { text: string; hit: boolean }[] {
  const words = query.value
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  if (words.length === 0) return [{ text, hit: false }]
  // Split on a group: the parts alternate between plain text and a matched word.
  const pattern = new RegExp(`(${words.join('|')})`, 'gi')
  return text
    .split(pattern)
    .map((part, i) => ({ text: part, hit: i % 2 === 1 }))
    .filter((part) => part.text)
}
</script>

<template>
  <div class="hg-guide-page">
    <PageHeader help="guide" as="p" :title="guideCopy.title" :subtitle="guideCopy.intro">
      <template #actions>
        <BaseButton
          icon="book"
          :label="isDemo() ? guideCopy.showTour : helpCopy.tutorials"
          @click="restartTour"
        />
      </template>
    </PageHeader>

    <label class="hg-search">
      <span class="hg-visually-hidden">{{ guideCopy.searchLabel }}</span>
      <svg viewBox="0 0 24 24" aria-hidden="true" class="hg-search-icon">
        <path d="M10.5 4a6.5 6.5 0 1 0 0 13a6.5 6.5 0 1 0 0-13z M15.5 15.5L20 20" />
      </svg>
      <input
        ref="search"
        v-model="query"
        type="search"
        :placeholder="guideCopy.searchPlaceholder"
        autocomplete="off"
        spellcheck="false"
        :aria-controls="searching ? 'hg-guide-results' : undefined"
      />
      <kbd aria-hidden="true">/</kbd>
    </label>

    <section
      v-if="searching"
      id="hg-guide-results"
      class="hg-guide-results"
      :aria-label="guideCopy.searchLabel"
    >
      <p class="hg-guide-count" role="status">{{ guideCopy.resultCount(hits.length) }}</p>
      <ol v-if="hits.length" class="hg-guide-hits">
        <li v-for="hit in hits" :key="`${hit.slug}#${hit.section?.id ?? ''}`">
          <RouterLink
            class="hg-guide-hit hg-glass"
            :to="{
              name: 'guide',
              params: { slug: hit.slug },
              hash: hit.section ? `#${hit.section.id}` : '',
            }"
            @click="query = ''"
          >
            <span class="hg-guide-hit-where">
              <strong>{{ hit.section?.title ?? hit.page }}</strong>
              <span v-if="hit.section" class="hg-muted"> in {{ hit.page }}</span>
            </span>
            <span class="hg-guide-hit-text">
              <template v-for="(part, i) in mark(hit.snippet)" :key="i">
                <mark v-if="part.hit">{{ part.text }}</mark>
                <template v-else>{{ part.text }}</template>
              </template>
            </span>
          </RouterLink>
        </li>
      </ol>
      <p v-else class="hg-muted">{{ guideCopy.noResults }}</p>
    </section>

    <GuideReader v-else :groups="groups" route-name="guide" :label="guideCopy.title" />
  </div>
</template>

<style scoped>
.hg-guide-page {
  --hg-reader-top: var(--hg-space-5);
}
@media (max-width: 44rem) {
  .hg-guide-page {
    --hg-bar: 3.25rem;
  }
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

.hg-guide-results {
  max-width: 50rem;
  padding: var(--hg-space-5) 0 6rem;
}
.hg-guide-count {
  margin: 0 0 var(--hg-space-4);
  font-size: var(--hg-size-sm);
  color: var(--hg-ink-muted);
}
.hg-guide-hits {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: var(--hg-space-3);
}
.hg-guide-hit {
  display: grid;
  gap: var(--hg-space-1);
  padding: var(--hg-space-4) var(--hg-space-5);
  color: var(--hg-ink);
  text-decoration: none;
  border-left: 2px solid transparent;
  transition: border-color var(--hg-motion-fast) var(--hg-motion-easing);
}
.hg-guide-hit:hover,
.hg-guide-hit:focus-visible {
  border-left-color: var(--hg-accent);
}
.hg-guide-hit-where strong {
  font-family: var(--hg-display);
  font-weight: var(--hg-weight-semibold);
}
.hg-guide-hit-where .hg-muted {
  font-size: var(--hg-size-sm);
}
.hg-guide-hit-text {
  font-size: var(--hg-size-base);
  line-height: 1.6;
  color: var(--hg-ink-muted);
}
.hg-guide-hit-text mark {
  background: color-mix(in srgb, var(--hg-accent) 28%, transparent);
  color: var(--hg-ink);
  border-radius: 2px;
}
@media (max-width: 44rem) {
  .hg-search kbd {
    display: none;
  }
  .hg-search input {
    padding-right: var(--hg-space-3);
  }
}
</style>
