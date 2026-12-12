<script setup lang="ts">
import {
  RADAR_CHECKS,
  type RadarFinding,
  type RadarOverview,
  type RadarSeverity,
} from '@hangar/shared'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { api, messageOf } from '../api/client.ts'
import HgPanel from '../components/HgPanel.vue'
import PageHeader from '../components/PageHeader.vue'
import { useDocumentTitle } from '../composables/useDocumentTitle.ts'
import { relativeTime } from '../lib/format.ts'
import { useModulesStore } from '../stores/modules.ts'
import { useSessionStore } from '../stores/session.ts'
import {
  BaseButton,
  BaseField,
  BaseMessage,
  BasePassword,
  BaseSkeleton,
  useConfirmAction,
  useNotify,
} from '../ui/index.ts'

// Radar (D82): what the security sweeps found, most serious first, each with what to do about it.
useDocumentTitle('Radar')
const session = useSessionStore()
const modules = useModulesStore()
const notify = useNotify()
const confirm = useConfirmAction()

const data = ref<RadarOverview | null>(null)
const error = ref<string | null>(null)
const busy = ref<string | null>(null)
const explanations = ref<Record<string, string>>({})
let timer: ReturnType<typeof setInterval> | null = null

async function load() {
  try {
    data.value = await api('radarOverview')
    error.value = null
  } catch (e) {
    error.value = messageOf(e)
  }
}

onMounted(() => {
  void modules.load()
  void load()
  timer = setInterval(() => void load(), 60_000)
})
onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
})

const off = computed(() => modules.loaded && !modules.isOn('radar'))
const open = computed(() => (data.value?.findings ?? []).filter((f) => !f.ignoredAt))
const ignored = computed(() => (data.value?.findings ?? []).filter((f) => f.ignoredAt))
const counts = computed(() => {
  const c: Record<RadarSeverity, number> = { high: 0, medium: 0, low: 0 }
  for (const f of open.value) c[f.severity]++
  return c
})
const lastLook = computed(() => {
  const times = Object.values(data.value?.sweeps ?? {}).filter((t): t is string => !!t)
  return times.length ? times.sort().at(-1)! : null
})

const severityWords: Record<RadarSeverity, string> = { high: 'High', medium: 'Medium', low: 'Low' }

async function act(key: string, run: () => Promise<RadarOverview>, done?: string) {
  busy.value = key
  try {
    data.value = await run()
    if (done) notify.success(done)
  } catch (e) {
    notify.error(messageOf(e))
  } finally {
    busy.value = null
  }
}

async function fix(f: RadarFinding) {
  const ok = await confirm({ title: `${f.fix!.label}?`, body: f.fix!.effect, action: f.fix!.label })
  if (!ok) return
  await act(
    f.key,
    () => api('radarFix', { params: { key: f.key } }),
    'Done. The deployment is on its way.',
  )
}

const ignore = (f: RadarFinding, ignoredNow: boolean) =>
  act(f.key, () => api('radarIgnore', { params: { key: f.key }, body: { ignored: ignoredNow } }))

const sweep = () => act('sweep', () => api('radarSweep'), 'Radar looked again.')

// Explain's key, for a provider hangar.yml chose that needs one (Ollama does not).
const apiKey = ref('')
const needsKey = computed(() => {
  const setup = data.value?.explainerSetup
  return setup && (setup.provider === 'anthropic' || setup.provider === 'openai') ? setup : null
})
async function saveKey(clear = false) {
  busy.value = 'key'
  try {
    await api('radarExplainerKey', { body: { apiKey: clear ? '' : apiKey.value.trim() } })
    apiKey.value = ''
    notify.success(clear ? 'The key is removed.' : 'The key is saved.')
    await load()
  } catch (e) {
    notify.error(messageOf(e))
  } finally {
    busy.value = null
  }
}

async function explain(f: RadarFinding) {
  busy.value = f.key
  try {
    explanations.value[f.key] = (await api('radarExplain', { params: { key: f.key } })).text
  } catch (e) {
    notify.error(messageOf(e))
  } finally {
    busy.value = null
  }
}
</script>

