<script setup lang="ts">
// Settings → Configuration: hangar.yml in the browser. Each edit is checked as it is typed, the
// changes it would make are listed before anything is saved, and saving applies it, the same as
// `hangar config apply` on the server.
import {
  type ConfigCheckView,
  type ConfigFileView,
  configEditorCopy as copy,
  type ConfigRevisionView,
} from '@hangar/shared'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import { api, ApiError, messageOf } from '../../api/client.ts'
import { relativeTime, absoluteTime } from '../../lib/format.ts'
import {
  BaseButton,
  BaseMessage,
  BaseSkeleton,
  useConfirmAction,
  useNotify,
} from '../../ui/index.ts'
import HgPanel from '../HgPanel.vue'

const CHECK_AFTER_MS = 500

const notify = useNotify()
const file = ref<ConfigFileView | null>(null)
const loadError = ref('')
const text = ref('')
const check = ref<ConfigCheckView | null>(null)
const checking = ref(false)
const checkError = ref('')
const conflict = ref(false)
const result = ref<{ changes: string[]; failures: string[]; refused: string[] } | null>(null)
const history = ref<ConfigRevisionView[] | null>(null)
const area = ref<HTMLTextAreaElement | null>(null)
const gutter = ref<HTMLElement | null>(null)

const edited = computed(() => file.value?.text !== null && text.value !== file.value?.text)
const lineCount = computed(() => Math.max(1, text.value.split('\n').length))
const problemLines = computed(
  () => new Set((check.value?.problems ?? []).map((p) => p.line).filter((l) => l !== null)),
)
const canSave = computed(
  () =>
    Boolean(file.value?.available) &&
    edited.value &&
    !checking.value &&
    check.value !== null &&
    check.value.problems.length === 0,
)

async function load() {
  loadError.value = ''
  conflict.value = false
  try {
    const next = await api('getConfigFile')
    file.value = next
    text.value = next.text ?? ''
    check.value = null
    result.value = null
  } catch (e) {
    loadError.value = messageOf(e)
  }
  void loadHistory()
}

async function loadHistory() {
  history.value = await api('configHistory')
    .then((r) => r.revisions)
    .catch(() => [])
}
onMounted(load)

// Checked as it is typed, a moment after the last key.
let timer: ReturnType<typeof setTimeout> | undefined
let asked = 0
watch(text, () => {
  result.value = null
  // The last answer was about other text, so it no longer allows saving.
  check.value = null
  asked++
  checking.value = false
  clearTimeout(timer)
  if (!edited.value) {
    check.value = null
    checkError.value = ''
    return
  }
  timer = setTimeout(runCheck, CHECK_AFTER_MS)
})
onBeforeUnmount(() => clearTimeout(timer))

async function runCheck() {
  const mine = ++asked
  checking.value = true
  checkError.value = ''
  try {
    const answer = await api('checkConfig', { body: { text: text.value } })
    if (mine === asked) check.value = answer
  } catch (e) {
    if (mine === asked) checkError.value = messageOf(e)
  } finally {
    if (mine === asked) checking.value = false
  }
}

/** The answer replaces the text, so nothing may be typed while it is on its way. */
const saving = ref(false)
async function save() {
  if (!file.value) return
  saving.value = true
  try {
    const saved = await api('saveConfig', { body: { text: text.value, hash: file.value.hash } })
    if (!saved.ok && saved.failures.length === 0) {
      check.value = { problems: saved.problems, changes: [], warnings: [] }
      throw new ApiError(400, 'config_invalid', copy.problems(saved.problems.length))
    }
    file.value = saved.file
    text.value = saved.file.text ?? text.value
    check.value = null
    const refused = saved.problems.map((p) => p.message)
    result.value = { changes: saved.changes, failures: saved.failures, refused }
    if (saved.failures.length || refused.length) notify.error(copy.savedInPart)
    else notify.success(copy.savedToast, saved.changes.length ? undefined : copy.savedNothing)
    void loadHistory()
  } catch (e) {
    if (e instanceof ApiError && e.code === 'config_changed') conflict.value = true
    throw e
  } finally {
    saving.value = false
  }
}

function undo() {
  text.value = file.value?.text ?? ''
}

