<script setup lang="ts">
import type { ClusterOverview, ComputerState, ComputerView, QueueJobView } from '@hangar/shared'
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { api, messageOf } from '../api/client.ts'
import ComputerHealth from '../components/cluster/ComputerHealth.vue'
import ComputerTerminal from '../components/cluster/ComputerTerminal.vue'
import HgPanel from '../components/HgPanel.vue'
import PageHeader from '../components/PageHeader.vue'
import { useClipboard } from '../composables/useClipboard.ts'
import { useDocumentTitle } from '../composables/useDocumentTitle.ts'
import { relativeTime } from '../lib/format.ts'
import { useModulesStore } from '../stores/modules.ts'
import { useSessionStore } from '../stores/session.ts'
import {
  BaseButton,
  BaseField,
  BaseInput,
  BaseMessage,
  BaseSkeleton,
  BaseSwitch,
  useConfirmAction,
  useNotify,
} from '../ui/index.ts'

// Computers (D90): the extra computers that run queued jobs while nobody is using them, and the
// queue. Built for a phone first, since that is where a job is queued while away.
useDocumentTitle('Computers')
const session = useSessionStore()
const modules = useModulesStore()
const notify = useNotify()
const confirm = useConfirmAction()

const data = ref<ClusterOverview | null>(null)
const error = ref<string | null>(null)
const busy = ref<string | null>(null)
let timer: ReturnType<typeof setInterval> | null = null

async function load() {
  if (!session.isAdmin) return
  try {
    data.value = await api('clusterOverview')
    error.value = null
  } catch (e) {
    error.value = messageOf(e)
  }
}

onMounted(() => {
  void modules.load()
  void load()
  timer = setInterval(() => void load(), 5000)
})
onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
})

const off = computed(() => modules.loaded && !modules.isOn('cluster'))

async function act(key: string, run: () => Promise<ClusterOverview>, done?: string) {
  busy.value = key
  try {
    data.value = await run()
    if (done) notify.success(done)
  } catch (e) {
    notify.error(messageOf(e))
  } finally {
    busy.value = null
  }
}

const STATES: Record<ComputerState, string> = {
  never: 'Not heard from yet',
  offline: 'Offline',
  joining: 'Setting up',
  idle: 'Ready for work',
  working: 'Working',
  in_use: 'In use',
  away: 'Away mode',
  paused: 'Paused',
}
const has = (c: ComputerView) =>
  [c.cores && `${c.cores} cores`, c.memoryGb && `${Math.round(c.memoryGb)} GB memory`, c.gpu]
    .filter(Boolean)
    .join(', ')

// Adding a computer.
const newName = ref('')
const command = ref<string | null>(null)
async function add() {
  busy.value = 'add'
  try {
    const made = await api('addComputer', { body: { name: newName.value.trim() } })
    data.value = made.overview
    command.value = made.command
    newName.value = ''
  } catch (e) {
    notify.error(messageOf(e))
  } finally {
    busy.value = null
  }
}
const toClipboard = useClipboard()
const copy = () => toClipboard(command.value!)

const awayDays = ref('7')
const change = (c: ComputerView, body: Parameters<typeof api<'updateComputer'>>[1]['body']) =>
  act(c.id, () => api('updateComputer', { params: { id: c.id }, body }))
const goAway = (c: ComputerView) => {
  const days = Math.min(60, Math.max(1, Number(awayDays.value) || 7))
  return change(c, { awayUntil: new Date(Date.now() + days * 86_400_000).toISOString() })
}
const endSession = (c: ComputerView, name: string) =>
  act(
    c.id,
    () => api('endTerminalSession', { params: { id: c.id, name } }),
    `Ended the session ${name}.`,
  )
async function remove(c: ComputerView) {
  const ok = await confirm({
    title: `Remove ${c.name}?`,
    body: 'Its job goes back to the queue and Hangar stops accepting it. To clean up the computer itself, run sudo k3s-agent-uninstall.sh there.',
    action: 'Remove',
  })
  if (ok) await act(c.id, () => api('removeComputer', { params: { id: c.id } }))
}

// Queueing a job.
const form = reactive({
  name: '',
  image: '',
  command: '',
  cores: '4',
  memoryGb: '4',
  gpu: false,
})
async function queue() {
  await act(
    'queue',
    async () => {
      const next = await api('queueJob', {
        body: { ...form, cores: Number(form.cores), memoryGb: Number(form.memoryGb) },
      })
      form.name = ''
      return next
    },
    'Queued.',
  )
}

