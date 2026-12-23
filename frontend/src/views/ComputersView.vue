<script setup lang="ts">
import type { ClusterOverview, ComputerView, QueueJobView } from '@hangar/shared'
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api, messageOf } from '../api/client.ts'
import ComputerCard from '../components/cluster/ComputerCard.vue'
import EmptyState from '../components/EmptyState.vue'
import HgPanel from '../components/HgPanel.vue'
import PageHeader from '../components/PageHeader.vue'
import { useClipboard } from '../composables/useClipboard.ts'
import { useDocumentTitle } from '../composables/useDocumentTitle.ts'
import { relativeTime } from '../lib/format.ts'
import { useModulesStore } from '../stores/modules.ts'
import { useSessionStore } from '../stores/session.ts'
import {
  BaseButton,
  BaseExpand,
  BaseField,
  BaseInput,
  BaseMessage,
  BaseSkeleton,
  BaseSwitch,
  BaseTabs,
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

/** Computers that run jobs: all but the server's own terminal (D105). */
const helpers = computed(() => data.value?.computers.filter((c) => !c.isServer) ?? [])
const server = computed(() => data.value?.computers.find((c) => c.isServer) ?? null)

const off = computed(() => modules.loaded && !modules.isOn('cluster'))

// Three tabs, kept in the address (?tab=jobs) so a link or a reload opens the same one.
type Tab = 'computers' | 'jobs' | 'add'
const route = useRoute()
const router = useRouter()
const TABS: Tab[] = ['computers', 'jobs', 'add']
const tab = ref<Tab>(TABS.includes(route.query.tab as Tab) ? (route.query.tab as Tab) : 'computers')
watch(tab, (value) =>
  router.replace({ query: { ...route.query, tab: value === 'computers' ? undefined : value } }),
)
const tabs = computed(() => {
  const running = data.value?.jobs.filter((j) => active(j)).length ?? 0
  return [
    { value: 'computers' as const, label: `Computers (${data.value?.computers.length ?? 0})` },
    { value: 'jobs' as const, label: running ? `Jobs (${running} active)` : 'Jobs' },
    { value: 'add' as const, label: 'Add a computer' },
  ]
})
const queueFormOpen = ref(false)
async function openQueueForm() {
  queueFormOpen.value = true
  await nextTick()
  document.getElementById('job-name')?.focus()
}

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

// Adding a computer.
const newName = ref('')
const command = ref<string | null>(null)
const added = ref<string | null>(null)
// The computer just added, once it has reported: the setup command ran, so Windows is next.
const addedComputer = computed(() =>
  added.value ? (data.value?.computers.find((c) => c.name === added.value) ?? null) : null,
)
const addedConnected = computed(
  () => !!addedComputer.value && addedComputer.value.state !== 'never',
)
const WINDOWS_LINES = [
  `& ([scriptblock]::Create((irm ${location.origin}/api/m/cluster/files/install-watcher.ps1))) -Hangar ${location.origin}`,
  `& ([scriptblock]::Create((irm ${location.origin}/api/m/cluster/files/keeper.ps1)))`,
]
async function add() {
  busy.value = 'add'
  try {
    const made = await api('addComputer', { body: { name: newName.value.trim() } })
    data.value = made.overview
    command.value = made.command
    added.value = newName.value.trim()
    newName.value = ''
  } catch (e) {
    notify.error(messageOf(e))
  } finally {
    busy.value = null
  }
}
const toClipboard = useClipboard()
const copy = () => toClipboard(command.value!, 'Copied. Paste it into Ubuntu on that computer.')
const SERVER_COMMAND = 'sudo hangar-terminal'
const copyServer = () => toClipboard(SERVER_COMMAND, 'Copied. Run it on the server.')
const copyWindows = () =>
  toClipboard(WINDOWS_LINES.join('\n'), 'Copied. Paste it into PowerShell opened as administrator.')

const change = (c: ComputerView, body: Parameters<typeof api<'updateComputer'>>[1]['body']) =>
  act(c.id, () => api('updateComputer', { params: { id: c.id }, body }))
const endSession = (c: ComputerView, name: string) =>
  act(
    c.id,
    () => api('endTerminalSession', { params: { id: c.id, name } }),
    `Ended the session ${name}.`,
  )
async function remove(c: ComputerView) {
  const ok = await confirm({
    title: `Remove ${c.name}?`,
    body: c.isServer
      ? 'Its terminal leaves Hangar, and Claude Code cannot use it any more. To add it again, run sudo hangar-terminal on the server.'
      : 'Its job goes back to the queue and Hangar stops accepting it. To clean up the computer itself, run sudo k3s-agent-uninstall.sh there.',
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
const anyGpu = computed(() => !!data.value?.computers.some((c) => c.gpu))
/** Fills the form with a small job that shows the computer works, with its graphics card if any. */
function testJob() {
  Object.assign(
    form,
    anyGpu.value
      ? {
          name: 'test-graphics-card',
          image: 'nvidia/cuda:12.9.1-base-ubuntu24.04',
          command: 'nvidia-smi',
          cores: '2',
          memoryGb: '2',
          gpu: true,
        }
      : {
          name: 'test-computer',
          image: 'busybox:1.37',
          command: 'echo "Hello from $(hostname)"; nproc; free -m',
          cores: '1',
          memoryGb: '1',
          gpu: false,
        },
  )
}

async function queue() {
  await act(
    'queue',
    async () => {
      const next = await api('queueJob', {
        body: { ...form, cores: Number(form.cores), memoryGb: Number(form.memoryGb) },
      })
      form.name = ''
      queueFormOpen.value = false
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
const STATE_WORDS: Partial<Record<ComputerView['state'], string>> = {
  never: 'not set up yet',
  offline: 'offline',
  joining: 'still setting up',
  in_use: 'in use',
  paused: 'paused',
}
/** Why a job is waiting, from what the computers are doing now. */
function waitingWhy(): string {
  const computers = helpers.value
  if (!computers.length) return 'Waiting for a computer: add one first.'
  if (computers.some((c) => c.state === 'idle' || c.state === 'away'))
    return 'About to start: Hangar checks the queue every minute.'
  if (computers.some((c) => c.state === 'working'))
    return 'Waiting for the job before it to finish, or for a computer big enough.'
  const why = computers.map((c) => `${c.name} is ${STATE_WORDS[c.state] ?? c.state}`).join(', ')
  return `Waiting: no computer is free (${why}). Press Away on a computer to start it now.`
}
function explain(j: QueueJobView): string | null {
  if (j.note) return j.note
  if (j.status === 'waiting') return waitingWhy()
  if (j.status === 'running' && j.startedAt) return `Started ${relativeTime(j.startedAt)}.`
  if (j.status === 'failed') return 'It ended with an error. Its log says why.'
  return null
}
const active = (j: QueueJobView) => j.status === 'waiting' || j.status === 'running'
</script>

<template>
  <PageHeader
    help="computers"
    title="Computers"
    subtitle="Terminals on your computers and this server, and long jobs on a PC while you are not using it."
  >
    <template v-if="data && session.isAdmin && !off" #actions>
      <BaseButton
        v-if="tab === 'jobs'"
        class="hg-swap"
        variant="primary"
        icon="plus"
        label="Queue a job"
        @click="openQueueForm"
      />
      <BaseButton
        v-else-if="tab === 'computers'"
        class="hg-swap"
        :variant="helpers.length ? 'secondary' : 'primary'"
        icon="plus"
        label="Add a computer"
        @click="tab = 'add'"
      />
    </template>
  </PageHeader>

  <BaseMessage v-if="!session.isAdmin" tone="info">Only an admin can use this page.</BaseMessage>
  <BaseMessage v-else-if="off" tone="info">
    Computers is turned off. Turn it on under Settings, System, Modules.
  </BaseMessage>
  <BaseMessage v-else-if="error" tone="error">{{ error }}</BaseMessage>
  <BaseSkeleton v-else-if="!data" height="12rem" />

  <div v-else class="hg-computers">
    <BaseMessage v-if="!data.ready && (helpers.length || tab !== 'computers')" tone="warn">
      The server is not ready for other computers yet. Run <code>sudo hangar-cluster</code> on it
      once, then reload this page.
    </BaseMessage>

    <BaseTabs v-model="tab" :tabs="tabs">
      <template #computers>
        <EmptyState
          v-if="!data.computers.length"
          title="No computers yet"
          body="Add a PC, and Hangar runs queued jobs on it whenever nobody is using it. Jobs never touch your files or your other apps."
        >
          <BaseButton variant="primary" icon="plus" label="Add a computer" @click="tab = 'add'" />
        </EmptyState>
        <ul v-else class="hg-computers-list">
          <li v-for="c in data.computers" :key="c.id">
            <ComputerCard
              :computer="c"
              :busy="busy === c.id"
              @update="(body) => change(c, body)"
              @remove="remove(c)"
              @end="(name) => endSession(c, name)"
            />
          </li>
        </ul>
        <div v-if="!server" class="hg-computers-server">
          <p class="hg-muted">
            Want a terminal on this server too? Run this on it once, from your own account.
          </p>
          <code>{{ SERVER_COMMAND }}</code>
          <BaseButton size="sm" icon="copy" label="Copy" @click="copyServer" />
        </div>
      </template>

      <template #jobs>
        <BaseExpand>
          <HgPanel v-if="queueFormOpen" title="Queue a job">
            <p class="hg-muted hg-computers-intro">
              A job runs one program in a container on whichever computer is free. It can reach the
              internet, but not your home network or your other apps.
            </p>
            <p v-if="helpers.length" class="hg-computers-try">
              <BaseButton
                size="sm"
                variant="ghost"
                icon="plus"
                :label="anyGpu ? 'Fill in a graphics card test' : 'Fill in a test job'"
                @click="testJob"
              />
            </p>
            <form class="hg-form" @submit.prevent="queue">
              <BaseField label="Name" for="job-name">
                <BaseInput id="job-name" v-model="form.name" />
              </BaseField>
              <BaseField label="Image" for="job-image" help="Like python:3.13, or a CUDA image.">
                <BaseInput id="job-image" v-model="form.image" autocapitalize="none" />
              </BaseField>
              <BaseField
                label="Command"
                for="job-command"
                help="Optional. Files saved in /data stay on that computer."
              >
                <BaseInput id="job-command" v-model="form.command" autocapitalize="none" />
              </BaseField>
              <div class="hg-computers-pair">
                <BaseField label="Cores" for="job-cores">
                  <BaseInput id="job-cores" v-model="form.cores" inputmode="numeric" />
                </BaseField>
                <BaseField label="Memory (GB)" for="job-memory">
                  <BaseInput id="job-memory" v-model="form.memoryGb" inputmode="numeric" />
                </BaseField>
              </div>
              <div class="hg-switch-row">
                <BaseSwitch id="job-gpu" v-model="form.gpu" />
                <label for="job-gpu">Use the graphics card</label>
              </div>
              <div class="hg-computers-actions">
                <BaseButton
                  type="submit"
                  variant="primary"
                  label="Queue it"
                  :disabled="!form.name.trim() || !form.image.trim()"
                  :loading="busy === 'queue'"
                />
                <BaseButton variant="ghost" label="Close" @click="queueFormOpen = false" />
              </div>
            </form>
          </HgPanel>
        </BaseExpand>

        <EmptyState
          v-if="!data.jobs.length && !queueFormOpen"
          title="No jobs yet"
          body="A job is a program to run on a free computer, like a script that trains a model or renders a video."
        >
          <BaseButton icon="plus" label="Queue a job" @click="openQueueForm" />
        </EmptyState>
        <ul v-else-if="data.jobs.length" class="hg-computers-list">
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
            <p v-if="explain(j)">{{ explain(j) }}</p>
            <details v-if="j.log" :open="j.status === 'failed' || undefined">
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
      </template>

      <template #add>
        <ol class="hg-computers-steps">
          <li :class="{ 'is-done': !!command }">
            <strong>Install Linux on the PC.</strong> On Windows, open PowerShell as administrator
            and run <code>wsl --install -d Ubuntu-24.04</code>. Restart if it asks.
          </li>
          <li :class="{ 'is-done': !!command }">
            <strong>Name it.</strong>
            <form class="hg-form hg-computers-name" @submit.prevent="add">
              <BaseField label="Name" for="computer-name" help="Lowercase, like gaming-pc.">
                <BaseInput id="computer-name" v-model="newName" autocomplete="off" />
              </BaseField>
              <BaseButton
                type="submit"
                variant="primary"
                label="Add"
                :disabled="!newName.trim()"
                :loading="busy === 'add'"
              />
            </form>
          </li>
          <li :class="{ 'is-done': addedConnected }">
            <strong>Connect it.</strong> Run the command Hangar shows in Ubuntu, not PowerShell.
            <div v-if="command && !addedConnected" class="hg-computers-command">
              <code>{{ command }}</code>
              <BaseButton size="sm" icon="copy" label="Copy" @click="copy" />
              <p class="hg-muted" role="status">
                It is shown only now. Waiting for {{ added }} to connect.
              </p>
            </div>
          </li>
          <li>
            <strong>Finish on Windows.</strong> Paste two lines into PowerShell opened as
            administrator, so Hangar knows when you use the PC and it comes back after a restart.
            <div v-if="addedConnected" class="hg-computers-command">
              <code>{{ WINDOWS_LINES.join('\n') }}</code>
              <BaseButton size="sm" icon="copy" label="Copy both lines" @click="copyWindows" />
              <p class="hg-muted" role="status">{{ added }} is connected.</p>
            </div>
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
      </template>
    </BaseTabs>
  </div>
</template>

<style scoped>
.hg-computers {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--hg-space-5);
}
.hg-computers-intro {
  margin: 0 0 var(--hg-space-4);
}
.hg-computers-try {
  margin: 0 0 var(--hg-space-4);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--hg-space-2);
}
.hg-computers-next :deep(.p-message-text) {
  display: grid;
  gap: var(--hg-space-2);
  justify-items: start;
}
.hg-computers-list {
  list-style: none;
  margin: 0 0 var(--hg-space-3);
  padding: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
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
.hg-computers-steps {
  margin: 0 0 var(--hg-space-4);
  padding-left: 1.5rem;
  display: grid;
  gap: var(--hg-space-4);
  max-width: var(--hg-width-narrow);
}
.hg-computers-steps li.is-done::marker {
  color: var(--hg-status-ready);
}
.hg-computers-name {
  margin-top: var(--hg-space-2);
}
.hg-computers-server {
  display: grid;
  gap: var(--hg-space-2);
  justify-items: start;
}
.hg-computers-server p {
  margin: 0;
}
.hg-computers-pair {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(8rem, 1fr));
  gap: var(--hg-space-3);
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
