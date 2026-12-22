<script setup lang="ts">
import { navCopy } from '@hangar/shared'
import type { ComputerView } from '@hangar/shared'
import type { FitAddon } from '@xterm/addon-fit'
import type { Terminal } from '@xterm/xterm'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api, messageOf } from '../api/client.ts'
import PageHeader from '../components/PageHeader.vue'
import { useClipboard } from '../composables/useClipboard.ts'
import { useDocumentTitle } from '../composables/useDocumentTitle.ts'
import { isDemo } from '../demo/mode.ts'
import {
  clipboardKey,
  closedBecause,
  ctrlOf,
  EXTRA_KEYS,
  nextSessionName,
  osc52Text,
  retryDelay,
  screenText,
  terminalUrl,
} from '../lib/terminal.ts'
import { useSessionStore } from '../stores/session.ts'
import { terminal as colors } from '../theme/tokens.ts'
import { BaseButton, BaseMessage, BaseSkeleton, useConfirmAction } from '../ui/index.ts'

// A terminal on an added computer (D91), in the browser. Each session is a tmux session there, so
// closing this page or losing signal leaves the work running; opening it again picks it up.
const route = useRoute()
const router = useRouter()
const session = useSessionStore()
const confirm = useConfirmAction()
const toClipboard = useClipboard()

const id = computed(() => String(route.params.id))
const name = computed(() => String(route.params.session || 'main'))
const computer = ref<ComputerView | null>(null)
const loadError = ref<string | null>(null)
useDocumentTitle(computed(() => `${computer.value?.name ?? 'Computer'}: ${name.value}`))

type State = 'loading' | 'connecting' | 'open' | 'closed'
const state = ref<State>('loading')
const notice = ref<string | null>(null)
const canRetry = ref(true)
const ctrl = ref(false)

const box = ref<HTMLElement | null>(null)
const term = shallowRef<Terminal | null>(null)
let fit: FitAddon | null = null
let socket: WebSocket | null = null
let attempt = 0
let retryTimer: ReturnType<typeof setTimeout> | null = null
let resizeObserver: ResizeObserver | null = null
let leaving = false
const encoder = new TextEncoder()

async function loadComputer() {
  try {
    const overview = await api('clusterOverview')
    computer.value = overview.computers.find((c) => c.id === id.value) ?? null
    loadError.value = computer.value ? null : 'That computer is not in Hangar any more.'
  } catch (e) {
    loadError.value = messageOf(e)
  }
}

async function makeTerminal() {
  const [{ Terminal }, { FitAddon }] = await Promise.all([
    import('@xterm/xterm'),
    import('@xterm/addon-fit'),
    import('@xterm/xterm/css/xterm.css'),
  ])
  const style = getComputedStyle(document.documentElement)
  const background = style.getPropertyValue('--hg-console').trim() || '#0b1220'
  const foreground = style.getPropertyValue('--hg-console-ink').trim() || colors.white
  const made = new Terminal({
    cursorBlink: true,
    fontFamily: style.getPropertyValue('--hg-mono').trim() || 'monospace',
    fontSize: window.innerWidth < 600 ? 12 : 14,
    scrollback: 5000,
    allowProposedApi: false,
    // Claude Code and other full-screen programs take the mouse; Option-drag on a Mac (Shift-drag
    // elsewhere) still selects text in the browser.
    macOptionClickForcesSelection: true,
    theme: {
      background,
      foreground,
      cursor: colors.accent,
      selectionBackground: `${colors.accent}55`,
      black: colors.black,
      red: colors.red,
      green: colors.green,
      yellow: colors.yellow,
      blue: colors.blue,
      magenta: colors.magenta,
      cyan: colors.cyan,
      white: colors.white,
    },
  })
  fit = new FitAddon()
  made.loadAddon(fit)
  made.open(box.value!)
  fit.fit()
  // Copies made inside the session (tmux copy mode, Claude Code's /copy) arrive as OSC 52.
  made.parser.registerOscHandler(52, (data) => {
    const text = osc52Text(data)
    if (text) void fromProgram(text)
    return true
  })
  made.attachCustomKeyEventHandler((event) => {
    const key = clipboardKey(event)
    if (key === 'copy') {
      event.preventDefault()
      void copy()
      return false
    }
    // Returning false lets the browser paste into the terminal as Ctrl+V would.
    return key !== 'paste'
  })
  made.onData((data) => {
    if (ctrl.value && data.length === 1) {
      ctrl.value = false
      data = ctrlOf(data) ?? data
    }
    send(data)
  })
  made.onResize(({ cols, rows }) => {
    if (socket?.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: 'resize', cols, rows }))
    }
  })
  resizeObserver = new ResizeObserver(() => fit?.fit())
  resizeObserver.observe(box.value!)
  term.value = made
}

