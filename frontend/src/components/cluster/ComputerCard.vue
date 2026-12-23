<script setup lang="ts">
import type { ComputerUpdate, ComputerView } from '@hangar/shared'
import { computed, ref } from 'vue'
import { useClipboard } from '../../composables/useClipboard.ts'
import { relativeTime } from '../../lib/format.ts'
import { homeSession } from '../../lib/terminal.ts'
import {
  BaseButton,
  BaseField,
  BaseIcon,
  BaseInput,
  BaseMessage,
  type IconName,
} from '../../ui/index.ts'
import ComputerHealth from './ComputerHealth.vue'
import ComputerTerminal from './ComputerTerminal.vue'

// One computer (D90, D91): what it is doing now and why, what each control does, whether its parts
// are running, and its terminal. The server's own card (D105) is only a terminal.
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

const STATE_ICONS: Record<ComputerView['state'], IconName> = {
  never: 'clock',
  offline: 'x-circle',
  joining: 'progress',
  idle: 'check-circle',
  working: 'progress',
  in_use: 'user',
  away: 'check-circle',
  paused: 'minus-circle',
}

const stateWords = computed(() =>
  c.value.isServer && c.value.state === 'idle' ? 'Connected' : STATES[c.value.state],
)

// What the state means and what happens next, in one or two sentences.
const meaning = computed(() => {
  if (c.value.isServer) {
    return c.value.terminal.connected
      ? 'The computer Hangar runs on. It has a terminal, and never runs queued jobs.'
      : 'The computer Hangar runs on. Its terminal is not connected: run sudo hangar-terminal on it again.'
  }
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

/** Straight into the terminal, without opening the card's details. */
const terminal = computed(() => ({
  name: 'terminal',
  params: { id: c.value.id, session: homeSession(c.value.terminal.sessions.map((s) => s.name)) },
}))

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
      <span class="hg-computer-state" :class="`is-${c.state}`">
        <BaseIcon :name="STATE_ICONS[c.state]" :size="16" />
        {{ stateWords }}
      </span>
      <template v-if="c.terminal.enabled && c.state !== 'never'">
        <RouterLink
          v-if="c.terminal.connected"
          :to="terminal"
          class="hg-computer-terminal hg-press"
          :aria-label="`Open a terminal on ${c.name}`"
        >
          <BaseIcon name="terminal" :size="20" />
          <span>Terminal</span>
        </RouterLink>
        <span
          v-else
          v-hint.left="'Its terminal is not connected right now'"
          class="hg-computer-terminal is-off"
          role="img"
          :aria-label="`The terminal on ${c.name} is not connected right now`"
        >
          <BaseIcon name="terminal" :size="20" />
          <span>Terminal</span>
        </span>
      </template>
    </header>
    <p>{{ meaning }}</p>
    <p v-if="!c.isServer" class="hg-muted">
      {{ has || 'Size not reported yet'
      }}<template v-if="c.lastSeenAt">. Last heard from {{ relativeTime(c.lastSeenAt) }}</template
      >.
    </p>

    <BaseMessage v-if="c.watcherMissing" tone="warn" class="hg-computer-fix">
      The Windows watcher is not running, so this PC gets no jobs. Run this once in PowerShell
      opened as administrator:
      <code>{{ WATCHER }}</code>
      <BaseButton size="sm" icon="copy" label="Copy" @click="copyWatcher" />
    </BaseMessage>

    <div v-if="!c.isServer && c.state !== 'never'" class="hg-computer-actions">
      <template v-if="!c.awayUntil">
        <BaseField label="Days" :for="`away-days-${c.id}`" class="hg-computer-days">
          <BaseInput :id="`away-days-${c.id}`" v-model="awayDays" inputmode="numeric" />
        </BaseField>
        <BaseButton :label="`Away for ${days} days`" :disabled="busy" @click="goAway" />
      </template>
      <BaseButton
        v-else
        label="I'm back"
        :disabled="busy"
        @click="emit('update', { awayUntil: null })"
      />
      <BaseButton
        variant="ghost"
        :label="c.paused ? 'Resume' : 'Pause'"
        :disabled="busy"
        @click="emit('update', { paused: !c.paused })"
      />
    </div>
    <p v-if="!c.isServer && c.state !== 'never'" class="hg-muted hg-computer-note">
      <template v-if="!c.awayUntil">
        Away takes jobs even while the mouse moves, until someone signs in or unlocks it.
      </template>
      <template v-else>Away until {{ until }}.</template>
      Pause stops new jobs until you resume.
    </p>

    <details class="hg-computer-more">
      <summary>
        <BaseIcon name="forward" :size="18" />
        {{ c.isServer ? 'Terminal' : 'Health and terminal' }}
      </summary>
      <template v-if="!c.isServer">
        <h4>Is everything running?</h4>
        <ComputerHealth :computer="c" />
        <h4>Terminal</h4>
      </template>
      <ComputerTerminal
        :computer="c"
        :busy="busy"
        @update="(body) => emit('update', body)"
        @end="(name) => emit('end', name)"
      />
      <h4>Remove</h4>
      <p class="hg-muted">
        {{
          c.isServer
            ? 'Takes its terminal out of Hangar. To stop the program on the server too, run sudo hangar-terminal off there instead.'
            : c.state === 'never'
              ? 'It has not been set up yet. Remove it if you added it by mistake.'
              : 'Takes it out of Hangar. A job it is running goes back to the queue.'
        }}
      </p>
      <BaseButton
        size="sm"
        variant="danger"
        icon="trash"
        :label="`Remove ${c.name}`"
        :disabled="busy"
        @click="emit('remove')"
      />
    </details>
  </article>
</template>

<style scoped>
.hg-computer {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--hg-space-2);
}
.hg-computer p {
  margin: 0;
}
.hg-computer-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--hg-space-2) var(--hg-space-3);
}
.hg-computer-head h3 {
  flex: 1 1 auto;
  margin: 0;
  font-size: var(--hg-size-md);
}
/* A small terminal window, dark in both themes. */
.hg-computer-terminal {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--hg-space-2);
  min-height: 2.75rem;
  padding: 0 var(--hg-space-3);
  border: 1px solid var(--hg-line);
  border-radius: var(--hg-radius-md);
  background: var(--hg-console);
  color: var(--hg-console-ink);
  font-weight: var(--hg-weight-medium);
  text-decoration: none;
}
a.hg-computer-terminal:hover {
  border-color: var(--hg-accent);
}
.hg-computer-terminal.is-off {
  opacity: 0.45;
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
.hg-computer-state {
  display: inline-flex;
  align-items: center;
  gap: var(--hg-space-1);
  font-weight: var(--hg-weight-semibold);
}
.hg-computer h4 {
  margin: var(--hg-space-4) 0 var(--hg-space-2);
  font-size: var(--hg-size-sm);
  color: var(--hg-ink-muted);
}
.hg-computer-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  gap: var(--hg-space-2);
  margin-top: var(--hg-space-2);
}
.hg-computer-days {
  width: 4.5rem;
}
.hg-computer-note {
  font-size: var(--hg-size-sm);
}
.hg-computer-more {
  margin-top: var(--hg-space-2);
}
.hg-computer-more summary {
  min-height: 2.75rem;
  display: flex;
  align-items: center;
  gap: var(--hg-space-1);
  width: fit-content;
  padding-right: var(--hg-space-2);
  list-style: none;
  cursor: pointer;
  color: var(--hg-ink-muted);
  font-weight: var(--hg-weight-medium);
}
.hg-computer-more summary::-webkit-details-marker {
  display: none;
}
.hg-computer-more summary:hover,
.hg-computer-more[open] summary {
  color: var(--hg-ink);
}
.hg-computer-more summary .hg-icon {
  transition: transform var(--hg-motion-base) var(--hg-motion-easing);
}
.hg-computer-more[open]:not([data-closing]) summary .hg-icon {
  transform: rotate(90deg);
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
