<script setup lang="ts">
import { emptyCopy, type LogLineView, type ProjectView, type ServiceView } from '@hangar/shared'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { api } from '../../api/client.ts'
import { openStream, type Stream, streamUrl } from '../../api/streams.ts'
import { BaseButton } from '../../ui/index.ts'
import LogViewer from '../LogViewer.vue'
import LogAdvicePanel from './LogAdvicePanel.vue'

// Radio: what the running app prints, live. Every connection starts with the app's last 500
// lines, so a reconnect replaces what is shown instead of adding to it. An app made of several
// parts (D44) lists them with how each is doing, and any of them can be tuned in.
const props = defineProps<{ project: ProjectView }>()
const MAX_LINES = 5000
const PARTS_REFRESH_MS = 10_000
const copy = emptyCopy.radio

/** The parts besides the app itself; empty for an app of one part. '' is the app. */
const parts = ref<ServiceView[]>([])
const part = ref('')
/** An image without its digest: the tag says which version, the digest only pins it. */
const shortImage = (image: string) => image.replace(/@sha256:[a-f0-9]+$/, '')
const appState = computed(() =>
  props.project.desiredState === 'stopped'
    ? 'stopped'
    : props.project.current
      ? 'running'
      : 'missing',
)
let partsTimer: ReturnType<typeof setInterval> | null = null
async function loadParts() {
  // Only catalog apps can have parts.
  if (!props.project.catalogId) return
  parts.value = await api('projectServices', { params: { id: props.project.id } }).catch(
    () => parts.value,
  )
}

// Appended in place: copying thousands of lines for every new one is wasted work.
const lines = ref<LogLineView[]>([])
const state = ref<'connecting' | 'live' | 'not_running' | 'ended' | 'reconnecting'>('connecting')
let stream: Stream | null = null
let quietTimer: ReturnType<typeof setTimeout> | null = null
let seq = 0

function reset() {
  lines.value = []
  seq = 0
}

function connect() {
  stream?.close()
  reset()
  state.value = 'connecting'
  stream = openStream(
    streamUrl('runtimeLogs', { id: props.project.id }, part.value ? { part: part.value } : {}),
    {
      log: (data: { line: string }) => {
        state.value = 'live'
        const list = lines.value
        list.push({ seq: seq++, stream: 'stdout', line: data.line, ts: new Date().toISOString() })
        if (list.length > MAX_LINES) list.splice(0, list.length - MAX_LINES)
      },
      end: (data: { reason: string }) => {
        state.value = data.reason === 'not_running' ? 'not_running' : 'ended'
        stream?.close()
      },
    },
    {
      onOpen: (reconnect) => {
        if (reconnect) reset()
        // The stream opens before the first line arrives; an app that prints nothing is live.
        if (quietTimer) clearTimeout(quietTimer)
        quietTimer = setTimeout(() => {
          if (state.value === 'connecting' || state.value === 'reconnecting') state.value = 'live'
        }, 1500)
      },
      onError: () => {
        if (state.value === 'live' || state.value === 'connecting') state.value = 'reconnecting'
      },
    },
  )
}

onMounted(() => {
  connect()
  void loadParts()
  partsTimer = setInterval(() => void loadParts(), PARTS_REFRESH_MS)
})
watch(part, connect)
onBeforeUnmount(() => {
  if (partsTimer) clearInterval(partsTimer)
  stream?.close()
  if (quietTimer) clearTimeout(quietTimer)
})
</script>

