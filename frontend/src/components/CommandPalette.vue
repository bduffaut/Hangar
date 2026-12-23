<script setup lang="ts">
// One box to reach anything: pages, each app, each Settings section, each chapter and section of
// the Guide, and a few actions. Opens with Ctrl K (⌘K on a Mac) or the search button on the rail.
import { navCopy, paletteCopy, settingsCopy } from '@hangar/shared'
import { computed, nextTick, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { type Command, moveHighlight, rankCommands } from '../lib/palette.ts'
import { useProjectsStore } from '../stores/projects.ts'
import { useSessionStore } from '../stores/session.ts'
import { BaseIcon } from '../ui/index.ts'

const visible = defineModel<boolean>('visible', { default: false })
const props = defineProps<{
  nav: { to: string; label: string; params?: Record<string, string> }[]
  actions: Command[]
}>()

const router = useRouter()
const projects = useProjectsStore()
const session = useSessionStore()
const query = ref('')
const highlight = ref(0)
const input = ref<HTMLInputElement | null>(null)
const list = ref<HTMLElement | null>(null)
const guide = ref<Command[]>([])
const guideLoading = ref(false)

/** The Guide is large: its chapters are read the first time the palette opens. */
async function loadGuide() {
  if (guide.value.length || guideLoading.value) return
  guideLoading.value = true
  try {
    const { dashboardGuide } = await import('../lib/guides.ts')
    guide.value = dashboardGuide('/guide').flatMap((group) =>
      group.guides.flatMap((page) => [
        {
          id: `guide-${page.slug}`,
          label: page.title,
          group: paletteCopy.groups.guide,
          keywords: group.title,
          to: { name: 'guide', params: { slug: page.slug } },
        },
        ...page.sections.map((section) => ({
          id: `guide-${page.slug}-${section.id}`,
          label: section.title,
          group: paletteCopy.groups.guide,
          keywords: page.title,
          to: { name: 'guide', params: { slug: page.slug }, hash: `#${section.id}` },
        })),
      ]),
    )
  } catch {
    // The rest of the palette still works; the Guide's own search is a click away.
  } finally {
    guideLoading.value = false
  }
}

const commands = computed<Command[]>(() => [
  ...props.nav.map((item) => ({
    id: `page-${item.to}-${item.params?.section ?? ''}`,
    label: item.label,
    group: paletteCopy.groups.pages,
    to: { name: item.to, params: item.params },
  })),
  {
    id: 'page-account',
    label: navCopy.account,
    group: paletteCopy.groups.pages,
    keywords: 'password profile sign in',
    to: { name: 'account' },
  },
  ...props.actions,
  ...projects.projects.map((project) => ({
    id: `app-${project.name}`,
    label: project.name,
    group: paletteCopy.groups.apps,
    keywords: 'app project',
    to: { name: 'project', params: { name: project.name } },
  })),
  ...(session.isAdmin
    ? (
        Object.entries(settingsCopy.sections) as [string, { label: string; description: string }][]
      ).map(([key, section]) => ({
        id: `settings-${key}`,
        label: section.label,
        group: paletteCopy.groups.settings,
        keywords: section.description,
        to: { name: 'settings', params: { section: key } },
      }))
    : []),
  ...guide.value,
])

const results = computed(() => rankCommands(commands.value, query.value))
/** Results in their groups, in the order the best of each group came. */
const grouped = computed(() => {
  const groups = new Map<string, { command: Command; index: number }[]>()
  results.value.forEach((command, index) => {
    const rows = groups.get(command.group) ?? []
    rows.push({ command, index })
    groups.set(command.group, rows)
  })
  return [...groups.entries()]
})

watch(query, () => (highlight.value = 0))
let openedFrom: HTMLElement | null = null
watch(
  visible,
  async (open) => {
    if (!open) {
      await nextTick()
      if (openedFrom?.isConnected) openedFrom.focus()
      return
    }
    openedFrom = document.activeElement as HTMLElement | null
    query.value = ''
    highlight.value = 0
    await nextTick()
    input.value?.focus()
    // Once it has opened: reading the Guide during the movement makes it stutter.
    setTimeout(() => void loadGuide(), 300)
  },
  { immediate: true },
)

function choose(command: Command | undefined) {
  if (!command) return
  visible.value = false
  if (command.run) command.run()
  else if (command.to) void router.push(command.to)
}

function searchGuide() {
  visible.value = false
  void router.push({ name: 'guide', query: { q: query.value.trim() } })
}

async function move(step: number) {
  highlight.value = moveHighlight(highlight.value, step, results.value.length)
  await nextTick()
  list.value
    ?.querySelector<HTMLElement>(`[data-index="${highlight.value}"]`)
    ?.scrollIntoView({ block: 'nearest' })
}

function onKey(event: KeyboardEvent) {
  // Tab walks the results too, so the keyboard never lands on the page behind.
  if (event.key === 'Tab') move(event.shiftKey ? -1 : 1)
  else if (event.key === 'ArrowDown') move(1)
  else if (event.key === 'ArrowUp') move(-1)
  else if (event.key === 'Escape') visible.value = false
  else if (event.key === 'Enter') {
    if (results.value.length) choose(results.value[highlight.value])
    else if (query.value.trim()) searchGuide()
  } else return
  event.preventDefault()
}
</script>

<template>
  <Teleport to="body">
    <Transition name="hg-palette" appear>
      <div v-if="visible" class="hg-palette-mask" @mousedown.self="visible = false">
        <div
          class="hg-palette"
          role="dialog"
          aria-modal="true"
          :aria-label="paletteCopy.open"
          @keydown="onKey"
        >
          <label class="hg-palette-search">
            <BaseIcon name="search" :size="18" aria-hidden="true" />
            <span class="hg-visually-hidden">{{ paletteCopy.open }}</span>
            <input
              ref="input"
              v-model="query"
              type="text"
              role="combobox"
              aria-controls="hg-palette-list"
              aria-expanded="true"
              :aria-activedescendant="results.length ? `hg-palette-${highlight}` : undefined"
              autocomplete="off"
              spellcheck="false"
              :placeholder="paletteCopy.placeholder"
            />
            <kbd>Esc</kbd>
          </label>

          <div id="hg-palette-list" ref="list" class="hg-palette-list" role="listbox">
            <template v-for="[group, rows] in grouped" :key="group">
              <div class="hg-palette-group" role="presentation">{{ group }}</div>
              <button
                v-for="{ command, index } in rows"
                :id="`hg-palette-${index}`"
                :key="command.id"
                type="button"
                role="option"
                class="hg-palette-row"
                :class="{ 'is-on': index === highlight }"
                :aria-selected="index === highlight"
                :data-index="index"
                tabindex="-1"
                @mousemove="highlight = index"
                @click="choose(command)"
              >
                <span class="hg-palette-label">{{ command.label }}</span>
                <span
                  v-if="command.keywords && group === paletteCopy.groups.guide"
                  class="hg-palette-where"
                  >{{ command.keywords }}</span
                >
                <BaseIcon class="hg-palette-go" name="forward" :size="14" aria-hidden="true" />
              </button>
            </template>

            <div v-if="!results.length" class="hg-palette-empty">
              <p>{{ paletteCopy.nothing(query.trim()) }}</p>
              <button type="button" class="hg-palette-row is-on" @click="searchGuide">
                <BaseIcon name="book" :size="16" aria-hidden="true" />
                <span class="hg-palette-label">{{ paletteCopy.searchGuide(query.trim()) }}</span>
              </button>
            </div>
            <p v-if="guideLoading" class="hg-palette-note">{{ paletteCopy.loadingGuide }}</p>
          </div>

          <footer class="hg-palette-keys" aria-hidden="true">
            <span><kbd>↑</kbd><kbd>↓</kbd> {{ paletteCopy.keys.move }}</span>
            <span><kbd>↵</kbd> {{ paletteCopy.keys.open }}</span>
            <span><kbd>Esc</kbd> {{ paletteCopy.keys.close }}</span>
          </footer>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.hg-palette-mask {
  position: fixed;
  inset: 0;
  z-index: 1200;
  display: grid;
  justify-items: center;
  align-items: start;
  padding: 12vh var(--hg-space-3) var(--hg-space-3);
  background: color-mix(in srgb, var(--hg-canvas) 55%, transparent);
  -webkit-backdrop-filter: blur(4px);
  backdrop-filter: blur(4px);
}
.hg-palette {
  width: min(40rem, 100%);
  max-height: min(34rem, 76dvh);
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  border: 1px solid var(--hg-line);
  border-radius: var(--hg-radius-lg);
  background: var(--hg-panel);
  box-shadow: var(--hg-shadow-3);
  overflow: hidden;
}
.hg-palette-search {
  display: flex;
  align-items: center;
  gap: var(--hg-space-3);
  padding: var(--hg-space-3) var(--hg-space-4);
  border-bottom: 1px solid var(--hg-line);
  color: var(--hg-ink-muted);
}
.hg-palette-search input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  color: var(--hg-ink);
  font: inherit;
  font-size: var(--hg-size-md);
  outline: none;
  padding: var(--hg-space-2) 0;
}
.hg-palette-list {
  overflow-y: auto;
  padding: var(--hg-space-2);
  overscroll-behavior: contain;
}
.hg-palette-group {
  padding: var(--hg-space-3) var(--hg-space-3) var(--hg-space-1);
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
}
.hg-palette-row {
  display: flex;
  align-items: center;
  gap: var(--hg-space-3);
  width: 100%;
  min-height: 2.5rem;
  padding: 0 var(--hg-space-3);
  border: 0;
  border-radius: var(--hg-radius-sm);
  background: transparent;
  color: var(--hg-ink);
  font: inherit;
  text-align: left;
  cursor: pointer;
  /* The highlight follows the arrow keys at once. */
  transition: scale var(--hg-motion-snap) var(--hg-motion-spring);
}
.hg-palette-row.is-on {
  background: color-mix(in srgb, var(--hg-accent) 12%, transparent);
}
.hg-palette-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hg-palette-where {
  min-width: 0;
  margin-left: auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--hg-ink-muted);
  font-size: var(--hg-size-sm);
}
.hg-palette-go {
  margin-left: auto;
  color: var(--hg-ink-muted);
  opacity: 0;
  transform: translateX(-4px);
  transition:
    opacity var(--hg-motion-fast) var(--hg-motion-easing),
    transform var(--hg-motion-fast) var(--hg-motion-easing);
}
.hg-palette-where + .hg-palette-go {
  margin-left: 0;
}
.hg-palette-row.is-on .hg-palette-go {
  opacity: 1;
  transform: none;
}
.hg-palette-empty {
  padding: var(--hg-space-3);
  color: var(--hg-ink-muted);
}
.hg-palette-empty p {
  margin: 0 0 var(--hg-space-2);
}
.hg-palette-note {
  margin: var(--hg-space-2) var(--hg-space-3);
  font-size: var(--hg-size-base);
  color: var(--hg-ink-muted);
}
.hg-palette-keys {
  display: flex;
  gap: var(--hg-space-4);
  padding: var(--hg-space-2) var(--hg-space-4);
  border-top: 1px solid var(--hg-line);
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
}
kbd {
  display: inline-grid;
  place-items: center;
  min-width: 1.4em;
  padding: 0 0.35em;
  margin-right: 2px;
  border: 1px solid var(--hg-line);
  border-radius: 4px;
  font-family: inherit;
  font-size: 0.85em;
  line-height: 1.5;
}
.hg-palette-enter-active {
  transition: opacity var(--hg-motion-base) var(--hg-motion-easing);
}
.hg-palette-leave-active {
  transition: opacity var(--hg-motion-fast) var(--hg-motion-easing);
}
.hg-palette-enter-active .hg-palette,
.hg-palette-leave-active .hg-palette {
  transition: transform var(--hg-motion-base) var(--hg-motion-easing);
}
.hg-palette-enter-from,
.hg-palette-leave-to {
  opacity: 0;
}
.hg-palette-enter-from .hg-palette,
.hg-palette-leave-to .hg-palette {
  transform: translateY(-8px) scale(0.98);
}
@media (max-width: 40rem) {
  .hg-palette-mask {
    padding-top: var(--hg-space-4);
  }
  .hg-palette-keys {
    display: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .hg-palette-enter-active .hg-palette,
  .hg-palette-leave-active .hg-palette,
  .hg-palette-go {
    transition: none;
  }
}
</style>