function download() {
  const url = URL.createObjectURL(new Blob([text.value], { type: 'text/yaml' }))
  const link = Object.assign(document.createElement('a'), { href: url, download: 'hangar.yml' })
  link.click()
  URL.revokeObjectURL(url)
}

/** Puts the cursor on a line with a problem and scrolls it into view. */
async function goToLine(line: number) {
  const el = area.value
  if (!el) return
  const lines = text.value.split('\n')
  const start = lines.slice(0, line - 1).reduce((sum, l) => sum + l.length + 1, 0)
  el.focus()
  el.setSelectionRange(start, start + (lines[line - 1]?.length ?? 0))
  await nextTick()
  const lineHeight = parseFloat(getComputedStyle(el).lineHeight) || 20
  el.scrollTop = Math.max(0, (line - 4) * lineHeight)
}

function syncScroll() {
  if (gutter.value && area.value) gutter.value.scrollTop = area.value.scrollTop
}

/** Tab indents (two spaces) instead of leaving the editor; Esc then Tab leaves as usual. */
let leavingByKey = false
function onKey(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    leavingByKey = true
    return
  }
  const leaving = leavingByKey
  leavingByKey = false
  if (leaving) return
  if (event.key !== 'Tab' || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey)
    return
  const el = event.target as HTMLTextAreaElement
  event.preventDefault()
  const { selectionStart: start, selectionEnd: end } = el
  text.value = `${text.value.slice(0, start)}  ${text.value.slice(end)}`
  void nextTick(() => el.setSelectionRange(start + 2, start + 2))
}

// An unsaved edit is not lost to a stray click.
const confirm = useConfirmAction()
const mayLeave = () => !edited.value || confirm(copy.leave)
onBeforeRouteLeave(mayLeave)
// Another Settings section is the same route with another name in it.
onBeforeRouteUpdate(mayLeave)
const beforeUnload = (event: BeforeUnloadEvent) => {
  if (edited.value) event.preventDefault()
}
onMounted(() => window.addEventListener('beforeunload', beforeUnload))
onBeforeUnmount(() => window.removeEventListener('beforeunload', beforeUnload))
</script>

