<script setup lang="ts">
import { navCopy, TERMINAL_FEATURES } from '@hangar/shared'
import type { ComputerView } from '@hangar/shared'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api, messageOf } from '../api/client.ts'
import PageHeader from '../components/PageHeader.vue'
import { useClipboard } from '../composables/useClipboard.ts'
import { useDocumentTitle } from '../composables/useDocumentTitle.ts'
import { useTerminal } from '../composables/useTerminal.ts'
import { isDemo } from '../demo/mode.ts'
import { isPicture, pastedFiles } from '../lib/terminal-files.ts'
import { EXTRA_KEYS, nextSessionName, tabAfter, updateAgentCommand } from '../lib/terminal.ts'
import { useSessionStore } from '../stores/session.ts'
import { BaseButton, BaseIcon, BaseMessage, BaseSkeleton, useConfirmAction } from '../ui/index.ts'

// Terminals on an added computer (D91, D99), as a terminal app has them: a tab per session, a
// window of its own when asked for (`?window=1`, without the dashboard around it), and paste, drop
// and scroll that work as they do outside a browser. Each session is a tmux session there, so
// closing this page or losing signal leaves the work running.
const route = useRoute()
const router = useRouter()
const session = useSessionStore()
const confirm = useConfirmAction()
const toClipboard = useClipboard()

const id = computed(() => String(route.params.id))
const name = computed(() => String(route.params.session || 'main'))
/** In a window of its own, the terminal is all there is. */
const alone = computed(() => route.query.window === '1')
const computer = ref<ComputerView | null>(null)
const loadError = ref<string | null>(null)
useDocumentTitle(computed(() => `${name.value} · ${computer.value?.name ?? 'Computer'}`))

const box = ref<HTMLElement | null>(null)
const features = computed(() => computer.value?.terminal.features ?? [])
const terminal = useTerminal({
  box,
  target: () => ({ computer: id.value, session: name.value }),
  can: (feature) => features.value.includes(feature),
  onEnded,
  onKey: (key) => {
    if (key === 'copy') void copy()
    else if (key === 'new-tab') newTab()
    else void pastePicture()
  },
})
const { state, notice, canRetry, ctrl, waiting } = terminal

async function loadComputer() {
  try {
    const overview = await api('clusterOverview')
    computer.value = overview.computers.find((c) => c.id === id.value) ?? null
    loadError.value = computer.value ? null : 'That computer is not in Hangar any more.'
  } catch (e) {
    loadError.value = messageOf(e)
  }
}

/** Keeps the tabs current. A failure here says nothing: the terminal shows its own connection. */
async function refresh() {
  if (document.hidden || !computer.value) return
  try {
    const overview = await api('clusterOverview')
    computer.value = overview.computers.find((c) => c.id === id.value) ?? computer.value
  } catch {
    // The next one may work.
  }
}

// Tabs. Those opened here show at once, before the computer has reported them.
const opened = ref<string[]>([])
const tabs = computed(() => [
  ...new Set([
    ...(computer.value?.terminal.sessions.map((s) => s.name) ?? []),
    ...opened.value,
    name.value,
  ]),
])
const running = (tab: string) =>
  computer.value?.terminal.sessions.find((s) => s.name === tab)?.running ?? null

const to = (tab: string) => ({
  name: 'terminal',
  params: { id: id.value, session: tab },
  query: route.query,
})

function newTab(type = '') {
  const next = nextSessionName(tabs.value)
  opened.value.push(name.value, next)
  typeNext = type
  void router.push(to(next))
}

function newWindow() {
  const next = nextSessionName(tabs.value)
  const { href } = router.resolve({ ...to(next), query: { window: '1' } })
  const made = window.open(
    href,
    `hangar-terminal-${id.value}-${next}`,
    'popup,width=960,height=640',
  )
  if (made) opened.value.push(next)
  else notice.value = 'This browser blocked the new window. Allow pop-ups for Hangar, or use a tab.'
}

