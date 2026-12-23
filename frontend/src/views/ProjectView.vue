<script setup lang="ts">
import {
  catalogApp,
  confirmCopy,
  type ProjectInsight,
  projectTabsCopy,
  toastCopy,
  appsListCopy,
} from '@hangar/shared'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api, messageOf } from '../api/client.ts'
import CopyField from '../components/CopyField.vue'
import EmptyState from '../components/EmptyState.vue'
import PageHeader from '../components/PageHeader.vue'
import StatusBadge from '../components/StatusBadge.vue'
import EnvEditor from '../components/project/EnvEditor.vue'
import ProjectDeployments from '../components/project/ProjectDeployments.vue'
import ProjectInstruments from '../components/project/ProjectInstruments.vue'
import ProjectJobs from '../components/project/ProjectJobs.vue'
import ProjectOverview from '../components/project/ProjectOverview.vue'
import ProjectRadio from '../components/project/ProjectRadio.vue'
import ProjectSettingsForm from '../components/project/ProjectSettingsForm.vue'
import ProjectVisitors from '../components/project/ProjectVisitors.vue'
import UpdateNotice from '../components/project/UpdateNotice.vue'
import { useDocumentTitle } from '../composables/useDocumentTitle.ts'
import { useLiveStore } from '../stores/live.ts'
import { useProjectsStore } from '../stores/projects.ts'
import {
  BaseButton,
  BaseIcon,
  BaseSkeleton,
  BaseTabs,
  useConfirmAction,
  useNotify,
} from '../ui/index.ts'

type Tab = 'overview' | 'deployments' | 'radio' | 'environment' | 'jobs' | 'visitors' | 'settings'
const VISITORS_TAB = {
  value: 'visitors' as const,
  label: projectTabsCopy.visitors,
  hint: projectTabsCopy.visitorsMeaning,
}
const ALL_TABS: { value: Tab; label: string; hint?: string }[] = [
  { value: 'overview', label: projectTabsCopy.overview, hint: projectTabsCopy.overviewMeaning },
  { value: 'deployments', label: projectTabsCopy.deployments },
  { value: 'radio', label: projectTabsCopy.radio, hint: projectTabsCopy.radioMeaning },
  { value: 'environment', label: projectTabsCopy.environment },
  { value: 'jobs', label: projectTabsCopy.jobs, hint: projectTabsCopy.jobsMeaning },
  VISITORS_TAB,
  { value: 'settings', label: projectTabsCopy.settings },
]

const route = useRoute()
const router = useRouter()
const projects = useProjectsStore()
const notify = useNotify()
const confirm = useConfirmAction()
const live = useLiveStore()

const name = computed(() => String(route.params.name))
const project = computed(() => projects.byName.get(name.value) ?? null)
const loading = ref(true)
useDocumentTitle(name)

// Visitors (D59) is for web apps on the internet; Umami itself has its own console.
const TABS = computed(() =>
  ALL_TABS.filter(
    (t) =>
      t !== VISITORS_TAB ||
      (project.value?.web &&
        project.value.hostnames.length > 0 &&
        project.value.catalogId !== 'umami'),
  ),
)

// One primary button per view (D95): tabs with a main action of their own (Save, Add a job)
// keep it, and Deploy or Update in the header steps back to a plain button there.
const headerPrimary = computed(() => !['environment', 'jobs', 'settings'].includes(tab.value))
/** Opening a running web app is what people come here for, so it is the primary then; Deploy or
    Update is the primary only while there is nothing to open. */
const canOpen = computed(() => Boolean(project.value?.url) && running.value)

// A project created moments ago elsewhere (another tab, the CLI) may not be in the list yet, so a
// missing name gets one fresh look before the page says it does not exist.
watch(
  name,
  async () => {
    loading.value = !project.value
    await projects.ensureLoaded().catch(() => {})
    if (!project.value) await projects.load().catch(() => {})
    loading.value = false
  },
  { immediate: true },
)

