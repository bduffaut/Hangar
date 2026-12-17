<script setup lang="ts">
import {
  confirmCopy,
  type DeploymentView,
  emptyCopy,
  flightRecorderCopy,
  type ProjectView,
  toastCopy,
  triggerCopy,
} from '@hangar/shared'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { api, messageOf } from '../../api/client.ts'
import { useNow } from '../../composables/useNow.ts'
import { formatDuration, relativeTime, shortSha } from '../../lib/format.ts'
import { useLiveStore } from '../../stores/live.ts'
import {
  BaseButton,
  BaseInput,
  BaseMessage,
  BaseSegmented,
  useConfirmAction,
  useNotify,
} from '../../ui/index.ts'
import EmptyState from '../EmptyState.vue'
import StatusBadge from '../StatusBadge.vue'

// The deployments of one app as a timeline, newest first: each one a waypoint on the course,
// grouped by day, with how long its build and its start took drawn to scale.
const props = defineProps<{ project: ProjectView }>()
const live = useLiveStore()
const notify = useNotify()
const confirm = useConfirmAction()
const now = useNow(1000)

const LIMIT = 50
const deployments = ref<DeploymentView[]>([])
const loaded = ref(false)
const loadError = ref('')

async function load() {
  loadError.value = ''
  try {
    deployments.value = await api('listDeployments', {
      params: { id: props.project.id },
      query: { limit: LIMIT },
    })
    loaded.value = true
  } catch (e) {
    loadError.value = messageOf(e)
  }
}

const stop = live.onDeployment((d) => {
  if (d.projectId !== props.project.id) return
  const index = deployments.value.findIndex((x) => x.id === d.id)
  if (index === -1) deployments.value = [d, ...deployments.value]
  else deployments.value.splice(index, 1, d)
  // A new live deployment changes which one is current.
  if (d.isCurrent)
    deployments.value = deployments.value.map((x) => ({ ...x, isCurrent: x.id === d.id }))
})
// Deployments may have changed while the event stream was down.
const stopReconnect = live.onReconnect(() => void load())
onMounted(load)
onBeforeUnmount(() => {
  stop()
  stopReconnect()
})

const busy = ref(false)
async function rollback(d: DeploymentView) {
  if (!(await confirm(confirmCopy.rollback))) return
  busy.value = true
  try {
    await api('rollbackDeployment', { params: { id: d.id } })
    notify.success(toastCopy.rollbackQueued, `Back to #${d.number}`)
  } catch (e) {
    notify.error(messageOf(e))
  } finally {
    busy.value = false
  }
}

