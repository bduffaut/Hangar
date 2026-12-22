<script setup lang="ts">
import { computed, onBeforeUnmount, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppShell from './components/AppShell.vue'
import ChartBackdrop from './components/fx/ChartBackdrop.vue'
import { setShowAdminWidgets } from './dashboard/index.ts'
import { setFaultReporter } from './lib/faults.ts'
import { IS_SITE, TOUR_BASE } from './demo/mode.ts'
import { useLiveStore } from './stores/live.ts'
import { useProjectsStore } from './stores/projects.ts'
import { useSessionStore } from './stores/session.ts'
import { authCopy, errorCopy, toastCopy } from '@hangar/shared'
import { BaseButton, BaseConfirmHost, BaseToaster, useNotify } from './ui/index.ts'

const route = useRoute()
const router = useRouter()
const session = useSessionStore()
const live = useLiveStore()
const projects = useProjectsStore()
const notify = useNotify()
setFaultReporter(notify.error)
onBeforeUnmount(() => setFaultReporter(null))

watch(() => session.isAdmin, setShowAdminWidgets, { immediate: true })

// On the public site the sample hangar is always "signed in", but its deploys and their
// announcements belong to the tour only, not to the front page or the guides.
const inTour = computed(() => route.path === TOUR_BASE || route.path.startsWith(`${TOUR_BASE}/`))
const receiving = computed(() => session.signedIn && (!IS_SITE || inTour.value))

// While signed in: keep live updates connected and announce deployments that finish.
watch(
  receiving,
  async (signedIn, wasSignedIn) => {
    if (!signedIn) {
      live.disconnect()
      projects.reset()
      // Only when a session ends while the app is open; the router guard handles first loads.
      if (wasSignedIn && !route.meta.public) {
        await router.push({ name: 'login', query: { next: route.fullPath, expired: '1' } })
      }
      return
    }
    live.connect()
    await projects.ensureLoaded().catch(() => {})
  },
  { immediate: true },
)

const stop = live.onDeployment((deployment, firstLive) => {
  if (!receiving.value) return
  const name = projects.byId.get(deployment.projectId)?.name ?? 'The app'
  if (deployment.status === 'ready' && firstLive) notify.success(toastCopy.firstLive, name)
  else if (deployment.status === 'ready')
    notify.success(toastCopy.live(name), `Deploy #${deployment.number}`)
  if (deployment.status === 'failed')
    notify.error(toastCopy.failed(name), `Deploy #${deployment.number}`)
})
onBeforeUnmount(stop)

const reload = () => window.location.reload()

/** A terminal in a window of its own has no dashboard around it (D99). */
const alone = computed(() => route.name === 'terminal' && route.query.window === '1')

/** An install form starts fresh for each app; every other page handles its own changes. */
const pageInstance = computed(() =>
  route.name === 'app-install' ? `install-${String(route.params.id)}` : undefined,
)

// The living chart: the person's apps are its waypoints; a deploy under way flies in magenta.
const chartApps = computed(() =>
  receiving.value
    ? projects.projects.map((p) => ({
        name: p.name,
        active: ['queued', 'building', 'deploying'].includes(p.latest?.status ?? ''),
      }))
    : [],
)
/** Each page has its own place on the chart; an app's page flies to that app's waypoint. */
const chartStation = computed(() => {
  const params = route.params
  return [String(route.name ?? route.path), params.name, params.id, params.slug]
    .filter((part) => typeof part === 'string' && part)
    .join('/')
})
const chartFocus = computed(() => {
  if (route.name === 'home' || route.name === 'welcome') return '@home'
  if (route.name === 'project' && typeof route.params.name === 'string') return route.params.name
  return null
})
</script>

<template>
  <!-- The chart stays behind the public site, sign-in and setup; dashboard pages are plain (D94). -->
  <ChartBackdrop
    v-if="!(route.meta.shell && session.signedIn)"
    :apps="chartApps"
    :station="chartStation"
    :focus="chartFocus"
  />
  <main v-if="session.unreachable" class="hg-unreachable" role="alert">
    <h1>{{ authCopy.unreachableTitle }}</h1>
    <p class="hg-muted">{{ errorCopy.network }}</p>
    <BaseButton variant="primary" icon="restart" label="Try again" @click="reload" />
  </main>
  <AppShell v-else-if="route.meta.shell && session.signedIn && !alone">
    <RouterView v-slot="{ Component }">
      <component :is="Component" :key="pageInstance" />
    </RouterView>
  </AppShell>
  <RouterView v-else />
  <BaseToaster />
  <BaseConfirmHost />
</template>

<style scoped>
.hg-unreachable {
  max-width: var(--hg-width-narrow);
  margin: 15vh auto 0;
  padding: 0 var(--hg-space-5);
  display: grid;
  gap: var(--hg-space-4);
  justify-items: start;
}
</style>