// The tab lives in the address, so links and the back button work.
const tab = computed<Tab>({
  get: () => {
    const value = String(route.params.tab ?? 'overview')
    return (TABS.value.some((t) => t.value === value) ? value : 'overview') as Tab
  },
  set: (value) =>
    void router.replace({
      name: 'project',
      params: { name: name.value, tab: value === 'overview' ? undefined : value },
    }),
})

// Insight (modules/insight): read when the page opens, every minute after, and when a deployment
// of this app finishes. Shared by the instrument panel and the Overview tab.
const INSIGHT_REFRESH_MS = 60_000
const insight = ref<ProjectInsight | null>(null)
let insightFor: string | null = null
async function loadInsight() {
  const id = project.value?.id
  if (!id) return
  try {
    const found = await api('projectInsight', { params: { id } })
    if (project.value?.id === id) insight.value = found
  } catch {
    // The instruments say "Reading…" and try again in a minute.
  }
}
watch(
  () => project.value?.id,
  (id) => {
    if (!id || id === insightFor) return
    insightFor = id
    insight.value = null
    void loadInsight()
  },
  { immediate: true },
)
const insightTimer = setInterval(() => {
  if (document.visibilityState === 'visible') void loadInsight()
}, INSIGHT_REFRESH_MS)
const stopDeployments = live.onDeployment((d) => {
  if (d.projectId === project.value?.id && ['ready', 'failed'].includes(d.status)) {
    void loadInsight()
  }
})
onBeforeUnmount(() => {
  clearInterval(insightTimer)
  stopDeployments()
})

const busy = ref<string | null>(null)
async function act(key: string, action: () => Promise<void>) {
  busy.value = key
  try {
    await action()
  } catch (e) {
    notify.error(messageOf(e))
  } finally {
    busy.value = null
  }
}

const deploy = () =>
  act('deploy', async () => {
    const deployment = await api('deployProject', { params: { id: project.value!.id } })
    notify.success(toastCopy.deployQueued, `#${deployment.number}`)
    await router.push({ name: 'deployment', params: { id: deployment.id } })
  })
const restart = () =>
  act('restart', async () => {
    projects.upsert(await api('restartProject', { params: { id: project.value!.id } }))
    notify.success(toastCopy.restarted)
  })
async function toggleRunning() {
  const p = project.value!
  if (p.desiredState === 'running') {
    if (!(await confirm({ ...confirmCopy.stop, danger: true }))) return
    await act('stop', async () => {
      projects.upsert(await api('stopProject', { params: { id: p.id } }))
      notify.success(toastCopy.stopped)
    })
  } else {
    await act('start', async () => {
      projects.upsert(await api('startProject', { params: { id: p.id } }))
      notify.success(toastCopy.started)
    })
  }
}

// A catalog app's first steps, shown on its page until dismissed.
const template = computed(() =>
  project.value?.catalogId ? catalogApp(project.value.catalogId) : null,
)
const stepsKey = computed(() => `hangar.firstSteps.${project.value?.id}`)
const firstStepsDone = ref(false)
watch(
  stepsKey,
  (key) => {
    try {
      firstStepsDone.value = localStorage.getItem(key) === 'done'
    } catch {
      firstStepsDone.value = false
    }
  },
  { immediate: true },
)
function dismissFirstSteps() {
  firstStepsDone.value = true
  try {
    localStorage.setItem(stepsKey.value, 'done')
  } catch {
    // Private browsing: the steps show again next time, which is harmless.
  }
}
const running = computed(
  () => project.value?.desiredState === 'running' && project.value.current !== null,
)
/** One line under the title: what the app is, in words. */
const context = computed(() => {
  const p = project.value
  if (!p) return ''
  const kind = template.value
    ? template.value.name
    : p.kind === 'image'
      ? 'An app from a published image'
      : 'Built from its repository'
  const memory = `${p.memoryLimitMb} MB of memory`
  return p.web ? `${kind}, with ${memory}.` : `${kind}, not a web page, with ${memory}.`
})
</script>

