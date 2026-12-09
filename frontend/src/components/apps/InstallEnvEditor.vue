<script setup lang="ts">
import { computed, nextTick } from 'vue'
import { BaseButton, BaseInput, BaseMessage } from '../../ui/index.ts'
import { checkEnvRows, type EnvRow, parseEnvText } from './catalog.ts'

// Env vars of the installer's own (D60): a row each, checked as they are typed. Pasting a whole
// .env file into a name box fills a row per line.
const rows = defineModel<EnvRow[]>({ required: true })
const props = defineProps<{
  idPrefix: string
  /** Names that cannot be set here, and why. */
  reserved: Map<string, string>
  /** The template's own variables, which a row may replace. */
  preset: Record<string, string>
  max: number
  /** A problem the server found with these variables. */
  error?: string | null
}>()

const check = computed(() => checkEnvRows(rows.value, props.reserved, props.max))
const presetKeys = computed(() => Object.keys(props.preset))
const replaces = (key: string) => presetKeys.value.includes(key.trim())

async function add() {
  rows.value = [...rows.value, { key: '', value: '' }]
  await nextTick()
  document.getElementById(`${props.idPrefix}-key-${rows.value.length - 1}`)?.focus()
}
function remove(i: number) {
  rows.value = rows.value.filter((_, n) => n !== i)
}
function onPaste(event: ClipboardEvent, i: number) {
  const text = event.clipboardData?.getData('text') ?? ''
  if (!text.includes('=')) return
  const pasted = parseEnvText(text)
  if (!pasted.length) return
  event.preventDefault()
  const next = [...rows.value]
  const empty = !next[i]?.key.trim() && !next[i]?.value
  next.splice(i, empty ? 1 : 0, ...pasted)
  rows.value = next
}
</script>

<template>
  <div class="hg-env">
    <p v-if="presetKeys.length" class="hg-env-note">
      Already set by the template:
      <template v-for="(key, i) in presetKeys" :key="key"
        ><template v-if="i > 0">, </template><code>{{ key }}</code></template
      >. A row with one of these names replaces its value.
    </p>
    <div v-if="rows.length" class="hg-env-rows">
      <div v-for="(row, i) in rows" :key="i" class="hg-env-row">
        <div class="hg-env-inputs" @paste.capture="onPaste($event as ClipboardEvent, i)">
          <BaseInput
            :id="`${idPrefix}-key-${i}`"
            v-model="row.key"
            mono
            placeholder="NAME"
            :invalid="Boolean(check.rows[i])"
            :aria-label="`Name of variable ${i + 1}`"
          />
          <BaseInput
            :id="`${idPrefix}-value-${i}`"
            v-model="row.value"
            mono
            placeholder="value"
            :aria-label="`Value of variable ${i + 1}`"
          />
          <BaseButton
            size="sm"
            variant="ghost"
            icon="trash"
            :aria-label="`Remove variable ${row.key || i + 1}`"
            @click="remove(i)"
          />
        </div>
        <p
          v-if="check.rows[i]"
          :id="`${idPrefix}-key-${i}-error`"
          class="hg-env-error"
          role="alert"
        >
          {{ check.rows[i] }}
        </p>
        <p v-else-if="replaces(row.key)" class="hg-env-hint">
          Replaces the template's value for {{ row.key.trim() }}.
        </p>
      </div>
    </div>
    <BaseMessage v-if="check.list" tone="error">{{ check.list }}</BaseMessage>
    <BaseMessage v-if="error" tone="error">{{ error }}</BaseMessage>
    <div class="hg-env-actions">
      <BaseButton size="sm" icon="plus" label="Add a variable" @click="add" />
      <span class="hg-env-hint">Tip: paste a whole .env file into a name box.</span>
    </div>
  </div>
</template>

<style scoped>
.hg-env {
  display: grid;
  gap: var(--hg-space-3);
}
.hg-env-note,
.hg-env-hint,
.hg-env-error {
  margin: 0;
  font-size: var(--hg-size-xs);
  line-height: 1.5;
  color: var(--hg-ink-muted);
}
.hg-env-error {
  color: var(--hg-danger);
}
.hg-env-rows {
  display: grid;
  gap: var(--hg-space-2);
}
.hg-env-row {
  display: grid;
  gap: var(--hg-space-1);
}
.hg-env-inputs {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr) auto;
  gap: var(--hg-space-2);
  align-items: center;
}
.hg-env-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--hg-space-3);
}
</style>
