<script setup lang="ts">
import type { ComputerUpdate, ComputerView } from '@hangar/shared'
import { computed, ref } from 'vue'
import { useClipboard } from '../../composables/useClipboard.ts'
import { relativeTime } from '../../lib/format.ts'
import { BaseButton, BaseField, BaseInput, BaseMessage } from '../../ui/index.ts'
import ComputerHealth from './ComputerHealth.vue'
import ComputerTerminal from './ComputerTerminal.vue'

// One computer (D90, D91): what it is doing now and why, what each control does, whether its parts
// are running, and its terminal.
const props = defineProps<{ computer: ComputerView; busy: boolean }>()
const emit = defineEmits<{ update: [body: ComputerUpdate]; remove: []; end: [session: string] }>()

const c = computed(() => props.computer)
const until = computed(() =>
  c.value.awayUntil ? new Date(c.value.awayUntil).toLocaleDateString() : '',
)

const STATES: Record<ComputerView['state'], string> = {
  never: 'Not heard from yet',
  offline: 'Offline',
  joining: 'Setting up',
  idle: 'Ready for work',
  working: 'Working',
  in_use: 'In use',
  away: 'Away mode',
  paused: 'Paused',
}

// What the state means and what happens next, in one or two sentences.
const meaning = computed(() => {
  const minutes = c.value.idleMinutes
  switch (c.value.state) {
    case 'never':
      return 'Hangar has not heard from it. Run the command from Add a computer on it.'
    case 'offline':
      return 'It stopped answering: it is off, asleep, or lost its network. A job it was running went back to the queue.'
    case 'joining':
      return 'It is talking to Hangar but cannot run jobs yet. This usually takes a minute; if it stays, check Jobs under Is everything running.'
    case 'idle':
      return 'Nobody is using it, so it takes the next waiting job.'
    case 'working':
      return 'It is running a job. If someone sits down, the job stops within seconds and goes back to the front of the queue.'
    case 'in_use':
      return c.value.watcherMissing
        ? 'Hangar cannot tell whether someone is using it, so it gives it no jobs. See below.'
        : `Someone is using it, so jobs wait. It takes work again after ${minutes} minutes without the mouse or keyboard, unless a game or full-screen app is open.`
    case 'away':
      return `It takes jobs whatever the mouse does, until ${until.value} or until someone signs in or unlocks it.`
    case 'paused':
      return 'You paused it. It takes no jobs until you press Resume.'
  }
  return ''
})

const has = computed(() =>
  [
    c.value.cores && `${c.value.cores} cores`,
    c.value.memoryGb && `${Math.round(c.value.memoryGb)} GB memory`,
    c.value.gpu,
  ]
    .filter(Boolean)
    .join(', '),
)

const awayDays = ref('7')
const days = computed(() => Math.min(60, Math.max(1, Math.round(Number(awayDays.value)) || 7)))
const goAway = () =>
  emit('update', { awayUntil: new Date(Date.now() + days.value * 86_400_000).toISOString() })

const WATCHER = `& ([scriptblock]::Create((irm ${location.origin}/api/m/cluster/files/install-watcher.ps1))) -Hangar ${location.origin}`
const toClipboard = useClipboard()
const copyWatcher = () =>
  toClipboard(WATCHER, 'Copied. Paste it into PowerShell opened as administrator.')
</script>