// Filters: by outcome, and by words in the commit, its ID, or the deployment number.
type Show = 'all' | 'ready' | 'failed'
const show = ref<Show>('all')
const query = ref('')
const showOptions: { label: string; value: Show }[] = [
  { label: 'All', value: 'all' },
  { label: 'Went live', value: 'ready' },
  { label: 'Failed', value: 'failed' },
]
const shown = computed(() => {
  const words = query.value.trim().toLowerCase().replace(/^#/, '')
  return deployments.value.filter((d) => {
    if (show.value !== 'all' && d.status !== show.value) return false
    if (!words) return true
    return (
      String(d.number) === words ||
      d.commitSha.startsWith(words) ||
      (d.commitMessage ?? '').toLowerCase().includes(words) ||
      (d.commitAuthor ?? '').toLowerCase().includes(words)
    )
  })
})

// Each deployment's phases, in seconds: the build (or download), then starting until it answered.
// Deployments from before Hangar recorded the switch between them have one bar for the whole.
const ms = (from: string | null, to: string | number | null) =>
  from && to ? (typeof to === 'number' ? to : Date.parse(to)) - Date.parse(from) : null
function phases(d: DeploymentView) {
  const end =
    d.finishedAt ??
    (d.startedAt && !['ready', 'failed', 'cancelled'].includes(d.status) ? now.value : null)
  const total = ms(d.startedAt, end)
  if (total === null) return null
  if (!d.deployingAt) return { total, build: null, start: null }
  return { total, build: ms(d.startedAt, d.deployingAt), start: ms(d.deployingAt, end) }
}
const longest = computed(() => Math.max(1, ...shown.value.map((d) => phases(d)?.total ?? 0)))
const width = (value: number | null) => `${Math.max(1.5, ((value ?? 0) / longest.value) * 100)}%`

// Day headings: "Today", "Yesterday", then the date.
function dayOf(iso: string) {
  const date = new Date(iso)
  const today = new Date(now.value)
  const days = Math.round(
    (new Date(today.toDateString()).getTime() - new Date(date.toDateString()).getTime()) / 864e5,
  )
  if (days === 0) return 'Today'
  if (days === 1) return 'Yesterday'
  return date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
}
const groups = computed(() => {
  const out: { day: string; items: DeploymentView[] }[] = []
  for (const d of shown.value) {
    const day = dayOf(d.createdAt)
    if (out.at(-1)?.day === day) out.at(-1)!.items.push(d)
    else out.push({ day, items: [d] })
  }
  return out
})
const time = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
</script>

<template>
  <div class="hg-deployments">
    <div v-if="loadError" class="hg-history-error">
      <BaseMessage tone="error">{{ loadError }}</BaseMessage>
      <BaseButton size="sm" icon="restart" label="Try again" @click="load" />
    </div>
    <EmptyState
      v-else-if="loaded && deployments.length === 0"
      :title="emptyCopy.deployments.title"
      :body="emptyCopy.deployments.body"
    />
    <template v-else>
      <div class="hg-toolbar">
        <BaseSegmented v-model="show" :options="showOptions" label="Show deployments" />
        <div class="hg-search">
          <label for="deploy-search" class="hg-visually-hidden"
            >Find a deployment by commit, ID, or number</label
          >
          <BaseInput
            id="deploy-search"
            v-model="query"
            type="search"
            placeholder="Commit, ID, or #number"
          />
        </div>
        <p class="hg-toolbar-count" role="status">
          {{
            shown.length === deployments.length
              ? `${deployments.length} most recent`
              : `${shown.length} of ${deployments.length}`
          }}
        </p>
      </div>

      <p v-if="loaded && shown.length === 0" class="hg-muted hg-no-match">
        No deployment matches. Clear the search or show all of them.
      </p>

      <div v-else class="hg-table-wrap hg-glass is-solid">
        <table class="hg-table">
          <caption class="hg-visually-hidden">
            Deployments of
            {{
              project.name
            }}, newest first
          </caption>
          <thead>
            <tr>
              <th scope="col"><span class="hg-visually-hidden">Course</span></th>
              <th scope="col">Deployment</th>
              <th scope="col">
                <span v-hint="flightRecorderCopy.tailNumberMeaning" tabindex="0">{{
                  flightRecorderCopy.tailNumber
                }}</span>
              </th>
              <th scope="col">Time taken</th>
              <th scope="col">Status</th>
              <th scope="col"><span class="hg-visually-hidden">Actions</span></th>
            </tr>
          </thead>
          <tbody v-for="group in groups" :key="group.day">
            <tr class="hg-day">
              <td class="hg-course-cell" aria-hidden="true" />
              <th scope="colgroup" colspan="5">{{ group.day }}</th>
            </tr>
            <tr
              v-for="d in group.items"
              :key="d.id"
              :data-deployment="d.number"
              :class="[`is-${d.status}`, { 'is-current': d.isCurrent }]"
            >
              <td class="hg-course-cell" aria-hidden="true"><span class="hg-node" /></td>
              <td class="hg-cell-main">
                <span class="hg-cell-head">
                  <RouterLink :to="{ name: 'deployment', params: { id: d.id } }"
                    >#{{ d.number }}</RouterLink
                  >
                  <span class="hg-cell-message">{{
                    d.commitMessage ?? triggerCopy[d.trigger]
                  }}</span>
                  <span v-if="d.isCurrent" class="hg-current">Current</span>
                </span>
                <span class="hg-cell-sub"
                  >{{ time(d.createdAt) }}, {{ triggerCopy[d.trigger].toLowerCase()
                  }}{{ d.commitAuthor ? ` by ${d.commitAuthor}` : '' }}</span
                >
              </td>
              <td class="hg-cell-sha">
                <code>{{ shortSha(d.commitSha) }}</code>
              </td>
              <td class="hg-cell-time">
                <template v-if="phases(d)">
                  <span class="hg-time-text">{{ formatDuration(phases(d)!.total) }}</span>
                  <span
                    class="hg-time-bar"
                    :title="
                      phases(d)!.build !== null
                        ? `${project.kind === 'image' ? 'Download' : 'Build'} ${formatDuration(phases(d)!.build!)}, start ${formatDuration(phases(d)!.start!)}`
                        : undefined
                    "
                  >
                    <template v-if="phases(d)!.build !== null">
                      <span class="is-build" :style="{ inlineSize: width(phases(d)!.build) }" />
                      <span class="is-start" :style="{ inlineSize: width(phases(d)!.start) }" />
                    </template>
                    <span
                      v-else
                      class="is-whole"
                      :style="{ inlineSize: width(phases(d)!.total) }"
                    />
                  </span>
                </template>
                <span v-else class="hg-muted">Waiting</span>
              </td>
              <td class="hg-cell-status">
                <StatusBadge :status="d.status" size="sm" />
                <span class="hg-cell-ago" :title="new Date(d.createdAt).toLocaleString()">{{
                  relativeTime(d.createdAt, now)
                }}</span>
              </td>
              <td class="hg-cell-actions">
                <BaseButton
                  v-if="d.status === 'ready' && !d.isCurrent"
                  size="sm"
                  variant="ghost"
                  icon="rewind"
                  label="Roll back"
                  :disabled="busy"
                  @click="rollback(d)"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="deployments.some((d) => d.deployingAt)" class="hg-legend">
        <span class="hg-key is-build" aria-hidden="true" />{{
          project.kind === 'image' ? 'Downloading' : 'Building'
        }}
        <span class="hg-key is-start" aria-hidden="true" />Starting until it answered
      </p>
    </template>
  </div>
</template>

<style scoped>
.hg-deployments {
  display: grid;
  gap: var(--hg-space-4);
}
.hg-history-error {
  display: grid;
  gap: var(--hg-space-3);
  justify-items: start;
}
.hg-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--hg-space-3) var(--hg-space-4);
}
.hg-search {
  flex: 0 1 18rem;
  min-width: 12rem;
}
.hg-toolbar-count {
  margin-left: auto;
  font-size: var(--hg-size-sm);
  color: var(--hg-ink-muted);
}
.hg-no-match {
  padding: var(--hg-space-5) 0;
}
.hg-table-wrap {
  overflow-x: auto;
}
.hg-table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--hg-size-base);
}
.hg-table thead th {
  text-align: left;
  font-weight: var(--hg-weight-regular);
  color: var(--hg-ink-muted);
  padding: var(--hg-space-3) var(--hg-space-4) var(--hg-space-2);
  border-bottom: 1px solid var(--hg-line);
  white-space: nowrap;
  font-size: var(--hg-size-xs);
}
.hg-day th {
  text-align: left;
  padding: var(--hg-space-4) var(--hg-space-4) var(--hg-space-1);
  font-size: var(--hg-size-xs);
  font-weight: var(--hg-weight-bold);
  color: var(--hg-ink-muted);
}
.hg-table td {
  padding: var(--hg-space-2) var(--hg-space-4);
  vertical-align: middle;
  white-space: nowrap;
}
.hg-table tbody tr:not(.hg-day):hover td {
  background: color-mix(in srgb, var(--hg-raised) 45%, transparent);
}

