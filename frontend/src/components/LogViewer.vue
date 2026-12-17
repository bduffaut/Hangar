<script setup lang="ts">
import { flightRecorderCopy, LOG_TAG_PROBLEM, type LogLineView } from '@hangar/shared'
import { computed, nextTick, ref, watch } from 'vue'
import { useClipboard } from '../composables/useClipboard.ts'
import { parseAnsi } from '../lib/ansi.ts'
import { BaseButton, BaseVirtualList } from '../ui/index.ts'

// A terminal-style view of a log (a build's Flight Recorder, an app's Radio). It follows new
// lines while you are at the bottom and pauses when you scroll up or press Pause. A search box
// keeps only the lines that contain the words, and "Problems" keeps errors and warnings.
const props = defineProps<{
  lines: LogLineView[]
  filename: string
  live: boolean
  height?: string
}>()

const LINE_HEIGHT = 21
const list = ref<{ scrollToEnd(count: number): void; scrollToIndex(i: number): void } | null>(null)
const following = ref(true)
const copy = useClipboard()
const query = ref('')
const problemsOnly = ref(false)
/** A line picked from outside (a deployment step), shown highlighted. */
const picked = ref<number | null>(null)

// Parsing colors is done once per line, not again for every line each time one arrives.
const parsed = new WeakMap<LogLineView, ReturnType<typeof parseAnsi>>()
const segmentsOf = (line: LogLineView) => {
  let segments = parsed.get(line)
  if (!segments) parsed.set(line, (segments = parseAnsi(line.line)))
  return segments
}
// eslint-disable-next-line no-control-regex -- strips terminal color codes
const plain = (text: string) => text.replace(/\u001b\[[0-9;]*m/g, '')
const PROBLEM =
  /\b(error|errors|err!|fatal|panic|exception|failed|failure|warn|warning|traceback)\b/i
// A tagged line like "[security] ..." counts too, even on the normal output (D96).
const isProblem = (line: LogLineView) => {
  if (line.stream === 'stderr') return true
  const text = plain(line.line)
  return PROBLEM.test(text) || LOG_TAG_PROBLEM.test(text)
}

const needle = computed(() => query.value.trim().toLowerCase())
const filtering = computed(() => needle.value !== '' || problemsOnly.value)
const visible = computed(() =>
  filtering.value
    ? props.lines.filter(
        (line) =>
          (!problemsOnly.value || isProblem(line)) &&
          (!needle.value || plain(line.line).toLowerCase().includes(needle.value)),
      )
    : props.lines,
)

/** A segment's text split around the search words, so matches can be marked. */
function pieces(text: string): { text: string; match: boolean }[] {
  const n = needle.value
  if (!n) return [{ text, match: false }]
  const out: { text: string; match: boolean }[] = []
  const lower = text.toLowerCase()
  let from = 0
  for (let at = lower.indexOf(n); at !== -1; at = lower.indexOf(n, from)) {
    if (at > from) out.push({ text: text.slice(from, at), match: false })
    out.push({ text: text.slice(at, at + n.length), match: true })
    from = at + n.length
  }
  if (from < text.length) out.push({ text: text.slice(from), match: false })
  return out
}
const rows = computed(() =>
  visible.value.map((line) => ({
    ...line,
    segments: segmentsOf(line).map((seg) => ({ ...seg, pieces: pieces(seg.text) })),
  })),
)

function atBottom(element: HTMLElement) {
  return element.scrollHeight - element.scrollTop - element.clientHeight < LINE_HEIGHT * 2
}

let lastTop = 0
function onScroll(event: Event) {
  const el = event.target as HTMLElement
  if (atBottom(el)) following.value = true
  else if (el.scrollTop < lastTop) following.value = false
  lastTop = el.scrollTop
}

async function jumpToLatest() {
  following.value = true
  picked.value = null
  await nextTick()
  list.value?.scrollToEnd(rows.value.length)
}
function toggleFollow() {
  if (following.value) following.value = false
  else void jumpToLatest()
}

watch(
  () => [rows.value.length, rows.value.at(-1)?.seq],
  async () => {
    if (!following.value) return
    await nextTick()
    list.value?.scrollToEnd(rows.value.length)
    // The list sizes itself a moment after its rows change: once more when it has.
    await new Promise((r) => setTimeout(r, 50))
    if (following.value) list.value?.scrollToEnd(rows.value.length)
  },
)

const plainText = () => props.lines.map((l) => plain(l.line)).join('\n')

function download() {
  const url = URL.createObjectURL(new Blob([plainText()], { type: 'text/plain' }))
  const link = document.createElement('a')
  link.href = url
  link.download = props.filename
  link.click()
  URL.revokeObjectURL(url)
}

const problemCount = computed(() => props.lines.filter(isProblem).length)

defineExpose({
  /** Scrolls to a line by its number, clearing filters that hide it, and marks it. */
  async showLine(seq: number) {
    query.value = ''
    problemsOnly.value = false
    following.value = false
    picked.value = seq
    await nextTick()
    const index = rows.value.findIndex((row) => row.seq === seq)
    if (index !== -1) list.value?.scrollToIndex(Math.max(0, index - 2))
  },
})
</script>

<template>
  <div class="hg-recorder">
    <div class="hg-recorder-toolbar">
      <label class="hg-recorder-search">
        <span class="hg-visually-hidden">Find in the log</span>
        <input
          v-model="query"
          type="search"
          placeholder="Find in the log"
          spellcheck="false"
          autocomplete="off"
        />
      </label>
      <button
        type="button"
        class="hg-recorder-toggle"
        :aria-pressed="problemsOnly"
        :disabled="problemCount === 0 && !problemsOnly"
        @click="problemsOnly = !problemsOnly"
      >
        Problems <span class="hg-recorder-badge">{{ problemCount }}</span>
      </button>
      <span class="hg-recorder-count" role="status">{{
        filtering ? `${visible.length} of ${lines.length} lines` : `${lines.length} lines`
      }}</span>
      <span class="hg-recorder-tools">
        <BaseButton
          v-if="live || !following"
          size="sm"
          variant="ghost"
          tone="console"
          :icon="following ? 'stop' : 'play'"
          :label="following ? 'Pause' : 'Follow'"
          @click="toggleFollow"
        />
        <BaseButton
          size="sm"
          variant="ghost"
          tone="console"
          icon="copy"
          :label="flightRecorderCopy.copy"
          @click="copy(plainText(), flightRecorderCopy.copied)"
        />
        <BaseButton
          size="sm"
          variant="ghost"
          tone="console"
          icon="download"
          :label="flightRecorderCopy.download"
          @click="download"
        />
      </span>
    </div>
    <div class="hg-recorder-body" role="log" aria-live="off" :aria-label="flightRecorderCopy.title">
      <p v-if="lines.length === 0" class="hg-recorder-waiting">{{ flightRecorderCopy.waiting }}</p>
      <p v-else-if="rows.length === 0" class="hg-recorder-waiting">
        No line matches. Clear the search to see the whole log.
      </p>
      <BaseVirtualList
        v-else
        ref="list"
        :items="rows"
        :item-height="LINE_HEIGHT"
        :height="height ?? 'var(--hg-width-console)'"
        @scroll="onScroll"
      >
        <template #default="{ item }">
          <div
            class="hg-line"
            :class="{
              'is-system': item.stream === 'system',
              'is-stderr': item.stream === 'stderr',
              'is-picked': item.seq === picked,
            }"
          >
            <span class="hg-line-number" aria-hidden="true">{{ item.seq + 1 }}</span>
            <span class="hg-line-text"
              ><span v-for="(seg, i) in item.segments" :key="i" :class="seg.classes"
                ><template v-for="(piece, j) in seg.pieces" :key="j"
                  ><mark v-if="piece.match">{{ piece.text }}</mark
                  ><template v-else>{{ piece.text }}</template></template
                ></span
              ></span
            >
          </div>
        </template>
      </BaseVirtualList>
      <BaseButton
        v-if="!following && rows.length > 0"
        class="hg-recorder-jump"
        size="sm"
        variant="primary"
        icon="arrowDown"
        :label="flightRecorderCopy.jumpToLatest"
        @click="jumpToLatest"
      />
      <span v-if="live && following" class="hg-recorder-live" aria-hidden="true" />
    </div>
  </div>