async function closeTab(tab: string) {
  const program = running(tab)
  const kept = computer.value?.terminal.kept.some((k) => k.name === tab)
  const ok = await confirm({
    title: `End the session ${tab}?`,
    body: [
      program ? `${program} is running in it, and stops now.` : 'Whatever runs in it stops now.',
      kept
        ? 'Hangar keeps this one running, so it starts again shortly.'
        : 'To leave it running, close this page instead: it is here when you come back.',
    ].join(' '),
    action: 'End session',
    danger: true,
  })
  if (!ok) return terminal.focus()
  try {
    await api('endTerminalSession', { params: { id: id.value, name: tab } })
    // The one on screen hears it from the computer, and `onEnded` moves on.
    if (tab !== name.value) forget(tab)
  } catch (e) {
    notice.value = messageOf(e)
  }
}

function forget(tab: string) {
  opened.value = opened.value.filter((n) => n !== tab)
  if (!computer.value) return
  const { terminal: t } = computer.value
  computer.value = {
    ...computer.value,
    terminal: { ...t, sessions: t.sessions.filter((s) => s.name !== tab) },
  }
}

function onEnded(tab: string) {
  const next = tabAfter(tabs.value, tab)
  forget(tab)
  // A session that could not start says why, and stays on screen to be read.
  if (next && notice.value === 'The session ended.') void router.replace(to(next))
}

// Copying out.
async function copy() {
  const text = terminal.selection() || waiting.value
  if (!text) {
    notice.value = `Select some text first. If a program has the mouse, hold ${mac ? 'Option' : 'Shift'} while you drag.`
    return terminal.focus()
  }
  if (await toClipboard(text)) {
    waiting.value = null
    terminal.clearSelection()
  }
  terminal.focus()
}
const mac = /Mac|iPhone|iPad/.test(navigator.platform)

// Pasting in: text as it is, pictures and files through the computer.
const sending = ref<{ name: string; part: number } | null>(null)
const picker = ref<HTMLInputElement | null>(null)

async function attach(files: File[]) {
  if (!files.length || sending.value) return
  notice.value = null
  if (!features.value.includes('files')) {
    notice.value =
      'Pictures and files need the new terminal agent on this computer. Update it above.'
    return
  }
  const tab = name.value
  try {
    for (const file of files) {
      sending.value = { name: file.name || 'picture', part: 0 }
      const path = await terminal.upload(file, (part) => {
        if (sending.value) sending.value.part = part
      })
      if (tab !== name.value) return
      // Alone for a picture, which is how Claude Code knows to attach it.
      terminal.paste(isPicture(file.type) ? path : `${path} `)
    }
  } catch (e) {
    notice.value = messageOf(e)
  } finally {
    sending.value = null
    terminal.focus()
  }
}

/** The picture on the clipboard, if there is one. Throws when the browser does not let us look. */
async function clipboardPicture(items: ClipboardItem[]): Promise<File | null> {
  for (const item of items) {
    const type = item.types.find((t) => t.startsWith('image/'))
    if (type && !item.types.includes('text/plain')) {
      return new File([await item.getType(type)], 'image', { type })
    }
  }
  return null
}

/** The Paste button. Browsers may ask first, or refuse; then the person pastes into a box. */
async function paste() {
  try {
    const items = await navigator.clipboard.read()
    const picture = await clipboardPicture(items)
    if (picture) return void attach([picture])
    const text = await items
      .find((i) => i.types.includes('text/plain'))
      ?.getType('text/plain')
      .then((blob) => blob.text())
    if (text) terminal.paste(text)
    else notice.value = 'The clipboard is empty, or holds something a terminal cannot take.'
    terminal.focus()
  } catch {
    await openPasteBox()
  }
}

/** Ctrl+V on a Mac: the picture when there is one, and otherwise the key itself. */
async function pastePicture() {
  try {
    const picture = await clipboardPicture(await navigator.clipboard.read())
    if (picture) return void attach([picture])
  } catch {
    // The program gets the key, as it would without Hangar.
  }
  terminal.send('\u0016')
}