const statusWords: Record<QueueJobView['status'], string> = {
  waiting: 'Waiting',
  running: 'Running',
  succeeded: 'Done',
  failed: 'Failed',
  cancelled: 'Cancelled',
}
const active = (j: QueueJobView) => j.status === 'waiting' || j.status === 'running'
</script>

<template>
  <PageHeader
    title="Computers"
    subtitle="Extra computers that run your queued jobs while nobody is using them."
  />

  <BaseMessage v-if="!session.isAdmin" tone="info">Only an admin can use this page.</BaseMessage>
  <BaseMessage v-else-if="off" tone="info">
    Computers is turned off. Turn it on under Settings, System, Modules.
  </BaseMessage>
  <BaseMessage v-else-if="error" tone="error">{{ error }}</BaseMessage>
  <BaseSkeleton v-else-if="!data" height="12rem" />

  <div v-else class="hg-computers">
    <BaseMessage v-if="!data.ready" tone="warn">
      The server is not ready for other computers yet. Run <code>sudo hangar-cluster</code> on it
      once, then reload this page.
    </BaseMessage>

    <HgPanel title="Computers">
      <p v-if="!data.computers.length" class="hg-muted">None yet. Add one below.</p>
      <ul class="hg-computers-list">
        <li v-for="c in data.computers" :key="c.id">
          <div class="hg-computers-head">
            <h3>{{ c.name }}</h3>
            <strong>{{ STATES[c.state] }}</strong>
          </div>
          <p class="hg-muted">
            {{ has(c)
            }}<template v-if="c.lastSeenAt">. Seen {{ relativeTime(c.lastSeenAt) }}</template>
            <template v-if="c.awayUntil"
              >. Away until {{ new Date(c.awayUntil).toLocaleDateString() }}</template
            >
          </p>
          <p class="hg-muted">It takes jobs after {{ c.idleMinutes }} idle minutes.</p>
          <div class="hg-computers-actions">
            <BaseButton
              v-if="!c.awayUntil"
              size="sm"
              :label="`Away for ${awayDays || 7} days`"
              :disabled="busy === c.id"
              @click="goAway(c)"
            />
            <BaseButton
              v-else
              size="sm"
              label="I'm back"
              :disabled="busy === c.id"
              @click="change(c, { awayUntil: null })"
            />
            <BaseButton
              size="sm"
              variant="ghost"
              :label="c.paused ? 'Resume' : 'Pause'"
              :disabled="busy === c.id"
              @click="change(c, { paused: !c.paused })"
            />
            <BaseButton
              size="sm"
              variant="ghost"
              label="Remove"
              :disabled="busy === c.id"
              @click="remove(c)"
            />
          </div>
          <h4>Health</h4>
          <ComputerHealth :computer="c" />
          <h4>Terminal</h4>
          <ComputerTerminal
            :computer="c"
            :busy="busy === c.id"
            @update="(body) => change(c, body)"
            @end="(name) => endSession(c, name)"
          />
        </li>
      </ul>
      <BaseField v-if="data.computers.length" label="Days for away mode" for="away-days">
        <BaseInput id="away-days" v-model="awayDays" inputmode="numeric" />
      </BaseField>
    </HgPanel>

    <HgPanel title="Add a computer">
      <ol class="hg-computers-steps">
        <li>
          On Windows, open PowerShell as administrator and run
          <code>wsl --install -d Ubuntu-24.04</code>. Restart if it asks.
        </li>
        <li>Type a name below and press <strong>Add</strong>.</li>
        <li>Run the command Hangar shows inside Ubuntu. Open the Tailscale link if it asks.</li>
        <li>
          Run the two PowerShell commands it prints, as administrator. They tell Hangar when you are
          using the PC, and bring Linux back by itself after a restart.
        </li>
      </ol>
      <p class="hg-muted">
        Leaving it for a while? Read
        <RouterLink
          :to="{
            name: 'guide',
            params: { slug: 'computers' },
            hash: '#how-to-leave-your-pc-for-a-week',
          }"
          >how to leave your PC for a week</RouterLink
        >.
      </p>
      <form class="hg-form" @submit.prevent="add">
        <BaseField label="Name" for="computer-name" help="Lowercase, like gaming-pc.">
          <BaseInput id="computer-name" v-model="newName" autocomplete="off" />
        </BaseField>
        <BaseButton
          type="submit"
          label="Add"
          :disabled="!newName.trim()"
          :loading="busy === 'add'"
        />
      </form>
      <div v-if="command" class="hg-computers-command">
        <p>Run this on that computer. It holds its key and is shown only now.</p>
        <code>{{ command }}</code>
        <BaseButton size="sm" label="Copy" @click="copy" />
      </div>
    </HgPanel>

    <HgPanel title="Queue a job">
      <form class="hg-form" @submit.prevent="queue">
        <BaseField label="Name" for="job-name">
          <BaseInput id="job-name" v-model="form.name" />
        </BaseField>
        <BaseField label="Image" for="job-image" help="A published image, like python:3.13.">
          <BaseInput id="job-image" v-model="form.image" autocapitalize="none" />
        </BaseField>
        <BaseField
          label="Command"
          for="job-command"
          help="Optional. Files saved in /data stay on that computer."
        >
          <BaseInput id="job-command" v-model="form.command" autocapitalize="none" />
        </BaseField>
        <BaseField label="Cores" for="job-cores">
          <BaseInput id="job-cores" v-model="form.cores" inputmode="numeric" />
        </BaseField>
        <BaseField label="Memory (GB)" for="job-memory">
          <BaseInput id="job-memory" v-model="form.memoryGb" inputmode="numeric" />
        </BaseField>
        <div class="hg-switch-row">
          <BaseSwitch id="job-gpu" v-model="form.gpu" />
          <label for="job-gpu">Use the graphics card</label>
        </div>
        <BaseButton
          type="submit"
          label="Queue it"
          :disabled="!form.name.trim() || !form.image.trim()"
          :loading="busy === 'queue'"
        />
      </form>
    </HgPanel>

    <HgPanel title="Queue">
      <p v-if="!data.jobs.length" class="hg-muted">No jobs yet.</p>
      <ul class="hg-computers-list">
        <li v-for="j in data.jobs" :key="j.id">
          <div class="hg-computers-head">
            <h3>{{ j.name }}</h3>
            <strong>{{ statusWords[j.status] }}</strong>
          </div>
          <p class="hg-muted">
            {{ j.image }}, {{ j.cores }} cores, {{ j.memoryGb }} GB{{
              j.gpu ? ', graphics card' : ''
            }}. Queued {{ relativeTime(j.createdAt)
            }}<template v-if="j.computer">, on {{ j.computer }}</template
            >.
          </p>
          <p v-if="j.note">{{ j.note }}</p>
          <details v-if="j.log">
            <summary>Log</summary>
            <pre>{{ j.log }}</pre>
          </details>
          <div class="hg-computers-actions">
            <BaseButton
              v-if="active(j)"
              size="sm"
              variant="ghost"
              label="Cancel"
              :disabled="busy === j.id"
              @click="act(j.id, () => api('cancelQueueJob', { params: { id: j.id } }))"
            />
            <template v-else>
              <BaseButton
                size="sm"
                label="Run again"
                :disabled="busy === j.id"
                @click="act(j.id, () => api('retryQueueJob', { params: { id: j.id } }))"
              />
              <BaseButton
                size="sm"
                variant="ghost"
                label="Delete"
                :disabled="busy === j.id"
                @click="act(j.id, () => api('removeQueueJob', { params: { id: j.id } }))"
              />
            </template>
          </div>
        </li>
      </ul>
    </HgPanel>
  </div>