</template>

<style scoped>
.hg-recorder {
  border-radius: var(--hg-radius-lg);
  overflow: hidden;
  border: 1px solid var(--hg-line);
  background: var(--hg-console);
  color: var(--hg-console-ink);
}
.hg-recorder-toolbar {
  position: sticky;
  top: 0;
  z-index: 1;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--hg-space-2) var(--hg-space-3);
  padding: var(--hg-space-2) var(--hg-space-2) var(--hg-space-2) var(--hg-space-3);
  border-bottom: 1px solid color-mix(in srgb, var(--hg-console-ink) 12%, transparent);
  font-size: var(--hg-size-xs);
  color: color-mix(in srgb, var(--hg-console-ink) 72%, transparent);
}
.hg-recorder-search {
  flex: 0 1 16rem;
  min-width: 9rem;
}
.hg-recorder-search input {
  width: 100%;
  min-height: 2rem;
  padding: 0 var(--hg-space-3);
  border: 1px solid color-mix(in srgb, var(--hg-console-ink) 18%, transparent);
  border-radius: var(--hg-radius-md);
  background: color-mix(in srgb, var(--hg-console-ink) 5%, transparent);
  color: var(--hg-console-ink);
  font-family: var(--hg-mono);
  font-size: var(--hg-size-xs);
}
.hg-recorder-search input::placeholder {
  color: color-mix(in srgb, var(--hg-console-ink) 55%, transparent);
}
.hg-recorder-search input:focus-visible {
  outline: 2px solid var(--hg-term-accent);
  outline-offset: 1px;
}
.hg-recorder-toggle {
  display: inline-flex;
  align-items: center;
  gap: var(--hg-space-2);
  min-height: 2rem;
  padding: 0 var(--hg-space-3);
  border: 1px solid color-mix(in srgb, var(--hg-console-ink) 18%, transparent);
  border-radius: var(--hg-radius-md);
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.hg-recorder-toggle[aria-pressed='true'] {
  border-color: var(--hg-term-yellow);
  color: var(--hg-term-yellow);
}
.hg-recorder-toggle:disabled {
  opacity: 0.5;
  cursor: default;
}
.hg-recorder-toggle:focus-visible {
  outline: 2px solid var(--hg-term-accent);
  outline-offset: 1px;
}
.hg-recorder-badge {
  font-variant-numeric: tabular-nums;
}
.hg-recorder-count {
  font-variant-numeric: tabular-nums;
}
.hg-recorder-tools {
  display: flex;
  margin-left: auto;
}
.hg-recorder-body {
  position: relative;
  font-family: var(--hg-mono);
  font-size: var(--hg-size-sm);
}
.hg-recorder-waiting {
  padding: var(--hg-space-5);
  color: color-mix(in srgb, var(--hg-console-ink) 65%, transparent);
}
.hg-line {
  display: grid;
  grid-template-columns: 3.5rem max-content;
  min-width: 100%;
  width: max-content;
  height: 21px;
  line-height: 21px;
  white-space: pre;
}
.hg-line:hover {
  background: color-mix(in srgb, var(--hg-console-ink) 5%, transparent);
}
.hg-line.is-picked {
  background: color-mix(in srgb, var(--hg-term-accent) 16%, transparent);
}
.hg-line-number {
  position: sticky;
  left: 0;
  background: var(--hg-console);
  padding-right: var(--hg-space-3);
  text-align: right;
  color: color-mix(in srgb, var(--hg-console-ink) 60%, transparent);
  user-select: none;
}
.hg-line-text {
  padding-right: var(--hg-space-4);
}
.hg-line mark {
  background: color-mix(in srgb, var(--hg-term-yellow) 35%, transparent);
  color: inherit;
  border-radius: 2px;
}
.is-system {
  color: var(--hg-term-accent);
  font-weight: var(--hg-weight-regular);
}
.is-stderr {
  color: var(--hg-term-red);
}
.hg-recorder-jump {
  position: absolute;
  right: var(--hg-space-4);
  bottom: var(--hg-space-4);
}
.hg-recorder-live {
  position: absolute;
  top: var(--hg-space-3);
  right: var(--hg-space-3);
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 50%;
  background: var(--hg-status-building);
  animation: recorder-blink 1.2s ease-in-out infinite;
}
@keyframes recorder-blink {
  50% {
    opacity: 0.25;
  }
}
/* Terminal colors come from the theme (tokens.ts → terminal). */
.ansi-fg-black {
  color: var(--hg-term-black);
}
.ansi-fg-red {
  color: var(--hg-term-red);
}
.ansi-fg-green {
  color: var(--hg-term-green);
}
.ansi-fg-yellow {
  color: var(--hg-term-yellow);
}
.ansi-fg-blue {
  color: var(--hg-term-blue);
}
.ansi-fg-magenta {
  color: var(--hg-term-magenta);
}
.ansi-fg-cyan {
  color: var(--hg-term-cyan);
}
.ansi-fg-white {
  color: var(--hg-term-white);
}
.ansi-bold {
  font-weight: 700;
}
.ansi-dim {
  opacity: 0.65;
}
@media (pointer: coarse) {
  .hg-recorder-search input,
  .hg-recorder-toggle {
    min-height: 2.75rem;
  }
}
</style>
