<script setup lang="ts">
import {
  describeCron,
  type JobRunView,
  jobsCopy,
  type JobView,
  parseCron,
  type ProjectView,
} from '@hangar/shared'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { api, messageOf } from '../../api/client.ts'
import { relativeTime } from '../../lib/format.ts'
import {
  BaseButton,
  BaseDialog,
  BaseField,
  BaseInput,
  BaseMessage,
  BaseSelect,
  BaseSkeleton,
  BaseSwitch,
  BaseTextarea,
  useConfirmAction,
  useNotify,
} from '../../ui/index.ts'
import EmptyState from '../EmptyState.vue'
import HgPanel from '../HgPanel.vue'
import RunOutput from './RunOutput.vue'
import RunStatus from './RunStatus.vue'

// An app's jobs (D65): a box to run a command now, the commands it runs on a schedule, and what
// ran lately with its output.
const props = defineProps<{ project: ProjectView }>()
const notify = useNotify()
const confirm = useConfirmAction()
const params = computed(() => ({ id: props.project.id }))
const deployed = computed(() => props.project.current !== null)

const jobs = ref<JobView[] | null>(null)
const runs = ref<JobRunView[]>([])
const error = ref<string | null>(null)
async function load() {
  try {
    ;[jobs.value, runs.value] = await Promise.all([
      api('listJobs', { params: params.value }),
      api('listJobRuns', { params: params.value }),
    ])
  } catch (e) {
    error.value = messageOf(e)
  }
}
onMounted(load)
// Next runs and "3 min ago" stay current while the tab is open.
const refresher = setInterval(() => {
  if (document.visibilityState === 'visible') void load()
}, 30_000)
onBeforeUnmount(() => clearInterval(refresher))

const jobName = (id: string | null) =>
  id ? (jobs.value?.find((j) => j.id === id)?.name ?? null) : null

// The command box.
const command = ref('')
const running = ref(false)
/** The run whose output shows under the box or in the dialog. */
const shown = ref<{ runId: string; name: string; inline: boolean } | null>(null)
async function runCommand() {
  running.value = true
  try {
    const run = await api('runCommand', {
      params: params.value,
      body: { command: command.value },
    })
    shown.value = { runId: run.id, name: props.project.name, inline: true }
    runs.value = [run, ...runs.value]
  } catch (e) {
    notify.error(messageOf(e))
  } finally {
    running.value = false
  }
}
function onCommandKey(event: KeyboardEvent) {
  // Enter runs, as in a terminal; Shift+Enter adds a line.
  if (event.key === 'Enter' && !event.shiftKey && command.value.trim() && !running.value) {
    event.preventDefault()
    void runCommand()
  }
}

// The job form, for a new job or an existing one.
const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
interface Draft {
  id: string | null
  name: string
  command: string
  preset: string
  schedule: string
  timeoutMinutes: string
  enabled: boolean
}
const CUSTOM = 'custom'
const presetOptions = [
  ...jobsCopy.presets.map((p) => ({ label: p.label, value: p.value })),
  { label: jobsCopy.custom, value: CUSTOM },
]
const draft = ref<Draft | null>(null)
const formError = ref<string | null>(null)
function openForm(job?: JobView) {
  formError.value = null
  const preset = job
    ? (jobsCopy.presets.find((p) => p.value === job.schedule)?.value ?? CUSTOM)
    : jobsCopy.presets[2].value
  draft.value = {
    id: job?.id ?? null,
    name: job?.name ?? '',
    command: job?.command ?? '',
    preset,
    schedule: job?.schedule ?? preset,
    timeoutMinutes: String(job?.timeoutMinutes ?? 30),
    enabled: job?.enabled ?? true,
  }
}
const schedule = computed(() =>
  draft.value
    ? draft.value.preset === CUSTOM
      ? draft.value.schedule.trim()
      : draft.value.preset
    : '',
)
const scheduleValid = computed(() => parseCron(schedule.value) !== null)
const saving = ref(false)
async function save() {
  const d = draft.value!
  saving.value = true
  formError.value = null
  const body = {
    name: d.name.trim(),
    command: d.command,
    schedule: schedule.value,
    timezone: jobs.value?.find((j) => j.id === d.id)?.timezone ?? timezone,
    timeoutMinutes: Math.max(1, Math.round(Number(d.timeoutMinutes) || 30)),
    enabled: d.enabled,
  }
  try {
    if (d.id) await api('updateJob', { params: { ...params.value, jobId: d.id }, body })
    else await api('createJob', { params: params.value, body })
    draft.value = null
    await load()
  } catch (e) {
    formError.value = messageOf(e)
  } finally {
    saving.value = false
  }
}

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
const runNow = (job: JobView) =>
  act(`run:${job.id}`, async () => {
    const run = await api('runJob', { params: { ...params.value, jobId: job.id } })
    shown.value = { runId: run.id, name: job.name, inline: false }
    await load()
  })
