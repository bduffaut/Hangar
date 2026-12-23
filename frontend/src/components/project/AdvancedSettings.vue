<script setup lang="ts">
import {
  type AppAdvancedSettings,
  HEALTH_PATH_PATTERN,
  HEALTH_TIMEOUT_SECONDS,
  type ProjectView,
  REPLICAS,
  RESTART_POLICIES,
  type RestartPolicy,
} from '@hangar/shared'
import { computed, ref, watch } from 'vue'
import { api, messageOf } from '../../api/client.ts'
import { useProjectsStore } from '../../stores/projects.ts'
import HgPanel from '../HgPanel.vue'
import {
  BaseButton,
  BaseExpand,
  BaseField,
  BaseInput,
  BaseMessage,
  BaseSelect,
  type SelectOption,
  useNotify,
} from '../../ui/index.ts'

// Advanced overrides (progressive disclosure): closed until opened, and every field empty means
// the default that already works. The same settings as an app's `advanced:` in hangar.yml.
const props = defineProps<{ project: ProjectView }>()
const projects = useProjectsStore()
const notify = useNotify()

const isSource = computed(() => props.project.kind === 'source')
const count = computed(() => Object.keys(props.project.advanced).length)
const open = ref(count.value > 0)

const cpus = ref('')
const restart = ref<RestartPolicy | null>(null)
const healthPath = ref('')
const healthTimeout = ref('')
const replicas = ref('')
const buildCommand = ref('')
const startCommand = ref('')

function load(a: AppAdvancedSettings) {
  cpus.value = a.cpus === undefined ? '' : String(a.cpus)
  restart.value = a.restart ?? null
  healthPath.value = a.healthPath ?? ''
  healthTimeout.value = a.healthTimeoutSeconds === undefined ? '' : String(a.healthTimeoutSeconds)
  replicas.value = a.replicas === undefined ? '' : String(a.replicas)
  buildCommand.value = a.buildCommand ?? ''
  startCommand.value = a.startCommand ?? ''
}
watch(() => props.project.advanced, load, { immediate: true })

const restartCopy: Record<RestartPolicy, { label: string; hint: string }> = {
  'unless-stopped': {
    label: 'Unless stopped (default)',
    hint: 'Starts again after a crash or a reboot.',
  },
  always: { label: 'Always', hint: 'Starts again even after it was stopped by hand.' },
  'on-failure': { label: 'On failure', hint: 'Starts again only when it exits with an error.' },
  no: { label: 'Never', hint: 'Stays down once it exits.' },
}
const restartOptions: SelectOption<RestartPolicy>[] = RESTART_POLICIES.map((value) => ({
  value,
  ...restartCopy[value],
}))

const cpusValue = computed(() => {
  const text = cpus.value.trim()
  if (!text) return undefined
  const n = Number(text)
  return Number.isFinite(n) && n > 0 && n <= 256 ? n : null
})
const timeoutValue = computed(() => {
  const text = healthTimeout.value.trim()
  if (!text) return undefined
  const n = Number(text)
  return Number.isInteger(n) && n >= HEALTH_TIMEOUT_SECONDS.min && n <= HEALTH_TIMEOUT_SECONDS.max
    ? n
    : null
})
// Copies (D84): only a web app has an address to share between them.
const canCopy = computed(() => props.project.web)
const replicasValue = computed(() => {
  const text = replicas.value.trim()
  if (!text) return undefined
  const n = Number(text)
  return Number.isInteger(n) && n >= REPLICAS.min && n <= REPLICAS.max ? n : null
})
const replicasError = computed(() =>
  replicasValue.value === null
    ? `Enter a whole number from ${REPLICAS.min} to ${REPLICAS.max}.`
    : null,
)
const cpusError = computed(() =>
  cpusValue.value === null ? 'Enter a number of cores, like 1.5.' : null,
)
const timeoutError = computed(() =>
  timeoutValue.value === null
    ? `Enter whole seconds from ${HEALTH_TIMEOUT_SECONDS.min} to ${HEALTH_TIMEOUT_SECONDS.max}.`
    : null,
)
const pathError = computed(() =>
  healthPath.value.trim() && !HEALTH_PATH_PATTERN.test(healthPath.value.trim())
    ? 'Enter a path like /healthz.'
    : null,
)
const invalid = computed(
  () => !!(cpusError.value || timeoutError.value || pathError.value || replicasError.value),
)

const busy = ref(false)
const error = ref<string | null>(null)