/* The course: a vertical line through every waypoint, magenta at the one that is live. */
.hg-course-cell {
  position: relative;
  width: 2.25rem;
  padding: 0 !important;
}
.hg-course-cell::before {
  content: '';
  position: absolute;
  left: 50%;
  top: 0;
  bottom: 0;
  width: 1px;
  background: var(--hg-line);
}
.hg-node {
  --tone: var(--hg-status-queued);
  position: relative;
  display: block;
  width: 0.625rem;
  height: 0.625rem;
  margin: 0 auto;
  border-radius: 50%;
  background: var(--hg-panel);
  border: 2px solid var(--tone);
}
.is-ready .hg-node {
  --tone: var(--hg-status-ready);
}
.is-failed .hg-node {
  --tone: var(--hg-status-failed);
  background: var(--tone);
}
.is-building .hg-node {
  --tone: var(--hg-status-building);
}
.is-deploying .hg-node {
  --tone: var(--hg-status-deploying);
}
.is-cancelled .hg-node {
  --tone: var(--hg-status-cancelled);
}
.is-current .hg-node {
  width: 0.875rem;
  height: 0.875rem;
  background: var(--tone);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--tone) 22%, transparent);
}
.is-current td {
  background: color-mix(in srgb, var(--hg-status-ready) 5%, transparent);
}