const pasting = ref(false)
const pasteBox = ref<HTMLTextAreaElement | null>(null)
async function openPasteBox() {
  pasting.value = true
  await nextTick()
  pasteBox.value?.focus()
}
function closePasteBox() {
  pasting.value = false
  terminal.focus()
}
/** Pastes into the terminal or the box: files are ours, and text in the terminal is xterm's. */
function onPaste(event: ClipboardEvent) {
  const files = pastedFiles(event.clipboardData)
  const text = files.length ? '' : (event.clipboardData?.getData('text/plain') ?? '')
  if (!files.length && !pasting.value) return
  event.preventDefault()
  event.stopPropagation()
  if (pasting.value) closePasteBox()
  if (files.length) void attach(files)
  else if (text) terminal.paste(text)
}
/** Some phone keyboards put a paste in as typing. */
function onPasteTyped() {
  const text = pasteBox.value?.value
  if (!text) return
  closePasteBox()
  terminal.paste(text)
}

function pick(event: Event) {
  const input = event.target as HTMLInputElement
  void attach([...(input.files ?? [])])
  input.value = ''
}

const dropping = ref(false)
function onDrag(event: DragEvent) {
  if (!event.dataTransfer?.types.includes('Files')) return
  event.preventDefault()
  event.dataTransfer.dropEffect = 'copy'
  dropping.value = true
}
function onDrop(event: DragEvent) {
  if (!dropping.value) return
  event.preventDefault()
  dropping.value = false
  void attach([...(event.dataTransfer?.files ?? [])])
}

// The screen as plain text, so a phone's own selection handles can pick from it.
const plain = ref<string | null>(null)

// An agent from before pictures and scrolling. The command goes in a tab of its own, so nothing
// that runs in another one is touched, and the person reads it before pressing Enter.
const oldAgent = computed(
  () =>
    !!computer.value?.terminal.connected &&
    state.value === 'open' &&
    TERMINAL_FEATURES.some((f) => !features.value.includes(f)),
)
let typeNext = ''
watch(state, (now) => {
  if (now !== 'open' || !typeNext) return
  const text = typeNext
  typeNext = ''
  // After the shell has drawn its prompt.
  setTimeout(() => terminal.paste(text), 800)
})
const updateAgent = () => newTab(updateAgentCommand(location.origin))

function press(bytes: string) {
  terminal.send(bytes)
  terminal.focus()
}

// The terminal fills what is left of the window. On a phone it covers the dashboard, and ends above
// the keyboard, which only the visual viewport knows about.
const page = ref<HTMLElement | null>(null)
const phone = window.matchMedia('(max-width: 44rem)')
const small = ref(phone.matches)
const full = computed(() => alone.value || small.value)
const place = ref<Record<string, string>>({ height: '60dvh' })
function measure() {
  small.value = phone.matches
  const view = window.visualViewport
  if (!page.value || !view) return
  if (full.value) {
    place.value = { top: `${view.offsetTop}px`, height: `${view.height}px` }
    return
  }
  const top = page.value.getBoundingClientRect().top + window.scrollY
  const main = page.value.closest('main')
  const below = main ? parseFloat(getComputedStyle(main).paddingBottom) : 0
  place.value = { height: `${Math.max(240, view.height - top - below)}px` }
}

/** The tab on screen stays in sight when there are more than fit. */
async function showTab() {
  await nextTick()
  page.value?.querySelector('.hg-term-tab.is-on')?.scrollIntoView({
    block: 'nearest',
    inline: 'nearest',
  })
}
/** What the strip of tabs shows, so the current one is found again when any of it changes. */
const strip = computed(() => tabs.value.map((tab) => `${tab} ${running(tab)}`).join())
watch([name, place, strip], showTab)

let timer: ReturnType<typeof setInterval> | undefined
onMounted(async () => {
  if (!session.isAdmin || isDemo()) return
  await loadComputer()
  if (!computer.value) return
  await nextTick()
  measure()
  void showTab()
  window.visualViewport?.addEventListener('resize', measure)
  window.visualViewport?.addEventListener('scroll', measure)
  timer = setInterval(() => void refresh(), 5000)
  try {
    await terminal.start()
  } catch (e) {
    state.value = 'closed'
    notice.value = `The terminal could not start in this browser: ${messageOf(e)}`
  }
})
onBeforeUnmount(() => {
  clearInterval(timer)
  window.visualViewport?.removeEventListener('resize', measure)
  window.visualViewport?.removeEventListener('scroll', measure)
})