const toggle = (job: JobView, enabled: boolean) =>
  act(`toggle:${job.id}`, async () => {
    await api('updateJob', { params: { ...params.value, jobId: job.id }, body: { enabled } })
    await load()
  })
async function remove(job: JobView) {
  if (!(await confirm({ ...jobsCopy.deleteConfirm(job.name), danger: true }))) return
  await act(`delete:${job.id}`, async () => {
    await api('deleteJob', { params: { ...params.value, jobId: job.id } })
    await load()
  })
}

const when = (iso: string) =>
  new Date(iso).toLocaleString([], {
    weekday: 'short',
    hour: 'numeric',
    minute: '2-digit',
  })
const dialogRun = computed(() => (shown.value && !shown.value.inline ? shown.value : null))
const inlineRun = computed(() => (shown.value?.inline ? shown.value : null))
</script>

<template>
  <div class="hg-jobs">
    <BaseMessage v-if="error" tone="error">{{ error }}</BaseMessage>

    <HgPanel :title="jobsCopy.consoleTitle" :description="jobsCopy.consoleMeaning">
      <form class="hg-console" @submit.prevent="runCommand">
        <div class="hg-console-line">
          <span class="hg-console-prompt" aria-hidden="true">$</span>
          <BaseTextarea
            id="job-console"
            v-model="command"
            mono
            :rows="1"
            :placeholder="jobsCopy.consolePlaceholder"
            aria-label="Command"
            @keydown="onCommandKey"
          />
          <BaseButton
            type="submit"
            variant="primary"
            icon="play"
            :label="jobsCopy.run"
            :loading="running"
            :disabled="!deployed || !command.trim() || running"
          />
        </div>
        <RunOutput
          v-if="inlineRun"
          :key="inlineRun.runId"
          :project-id="project.id"
          :run-id="inlineRun.runId"
          :name="inlineRun.name"
          @finished="load"
        />
      </form>
    </HgPanel>

    <HgPanel :title="jobsCopy.title" :description="jobsCopy.meaning">
      <template v-if="jobs?.length" #actions>
        <BaseButton size="sm" icon="plus" :label="jobsCopy.add" @click="openForm()" />
      </template>
      <BaseSkeleton v-if="!jobs" height="5rem" />
      <EmptyState v-else-if="!jobs.length" :title="jobsCopy.noneTitle" :body="jobsCopy.none">
        <BaseButton icon="plus" :label="jobsCopy.add" @click="openForm()" />
      </EmptyState>
      <ul v-else class="hg-job-list" role="list">
        <li v-for="job in jobs" :key="job.id" class="hg-job" :class="{ 'is-paused': !job.enabled }">
          <div class="hg-job-main">
            <div class="hg-job-title">
              <strong>{{ job.name }}</strong>
              <RunStatus v-if="job.lastRun" :status="job.lastRun.status" compact />
            </div>
            <code class="hg-job-command">{{ job.command }}</code>
            <span class="hg-muted hg-job-when">
              {{ describeCron(job.schedule) }}
              <template v-if="job.enabled && job.nextRunAt"
                >, {{ jobsCopy.next.toLowerCase() }} {{ when(job.nextRunAt) }}</template
              >
              <template v-else-if="!job.enabled">, {{ jobsCopy.paused.toLowerCase() }}</template>
              <template v-if="job.lastRun"
                >. Last run {{ jobsCopy.statuses[job.lastRun.status].toLowerCase() }}
                {{ relativeTime(job.lastRun.startedAt) }}</template
              >
            </span>
          </div>
          <div class="hg-job-actions">
            <label :for="`job-on-${job.id}`" class="hg-visually-hidden">
              {{ jobsCopy.enabled }}: {{ job.name }}
            </label>
            <BaseSwitch
              :id="`job-on-${job.id}`"
              :model-value="job.enabled"
              :disabled="busy !== null"
              @update:model-value="(v: boolean) => toggle(job, v)"
            />
            <BaseButton
              size="sm"
              icon="play"
              :label="jobsCopy.runNow"
              :loading="busy === `run:${job.id}`"
              :disabled="busy !== null || !deployed"
              @click="runNow(job)"
            />
            <BaseButton
              size="sm"
              variant="ghost"
              :label="jobsCopy.edit"
              :disabled="busy !== null"
              @click="openForm(job)"
            />
            <BaseButton
              size="sm"
              variant="ghost"
              icon="trash"
              :aria-label="`${jobsCopy.delete} ${job.name}`"
              :disabled="busy !== null"
              @click="remove(job)"
            />
          </div>
        </li>
      </ul>
    </HgPanel>

    <HgPanel :title="jobsCopy.history">
      <p v-if="!runs.length" class="hg-muted hg-jobs-empty">{{ jobsCopy.noRuns }}</p>
      <ul v-else class="hg-run-list" role="list">
        <li v-for="run in runs.slice(0, 20)" :key="run.id">
          <button
            type="button"
            class="hg-run-row"
            @click="
              shown = {
                runId: run.id,
                name: jobName(run.jobId) ?? project.name,
                inline: false,
              }
            "
          >
            <RunStatus :status="run.status" />
            <span class="hg-run-what">
              <strong v-if="jobName(run.jobId)">{{ jobName(run.jobId) }}</strong>
              <code>{{ run.command }}</code>
            </span>
            <span class="hg-muted hg-run-when">
              {{ jobsCopy.triggers[run.trigger] }}, {{ relativeTime(run.startedAt) }}
            </span>
          </button>
        </li>
      </ul>
    </HgPanel>

    <BaseDialog
      :visible="dialogRun !== null"
      :title="dialogRun?.name ?? ''"
      width="48rem"
      @update:visible="(v) => !v && (shown = null)"
    >
      <RunOutput
        v-if="dialogRun"
        :key="dialogRun.runId"
        :project-id="project.id"
        :run-id="dialogRun.runId"
        :name="dialogRun.name"
        @finished="load"
      />
    </BaseDialog>

    <BaseDialog
      :visible="draft !== null"
      :title="draft?.id ? jobsCopy.edit : jobsCopy.add"
      width="36rem"
      @update:visible="(v) => !v && (draft = null)"
    >
      <form v-if="draft" id="job-form" class="hg-job-form" @submit.prevent="save">
        <BaseMessage v-if="formError" tone="error">{{ formError }}</BaseMessage>
        <BaseField :label="jobsCopy.name" for="job-name" :help="jobsCopy.nameHelp">
          <BaseInput id="job-name" v-model="draft.name" placeholder="nightly-cleanup" />
        </BaseField>
        <BaseField :label="jobsCopy.command" for="job-command" :help="jobsCopy.commandHelp">
          <BaseTextarea id="job-command" v-model="draft.command" mono :rows="2" />
        </BaseField>
        <BaseField :label="jobsCopy.schedule" for="job-preset" :help="jobsCopy.timezone(timezone)">
          <BaseSelect id="job-preset" v-model="draft.preset" :options="presetOptions" />
        </BaseField>
        <BaseField
          v-if="draft.preset === CUSTOM"
          label="Schedule"
          for="job-cron"
          :help="scheduleValid ? describeCron(schedule) : jobsCopy.cronHelp"
        >
          <BaseInput
            id="job-cron"
            v-model="draft.schedule"
            mono
            placeholder="30 3 * * *"
            :invalid="draft.schedule.trim() !== '' && !scheduleValid"
          />
        </BaseField>
        <div class="hg-job-form-row">
          <BaseField :label="jobsCopy.timeout" for="job-timeout">
            <BaseInput id="job-timeout" v-model="draft.timeoutMinutes" inputmode="numeric" />
          </BaseField>
          <div class="hg-job-enabled">
            <BaseSwitch id="job-enabled" v-model="draft.enabled" />
            <label for="job-enabled">{{ jobsCopy.enabled }}</label>
          </div>
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" label="Cancel" @click="draft = null" />
        <BaseButton
          type="submit"
          form="job-form"
          variant="primary"
          :label="jobsCopy.save"
          :loading="saving"
          :disabled="!draft?.name.trim() || !draft?.command.trim() || !scheduleValid"
        />
      </template>
    </BaseDialog>
  </div>