<template>
  <template v-if="project">
    <PageHeader
      help="app"
      :title="project.name"
      :subtitle="context"
      :crumbs="[{ label: appsListCopy.title, to: { name: 'projects' } }]"
    >
      <!-- The state stays in view on every tab; the full cockpit is on Overview. -->
      <template v-if="project.latest || project.desiredState === 'stopped'" #meta>
        <StatusBadge v-if="project.desiredState === 'stopped'" status="parked" />
        <StatusBadge v-else-if="project.latest" :status="project.latest.status" />
      </template>
      <template #actions>
        <a
          v-if="canOpen"
          :href="project.url!"
          target="_blank"
          rel="noopener"
          class="hg-open-app hg-press"
          :class="{ 'is-primary': headerPrimary }"
        >
          Open <BaseIcon name="external" :size="16" />
        </a>
        <BaseButton
          v-if="running"
          icon="restart"
          label="Restart"
          aria-label="Restart"
          :loading="busy === 'restart'"
          :disabled="busy !== null"
          @click="restart"
        />
        <BaseButton
          v-if="project.current"
          :icon="project.desiredState === 'running' ? 'stop' : 'play'"
          :label="project.desiredState === 'running' ? 'Stop' : 'Start'"
          :aria-label="project.desiredState === 'running' ? 'Stop' : 'Start'"
          :loading="busy === 'stop' || busy === 'start'"
          :disabled="busy !== null"
          @click="toggleRunning"
        />
        <BaseButton
          :variant="headerPrimary && !canOpen ? 'primary' : 'secondary'"
          :icon="project.kind === 'image' ? 'download' : 'rocket'"
          :label="project.kind === 'image' ? 'Update' : 'Deploy'"
          :loading="busy === 'deploy'"
          :disabled="busy !== null"
          @click="deploy"
        />
      </template>
    </PageHeader>

    <BaseTabs :key="project.id" v-model="tab" :tabs="TABS">
      <!-- News and first steps are part of the overview, so every tab starts at the same place. -->
      <template #overview>
        <UpdateNotice
          v-if="project.kind === 'image'"
          :key="`update-${project.id}`"
          :project="project"
        />

        <section
          v-if="template && project.current && !firstStepsDone"
          class="hg-first-steps hg-glass"
          aria-labelledby="first-steps-title"
        >
          <div class="hg-first-steps-head">
            <h2 id="first-steps-title">Getting started with {{ template.name }}</h2>
            <BaseButton size="sm" variant="ghost" label="Done" @click="dismissFirstSteps" />
          </div>
          <ol>
            <li v-for="step in template.firstSteps" :key="step">{{ step }}</li>
          </ol>
          <a v-if="project.url" :href="project.url" target="_blank" rel="noopener">
            Open {{ template.name }} <BaseIcon name="external" :size="14" />
          </a>
          <!-- An app that is not a web page (D51): where to connect, ready to paste. -->
          <div v-else-if="project.ports[0]?.address" class="hg-first-steps-address">
            <CopyField :value="project.ports[0].address" label="address" />
          </div>
        </section>
        <ProjectInstruments
          :key="`instruments-${project.id}`"
          :project="project"
          :insight="insight"
        />
        <ProjectOverview :project="project" :insight="insight" />
      </template>
      <template #deployments><ProjectDeployments :project="project" /></template>
      <template #radio><ProjectRadio :project="project" /></template>
      <template #environment>
        <div class="hg-env-layout">
          <EnvEditor :project="project" @deploy="deploy" />
          <aside class="hg-env-notes" aria-label="How variables reach the app">
            <h2>How they reach the app</h2>
            <dl class="hg-readout">
              <dt>Running app</dt>
              <dd>Set in its container each time it starts.</dd>
              <dt>Builds</dt>
              <dd>
                {{
                  project.kind === 'image'
                    ? 'An image app is not built here, so only the running app sees them.'
                    : 'Passed as build secrets, so a build step can read them without baking them into the image.'
                }}
              </dd>
              <dt>Changes</dt>
              <dd>Apply on the next {{ project.kind === 'image' ? 'update' : 'deploy' }}.</dd>
              <dt>Stored</dt>
              <dd>Encrypted on this computer.</dd>
            </dl>
          </aside>
        </div>
      </template>
      <template #jobs><ProjectJobs :project="project" /></template>
      <template #visitors><ProjectVisitors :project="project" /></template>
      <template #settings><ProjectSettingsForm :project="project" /></template>
    </BaseTabs>
  </template>

  <div v-else-if="loading" class="hg-project-loading">
    <BaseSkeleton width="16rem" height="2.25rem" />
    <BaseSkeleton height="6rem" />
    <BaseSkeleton height="18rem" />
  </div>

  <EmptyState
    v-else
    :title="`There is no app called ${name}.`"
    body="It may have been deleted, or the address has a typo."
  >
    <RouterLink v-slot="{ navigate }" :to="{ name: 'projects' }" custom>
      <BaseButton variant="primary" label="Back to your apps" @click="navigate" />
    </RouterLink>
  </EmptyState>
