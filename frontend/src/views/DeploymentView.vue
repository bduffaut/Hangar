<script setup lang="ts">
import {
  confirmCopy,
  type DeploymentView,
  failureCopy,
  flightRecorderCopy,
  type LogLineView,
  toastCopy,
  triggerCopy,
  appsListCopy,
} from '@hangar/shared'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { api, ApiError, messageOf } from '../api/client.ts'
import { openStream, type Stream, streamUrl } from '../api/streams.ts'
import EmptyState from '../components/EmptyState.vue'
import HgPanel from '../components/HgPanel.vue'
import LogViewer from '../components/LogViewer.vue'
import PageHeader from '../components/PageHeader.vue'
import StatusBadge from '../components/StatusBadge.vue'
import { useDocumentTitle } from '../composables/useDocumentTitle.ts'
import { useNow } from '../composables/useNow.ts'
import { deploySteps } from '../lib/deploySteps.ts'
import { absoluteTime, deploymentDuration, formatDuration, shortSha } from '../lib/format.ts'
import { useLiveStore } from '../stores/live.ts'
import { useProjectsStore } from '../stores/projects.ts'
import {
  BaseButton,
  BaseIcon,
  BaseMessage,
  BaseSkeleton,
  useConfirmAction,
  useNotify,
} from '../ui/index.ts'

const route = useRoute()
const live = useLiveStore()
const projects = useProjectsStore()
const notify = useNotify()
const confirm = useConfirmAction()
const now = useNow(1000)

const id = computed(() => String(route.params.id))
const deployment = ref<DeploymentView | null>(null)
const loadState = ref<'loading' | 'ready' | 'not_found' | 'error'>('loading')
const loadError = ref('')
const lines = ref<LogLineView[]>([])
const streaming = ref(false)
let stream: Stream | null = null

const project = computed(() =>
  deployment.value ? (projects.byId.get(deployment.value.projectId) ?? null) : null,
)
useDocumentTitle(() =>
  deployment.value
    ? `#${deployment.value.number} ${project.value?.name ?? ''}`
    : flightRecorderCopy.title,
)

// The log stream replays the saved lines, then follows new ones. Every (re)connection asks only
// for lines after the last one received, so nothing is shown twice.
function follow(deploymentId: string) {
  stream?.close()
  lines.value = []
  streaming.value = true
  stream = openStream(
    () =>
      streamUrl('deploymentLogs', { id: deploymentId }, { after: lines.value.at(-1)?.seq ?? -1 }),
    {
      log: (line: LogLineView) => {
        if (line.seq > (lines.value.at(-1)?.seq ?? -1)) lines.value.push(line)
      },
      done: () => {
        streaming.value = false
        stream?.close()
      },
    },
  )
}

// Guards against answers arriving out of order (fast navigation) or after leaving the page.
let request = 0
let unmounted = false

async function load(deploymentId: string, { quiet = false } = {}) {
  const mine = ++request
  if (!quiet) {
    loadState.value = 'loading'
    deployment.value = null
  }
  try {
    const found = await api('getDeployment', { params: { id: deploymentId } })
    if (mine !== request || unmounted) return
    deployment.value = found
    loadState.value = 'ready'
    if (!quiet) follow(deploymentId)
  } catch (e) {
    if (mine !== request || unmounted || quiet) return
    loadState.value = e instanceof ApiError && e.status === 404 ? 'not_found' : 'error'
    loadError.value = messageOf(e)
  }
}

watch(id, (deploymentId) => load(deploymentId), { immediate: true })

const stopListening = live.onDeployment((d) => {
  if (d.id === deployment.value?.id) deployment.value = d
})
// Status changes may have been missed while the event stream was down.
const stopReconnect = live.onReconnect(() => {
  if (loadState.value === 'ready') void load(id.value, { quiet: true })
})
onBeforeUnmount(() => {
  unmounted = true
  stopListening()
  stopReconnect()
  stream?.close()
})

const active = computed(
  () =>
    deployment.value !== null &&
    ['queued', 'building', 'deploying'].includes(deployment.value.status),
)
const duration = computed(() =>
  deployment.value ? deploymentDuration(deployment.value, now.value) : null,
)
const failure = computed(() =>
  deployment.value?.failureCode ? failureCopy[deployment.value.failureCode] : null,
)
const showReason = computed(
  () =>
    deployment.value?.failureReason &&
    !['superseded', 'cancelled_by_user'].includes(deployment.value.failureCode ?? ''),
)

