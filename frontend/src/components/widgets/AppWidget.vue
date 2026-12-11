<script setup lang="ts">
import { type AppWidgetKind, type AppWidgetView, appWidgetCopy, CATALOG } from '@hangar/shared'
import { computed, onBeforeUnmount, onMounted, shallowRef, watch } from 'vue'
import { api, messageOf } from '../../api/client.ts'
import type { DashboardWidgetProps } from '../../dashboard/index.ts'
import { BaseSkeleton } from '../../ui/index.ts'
import AppWidgetReading from '../apps/AppWidgetReading.vue'

// An app's own reading on the home screen (D74): Jellyfin's now playing, Immich's library, Home
// Assistant's entities or Uptime Kuma's monitors, asked of the app through Hangar every half
// minute while the home screen is open.
const props = defineProps<DashboardWidgetProps & { kind: AppWidgetKind }>()

const apps = computed(() => props.data.projects.value.filter((p) => p.catalogId === props.kind))
const appName = computed(() => CATALOG.find((a) => a.id === props.kind)?.name ?? props.kind)
const views = shallowRef<Record<string, AppWidgetView | string> | null>(null)

async function load() {
  const answers = await Promise.all(
    apps.value.map(async (p) => {
      try {
        const view: AppWidgetView | string = await api('appWidget', { params: { id: p.id } })
        return [p.id, view] as const
      } catch (e) {
        const problem: AppWidgetView | string = messageOf(e)
        return [p.id, problem] as const
      }
    }),
  )
  views.value = Object.fromEntries(answers)
}

let timer: ReturnType<typeof setInterval> | null = null
onMounted(() => {
  void load()
  timer = setInterval(() => {
    if (document.visibilityState === 'visible') void load()
  }, 30_000)
})
onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
})
watch(
  () => apps.value.map((p) => p.id).join(),
  () => void load(),
)
</script>

<template>
  <div class="hg-app-widget">
    <p v-if="data.projectsLoaded.value && !apps.length" class="hg-muted hg-app-widget-line">
      {{ appName }} is not installed.
      <RouterLink :to="{ name: 'app-install', params: { id: kind } }">Install it</RouterLink>
    </p>
    <BaseSkeleton v-else-if="!views" height="3rem" />
    <template v-else>
      <section v-for="app in apps" :key="app.id" class="hg-app-widget-app">
        <RouterLink
          v-if="apps.length > 1"
          class="hg-app-widget-name"
          :to="{ name: 'project', params: { name: app.name } }"
          >{{ app.name }}</RouterLink
        >
        <template v-for="view in [views[app.id]]" :key="String(!!view)">
          <p v-if="typeof view === 'string'" class="hg-muted hg-app-widget-line">{{ view }}</p>
          <p v-else-if="view && !view.configured" class="hg-muted hg-app-widget-line">
            {{ appWidgetCopy[kind].description }}
            <RouterLink
              :to="{
                name: 'project',
                params: { name: app.name, tab: 'settings' },
                hash: '#ps-widget',
              }"
              >Add a token</RouterLink
            >
          </p>
          <AppWidgetReading v-else-if="view?.reading" :reading="view.reading" />
          <p v-else-if="view?.problem" class="hg-muted hg-app-widget-line">{{ view.problem }}</p>
        </template>
      </section>
    </template>
  </div>
</template>

<style scoped>
.hg-app-widget {
  display: grid;
  gap: var(--hg-space-4);
  padding: var(--hg-space-1) var(--hg-widget-inset, var(--hg-space-4)) var(--hg-space-4);
  font-size: var(--hg-size-sm);
}
.hg-app-widget-app {
  display: grid;
  gap: var(--hg-space-2);
}
.hg-app-widget-name {
  color: var(--hg-ink-muted);
  font-size: var(--hg-size-xs);
  text-decoration: none;
}
.hg-app-widget-line {
  margin: 0;
}
</style>