.hg-cell-main {
  display: grid;
  gap: 0.1rem;
  white-space: normal !important;
  min-width: 14rem;
  max-width: 34rem;
}
.hg-cell-head {
  display: flex;
  align-items: baseline;
  gap: var(--hg-space-2);
  min-width: 0;
}
.hg-cell-head a {
  font-weight: var(--hg-weight-bold);
  font-variant-numeric: tabular-nums;
}
.hg-cell-message {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}
.hg-cell-sub {
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
}
.hg-current {
  flex: none;
  font-size: var(--hg-size-xs);
  color: var(--hg-status-ready);
}
.hg-cell-sha code {
  color: var(--hg-ink-muted);
}
.hg-cell-time {
  width: 30%;
  min-width: 10rem;
}
.hg-time-text {
  display: block;
  font-variant-numeric: tabular-nums;
  font-size: var(--hg-size-xs);
}
.hg-time-bar {
  display: flex;
  gap: 2px;
  height: 6px;
  margin-top: 3px;
}
.hg-time-bar > span,
.hg-key {
  border-radius: 1px;
}
.is-build {
  background: var(--hg-status-building);
}
.is-start {
  background: var(--hg-status-deploying);
}
.is-whole {
  background: color-mix(in srgb, var(--hg-ink-muted) 60%, transparent);
}
.is-failed .is-whole,
.is-failed .is-build {
  background: var(--hg-status-failed);
}
.hg-cell-status {
  display: grid;
  gap: 0.15rem;
  justify-items: start;
}
.hg-cell-ago {
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
}
.hg-cell-actions {
  text-align: right;
  width: 1%;
}
.hg-legend {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--hg-space-2);
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
}
.hg-key {
  display: inline-block;
  width: 0.75rem;
  height: 6px;
}
.hg-key + .hg-key,
.hg-legend .is-start {
  margin-left: var(--hg-space-3);
}

/* On phones each deployment is a compact block on the course: message, then status and time. */
@media (max-width: 44rem) {
  .hg-table thead {
    display: none;
  }
  .hg-table tbody tr:not(.hg-day) {
    display: grid;
    grid-template-columns: 2rem minmax(0, 1fr) auto;
    column-gap: var(--hg-space-2);
    position: relative;
  }
  .hg-table td {
    padding: var(--hg-space-1) 0;
  }
  .hg-course-cell {
    grid-row: 1 / span 3;
    width: auto;
    display: flex;
    align-items: flex-start;
    padding-top: var(--hg-space-3) !important;
  }
  .hg-cell-main {
    grid-column: 2 / -1;
    min-width: 0;
    padding-top: var(--hg-space-2) !important;
    padding-right: var(--hg-space-3) !important;
  }
  .hg-cell-sha {
    display: none;
  }
  .hg-cell-status {
    grid-column: 2;
    grid-row: 2;
    display: flex;
    align-items: center;
    gap: var(--hg-space-2);
  }
  .hg-cell-time {
    grid-column: 2;
    grid-row: 3;
    width: auto;
    min-width: 0;
    padding-bottom: var(--hg-space-3) !important;
  }
  .hg-cell-actions {
    grid-column: 3;
    grid-row: 2 / span 2;
    width: auto;
    padding-right: var(--hg-space-3) !important;
    align-self: center;
  }
  .hg-table tr.hg-day {
    display: grid;
    grid-template-columns: 2rem minmax(0, 1fr);
    column-gap: var(--hg-space-2);
  }
  .hg-day .hg-course-cell {
    grid-row: auto;
    padding: 0 !important;
  }
  .hg-day th {
    padding-left: 0;
  }
}
</style>