</template>

<style scoped>
.hg-open-app {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--hg-space-2);
  min-height: var(--hg-control-primary);
  padding: 0 1rem;
  border: 1px solid var(--hg-line);
  border-radius: var(--hg-radius-md);
  background: var(--hg-raised);
  color: var(--hg-ink);
  font-weight: var(--hg-weight-medium);
  text-decoration: none;
  transition:
    background-color var(--hg-motion-fast) var(--hg-motion-easing),
    scale var(--hg-motion-snap) var(--hg-motion-spring);
}
.hg-open-app.is-primary {
  background: var(--hg-accent-fill);
  border-color: var(--hg-accent-fill);
  color: var(--hg-on-accent);
}
.hg-open-app.is-primary:hover {
  background: color-mix(in srgb, var(--hg-accent-fill) 86%, var(--hg-ink));
}
.hg-open-app:not(.is-primary):hover {
  border-color: color-mix(in srgb, var(--hg-ink-muted) 55%, transparent);
}
@media (any-pointer: coarse) {
  .hg-open-app {
    min-height: 2.75rem;
  }
}
/* On a phone the buttons fill two even columns, each with its word: a bare square is a guess. */
@media (max-width: 40rem) {
  :deep(.hg-page-actions) {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
.hg-first-steps {
  display: grid;
  gap: var(--hg-space-3);
  padding: var(--hg-space-4) var(--hg-space-5);
  margin-bottom: var(--hg-space-5);
}
.hg-first-steps-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--hg-space-3);
}
.hg-first-steps h2 {
  font-size: var(--hg-size-md);
}
.hg-first-steps-address {
  max-width: 28rem;
}
.hg-first-steps ol {
  margin: 0;
  padding-left: 1.3rem;
  display: grid;
  gap: var(--hg-space-2);
  font-size: var(--hg-size-base);
  max-width: 72ch;
}
.hg-first-steps a {
  display: inline-flex;
  align-items: center;
  gap: var(--hg-space-1);
  font-size: var(--hg-size-base);
  font-weight: var(--hg-weight-bold);
}
.hg-env-layout {
  display: grid;
  grid-template-columns: minmax(0, 7fr) minmax(16rem, 4fr);
  gap: var(--hg-space-6);
  align-items: start;
}
.hg-env-notes {
  display: grid;
  gap: var(--hg-space-3);
}
.hg-env-notes h2 {
  font-size: var(--hg-size-base);
  font-weight: var(--hg-weight-regular);
  color: var(--hg-ink-muted);
  letter-spacing: 0;
  padding-bottom: var(--hg-space-2);
  border-bottom: 1px solid var(--hg-glass-edge);
}
@media (max-width: 64rem) {
  .hg-env-layout {
    grid-template-columns: 1fr;
  }
}
.hg-project-loading {
  display: grid;
  gap: var(--hg-space-4);
}
</style>