async function save() {
  if (invalid.value) return
  busy.value = true
  error.value = null
  const advanced: AppAdvancedSettings = {
    ...(cpusValue.value ? { cpus: cpusValue.value } : {}),
    ...(restart.value && restart.value !== 'unless-stopped' ? { restart: restart.value } : {}),
    ...(healthPath.value.trim() ? { healthPath: healthPath.value.trim() } : {}),
    ...(timeoutValue.value ? { healthTimeoutSeconds: timeoutValue.value } : {}),
    ...(canCopy.value && replicasValue.value && replicasValue.value > 1
      ? { replicas: replicasValue.value }
      : {}),
    ...(isSource.value && buildCommand.value.trim()
      ? { buildCommand: buildCommand.value.trim() }
      : {}),
    ...(isSource.value && startCommand.value.trim()
      ? { startCommand: startCommand.value.trim() }
      : {}),
  }
  try {
    projects.upsert(
      await api('updateProject', { params: { id: props.project.id }, body: { advanced } }),
    )
    notify.success('Saved. The next deploy uses these settings.')
  } catch (e) {
    error.value = messageOf(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <HgPanel
    title="Advanced"
    description="Overrides for what Hangar works out by itself. Leave a field empty to keep the default. They apply from the next deploy."
  >
    <button
      type="button"
      class="hg-advanced-toggle"
      :aria-expanded="open"
      aria-controls="advanced-fields"
      @click="open = !open"
    >
      {{ open ? 'Hide advanced settings' : 'Show advanced settings' }}
      <span v-if="count && !open" class="hg-muted">({{ count }} set)</span>
    </button>
    <BaseExpand>
      <form v-if="open" id="advanced-fields" class="hg-advanced" @submit.prevent="save">
        <BaseField
          label="CPU limit"
          for="adv-cpus"
          help="Cores it may use, like 1.5. No limit when empty."
          :error="cpusError"
        >
          <BaseInput id="adv-cpus" v-model="cpus" inputmode="text" placeholder="No limit" />
        </BaseField>
        <BaseField
          label="Restart"
          for="adv-restart"
          help="What happens when the app's process exits."
        >
          <BaseSelect
            id="adv-restart"
            v-model="restart"
            :options="restartOptions"
            placeholder="Unless stopped (default)"
          />
        </BaseField>
        <BaseField
          label="Health check path"
          for="adv-health-path"
          help="Hangar waits for this to answer with success before switching over. Any answer at / counts when empty."
          :error="pathError"
        >
          <BaseInput id="adv-health-path" v-model="healthPath" mono placeholder="/" />
        </BaseField>
        <BaseField
          label="Health check time"
          for="adv-health-timeout"
          help="Seconds a new version has to answer before the deploy fails."
          :error="timeoutError"
        >
          <BaseInput
            id="adv-health-timeout"
            v-model="healthTimeout"
            inputmode="numeric"
            :placeholder="project.kind === 'image' ? '180' : '60'"
          />
        </BaseField>
        <BaseField
          v-if="canCopy"
          label="Copies"
          for="adv-replicas"
          help="Copies of the app that share its address, so one can stop without visitors noticing. Changes right away. Not for an app that keeps its own storage."
          :error="replicasError"
        >
          <BaseInput id="adv-replicas" v-model="replicas" inputmode="numeric" placeholder="1" />
        </BaseField>
        <template v-if="isSource">
          <BaseField
            label="Build command"
            for="adv-build"
            help="Replaces the build step Hangar detected. Not used when the repository has a Dockerfile."
            class="hg-advanced-wide"
          >
            <BaseInput id="adv-build" v-model="buildCommand" mono placeholder="Detected" />
          </BaseField>
          <BaseField
            label="Start command"
            for="adv-start"
            help="Replaces the start command Hangar detected."
            class="hg-advanced-wide"
          >
            <BaseInput id="adv-start" v-model="startCommand" mono placeholder="Detected" />
          </BaseField>
        </template>
        <BaseMessage v-if="error" tone="error" class="hg-advanced-wide">{{ error }}</BaseMessage>
        <div class="hg-advanced-wide">
          <BaseButton
            type="submit"
            label="Save advanced settings"
            :loading="busy"
            :disabled="invalid"
          />
        </div>
      </form>
    </BaseExpand>
  </HgPanel>
</template>

<style scoped>
.hg-advanced-toggle {
  background: none;
  border: 0;
  padding: 0;
  color: var(--hg-accent);
  font: inherit;
  font-size: var(--hg-size-base);
  cursor: pointer;
}
.hg-advanced-toggle:hover {
  text-decoration: underline;
  text-underline-offset: 0.2em;
}
.hg-advanced {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
  gap: var(--hg-space-4);
  margin-top: var(--hg-space-4);
  max-width: 44rem;
}
.hg-advanced-wide {
  grid-column: 1 / -1;
}
</style>