</template>

<style scoped>
.hg-computers {
  display: grid;
  gap: var(--hg-space-5);
}
.hg-computers-list {
  list-style: none;
  margin: 0 0 var(--hg-space-3);
  padding: 0;
  display: grid;
  gap: var(--hg-space-4);
}
.hg-computers-list li {
  border-bottom: 1px solid var(--hg-line);
  padding-bottom: var(--hg-space-3);
}
.hg-computers-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: var(--hg-space-2);
}
.hg-computers-head h3 {
  margin: 0;
  font-size: var(--hg-size-md);
}
.hg-computers-list p {
  margin: var(--hg-space-1) 0 0;
}
.hg-computers-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--hg-space-2);
  margin-top: var(--hg-space-2);
}
.hg-computers-list h4 {
  margin: var(--hg-space-4) 0 var(--hg-space-2);
  font-size: var(--hg-size-sm);
  color: var(--hg-ink-muted);
  text-transform: uppercase;
  letter-spacing: 0.06em;
}
.hg-computers-steps {
  margin: 0 0 var(--hg-space-3);
  padding-left: 1.25rem;
  display: grid;
  gap: var(--hg-space-2);
}
.hg-switch-row {
  display: flex;
  align-items: center;
  gap: var(--hg-space-2);
}
.hg-computers-command {
  display: grid;
  gap: var(--hg-space-2);
  justify-items: start;
  margin-top: var(--hg-space-4);
}
.hg-computers code,
.hg-computers pre {
  overflow-wrap: anywhere;
  white-space: pre-wrap;
  max-width: 100%;
}
.hg-computers pre {
  max-height: 16rem;
  overflow: auto;
  font-size: var(--hg-size-xs);
}
</style>