function send(data: string) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(encoder.encode(data))
}

function connect() {
  if (!term.value || leaving) return
  if (retryTimer) clearTimeout(retryTimer)
  retryTimer = null
  socket?.close()
  state.value = 'connecting'
  notice.value = null
  const { cols, rows } = term.value
  const opened = new WebSocket(terminalUrl(location, id.value, name.value, cols, rows))
  opened.binaryType = 'arraybuffer'
  socket = opened
  opened.onopen = () => {
    if (socket !== opened) return
    state.value = 'open'
    attempt = 0
    term.value?.focus()
  }
  opened.onmessage = (event) => {
    if (socket !== opened) return
    if (event.data instanceof ArrayBuffer) term.value?.write(new Uint8Array(event.data))
  }
  opened.onclose = (event) => {
    if (socket !== opened || leaving) return
    socket = null
    const why = closedBecause(event.code, event.reason)
    state.value = 'closed'
    canRetry.value = why.retry
    notice.value = why.message
    if (why.auto) {
      retryTimer = setTimeout(connect, retryDelay(attempt++))
    }
  }
}

function reconnect() {
  attempt = 0
  connect()
}

function press(bytes: string) {
  send(bytes)
  term.value?.focus()
}

async function paste() {
  try {
    const text = await navigator.clipboard.readText()
    // The terminal's own paste lets the shell hold several lines instead of running them at once.
    if (text) term.value?.paste(text)
    term.value?.focus()
  } catch {
    notice.value = 'This browser did not allow reading the clipboard. Paste with your keyboard.'
  }
}

// Copying out. A program's copy waits here when the browser wants a tap before it writes.
const waiting = ref<string | null>(null)

async function fromProgram(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    waiting.value = null
  } catch {
    waiting.value = text
  }
}

async function copy() {
  const text = term.value?.getSelection() || waiting.value
  if (!text) {
    notice.value =
      'Select some text first. If a program has the mouse, hold Option (Shift on Windows) while you drag.'
    canRetry.value = true
    term.value?.focus()
    return
  }
  if (await toClipboard(text)) waiting.value = null
  term.value?.focus()
}

// The screen as plain text, so a phone's own selection handles can pick from it.
const plain = ref<string | null>(null)
function showText() {
  const buffer = term.value?.buffer.active
  if (!buffer) return
  const rows: string[] = []
  for (let i = 0; i < buffer.length; i++)
    rows.push(buffer.getLine(i)?.translateToString(true) ?? '')
  plain.value = screenText(rows)
}

// More sessions, and starting one again.
const sessions = computed(() => {
  const names = computer.value?.terminal.sessions.map((s) => s.name) ?? []
  return names.includes(name.value) ? names : [...names, name.value]
})

function newSession() {
  router.push({
    name: 'terminal',
    params: { id: id.value, session: nextSessionName(sessions.value) },
  })
}

function popOut() {
  const href = router.resolve({
    name: 'terminal',
    params: { id: id.value, session: name.value },
  }).href
  window.open(href, `hangar-terminal-${id.value}-${name.value}`, 'popup,width=960,height=640')
}

async function restart() {
  const ok = await confirm({
    title: `Start the session ${name.value} again?`,
    body: 'Whatever runs in it now stops, and a fresh shell opens in its place.',
    action: 'Start again',
    danger: true,
  })
  if (!ok) return
  const old = socket
  socket = null
  old?.close(1000)
  state.value = 'connecting'
  try {
    await api('endTerminalSession', { params: { id: id.value, name: name.value } })
  } catch (e) {
    notice.value = messageOf(e)
    canRetry.value = true
  }
  term.value?.reset()
  attempt = 0
  connect()
  await loadComputer()
}

onMounted(async () => {
  if (!session.isAdmin || isDemo()) {
    state.value = 'closed'
    return
  }
  await loadComputer()
  if (!computer.value) {
    state.value = 'closed'
    return
  }
  await nextTick()
  try {
    await makeTerminal()
    connect()
  } catch (e) {
    state.value = 'closed'
    notice.value = `The terminal could not start in this browser: ${messageOf(e)}`
  }
})