<template>
  <HgPanel class="hg-config">
    <BaseMessage v-if="loadError" tone="error">
      {{ loadError }}
      <template #action>
        <BaseButton size="sm" icon="restart" label="Try again" @click="load" />
      </template>
    </BaseMessage>

    <BaseSkeleton v-else-if="!file" height="18rem" />

    <template v-else>
      <p class="hg-muted hg-config-intro">{{ copy.intro }}</p>
      <p class="hg-config-where hg-muted">
        <code>{{ copy.where(file.path) }}</code>
        <RouterLink :to="{ name: 'guide', params: { slug: 'config' } }">{{
          copy.guide
        }}</RouterLink>
      </p>

      <BaseMessage v-if="!file.available" tone="warn">
        {{ copy.unavailable }} {{ copy.unavailableHint }}
      </BaseMessage>
      <BaseMessage v-else-if="file.text === null" tone="info">{{ copy.none }}</BaseMessage>
      <BaseMessage v-else-if="file.pending && !edited" tone="warn">{{ copy.pending }}</BaseMessage>
      <BaseMessage v-if="conflict" tone="error">
        {{ copy.conflict }}
        <template #action>
          <BaseButton size="sm" icon="restart" :label="copy.reload" @click="load" />
        </template>
      </BaseMessage>

      <div v-if="file.text !== null" class="hg-config-editor" :class="{ 'is-edited': edited }">
        <div ref="gutter" class="hg-config-gutter" aria-hidden="true">
          <span v-for="n in lineCount" :key="n" :class="{ 'is-problem': problemLines.has(n) }">{{
            n
          }}</span>
        </div>
        <label class="hg-visually-hidden" for="config-text">{{ copy.editorLabel }}</label>
        <textarea
          id="config-text"
          ref="area"
          v-model="text"
          class="hg-config-text"
          spellcheck="false"
          autocapitalize="off"
          autocomplete="off"
          wrap="off"
          :readonly="!file.available || saving"
          :aria-invalid="(check?.problems.length ?? 0) > 0 || undefined"
          aria-describedby="config-status"
          @scroll="syncScroll"
          @keydown="onKey"
        />
      </div>

      <div id="config-status" class="hg-config-status" aria-live="polite">
        <p v-if="checking" class="hg-muted">{{ copy.checking }}</p>
        <BaseMessage v-else-if="checkError" tone="error">{{ checkError }}</BaseMessage>
        <template v-else-if="check?.problems.length">
          <p class="hg-config-heading is-bad">{{ copy.problems(check.problems.length) }}</p>
          <ul class="hg-config-list">
            <li v-for="(problem, i) in check.problems" :key="i">
              <button
                v-if="problem.line"
                type="button"
                class="hg-config-line"
                :aria-label="copy.goToLine(problem.line)"
                @click="goToLine(problem.line)"
              >
                {{ copy.line(problem.line) }}
              </button>
              <code v-if="problem.path">{{ problem.path }}</code>
              <span>{{ problem.message }}</span>
            </li>
          </ul>
        </template>
        <template v-else-if="check">
          <p v-if="!check.changes.length" class="hg-config-heading is-good">{{ copy.noChanges }}</p>
          <template v-else>
            <p class="hg-config-heading is-good">{{ copy.willChange(check.changes.length) }}</p>
            <ul class="hg-config-list is-changes">
              <li v-for="(line, i) in check.changes" :key="i">{{ line }}</li>
            </ul>
          </template>
          <template v-if="check.warnings.length">
            <p class="hg-config-heading is-warn">{{ copy.warnings }}</p>
            <ul class="hg-config-list">
              <li v-for="(line, i) in check.warnings" :key="i">{{ line }}</li>
            </ul>
          </template>
        </template>
        <template v-else-if="result">
          <p
            v-if="result.changes.length || !(result.failures.length || result.refused.length)"
            class="hg-config-heading is-good"
          >
            {{
              result.changes.length
                ? copy.willChange(result.changes.length).replace('Saving would make', 'Applied')
                : copy.savedNothing
            }}
          </p>
          <ul v-if="result.changes.length" class="hg-config-list is-changes">
            <li v-for="(line, i) in result.changes" :key="i">{{ line }}</li>
          </ul>
          <template v-if="result.refused.length">
            <p class="hg-config-heading is-bad">{{ copy.refused }}</p>
            <ul class="hg-config-list">
              <li v-for="(line, i) in result.refused" :key="i">{{ line }}</li>
            </ul>
          </template>
          <template v-if="result.failures.length">
            <p class="hg-config-heading is-bad">{{ copy.failures }}</p>
            <ul class="hg-config-list">
              <li v-for="(line, i) in result.failures" :key="i">{{ line }}</li>
            </ul>
          </template>
        </template>
        <p v-else-if="file.text !== null" class="hg-muted">{{ copy.unchanged }}</p>
      </div>

      <div v-if="file.text !== null" class="hg-config-actions">
        <BaseButton
          variant="primary"
          icon="upload"
          :label="copy.save"
          :done-label="copy.saved"
          :disabled="!canSave"
          :action="save"
        />
        <BaseButton
          variant="ghost"
          icon="undo"
          :label="copy.undo"
          :disabled="!edited"
          @click="undo"
        />
        <BaseButton variant="ghost" icon="download" :label="copy.download" @click="download" />
      </div>
    </template>
  </HgPanel>

  <HgPanel :title="copy.historyTitle" :description="copy.historyDescription">
    <BaseSkeleton v-if="history === null" height="6rem" />
    <p v-else-if="!history.length" class="hg-muted">{{ copy.historyEmpty }}</p>
    <ol v-else class="hg-config-history">
      <li v-for="revision in history" :key="revision.id">
        <div class="hg-config-history-head">
          <strong>{{ copy.sources[revision.source] }}</strong>
          <time :datetime="revision.at" :title="absoluteTime(revision.at)">{{
            relativeTime(revision.at)
          }}</time>
          <span v-if="revision.problems.length" class="hg-config-tag">{{ copy.notApplied }}</span>
        </div>
        <ul v-if="revision.changes.length || revision.problems.length" class="hg-config-list">
          <li v-for="(line, i) in revision.changes" :key="`c${i}`">{{ line }}</li>
          <li v-for="(line, i) in revision.problems" :key="`p${i}`" class="is-bad">{{ line }}</li>
        </ul>
        <p v-else class="hg-muted">{{ copy.noChangeLines }}</p>
      </li>
    </ol>
  </HgPanel>