watch([id, name], async ([newId], [oldId]) => {
  plain.value = null
  pasting.value = false
  terminal.reconnect()
  if (newId !== oldId) {
    opened.value = []
    await loadComputer()
  }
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
    v-if="!alone"
    help="computers"
    :title="computer ? `${computer.name} terminal` : 'Terminal'"
    subtitle="Every tab keeps running on the computer when you close this page."
    :crumbs="[{ label: navCopy.computers, to: { name: 'cluster' } }]"
  />

  <BaseMessage v-if="!session.isAdmin" tone="info">Only an admin can open a terminal.</BaseMessage>
  <BaseMessage v-else-if="isDemo()" tone="info">
    The tour has no real computer to open a terminal on. On your own Hangar this page is a shell on
    your PC, kept running in tmux.
  </BaseMessage>
  <BaseMessage v-else-if="loadError" tone="error">{{ loadError }}</BaseMessage>
  <BaseSkeleton v-else-if="!computer" height="20rem" />

  <section
    v-else
    ref="page"
    class="hg-term"
    :class="{ 'is-full': full }"
    :style="place"
    @paste.capture="onPaste"
    @dragover="onDrag"
    @dragleave.self="dropping = false"
    @drop="onDrop"
  >
    <header class="hg-term-bar">
      <RouterLink
        v-if="small && !alone"
        :to="{ name: 'cluster' }"
        class="hg-term-tool hg-term-back"
        aria-label="Back to Computers"
      >
        <BaseIcon name="forward" :size="18" />
      </RouterLink>
      <span
        v-hint.bottom="statusWords"
        class="hg-term-state"
        :class="`is-${state}`"
        role="status"
        :aria-label="statusWords"
      >
        <span class="hg-term-dot" aria-hidden="true" />
      </span>
      <nav class="hg-term-tabs" aria-label="Sessions">
        <span v-for="tab in tabs" :key="tab" class="hg-term-tab" :class="{ 'is-on': tab === name }">
          <RouterLink :to="to(tab)" :aria-current="tab === name ? 'page' : undefined">
            {{ tab }}<span v-if="running(tab)" class="hg-term-running">{{ running(tab) }}</span>
          </RouterLink>
          <button type="button" :aria-label="`End the session ${tab}`" @click="closeTab(tab)">
            <BaseIcon name="x" :size="14" />
          </button>
        </span>
      </nav>
      <button
        v-hint.bottom="'Ctrl+Shift+`'"
        type="button"
        class="hg-term-tool"
        aria-label="New tab"
        @click="newTab()"
      >
        <BaseIcon name="plus" :size="16" /><span class="hg-term-word">New tab</span>
      </button>
      <div class="hg-term-tools">
        <button type="button" class="hg-term-tool" @click="copy">
          <BaseIcon name="copy" :size="16" />Copy
        </button>
        <button type="button" class="hg-term-tool" @click="paste">
          <BaseIcon name="paste" :size="16" />Paste
        </button>
        <button type="button" class="hg-term-tool" @click="picker?.click()">
          <BaseIcon name="image" :size="16" />Add image
        </button>
        <button type="button" class="hg-term-tool" @click="newWindow">
          <BaseIcon name="external" :size="16" />New window
        </button>
        <input
          ref="picker"
          type="file"
          accept="image/*"
          multiple
          class="hg-visually-hidden"
          tabindex="-1"
          aria-label="Pictures to add"
          @change="pick"
        />
      </div>
    </header>

    <div v-if="oldAgent" class="hg-term-note" role="status">
      <span>
        Pasting pictures and smooth scrolling need a newer terminal agent on this computer. The
        update opens in a new tab: press Enter there. Your other tabs keep running through it.
      </span>
      <BaseButton size="sm" tone="console" label="Update it" @click="updateAgent" />
    </div>
    <div v-if="notice" class="hg-term-note" :class="{ 'is-error': !canRetry }" role="status">
      <span>{{ notice }}</span>
      <BaseButton
        v-if="canRetry && state === 'closed'"
        size="sm"
        tone="console"
        label="Reconnect"
        @click="terminal.reconnect()"
      />
      <button
        v-else-if="state !== 'closed'"
        type="button"
        class="hg-term-tool"
        aria-label="Dismiss"
        @click="notice = null"
      >
        <BaseIcon name="x" :size="16" />
      </button>
    </div>
    <div v-if="waiting" class="hg-term-note" role="status">
      <span>A program copied some text. This browser wants a tap before it takes it.</span>
      <BaseButton size="sm" tone="console" label="Copy it" @click="copy" />
    </div>
    <div v-if="sending" class="hg-term-note" role="status">
      <span>Sending {{ sending.name }}… {{ Math.round(sending.part * 100) }}%</span>
    </div>

    <div class="hg-term-frame">
      <div ref="box" class="hg-term-screen" :class="{ 'is-dim': state !== 'open' }" />
      <div v-if="dropping" class="hg-term-over is-drop">
        Drop to send it to {{ computer.name }}. Its path is typed for you.
      </div>
      <div v-if="pasting" class="hg-term-over">
        <label for="hg-term-paste">
          This browser wants you to paste by hand. Press {{ mac ? '⌘V' : 'Ctrl+V' }}, or touch and
          hold in the box and choose Paste.
        </label>
        <textarea
          id="hg-term-paste"
          ref="pasteBox"
          rows="2"
          autocapitalize="none"
          autocomplete="off"
          spellcheck="false"
          @input="onPasteTyped"
          @keydown.esc="closePasteBox"
        />
        <BaseButton size="sm" tone="console" label="Cancel" @click="closePasteBox" />
      </div>
      <div v-if="plain !== null" class="hg-term-plain">
        <div class="hg-term-note">
          <span>Select with your finger, then copy as usual.</span>
          <BaseButton size="sm" tone="console" label="Done" @click="plain = null" />
        </div>
        <pre>{{ plain }}</pre>
      </div>
    </div>

    <div class="hg-term-keys" role="group" aria-label="Keys a phone keyboard lacks">
      <button
        type="button"
        class="hg-term-key"
        :class="{ 'is-on': ctrl }"
        :aria-pressed="ctrl"
        @click="
          () => {
            ctrl = !ctrl
            terminal.focus()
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
      <button type="button" class="hg-term-key" @click="plain = terminal.text()">
        Select text
      </button>
    </div>
  </section>
</template>

<style scoped>
/* One dark frame, like a terminal app's window, whatever the dashboard's theme. */
.hg-term {
  --hg-term-line: color-mix(in srgb, var(--hg-console-ink) 18%, transparent);
  --hg-term-raised: color-mix(in srgb, var(--hg-console-ink) 12%, var(--hg-console));
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow: hidden;
  background: var(--hg-console);
  color: var(--hg-console-ink);
  border: 1px solid var(--hg-term-line);
  border-radius: var(--hg-radius-sm);
}
.hg-term.is-full {
  position: fixed;
  inset: 0 0 auto;
  z-index: 60;
  border: 0;
  border-radius: 0;
}
.hg-term-bar {
  display: flex;
  align-items: center;
  gap: var(--hg-space-2);
  padding: var(--hg-space-1) var(--hg-space-2);
  border-bottom: 1px solid var(--hg-term-line);
}
.hg-term-state {
  display: inline-flex;
  padding: var(--hg-space-1);
}
.hg-term-dot {
  width: 0.6rem;
  height: 0.6rem;
  border-radius: 50%;
  background: var(--hg-status-cancelled);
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
.hg-term-back {
  transform: scaleX(-1);
}
.hg-term-tabs {
  display: flex;
  flex: 0 1 auto;
  min-width: 0;
  gap: var(--hg-space-1);
  overflow-x: auto;
}
.hg-term-tab {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  border-radius: var(--hg-radius-sm);
  font-size: var(--hg-size-sm);
}
.hg-term-tab a {
  padding: var(--hg-space-2) 0 var(--hg-space-2) var(--hg-space-3);
  color: inherit;
  font-family: var(--hg-mono);
  text-decoration: none;
  white-space: nowrap;
}
.hg-term-tab.is-on {
  background: var(--hg-term-raised);
  box-shadow: inset 0 -2px 0 var(--hg-term-accent);
}
.hg-term-tab:hover {
  background: var(--hg-term-raised);
}
.hg-term-running {
  margin-left: var(--hg-space-2);
  opacity: 0.75;
}
.hg-term-tab button {
  display: inline-flex;
  padding: var(--hg-space-2);
  border: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
}
.hg-term-tools {
  display: flex;
  flex: 0 0 auto;
  margin-left: auto;
  gap: var(--hg-space-1);
}
.hg-term-tool {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: var(--hg-space-1);
  padding: var(--hg-space-2);
  border: 0;
  border-radius: var(--hg-radius-sm);
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: var(--hg-size-sm);
  white-space: nowrap;
  cursor: pointer;
}
.hg-term-tool:hover {
  background: var(--hg-term-raised);
}
.hg-term a:focus-visible,
.hg-term button:focus-visible {
  outline: 2px solid var(--hg-term-accent);
  outline-offset: -2px;
}
.hg-term-note {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--hg-space-2) var(--hg-space-3);
  padding: var(--hg-space-2) var(--hg-space-3);
  border-bottom: 1px solid var(--hg-term-line);
  background: var(--hg-term-raised);
  font-size: var(--hg-size-sm);
}
.hg-term-note > span {
  flex: 1 1 16rem;
}
.hg-term-note.is-error {
  box-shadow: inset 3px 0 0 var(--hg-status-failed);
}
.hg-term-frame {
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
}
.hg-term-screen {
  position: absolute;
  inset: var(--hg-space-2);
  overflow: hidden;
  transition: opacity var(--hg-motion-base, 200ms) ease;
}
.hg-term-screen.is-dim {
  opacity: 0.6;
}
.hg-term-over {
  position: absolute;
  inset: 0;
  z-index: 5;
  display: grid;
  align-content: center;
  justify-items: center;
  gap: var(--hg-space-3);
  padding: var(--hg-space-4);
  overflow: auto;
  background: color-mix(in srgb, var(--hg-console) 88%, transparent);
  text-align: center;
}
.hg-term-over.is-drop {
  border: 2px dashed var(--hg-term-accent);
  pointer-events: none;
}
.hg-term-over textarea {
  min-height: 3.5rem;
  width: min(24rem, 100%);
  padding: var(--hg-space-2);
  border: 1px solid var(--hg-term-line);
  border-radius: var(--hg-radius-sm);
  background: var(--hg-term-raised);
  color: inherit;
  /* 16px, or an iPhone zooms in on it. */
  font: 1rem var(--hg-mono);
}
.hg-term-plain {
  position: absolute;
  inset: 0;
  z-index: 5;
  display: grid;
  grid-template-rows: auto 1fr;
  background: var(--hg-console);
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
.hg-term-keys {
  display: none;
  gap: var(--hg-space-2);
  overflow-x: auto;
  padding: var(--hg-space-2);
  border-top: 1px solid var(--hg-term-line);
}
.hg-term-key {
  flex: 0 0 auto;
  min-width: 2.75rem;
  min-height: 2.75rem;
  padding: 0 var(--hg-space-3);
  border: 1px solid var(--hg-term-line);
  border-radius: var(--hg-radius-sm);
  background: transparent;
  color: inherit;
  font-family: var(--hg-mono);
  font-size: var(--hg-size-sm);
  cursor: pointer;
}
.hg-term-key:active {
  background: var(--hg-term-raised);
}
.hg-term-key.is-on {
  background: color-mix(in srgb, var(--hg-term-accent) 25%, transparent);
  border-color: var(--hg-term-accent);
}
/* A keyboard has these keys already. */
@media (hover: none), (max-width: 44rem) {
  .hg-term-keys {
    display: flex;
  }
}
@media (max-width: 62rem) {
  .hg-term-bar {
    flex-wrap: wrap;
  }
  /* Only the tools take a second row: the tabs scroll beside New tab. */
  .hg-term-tabs {
    max-width: calc(100% - 9rem);
  }
  .hg-term-tools {
    order: 3;
    width: 100%;
    overflow-x: auto;
  }
}
@media (max-width: 44rem) {
  .hg-term-word {
    display: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .hg-term-dot,
  .hg-term-screen {
    transition: none;
    animation: none;
  }
}
</style>