<template>
  <div class="hg-radio" :class="{ 'has-parts': parts.length > 0 }">
    <nav v-if="parts.length" class="hg-radio-parts" role="group" :aria-label="copy.parts">
      <p class="hg-radio-parts-title" aria-hidden="true">{{ copy.parts }}</p>
      <button
        type="button"
        class="hg-radio-part"
        :class="`is-${appState}`"
        :aria-pressed="part === ''"
        @click="part = ''"
      >
        <span class="hg-radio-dot" aria-hidden="true" />
        <span class="hg-radio-part-text">
          <span>{{ copy.app }}</span>
          <span class="hg-radio-part-state">{{ project.name }}</span>
        </span>
      </button>
      <button
        v-for="p in parts"
        :key="p.name"
        v-hint.top="shortImage(p.image)"
        type="button"
        class="hg-radio-part"
        :class="`is-${p.state}`"
        :aria-pressed="part === p.name"
        :aria-label="`${p.name}: ${copy.partStates[p.state]}`"
        @click="part = p.name"
      >
        <span class="hg-radio-dot" aria-hidden="true" />
        <span class="hg-radio-part-text">
          <span>{{ p.name }}</span>
          <span class="hg-radio-part-state">{{ copy.partStates[p.state] }}</span>
        </span>
      </button>
    </nav>
    <div class="hg-radio-main">
      <div class="hg-radio-status" role="status">
        <span v-if="state === 'live'" class="hg-radio-onair"
          ><span class="hg-live-dot" aria-hidden="true" />Live from {{ part || project.name }}</span
        >
        <span v-if="state === 'not_running'" class="hg-muted">{{
          part ? copy.partNotRunning : copy.notRunning
        }}</span>
        <span v-else-if="state === 'ended'" class="hg-muted">{{ emptyCopy.radio.ended }}</span>
        <span v-else-if="state === 'reconnecting'" class="hg-muted">{{
          emptyCopy.radio.reconnecting
        }}</span>
        <span v-else-if="state === 'live' && lines.length === 0" class="hg-muted">{{
          emptyCopy.radio.quiet
        }}</span>
        <span v-else-if="state === 'connecting'" class="hg-muted">{{
          emptyCopy.radio.connecting
        }}</span>
        <span v-if="state === 'live' && lines.length >= MAX_LINES" class="hg-muted"
          >Showing the newest {{ MAX_LINES.toLocaleString() }} lines.</span
        >
        <BaseButton
          v-if="state === 'ended' || state === 'not_running'"
          size="sm"
          icon="restart"
          label="Reconnect"
          @click="connect"
        />
      </div>
      <LogAdvicePanel :project="project" :lines="lines" />
      <LogViewer
        :lines="lines"
        :filename="`${project.name}${part ? `-${part}` : ''}-runtime.log`"
        :live="state === 'live'"
      />
    </div>
  </div>
</template>

<style scoped>
.hg-radio {
  display: grid;
  gap: var(--hg-space-4);
}
.hg-radio.has-parts {
  grid-template-columns: minmax(11rem, 14rem) minmax(0, 1fr);
  align-items: start;
}
.hg-radio-main {
  display: grid;
  gap: var(--hg-space-3);
  min-width: 0;
}
.hg-radio-parts {
  display: grid;
  gap: var(--hg-space-1);
  position: sticky;
  top: var(--hg-space-4);
}
.hg-radio-parts-title {
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
  padding-bottom: var(--hg-space-2);
  border-bottom: 1px solid var(--hg-glass-edge);
  margin-bottom: var(--hg-space-1);
}
.hg-radio-part {
  --light: var(--hg-status-cancelled);
  display: flex;
  align-items: center;
  gap: var(--hg-space-3);
  min-height: 2.75rem;
  padding: var(--hg-space-2) var(--hg-space-3);
  border: 1px solid transparent;
  border-left: 2px solid transparent;
  border-radius: var(--hg-radius-sm);
  background: transparent;
  color: var(--hg-ink-muted);
  font: inherit;
  font-size: var(--hg-size-sm);
  text-align: left;
  cursor: pointer;
}
.hg-radio-part:hover {
  background: color-mix(in srgb, var(--hg-raised) 55%, transparent);
  color: var(--hg-ink);
}
.hg-radio-part[aria-pressed='true'] {
  background: var(--hg-glass);
  border-color: var(--hg-glass-edge);
  border-left-color: var(--hg-accent);
  color: var(--hg-ink);
}
.hg-radio-part:focus-visible {
  outline: 2px solid var(--hg-accent);
  outline-offset: 2px;
}
.hg-radio-part-text {
  display: grid;
  min-width: 0;
}
.hg-radio-part-state {
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hg-radio-dot {
  flex: none;
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 50%;
  background: var(--light);
}
.hg-radio-part.is-running {
  --light: var(--hg-status-ready);
}
.hg-radio-part.is-starting {
  --light: var(--hg-status-building);
}
.hg-radio-part.is-unhealthy {
  --light: var(--hg-status-failed);
}
.hg-radio-status {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--hg-space-2) var(--hg-space-4);
  min-height: 2rem;
  font-size: var(--hg-size-sm);
}
.hg-radio-onair {
  display: inline-flex;
  align-items: center;
  gap: var(--hg-space-2);
}
@media (max-width: 52rem) {
  .hg-radio.has-parts {
    grid-template-columns: 1fr;
  }
  .hg-radio-parts {
    position: static;
    display: flex;
    flex-wrap: wrap;
  }
  .hg-radio-parts-title {
    flex-basis: 100%;
  }
  .hg-radio-part {
    border: 1px solid var(--hg-line);
  }
}
</style>
