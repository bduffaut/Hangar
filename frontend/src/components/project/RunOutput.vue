<script setup lang="ts">
import { type JobRunDetail, jobsCopy, type LogLineView } from '@hangar/shared'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { api, messageOf } from '../../api/client.ts'
import { formatDuration } from '../../lib/format.ts'
import { BaseButton, BaseMessage } from '../../ui/index.ts'
import LogViewer from '../LogViewer.vue'
import StatusDot from './RunStatus.vue'

// One run's output (D65), read again every second while it runs.
const props = defineProps<{ projectId: string; runId: string; name: string }>()
const emit = defineEmits<{ finished: [] }>()

const run = ref<JobRunDetail | null>(null)
const error = ref<string | null>(null)
let timer: ReturnType<typeof setTimeout> | null = null
let gone = false

async function load() {
  const id = props.runId
  try {
    const found = await api('getJobRun', { params: { id: props.projectId, runId: id } })
    if (gone || id !== props.runId) return
    error.value = null
    const wasRunning = run.value?.status === 'running'
    run.value = found
    if (found.status === 'running') timer = setTimeout(load, 1000)
    else if (wasRunning) emit('finished')
  } catch (e) {
    if (gone || id !== props.runId) return
    error.value = messageOf(e)
    // One failed read does not end the updates of a run that is still going.
    if (run.value?.status === 'running') timer = setTimeout(load, 5000)
  }
}
watch(
  () => props.runId,
  () => {
    if (timer) clearTimeout(timer)
    run.value = null
    error.value = null
    void load()
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  gone = true
  if (timer) clearTimeout(timer)
})

const lines = computed<LogLineView[]>(() => {
  const r = run.value
  if (!r) return []
  const ts = r.startedAt
  const out: LogLineView[] = r.output
    .replace(/\n$/, '')
    .split(/\r?\n/)
    .filter((line, i, all) => line !== '' || all.length > 1)
    .map((line, seq) => ({ seq, stream: 'stdout', line, ts }))
  if (r.error) out.push({ seq: out.length, stream: 'system', line: r.error, ts })
  return out
})
const took = computed(() => {
  const r = run.value
  if (!r?.finishedAt) return null
  return formatDuration(Date.parse(r.finishedAt) - Date.parse(r.startedAt))
})
const stopping = ref(false)
async function stop() {
  stopping.value = true
  try {
    await api('stopJobRun', { params: { id: props.projectId, runId: props.runId } })
  } catch (e) {
    error.value = messageOf(e)
  } finally {
    stopping.value = false
  }
}
</script>

<template>
  <div class="hg-run-output">
    <BaseMessage v-if="error" tone="error">{{ error }}</BaseMessage>
    <header v-if="run" class="hg-run-head">
      <StatusDot :status="run.status" />
      <code class="hg-run-command">{{ run.command }}</code>
      <span class="hg-muted hg-run-meta">
        <template v-if="run.exitCode !== null">{{ jobsCopy.exit(run.exitCode) }}</template>
        <template v-if="took">{{ run.exitCode !== null ? ', ' : '' }}took {{ took }}</template>
      </span>
      <BaseButton
        v-if="run.status === 'running'"
        size="sm"
        icon="stop"
        :label="jobsCopy.stop"
        :loading="stopping"
        @click="stop"
      />
    </header>
    <p v-if="run && run.truncated" class="hg-muted hg-run-note">{{ jobsCopy.truncated }}</p>
    <LogViewer
      v-if="run && lines.length"
      :lines="lines"
      :filename="`${name}-run.log`"
      :live="run.status === 'running'"
      height="18rem"
    />
    <p v-else-if="run" class="hg-muted hg-run-note">
      {{ run.status === 'running' ? jobsCopy.waiting : jobsCopy.noOutput }}
    </p>
  </div>
</template>

<style scoped>
.hg-run-output {
  display: grid;
  gap: var(--hg-space-3);
}
.hg-run-head {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto auto;
  align-items: center;
  gap: var(--hg-space-3);
}
.hg-run-command {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--hg-size-base);
}
.hg-run-meta,
.hg-run-note {
  font-size: var(--hg-size-xs);
  margin: 0;
}
</style>