// The deployment as its steps, timed from the log (lib/deploySteps.ts).
const steps = computed(() =>
  deployment.value
    ? deploySteps(deployment.value, lines.value, {
        image: project.value?.kind === 'image',
        now: now.value,
      })
    : [],
)
const stepSpan = (step: { startedAt: number | null; endedAt: number | null }) =>
  step.startedAt !== null && step.endedAt !== null ? step.endedAt - step.startedAt : null
const stepTotal = computed(() =>
  Math.max(
    1,
    steps.value.reduce((sum, step) => sum + (stepSpan(step) ?? 0), 0),
  ),
)
const STEP_WORDS: Record<string, string> = {
  done: 'done',
  active: 'under way',
  failed: 'failed here',
  waiting: 'not started',
  skipped: 'skipped',
}
const recorder = ref<InstanceType<typeof LogViewer> | null>(null)
function showStep(seq: number | null) {
  if (seq !== null) void recorder.value?.showLine(seq)
}

const busy = ref(false)
async function cancel() {
  busy.value = true
  try {
    await api('cancelDeployment', { params: { id: id.value } })
    notify.info(toastCopy.cancelRequested)
  } catch (e) {
    notify.error(messageOf(e))
  } finally {
    busy.value = false
  }
}
async function rollback() {
  if (!(await confirm(confirmCopy.rollback))) return
  busy.value = true
  try {
    await api('rollbackDeployment', { params: { id: id.value } })
    notify.success(toastCopy.rollbackQueued, `Back to #${deployment.value!.number}`)
  } catch (e) {
    notify.error(messageOf(e))
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <template v-if="deployment">
    <PageHeader
      help="deploy"
      :title="`Deploy #${deployment.number}`"
      :crumbs="[
        { label: appsListCopy.title, to: { name: 'projects' } },
        ...(project
          ? [{ label: project.name, to: { name: 'project', params: { name: project.name } } }]
          : []),
      ]"
    >
      <template #meta>
        <div class="hg-deploy-meta">
          <StatusBadge :status="deployment.status" />
          <span v-if="deployment.isCurrent" class="hg-current">Live now</span>
          <span class="hg-muted">{{ triggerCopy[deployment.trigger] }}</span>
        </div>
      </template>
      <template #actions>
        <BaseButton
          v-if="active && deployment.status !== 'deploying'"
          icon="x"
          label="Cancel"
          :loading="busy"
          @click="cancel"
        />
        <BaseButton
          v-if="deployment.status === 'ready' && !deployment.isCurrent"
          icon="rewind"
          label="Roll back to this"
          :loading="busy"
          @click="rollback"
        />
        <a
          v-if="deployment.isCurrent && project?.url"
          :href="project.url"
          target="_blank"
          rel="noopener"
          class="hg-open"
        >
          Open app <BaseIcon name="external" :size="14" />
        </a>
      </template>
    </PageHeader>

    <div class="hg-deploy">
      <aside class="hg-deploy-side">
        <section class="hg-plan hg-glass" aria-labelledby="plan-title">
          <header class="hg-plan-head">
            <h2 id="plan-title">Steps</h2>
            <span class="hg-plan-total">{{
              duration === null ? 'Waiting to start' : formatDuration(duration)
            }}</span>
          </header>
          <!-- Each step's share of the time, to scale. -->
          <div class="hg-plan-bar" aria-hidden="true">
            <span
              v-for="step in steps.filter((s) => stepSpan(s) !== null)"
              :key="step.key"
              :class="[`is-${step.key}`, `is-${step.state}`]"
              :style="{ flexGrow: Math.max(stepSpan(step)!, stepTotal * 0.02) }"
            />
          </div>
          <ol class="hg-steps">
            <li v-for="step in steps" :key="step.key" :class="`is-${step.state}`">
              <span class="hg-step-mark" aria-hidden="true" />
              <component
                :is="step.seq !== null ? 'button' : 'span'"
                :type="step.seq !== null ? 'button' : undefined"
                class="hg-step-body"
                @click="showStep(step.seq)"
              >
                <span class="hg-step-label">{{ step.label }}</span>
                <span class="hg-step-time">
                  <template v-if="stepSpan(step) !== null">{{
                    formatDuration(stepSpan(step)!)
                  }}</template>
                  <span class="hg-visually-hidden">, {{ STEP_WORDS[step.state] }}</span>
                  <span v-if="step.state === 'failed'" class="hg-step-flag">Failed here</span>
                </span>
              </component>
            </li>
          </ol>
          <p v-if="steps.some((s) => s.seq !== null)" class="hg-plan-hint">
            Pick a step to find it in the log.
          </p>
        </section>

        <HgPanel v-if="failure" title="What went wrong" class="hg-failure">
          <p>{{ failure.explanation }}</p>
          <p class="hg-muted">{{ failure.fix }}</p>
          <pre v-if="showReason" class="hg-failure-reason">{{ deployment.failureReason }}</pre>
        </HgPanel>

        <dl class="hg-readout hg-facts">
          <dt>
            <span v-hint="flightRecorderCopy.tailNumberMeaning" tabindex="0">{{
              flightRecorderCopy.tailNumber
            }}</span>
          </dt>
          <dd>
            <code>{{ shortSha(deployment.commitSha) }}</code>
          </dd>
          <dt>Commit</dt>
          <dd>
            {{ deployment.commitMessage ?? 'Reading commit details…'
            }}<span v-if="deployment.commitAuthor" class="hg-muted"
              >, {{ deployment.commitAuthor }}</span
            >
          </dd>
          <template v-if="deployment.branch">
            <dt>Branch</dt>
            <dd>{{ deployment.branch }}</dd>
          </template>
          <dt>Queued</dt>
          <dd>{{ absoluteTime(deployment.createdAt) }}</dd>
          <template v-if="deployment.finishedAt">
            <dt>Finished</dt>
            <dd>{{ absoluteTime(deployment.finishedAt) }}</dd>
          </template>
        </dl>
      </aside>

      <section class="hg-recorder-section" aria-labelledby="recorder-title">
        <h2 id="recorder-title" class="hg-recorder-title">
          {{ flightRecorderCopy.title }}
          <span class="hg-muted">{{ flightRecorderCopy.meaning }}</span>
        </h2>
        <LogViewer
          ref="recorder"
          :lines="lines"
          :filename="`${project?.name ?? 'deployment'}-${deployment.number}.log`"
          :live="streaming && active"
          height="min(72vh, 46rem)"
        />
      </section>
    </div>
  </template>

  <EmptyState
    v-else-if="loadState === 'not_found'"
    title="That deploy does not exist."
    body="It may belong to a deleted app."
  >
    <RouterLink v-slot="{ navigate }" :to="{ name: 'projects' }" custom>
      <BaseButton variant="primary" label="Back to your apps" @click="navigate" />
    </RouterLink>
  </EmptyState>

  <div v-else-if="loadState === 'error'" class="hg-deploy-loading">
    <BaseMessage tone="error">{{ loadError }}</BaseMessage>
    <BaseButton label="Try again" icon="restart" @click="load(id)" />
  </div>

  <div v-else class="hg-deploy-loading">
    <BaseSkeleton width="14rem" height="2.25rem" />
    <BaseSkeleton height="22rem" />
  </div>
</template>

<style scoped>
.hg-back {
  font-size: var(--hg-size-base);
  text-decoration: none;
}
.hg-deploy-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--hg-space-3);
  font-size: var(--hg-size-base);
}
.hg-current {
  color: var(--hg-status-ready);
  font-weight: var(--hg-weight-regular);
}
.hg-open {
  display: inline-flex;
  align-items: center;
  gap: var(--hg-space-1);
  align-self: center;
  padding: 0 var(--hg-space-2);
}
.hg-deploy {
  display: grid;
  grid-template-columns: minmax(17rem, 22rem) minmax(0, 1fr);
  gap: var(--hg-space-5) var(--hg-space-6);
  align-items: start;
}
.hg-deploy-side {
  display: grid;
  gap: var(--hg-space-5);
  min-width: 0;
}