<template>
  <PageHeader
    title="Radar"
    :subtitle="
      session.isAdmin
        ? 'Weak spots on this computer and its apps, unusual behaviour, and anyone guessing passwords.'
        : 'Weak spots in your apps, and what to do about them.'
    "
  >
    <template v-if="session.isAdmin && !off" #actions>
      <BaseButton icon="radar" :loading="busy === 'sweep'" @click="sweep">Look now</BaseButton>
    </template>
  </PageHeader>

  <BaseMessage v-if="off" tone="info">
    Radar is turned off.
    {{
      session.isAdmin ? 'Turn it on under Settings, System, Modules.' : 'An admin can turn it on.'
    }}
  </BaseMessage>
  <BaseMessage v-else-if="error" tone="error">{{ error }}</BaseMessage>

  <template v-else>
    <BaseSkeleton v-if="!data" height="12rem" />
    <template v-else>
      <HgPanel surface="solid">
        <p v-if="!open.length" class="hg-radar-clear">
          Nothing needs you.
          <span v-if="lastLook" class="hg-muted"
            >Radar last looked {{ relativeTime(lastLook) }}.</span
          >
        </p>
        <p v-else class="hg-radar-clear">
          <strong>{{ open.length }} {{ open.length === 1 ? 'thing' : 'things' }} to look at</strong>
          <span class="hg-muted">
            ({{ counts.high }} high, {{ counts.medium }} medium, {{ counts.low }} low).
            <template v-if="lastLook">Radar last looked {{ relativeTime(lastLook) }}.</template>
          </span>
        </p>
        <ul v-if="data.gaps.length" class="hg-radar-gaps">
          <li v-for="gap in data.gaps" :key="gap" class="hg-muted">{{ gap }}</li>
        </ul>
      </HgPanel>

      <ul class="hg-radar-list">
        <li
          v-for="f in [...open, ...ignored]"
          :key="f.key"
          class="hg-radar-item"
          :class="{ 'is-ignored': f.ignoredAt }"
        >
          <span class="hg-radar-severity" :class="`is-${f.severity}`">{{
            severityWords[f.severity]
          }}</span>
          <div class="hg-radar-body">
            <h3>{{ f.title }}</h3>
            <p class="hg-radar-meta hg-muted">
              {{ RADAR_CHECKS[f.check].name }}
              <template v-if="f.appName">
                ·
                <RouterLink :to="{ name: 'project', params: { name: f.appName } }">{{
                  f.appName
                }}</RouterLink>
              </template>
              · first seen {{ relativeTime(f.firstSeenAt) }}
              <template v-if="f.ignoredAt"> · ignored</template>
            </p>
            <p>{{ f.detail }}</p>
            <ol v-if="f.steps.length" class="hg-radar-steps">
              <li v-for="step in f.steps" :key="step">{{ step }}</li>
            </ol>
            <p v-if="explanations[f.key]" class="hg-radar-explanation">{{ explanations[f.key] }}</p>
            <div class="hg-radar-actions">
              <BaseButton
                v-if="f.fix"
                variant="primary"
                size="sm"
                :loading="busy === f.key"
                @click="fix(f)"
              >
                {{ f.fix.label }}
              </BaseButton>
              <BaseButton
                v-if="data.explainer && !explanations[f.key]"
                size="sm"
                variant="ghost"
                :disabled="busy === f.key"
                @click="explain(f)"
                >Explain</BaseButton
              >
              <BaseButton
                size="sm"
                variant="ghost"
                :disabled="busy === f.key"
                @click="ignore(f, !f.ignoredAt)"
              >
                {{ f.ignoredAt ? 'Watch again' : 'Ignore' }}
              </BaseButton>
            </div>
          </div>
        </li>
      </ul>

      <HgPanel
        v-if="needsKey"
        title="Explain"
        :description="`Explain asks ${needsKey.provider === 'anthropic' ? 'Anthropic' : 'OpenAI'} about one finding at a time. Only its title, detail and steps are sent.`"
      >
        <form class="hg-form" @submit.prevent="saveKey()">
          <BaseField
            label="API key"
            for="radar-key"
            :help="
              needsKey.keySet
                ? 'A key is saved. Type a new one to replace it.'
                : 'Kept encrypted on this server.'
            "
          >
            <BasePassword id="radar-key" v-model="apiKey" autocomplete="off" />
          </BaseField>
          <div class="hg-radar-actions">
            <BaseButton type="submit" :disabled="!apiKey.trim()" :loading="busy === 'key'"
              >Save key</BaseButton
            >
            <BaseButton
              v-if="needsKey.keySet"
              variant="ghost"
              :disabled="busy === 'key'"
              @click="saveKey(true)"
              >Remove key</BaseButton
            >
          </div>
        </form>
      </HgPanel>
    </template>
  </template>
</template>

<style scoped>
.hg-radar-clear {
  margin: 0;
  display: flex;
  flex-wrap: wrap;
  gap: var(--hg-space-2);
  align-items: baseline;
}
.hg-radar-gaps {
  margin: var(--hg-space-3) 0 0;
  padding-left: var(--hg-space-5);
  font-size: var(--hg-size-sm);
}
.hg-radar-list {
  list-style: none;
  margin: var(--hg-space-5) 0 var(--hg-space-5);
  padding: 0;
  display: grid;
  gap: var(--hg-space-4);
}
.hg-radar-item {
  display: grid;
  grid-template-columns: 5.5rem minmax(0, 1fr);
  gap: var(--hg-space-4);
  padding: var(--hg-space-4);
  border: 1px solid var(--hg-line);
  border-radius: var(--hg-radius-md);
}
.hg-radar-item.is-ignored {
  opacity: 0.65;
}
.hg-radar-severity {
  align-self: start;
  justify-self: start;
  font-size: var(--hg-size-xs);
  font-weight: var(--hg-weight-bold);
  padding: 0.15rem 0.5rem;
  border-radius: var(--hg-radius-pill);
  border: 1px solid currentColor;
}
.hg-radar-severity.is-high {
  color: var(--hg-status-failed);
}
.hg-radar-severity.is-medium {
  color: var(--hg-status-building);
}
.hg-radar-severity.is-low {
  color: var(--hg-ink-muted);
}
.hg-radar-body h3 {
  margin: 0;
  font-size: var(--hg-size-md);
}
.hg-radar-body p {
  margin: var(--hg-space-2) 0 0;
}
.hg-radar-meta {
  font-size: var(--hg-size-xs);
}
.hg-radar-steps {
  margin: var(--hg-space-2) 0 0;
  padding-left: var(--hg-space-5);
}
.hg-radar-explanation {
  white-space: pre-line;
  padding: var(--hg-space-3);
  border-left: 3px solid var(--hg-line);
}
.hg-radar-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--hg-space-2);
  margin-top: var(--hg-space-3);
}
@media (max-width: 40rem) {
  .hg-radar-item {
    grid-template-columns: 1fr;
  }
}
</style>