<template>
  <article class="hg-computer">
    <header class="hg-computer-head">
      <h3>{{ c.name }}</h3>
      <strong :class="`is-${c.state}`">{{ STATES[c.state] }}</strong>
    </header>
    <p>{{ meaning }}</p>
    <p class="hg-muted">
      {{ has || 'Size not reported yet'
      }}<template v-if="c.lastSeenAt">. Last heard from {{ relativeTime(c.lastSeenAt) }}</template
      >.
    </p>

    <BaseMessage v-if="c.watcherMissing" tone="warn" class="hg-computer-fix">
      The Windows watcher is not running on this PC. It tells Hangar when you are using the mouse,
      keyboard or a game, and without it the PC gets no jobs. Run this once in PowerShell opened as
      administrator:
      <code>{{ WATCHER }}</code>
      <BaseButton size="sm" icon="copy" label="Copy" @click="copyWatcher" />
    </BaseMessage>

    <h4>Controls</h4>
    <dl class="hg-computer-controls">
      <div v-if="c.state !== 'never'">
        <dt>
          <template v-if="!c.awayUntil">
            <BaseButton
              size="sm"
              :label="`Away for ${days} days`"
              :disabled="busy"
              @click="goAway"
            />
            <BaseField label="Days" :for="`away-days-${c.id}`" class="hg-computer-days">
              <BaseInput :id="`away-days-${c.id}`" v-model="awayDays" inputmode="numeric" />
            </BaseField>
          </template>
          <BaseButton
            v-else
            size="sm"
            label="I'm back"
            :disabled="busy"
            @click="emit('update', { awayUntil: null })"
          />
        </dt>
        <dd>
          <template v-if="!c.awayUntil">
            For when you leave the PC for a while: it takes jobs even if the mouse moves, and
            Windows is kept from sleeping. Signing in or unlocking it ends away mode.
          </template>
          <template v-else>
            Away until {{ until }}. Press this to go back to taking jobs only while the PC is idle.
          </template>
        </dd>
      </div>
      <div v-if="c.state !== 'never'">
        <dt>
          <BaseButton
            size="sm"
            variant="ghost"
            :label="c.paused ? 'Resume' : 'Pause'"
            :disabled="busy"
            @click="emit('update', { paused: !c.paused })"
          />
        </dt>
        <dd>
          {{
            c.paused
              ? 'Lets it take jobs again.'
              : 'Stops it taking jobs until you resume. A job it is running goes back to the queue.'
          }}
        </dd>
      </div>
      <div>
        <dt>
          <BaseButton
            size="sm"
            variant="ghost"
            label="Remove"
            :disabled="busy"
            @click="emit('remove')"
          />
        </dt>
        <dd v-if="c.state === 'never'">
          It has not been set up yet. If you added it by mistake, or set the computer up under
          another name, remove this one.
        </dd>
        <dd v-else>Takes it out of Hangar for good. To add it back, add it again.</dd>
      </div>
    </dl>

    <h4>Is everything running?</h4>
    <ComputerHealth :computer="c" />

    <h4>Terminal</h4>
    <ComputerTerminal
      :computer="c"
      :busy="busy"
      @update="(body) => emit('update', body)"
      @end="(name) => emit('end', name)"
    />
  </article>
</template>

<style scoped>
.hg-computer {
  display: grid;
  gap: var(--hg-space-2);
}
.hg-computer p {
  margin: 0;
}
.hg-computer-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: var(--hg-space-2);
}
.hg-computer-head h3 {
  margin: 0;
  font-size: var(--hg-size-md);
}
.is-idle,
.is-working,
.is-away {
  color: var(--hg-status-ready);
}
.is-offline {
  color: var(--hg-status-failed);
}
.is-in_use,
.is-joining {
  color: var(--hg-status-building);
}
.hg-computer h4 {
  margin: var(--hg-space-3) 0 0;
  font-size: var(--hg-size-sm);
  color: var(--hg-ink-muted);
  text-transform: uppercase;
  letter-spacing: 0.06em;
}
.hg-computer-controls {
  margin: 0;
  display: grid;
  gap: var(--hg-space-3);
}
.hg-computer-controls > div {
  display: grid;
  grid-template-columns: 13rem 1fr;
  gap: var(--hg-space-1) var(--hg-space-3);
  align-items: start;
}
.hg-computer-controls dt {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  gap: var(--hg-space-2);
}
.hg-computer-controls dd {
  margin: 0;
  color: var(--hg-ink-muted);
  font-size: var(--hg-size-sm);
}
.hg-computer-days {
  width: 4.5rem;
}
@media (max-width: 40rem) {
  .hg-computer-controls > div {
    grid-template-columns: 1fr;
  }
}
.hg-computer-fix :deep(.p-message-text) {
  display: grid;
  gap: var(--hg-space-2);
  justify-items: start;
}
.hg-computer-fix code {
  overflow-wrap: anywhere;
}
</style>
