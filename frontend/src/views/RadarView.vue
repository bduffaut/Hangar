<script setup lang="ts">
import {
  RADAR_CHECKS,
  type RadarFinding,
  type RadarOverview,
  type RadarSeverity,
} from '@hangar/shared'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { type RouteLocationRaw, useRouter } from 'vue-router'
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
useDocumentTitle('Security')
const session = useSessionStore()
const modules = useModulesStore()
const notify = useNotify()
const confirm = useConfirmAction()
const router = useRouter()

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
/** "1 medium and 2 low": only the levels that have findings, as a sentence. */
const breakdown = computed(() => {
  const parts = (['high', 'medium', 'low'] as const)
    .filter((k) => counts.value[k] > 0)
    .map((k) => `${counts.value[k]} ${k}`)
  const text = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]
  return text ? `${text[0]!.toUpperCase()}${text.slice(1)}.` : ''
})
const lastLook = computed(() => {
  const times = Object.values(data.value?.sweeps ?? {}).filter((t): t is string => !!t)
  return times.length ? times.sort().at(-1)! : null
})

const severityWords: Record<RadarSeverity, string> = { high: 'High', medium: 'Medium', low: 'Low' }
/** What kind of finding it is, in words, for the line under its title. */
const sweepWords = {
  posture: 'A weak spot',
  anomaly: 'Unusual behaviour',
  threat: 'Activity from outside',
}
/** Findings write commands and paths between backticks; those parts show as code. */
const pieces = (text: string) =>
  text.split('`').map((part, i) => ({ part, code: i % 2 === 1 && part.length > 0 }))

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
    'Done. The deploy is on its way.',
  )
}

// Where Hangar can't make the change itself but has a page for it, a button goes straight there.
function guideFor(f: RadarFinding): { label: string; to: RouteLocationRaw } | null {
  if (f.check === 'no-backups')
    return { label: 'Open Backups', to: { name: 'settings', params: { section: 'backups' } } }
  if (f.check === 'weak-secret' && f.appName)
    return {
      label: 'Open Environment',
      to: { name: 'project', params: { name: f.appName, tab: 'environment' } },
    }
  return null
}

const ignore = (f: RadarFinding, ignoredNow: boolean) =>
  act(f.key, () => api('radarIgnore', { params: { key: f.key }, body: { ignored: ignoredNow } }))

const sweep = () => act('sweep', () => api('radarSweep'), 'Security checked again.')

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
    help="security"
    title="Security"
    :subtitle="
      session.isAdmin
        ? 'Weak spots on this computer and its apps, unusual behaviour, and anyone guessing passwords.'
        : 'Weak spots in your apps, and what to do about them.'
    "
  >
    <template v-if="session.isAdmin && !off" #actions>
      <BaseButton icon="radar" label="Check now" :loading="busy === 'sweep'" @click="sweep" />
    </template>
  </PageHeader>

  <BaseMessage v-if="off" tone="info">
    Security is turned off.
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
          <span v-if="lastLook" class="hg-muted">Last checked {{ relativeTime(lastLook) }}.</span>
        </p>
        <p v-else class="hg-radar-clear">
          <strong>{{ open.length }} {{ open.length === 1 ? 'thing' : 'things' }} to look at</strong>
          <span class="hg-muted">
            {{ breakdown }}
            <template v-if="lastLook">Last checked {{ relativeTime(lastLook) }}.</template>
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
          <div class="hg-radar-head">
            <span class="hg-radar-severity" :class="`is-${f.severity}`">{{
              severityWords[f.severity]
            }}</span>
            <h3>{{ f.title }}</h3>
          </div>
          <div class="hg-radar-body">
            <p class="hg-radar-meta hg-muted">
              {{ sweepWords[RADAR_CHECKS[f.check].sweep] }}
              <template v-if="f.appName">
                in
                <RouterLink :to="{ name: 'project', params: { name: f.appName } }">{{
                  f.appName
                }}</RouterLink></template
              ><template v-else> on this computer</template>, first seen
              {{ relativeTime(f.firstSeenAt) }}<template v-if="f.ignoredAt">. Ignored</template>.
            </p>
            <p>
              <template v-for="(p, i) in pieces(f.detail)" :key="i"
                ><code v-if="p.code">{{ p.part }}</code
                ><template v-else>{{ p.part }}</template></template
              >
            </p>
            <component :is="f.fix ? 'details' : 'div'" v-if="f.steps.length" class="hg-radar-diy">
              <summary v-if="f.fix">Do it yourself</summary>
              <ol class="hg-radar-steps">
                <li v-for="step in f.steps" :key="step">
                  <template v-for="(p, i) in pieces(step)" :key="i"
                    ><code v-if="p.code">{{ p.part }}</code
                    ><template v-else>{{ p.part }}</template></template
                  >
                </li>
              </ol>
            </component>
            <p v-if="explanations[f.key]" class="hg-radar-explanation">{{ explanations[f.key] }}</p>
            <div class="hg-radar-actions">
              <BaseButton
                v-if="f.fix"
                icon="wrench"
                size="sm"
                :label="f.fix.label"
                :loading="busy === f.key"
                @click="fix(f)"
              />
              <BaseButton
                v-if="guideFor(f)"
                icon="forward"
                size="sm"
                :label="guideFor(f)!.label"
                @click="router.push(guideFor(f)!.to)"
              />
              <BaseButton
                v-if="data.explainer && !explanations[f.key]"
                size="sm"
                variant="ghost"
                label="Explain"
                :disabled="busy === f.key"
                @click="explain(f)"
              />
              <BaseButton
                size="sm"
                variant="ghost"
                :label="f.ignoredAt ? 'Watch again' : 'Ignore'"
                :disabled="busy === f.key"
                @click="ignore(f, !f.ignoredAt)"
              />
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
            <BaseButton
              type="submit"
              label="Save key"
              :disabled="!apiKey.trim()"
              :loading="busy === 'key'"
            />
            <BaseButton
              v-if="needsKey.keySet"
              variant="ghost"
              label="Remove key"
              :disabled="busy === 'key'"
              @click="saveKey(true)"
            />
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
  gap: var(--hg-space-2);
  padding: var(--hg-space-4);
  border: 1px solid var(--hg-line);
  border-radius: var(--hg-radius-md);
}
.hg-radar-item.is-ignored {
  opacity: 0.65;
}
/* The severity sits on the title's line, so the two read together. */
.hg-radar-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--hg-space-2) var(--hg-space-3);
}
.hg-radar-body code {
  font-size: 0.92em;
  padding: 0.05rem 0.3rem;
  border-radius: var(--hg-radius-sm);
  background: var(--hg-raised);
  overflow-wrap: anywhere;
}
.hg-radar-severity {
  flex: none;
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
.hg-radar-head h3 {
  margin: 0;
  font-size: var(--hg-size-md);
}
.hg-radar-body p {
  margin: var(--hg-space-2) 0 0;
}
.hg-radar-body > .hg-radar-meta {
  margin-top: 0;
}
.hg-radar-meta {
  font-size: var(--hg-size-xs);
}
.hg-radar-diy summary {
  margin-top: var(--hg-space-2);
  cursor: pointer;
  min-height: 44px;
  display: flex;
  align-items: center;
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