watch([id, name], async () => {
  plain.value = null
  waiting.value = null
  await loadComputer()
  term.value?.reset()
  attempt = 0
  connect()
})

onBeforeUnmount(() => {
  leaving = true
  if (retryTimer) clearTimeout(retryTimer)
  resizeObserver?.disconnect()
  socket?.close(1000)
  term.value?.dispose()
})

const statusWords = computed(
  () =>
    ({
      loading: 'Loading',
      connecting: 'Connecting',
      open: 'Connected',
      closed: 'Not connected',
    })[state.value],
)
</script>

<template>
  <PageHeader
    help="computers"
    :title="computer ? `${computer.name} terminal` : 'Terminal'"
    :subtitle="`Session ${name}. It keeps running on the computer when you close this page.`"
    :crumbs="[{ label: navCopy.computers, to: { name: 'cluster' } }]"
  >
    <template #actions> </template>
  </PageHeader>

  <BaseMessage v-if="!session.isAdmin" tone="info">Only an admin can open a terminal.</BaseMessage>
  <BaseMessage v-else-if="isDemo()" tone="info">
    The tour has no real computer to open a terminal on. On your own Hangar this page is a shell on
    your PC, kept running in tmux.
  </BaseMessage>
  <BaseMessage v-else-if="loadError" tone="error">{{ loadError }}</BaseMessage>
  <BaseSkeleton v-else-if="!computer" height="20rem" />

  <section v-else class="hg-term-page">
    <div class="hg-term-bar">
      <span class="hg-term-state" :class="`is-${state}`" role="status">
        <span class="hg-term-dot" aria-hidden="true" />{{ statusWords }}
      </span>
      <nav class="hg-term-sessions" aria-label="Sessions">
        <RouterLink
          v-for="s in sessions"
          :key="s"
          :to="{ name: 'terminal', params: { id, session: s } }"
          :aria-current="s === name ? 'page' : undefined"
          >{{ s }}</RouterLink
        >
        <button type="button" class="hg-term-new" title="Open another session" @click="newSession">
          + New
        </button>
      </nav>
      <div class="hg-term-actions">
        <BaseButton size="sm" variant="ghost" label="New window" @click="popOut" />
        <BaseButton
          size="sm"
          variant="ghost"
          label="Start again"
          :disabled="state === 'loading'"
          @click="restart"
        />
      </div>
    </div>

    <Transition name="hg-fade">
      <BaseMessage v-if="notice" :tone="canRetry ? 'warn' : 'error'" class="hg-term-notice">
        {{ notice }}
        <BaseButton
          v-if="canRetry && state === 'closed'"
          size="sm"
          label="Reconnect"
          @click="reconnect"
        />
      </BaseMessage>
    </Transition>

    <BaseMessage v-if="waiting" tone="info" class="hg-term-notice">
      A program copied some text. This browser wants a tap before it goes on your clipboard.
      <BaseButton size="sm" label="Copy it" @click="copy" />
    </BaseMessage>

    <div class="hg-term-frame">
      <div ref="box" class="hg-term-screen" :class="{ 'is-dim': state !== 'open' }" />
      <div v-if="plain !== null" class="hg-term-plain">
        <div class="hg-term-plain-bar">
          <span>Select with your finger or mouse, then copy as usual.</span>
          <BaseButton size="sm" label="Done" @click="plain = null" />
        </div>
        <pre>{{ plain }}</pre>
      </div>
    </div>

    <div class="hg-term-keys" aria-label="Keys a phone keyboard lacks">
      <button
        type="button"
        class="hg-term-key"
        :class="{ 'is-on': ctrl }"
        :aria-pressed="ctrl"
        @click="
          () => {
            ctrl = !ctrl
            term?.focus()
          }
        "
      >
        Ctrl
      </button>
      <button
        v-for="k in EXTRA_KEYS"
        :key="k.label"
        type="button"
        class="hg-term-key"
        @click="press(k.send)"
      >
        {{ k.label }}
      </button>
      <button type="button" class="hg-term-key" @click="copy">Copy</button>
      <button type="button" class="hg-term-key" @click="paste">Paste</button>
      <button type="button" class="hg-term-key" @click="showText">Select text</button>
    </div>
  </section>