</template>

<style scoped>
.hg-jobs {
  display: grid;
  gap: var(--hg-space-5);
}
.hg-console {
  display: grid;
  gap: var(--hg-space-3);
}
.hg-console-line {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: start;
  gap: var(--hg-space-2);
}
.hg-console-prompt {
  font-family: var(--hg-mono);
  color: var(--hg-accent);
  padding-top: 0.55rem;
}
.hg-jobs-empty {
  margin: 0;
  font-size: var(--hg-size-base);
}
.hg-job-list,
.hg-run-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
}
.hg-job {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--hg-space-3);
  padding: var(--hg-space-3) 0;
  border-bottom: 1px solid var(--hg-glass-edge);
}
.hg-job:first-child {
  padding-top: 0;
}
.hg-job:last-child {
  border-bottom: 0;
  padding-bottom: 0;
}
.hg-job.is-paused .hg-job-main {
  opacity: 0.6;
}
.hg-job-main {
  display: grid;
  gap: 2px;
  min-width: 0;
}
.hg-job-title {
  display: flex;
  align-items: center;
  gap: var(--hg-space-2);
}
.hg-job-command {
  font-size: var(--hg-size-xs);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hg-job-when {
  font-size: var(--hg-size-xs);
}
.hg-job-actions {
  display: flex;
  align-items: center;
  gap: var(--hg-space-2);
}
.hg-run-row {
  display: grid;
  grid-template-columns: 6rem minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--hg-space-3);
  width: 100%;
  padding: var(--hg-space-2) var(--hg-space-2);
  margin: 0 calc(-1 * var(--hg-space-2));
  font: inherit;
  color: inherit;
  text-align: left;
  background: transparent;
  border: 0;
  border-radius: var(--hg-radius-md);
  cursor: pointer;
  transition: background-color var(--hg-motion-fast) var(--hg-motion-easing);
}
.hg-run-row:hover {
  background: color-mix(in srgb, var(--hg-ink) 5%, transparent);
}
.hg-run-what {
  display: flex;
  align-items: baseline;
  gap: var(--hg-space-2);
  min-width: 0;
  font-size: var(--hg-size-base);
}
.hg-run-what code {
  font-size: var(--hg-size-xs);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hg-run-when {
  font-size: var(--hg-size-xs);
  white-space: nowrap;
}
.hg-job-form {
  display: grid;
  gap: var(--hg-space-4);
}
.hg-job-form-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: end;
  gap: var(--hg-space-4);
}
.hg-job-enabled {
  display: inline-flex;
  align-items: center;
  gap: var(--hg-space-2);
  padding-bottom: 0.5rem;
  font-size: var(--hg-size-base);
}
@media (max-width: 40rem) {
  .hg-job {
    grid-template-columns: minmax(0, 1fr);
  }
  .hg-run-row {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