/* The steps: a bar to scale, then the sequence with each step's time. */
.hg-plan {
  display: grid;
  gap: var(--hg-space-4);
  padding: var(--hg-space-4) var(--hg-space-5) var(--hg-space-5);
}
.hg-plan-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--hg-space-3);
}
.hg-plan-head h2 {
  font-size: var(--hg-size-base);
  letter-spacing: 0;
}
.hg-plan-total {
  font-family: var(--hg-display);
  font-weight: var(--hg-weight-semibold);
  font-size: var(--hg-size-xl);
  line-height: 1;
  font-variant-numeric: tabular-nums;
}
.hg-plan-bar {
  display: flex;
  gap: 2px;
  height: 8px;
}
.hg-plan-bar > span {
  flex-basis: 0;
  border-radius: 1px;
  background: color-mix(in srgb, var(--hg-ink-muted) 45%, transparent);
}
.hg-plan-bar > .is-source,
.hg-plan-bar > .is-build {
  background: var(--hg-status-building);
}
.hg-plan-bar > .is-start,
.hg-plan-bar > .is-switch {
  background: var(--hg-status-deploying);
}
.hg-plan-bar > .is-failed {
  background: var(--hg-status-failed);
}
.hg-plan-bar > .is-active {
  animation: step-pulse 1.4s ease-in-out infinite;
}
@keyframes step-pulse {
  50% {
    opacity: 0.45;
  }
}
.hg-steps {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
}
.hg-steps li {
  --tone: var(--hg-ink-muted);
  position: relative;
  display: grid;
  grid-template-columns: 1.25rem minmax(0, 1fr);
  align-items: center;
  gap: var(--hg-space-2);
}
/* The course joining the steps. */
.hg-steps li:not(:last-child)::after {
  content: '';
  position: absolute;
  left: calc(0.625rem - 0.5px);
  top: calc(50% + 0.5rem);
  height: calc(100% - 1rem);
  width: 1px;
  background: var(--hg-line);
}
.hg-steps li.is-done {
  --tone: var(--hg-status-ready);
}
.hg-steps li.is-active {
  --tone: var(--hg-accent);
}
.hg-steps li.is-failed {
  --tone: var(--hg-status-failed);
}
.hg-step-mark {
  justify-self: center;
  width: 0.625rem;
  height: 0.625rem;
  border-radius: 50%;
  border: 2px solid var(--tone);
}
.is-done .hg-step-mark,
.is-failed .hg-step-mark {
  background: var(--tone);
}
.is-active .hg-step-mark {
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--tone) 25%, transparent);
  animation: step-pulse 1.4s ease-in-out infinite;
}
.hg-step-body {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--hg-space-3);
  min-height: 2.5rem;
  padding: var(--hg-space-2);
  border: 0;
  border-radius: var(--hg-radius-sm);
  background: transparent;
  color: var(--hg-ink);
  font: inherit;
  font-size: var(--hg-size-base);
  text-align: left;
}
button.hg-step-body {
  cursor: pointer;
}
button.hg-step-body:hover {
  background: color-mix(in srgb, var(--hg-raised) 60%, transparent);
}
.is-waiting .hg-step-body,
.is-skipped .hg-step-body {
  color: var(--hg-ink-muted);
}
.hg-step-time {
  font-variant-numeric: tabular-nums;
  color: var(--hg-ink-muted);
  white-space: nowrap;
}
.hg-step-flag {
  margin-left: var(--hg-space-2);
  color: var(--hg-status-failed);
}
.hg-plan-hint {
  font-size: var(--hg-size-base);
  color: var(--hg-ink-muted);
}
.hg-facts {
  grid-template-columns: minmax(5.5rem, max-content) minmax(0, 1fr);
}
.hg-failure {
  border-color: color-mix(in srgb, var(--hg-status-failed) 45%, var(--hg-line));
}
.hg-failure :deep(.hg-panel-body) {
  display: grid;
  gap: var(--hg-space-2);
}
.hg-failure-reason {
  margin: var(--hg-space-2) 0 0;
  padding: var(--hg-space-3);
  max-height: 14rem;
  overflow: auto;
  border-radius: var(--hg-radius-md);
  background: var(--hg-console);
  color: var(--hg-console-ink);
  font-size: var(--hg-size-xs);
  white-space: pre-wrap;
}
.hg-recorder-section {
  display: grid;
  gap: var(--hg-space-3);
  min-width: 0;
}
.hg-recorder-title {
  font-size: var(--hg-size-md);
  display: flex;
  align-items: baseline;
  gap: var(--hg-space-2);
}
.hg-recorder-title .hg-muted {
  font-size: var(--hg-size-sm);
  font-weight: var(--hg-weight-regular);
}
.hg-deploy-loading {
  display: grid;
  gap: var(--hg-space-4);
}
@media (max-width: 64rem) {
  .hg-deploy {
    grid-template-columns: 1fr;
  }
}
</style>