</template>

<style scoped>
.hg-config :deep(.hg-panel-body) {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--hg-space-3);
}
.hg-config-intro,
.hg-config-where {
  margin: 0;
}
.hg-config-where {
  display: flex;
  flex-wrap: wrap;
  gap: var(--hg-space-3);
  align-items: baseline;
  font-size: var(--hg-size-sm);
}
.hg-config-editor {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  height: min(32rem, 60vh);
  border: 1px solid var(--hg-line);
  border-radius: var(--hg-radius-sm);
  background: var(--hg-console);
  overflow: hidden;
  transition: border-color var(--hg-motion-fast) var(--hg-motion-easing);
}
.hg-config-editor.is-edited {
  border-color: var(--hg-accent);
}
.hg-config-editor:focus-within {
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--hg-accent) 35%, transparent);
}
.hg-config-gutter,
.hg-config-text {
  margin: 0;
  padding: var(--hg-space-3) var(--hg-space-2);
  font-family: var(--hg-mono);
  font-size: var(--hg-size-base);
  line-height: 1.6;
}
.hg-config-gutter {
  display: grid;
  align-content: start;
  overflow: hidden;
  min-width: 3ch;
  text-align: right;
  color: color-mix(in srgb, var(--hg-console-ink) 45%, transparent);
  user-select: none;
  border-right: 1px solid color-mix(in srgb, var(--hg-console-ink) 12%, transparent);
}
.hg-config-gutter .is-problem {
  color: var(--hg-status-failed);
  font-weight: 700;
}
.hg-config-text {
  width: 100%;
  height: 100%;
  border: 0;
  resize: none;
  outline: none;
  background: transparent;
  color: var(--hg-console-ink);
  white-space: pre;
  overflow: auto;
  tab-size: 2;
}
.hg-config-status {
  min-height: 1.5rem;
}
.hg-config-status p {
  margin: 0;
}
.hg-config-heading {
  font-weight: 600;
  margin-bottom: var(--hg-space-2) !important;
}
.hg-config-heading.is-good {
  color: var(--hg-status-ready);
}
.hg-config-heading.is-bad {
  color: var(--hg-status-failed);
}
.hg-config-heading.is-warn {
  color: var(--hg-warning);
  margin-top: var(--hg-space-3) !important;
}
.hg-config-list {
  margin: 0;
  padding-left: var(--hg-space-4);
  display: grid;
  gap: var(--hg-space-1);
  font-size: var(--hg-size-base);
}
.hg-config-list li {
  display: flex;
  flex-wrap: wrap;
  gap: var(--hg-space-2);
  align-items: baseline;
}
.hg-config-list.is-changes li,
.hg-config-history .hg-config-list li {
  display: list-item;
  font-family: var(--hg-mono);
}
.hg-config-list .is-bad {
  color: var(--hg-status-failed);
}
.hg-config-line {
  padding: 0 var(--hg-space-2);
  border: 1px solid var(--hg-line);
  border-radius: var(--hg-radius-sm);
  background: var(--hg-raised);
  color: var(--hg-ink);
  font: inherit;
  font-size: var(--hg-size-xs);
  cursor: pointer;
}
.hg-config-line:hover {
  border-color: var(--hg-accent);
}
.hg-config-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--hg-space-2);
}
.hg-config-history {
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: var(--hg-space-3);
}
.hg-config-history > li {
  display: grid;
  gap: var(--hg-space-1);
  padding-bottom: var(--hg-space-3);
  border-bottom: 1px solid var(--hg-line);
}
.hg-config-history > li:last-child {
  border-bottom: 0;
  padding-bottom: 0;
}
.hg-config-history-head {
  display: flex;
  flex-wrap: wrap;
  gap: var(--hg-space-3);
  align-items: baseline;
  font-size: var(--hg-size-sm);
}
.hg-config-history-head time {
  color: var(--hg-ink-muted);
}
.hg-config-tag {
  padding: 0 var(--hg-space-2);
  border-radius: 999px;
  font-size: var(--hg-size-xs);
  color: var(--hg-status-failed);
  background: color-mix(in srgb, var(--hg-status-failed) 12%, transparent);
}
</style>