</template>

<style scoped>
.hg-term-page {
  display: grid;
  gap: var(--hg-space-3);
}
.hg-term-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--hg-space-3);
}
.hg-term-state {
  display: inline-flex;
  align-items: center;
  gap: var(--hg-space-2);
  font-size: var(--hg-size-sm);
}
.hg-term-dot {
  width: 0.6rem;
  height: 0.6rem;
  border-radius: 50%;
  background: var(--hg-status-cancelled);
  transition: background-color var(--hg-motion-base, 200ms) ease;
}
.is-open .hg-term-dot {
  background: var(--hg-status-ready);
}
.is-connecting .hg-term-dot,
.is-loading .hg-term-dot {
  background: var(--hg-status-building);
  animation: hg-term-pulse 1s ease-in-out infinite;
}
@keyframes hg-term-pulse {
  50% {
    opacity: 0.35;
  }
}
.hg-term-sessions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--hg-space-2);
}
.hg-term-sessions a {
  font-family: var(--hg-mono);
  font-size: var(--hg-size-base);
  padding: var(--hg-space-1) var(--hg-space-2);
  border-radius: var(--hg-radius-sm);
  border: 1px solid var(--hg-line);
  text-decoration: none;
  color: inherit;
}
.hg-term-sessions a[aria-current='page'] {
  border-color: var(--hg-term-accent);
}
.hg-term-new {
  font-family: var(--hg-mono);
  font-size: var(--hg-size-base);
  padding: var(--hg-space-1) var(--hg-space-2);
  border-radius: var(--hg-radius-sm);
  border: 1px dashed var(--hg-line);
  background: transparent;
  color: inherit;
  cursor: pointer;
}
.hg-term-actions {
  display: flex;
  gap: var(--hg-space-1);
  margin-left: auto;
}
.hg-term-frame {
  position: relative;
}
.hg-term-plain {
  position: absolute;
  inset: 0;
  display: grid;
  grid-template-rows: auto 1fr;
  background: var(--hg-console);
  color: var(--hg-console-ink);
  border-radius: var(--hg-radius-sm);
}
.hg-term-plain-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--hg-space-3);
  padding: var(--hg-space-2);
  font-size: var(--hg-size-sm);
  border-bottom: 1px solid var(--hg-line);
}
.hg-term-plain pre {
  margin: 0;
  padding: var(--hg-space-2);
  overflow: auto;
  font-family: var(--hg-mono);
  font-size: var(--hg-size-sm);
  user-select: text;
  -webkit-user-select: text;
  white-space: pre;
}
.hg-term-notice :deep(.p-message-text) {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--hg-space-3);
}
.hg-term-screen {
  /* Fills what is left of the screen, and never less than a useful size on a phone. */
  height: max(18rem, calc(100dvh - 17rem));
  padding: var(--hg-space-2);
  background: var(--hg-console);
  border-radius: var(--hg-radius-sm);
  overflow: hidden;
  transition: opacity var(--hg-motion-base, 200ms) ease;
}
.hg-term-screen.is-dim {
  opacity: 0.6;
}
.hg-term-keys {
  display: flex;
  gap: var(--hg-space-2);
  overflow-x: auto;
  padding-bottom: var(--hg-space-1);
  -webkit-overflow-scrolling: touch;
}
.hg-term-key {
  flex: 0 0 auto;
  min-width: 2.75rem;
  min-height: 2.75rem;
  padding: 0 var(--hg-space-3);
  border: 1px solid var(--hg-line);
  border-radius: var(--hg-radius-sm);
  background: transparent;
  color: inherit;
  font-family: var(--hg-mono);
  font-size: var(--hg-size-sm);
  cursor: pointer;
  transition:
    transform 120ms ease,
    background-color 120ms ease;
}
.hg-term-key:active {
  transform: scale(0.94);
}
.hg-term-key.is-on {
  background: color-mix(in srgb, var(--hg-term-accent) 25%, transparent);
  border-color: var(--hg-term-accent);
}
@media (prefers-reduced-motion: reduce) {
  .hg-term-key,
  .hg-term-dot,
  .hg-term-screen {
    transition: none;
    animation: none;
  }
}
.hg-fade-enter-active,
.hg-fade-leave-active {
  transition: opacity 160ms ease;
}
.hg-fade-enter-from,
.hg-fade-leave-to {
  opacity: 0;
}
</style>
