<script setup lang="ts">
import {
  addressCopy,
  emptyCopy,
  type ServiceView,
  type ProjectInsight,
  type ProjectView,
  statusCopy,
  triggerModeCopy,
} from '@hangar/shared'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { api } from '../../api/client.ts'
import { useNow } from '../../composables/useNow.ts'
import {
  formatBytes,
  formatMs,
  formatSeconds,
  formatShare,
  formatUptime,
  relativeTime,
  shortSha,
} from '../../lib/format.ts'
import { useMetricsStore } from '../../stores/metrics.ts'
import { BaseIcon } from '../../ui/index.ts'
import CopyField from '../CopyField.vue'
import RunwayLights from '../RunwayLights.vue'
import TrendLine from '../TrendLine.vue'

// The app's instrument panel, above every tab: one display that says how it is doing in a word,
// where it answers (each address with what Hangar measured), and its live readings. Everything
// here is measured: live CPU and memory from the metrics stream, the rest from the insight
// endpoint and the address checks (D33). A reading Hangar has not taken says so.
const props = defineProps<{ project: ProjectView; insight: ProjectInsight | null }>()
const metrics = useMetricsStore()
const now = useNow(5000)
onMounted(() => metrics.acquire())
onBeforeUnmount(() => metrics.release())

const p = computed(() => props.project)
const container = computed(() => props.insight?.container ?? null)
const running = computed(() => p.value.desiredState === 'running' && p.value.current !== null)
const active = computed(
  () => p.value.latest && ['queued', 'building', 'deploying'].includes(p.value.latest.status),
)

type Tone = 'ok' | 'warn' | 'bad' | 'off' | 'active'
/** The one word the panel leads with, and the line under it. */
const state = computed<{ tone: Tone; word: string; line: string }>(() => {
  const project = p.value
  const latest = project.latest
  if (active.value && latest) {
    return {
      tone: 'active',
      word: statusCopy[latest.status].label,
      line: `Deployment #${latest.number}: ${statusCopy[latest.status].meaning.toLowerCase()}.`,
    }
  }
  if (project.desiredState === 'stopped') {
    return { tone: 'off', word: 'Stopped', line: 'Start it to bring it back.' }
  }
  if (!project.current) {
    return latest?.status === 'failed'
      ? {
          tone: 'bad',
          word: 'Not live',
          line: 'Its first deployment failed, so nothing runs yet. Its log says why.',
        }
      : { tone: 'off', word: 'Not deployed', line: 'Deploy it to bring it up.' }
  }
  const c = container.value
  if (c?.state === 'restarting') {
    return {
      tone: 'bad',
      word: 'Restarting',
      line: 'It keeps stopping on its own. The Radio tab shows what it printed.',
    }
  }
  if (c?.state === 'stopped') {
    return {
      tone: 'bad',
      word: 'Down',
      line: c.oomKilled
        ? 'It stopped after running out of memory. Raise its memory limit in Settings.'
        : 'It stopped on its own. The Radio tab shows its last output.',
    }
  }
  if (c?.health === 'unhealthy') {
    return {
      tone: 'warn',
      word: 'Unhealthy',
      line: `Its own health check failed ${c.failingStreak ?? 0} times in a row.`,
    }
  }
  if (project.addresses.some((a) => a.status === 'app_down')) {
    return {
      tone: 'warn',
      word: 'Not answering',
      line: 'It runs, but did not answer at a public address.',
    }
  }
  const since = project.current.finishedAt
  return {
    tone: 'ok',
    word: 'Live',
    line: since
      ? `Version #${project.current.number} went live ${relativeTime(since, now.value)}.`
      : `Version #${project.current.number} is live.`,
  }
})

// Live readings: the metrics stream while the page is open (every 5 s, 15 minutes back).
const live = computed(() => metrics.seriesFor(p.value.id))
const latestLive = computed(() => live.value.findLast((s) => s.value !== null)?.value ?? null)
const lastStored = computed(() => props.insight?.resources.at(-1) ?? null)
const cpu = computed(() => latestLive.value?.cpuPercent ?? lastStored.value?.cpuPercent ?? null)
const memory = computed(
  () => latestLive.value?.memoryUsedBytes ?? lastStored.value?.memoryUsedBytes ?? null,
)
const memoryShare = computed(() =>
  memory.value === null ? 0 : Math.min(1, memory.value / (p.value.memoryLimitMb * 1024 * 1024)),
)
const cpuSeries = computed(() => live.value.map((s) => s.value?.cpuPercent ?? null))
const memorySeries = computed(() =>
  live.value.map((s) => (s.value ? s.value.memoryUsedBytes / 1024 / 1024 : null)),
)

const uptime = computed(() => {
  const started = container.value?.startedAt
  if (!started || container.value?.state !== 'running') return null
  return formatUptime(Math.max(0, (now.value - Date.parse(started)) / 1000))
})

// Over the last day, all public addresses together.
const reach = computed(() => {
  const list = props.insight?.addresses ?? []
  const checks = list.reduce((sum, a) => sum + a.checks, 0)
  const answered = list.reduce((sum, a) => sum + a.live, 0)
  const times = list.map((a) => a.medianMs).filter((ms): ms is number => ms !== null)
  return {
    checks,
    answered,
    medianMs: times.length ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : null,
  }
})
const addressInsight = (hostname: string) =>
  props.insight?.addresses.find((a) => a.hostname === hostname) ?? null

const deploys = computed(() => props.insight?.deploys ?? null)

// Uptime over 90 days: one bar per day, drawn from the first day there was anything to count.
const uptime90 = computed(() => props.insight?.uptime ?? null)
const uptimeDays = computed(() => {
  const days = uptime90.value?.days ?? []
  const first = days.findIndex((d) => d.percent !== null)
  return first === -1 ? [] : days
})
const uptimeTone = (percent: number | null) =>
  percent === null ? 'none' : percent >= 99.9 ? 'ok' : percent >= 98 ? 'warn' : 'bad'
const formatPercent = (percent: number) =>
  percent === 100
    ? '100%'
    : `${percent >= 99.95 ? '99.9' : percent.toFixed(percent >= 99 ? 2 : 1)}%`
const uptimeSince = computed(() => {
  const days = uptimeDays.value
  const first = days.find((d) => d.percent !== null)
  return first && first !== days[0] ? first.date : null
})
const dayLabel = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

// The parts of an app made of several (D44), with how each is doing; refreshed with the insight.
const parts = ref<ServiceView[]>([])
async function loadParts() {
  if (!p.value.catalogId) return
  parts.value = await api('projectServices', { params: { id: p.value.id } }).catch(
    () => parts.value,
  )
}
watch(() => props.insight, loadParts, { immediate: true })
const partWords = emptyCopy.radio.partStates
const shortImage = (image: string) => image.replace(/@sha256:[a-f0-9]+$/, '')
</script>

<template>
  <section class="hg-cockpit" aria-label="How the app is doing">
    <!-- The primary display: the state in one word, and the facts behind it. -->
    <div class="hg-pfd hg-glass" :class="`is-${state.tone}`">
      <div class="hg-pfd-state" role="status">
        <span class="hg-pfd-lamp" aria-hidden="true" />
        <p class="hg-pfd-word">{{ state.word }}</p>
        <p class="hg-pfd-line">{{ state.line }}</p>
      </div>
      <dl class="hg-readout hg-pfd-facts">
        <dt>Live version</dt>
        <dd>
          <template v-if="project.current">
            <RouterLink :to="{ name: 'deployment', params: { id: project.current.id } }"
              >#{{ project.current.number }}</RouterLink
            >
            <code class="hg-pfd-sha">{{ shortSha(project.current.commitSha) }}</code>
            <span
              v-if="
                project.current.commitMessage && project.current.commitMessage !== project.image
              "
              class="hg-pfd-message"
              >{{ project.current.commitMessage }}</span
            >
          </template>
          <span v-else class="hg-muted">None yet</span>
        </dd>
        <dt>{{ project.kind === 'image' ? 'Image' : 'Source' }}</dt>
        <dd>
          <code v-if="project.kind === 'image'">{{ project.image }}</code>
          <template v-else>
            {{ project.repoUrl.replace(/^https:\/\/(www\.)?(github\.com\/)?/, '') }},
            <span class="hg-nowrap">{{ project.branch }}</span>
            <span class="hg-muted">
              ({{ triggerModeCopy[project.triggerMode].label.toLowerCase() }})</span
            >
          </template>
        </dd>
        <template v-if="container?.health">
          <dt>Health check</dt>
          <dd :class="{ 'hg-warn-text': container.health === 'unhealthy' }">
            {{
              container.health === 'healthy'
                ? 'Passing'
                : container.health === 'starting'
                  ? 'Starting'
                  : `Failing (${container.failingStreak} in a row)`
            }}
          </dd>
        </template>
        <dt>Recent deploys</dt>
        <dd><RunwayLights :recent="project.recent" /></dd>
      </dl>
    </div>

    <!-- Where it answers, straight on the chart: every address with what was measured there. -->
    <div class="hg-routes">
      <h2 class="hg-routes-title">Where it answers</h2>
      <ul class="hg-routes-list">
        <li v-for="address in project.addresses" :key="address.hostname" class="hg-route">
          <span class="hg-route-dot" :class="`is-${address.status}`" aria-hidden="true" />
          <span class="hg-route-main">
            <a :href="address.url" target="_blank" rel="noopener" class="hg-route-link">
              {{ address.hostname }}<BaseIcon name="external" :size="13" />
            </a>
            <span class="hg-route-sub">
              <span v-hint.top="addressCopy[address.status].meaning" tabindex="0">{{
                addressCopy[address.status].label
              }}</span
              >{{ address.checkedAt ? `, checked ${relativeTime(address.checkedAt, now)}` : '' }}
            </span>
          </span>
          <span v-if="addressInsight(address.hostname)?.checks" class="hg-route-figures">
            <span v-if="addressInsight(address.hostname)!.medianMs !== null"
              ><strong>{{ formatMs(addressInsight(address.hostname)!.medianMs!) }}</strong>
              <span class="hg-muted"> typical answer</span></span
            >
            <span
              ><strong>{{
                formatShare(
                  addressInsight(address.hostname)!.live,
                  addressInsight(address.hostname)!.checks,
                )
              }}</strong>
              <span class="hg-muted"> answered, last day</span></span
            >
          </span>
        </li>
        <li v-if="project.url && project.web" class="hg-route">
          <span class="hg-route-dot is-private" aria-hidden="true" />
          <span class="hg-route-main">
            <a :href="project.url" target="_blank" rel="noopener" class="hg-route-link">
              {{ project.url.replace(/^https?:\/\//, '') }}<BaseIcon name="external" :size="13" />
            </a>
            <span class="hg-route-sub">{{
              project.httpsUrl
                ? 'Private https, on your Tailscale devices'
                : 'Private, on your Tailscale devices'
            }}</span>
          </span>
        </li>
        <li v-for="port in project.ports" :key="`${port.port}/${port.protocol}`" class="hg-route">
          <span class="hg-route-dot is-private" aria-hidden="true" />
          <span class="hg-route-main">
            <CopyField
              v-if="port.address"
              :value="port.address"
              :label="`port ${port.hostPort}`"
              class="hg-route-copy"
            />
            <code v-else>{{ port.hostPort }}</code>
            <span class="hg-route-sub"
              >Port {{ port.port }}{{ port.protocol === 'udp' ? ' (UDP)' : '' }}, on your Tailscale
              devices</span
            >
          </span>
        </li>
        <li v-if="!project.web && !project.ports.length" class="hg-route">
          <span class="hg-route-dot is-private" aria-hidden="true" />
          <span class="hg-route-main">
            <code>{{ project.name }}:{{ project.port }}</code>
            <span class="hg-route-sub">Other apps reach it at this name</span>
          </span>
        </li>
        <li v-if="project.hostNetwork" class="hg-route">
          <span class="hg-route-dot is-private" aria-hidden="true" />
          <span class="hg-route-main">
            <span>Your home network, port {{ project.port }}</span>
            <span class="hg-route-sub">It runs on the computer’s own network to find devices</span>
          </span>
        </li>
        <li v-for="d in project.devices" :key="d.path" class="hg-route">
          <span class="hg-route-dot is-private" aria-hidden="true" />
          <span class="hg-route-main">
            <span>{{ d.name }}</span>
            <span class="hg-route-sub">USB device, seen by the app at {{ d.mountPath }}</span>
          </span>
        </li>
      </ul>
      <template v-if="parts.length">
        <h2 class="hg-routes-title">Its parts</h2>
        <ul class="hg-routes-list">
          <li v-for="part in parts" :key="part.name" class="hg-route">
            <span class="hg-route-dot" :class="`is-part-${part.state}`" aria-hidden="true" />
            <span class="hg-route-main">
              <span>{{ part.name }}</span>
              <span class="hg-route-sub"
                ><code>{{ shortImage(part.image) }}</code></span
              >
            </span>
            <span class="hg-route-figures">
              <span>{{ partWords[part.state] }}</span>
              <span class="hg-muted">{{ part.memoryLimitMb }} MB limit</span>
            </span>
          </li>
        </ul>
      </template>
      <p v-if="project.web && !project.addresses.length && running" class="hg-routes-note">
        No public address: only your own devices reach it.
        <RouterLink :to="{ name: 'project', params: { name: project.name, tab: 'settings' } }"
          >Add one in Settings</RouterLink
        >
      </p>
    </div>

    <!-- Readings: big numbers in the display face, each with what it is measured against. -->
    <dl class="hg-gauges">
      <div class="hg-gauge">
        <dt>CPU</dt>
        <dd>
          <span class="hg-gauge-value">{{
            cpu === null ? '–' : `${cpu < 10 ? cpu.toFixed(1) : Math.round(cpu)}%`
          }}</span>
          <span class="hg-gauge-sub">{{
            cpu === null ? (running ? 'Waiting for a reading' : 'Not running') : '100% is one core'
          }}</span>
          <TrendLine
            v-if="running"
            class="hg-gauge-trend"
            :values="cpuSeries"
            label="CPU over the last 15 minutes"
            color="--hg-series-0"
            height="2.25rem"
          />
        </dd>
      </div>
      <div class="hg-gauge">
        <dt>Memory</dt>
        <dd>
          <span class="hg-gauge-value">{{ memory === null ? '–' : formatBytes(memory) }}</span>
          <span class="hg-gauge-sub">of its {{ project.memoryLimitMb }} MB limit</span>
          <span
            class="hg-meter"
            :class="{ 'is-high': memoryShare > 0.85 }"
            role="meter"
            :aria-valuenow="Math.round(memoryShare * 100)"
            aria-valuemin="0"
            aria-valuemax="100"
            :aria-label="`Memory used: ${Math.round(memoryShare * 100)}% of the limit`"
            ><span :style="{ inlineSize: `${memoryShare * 100}%` }"
          /></span>
          <TrendLine
            v-if="running"
            class="hg-gauge-trend"
            :values="memorySeries"
            label="Memory over the last 15 minutes"
            color="--hg-series-1"
            height="2.25rem"
          />
        </dd>
      </div>
      <div class="hg-gauge">
        <dt>Up for</dt>
        <dd>
          <span class="hg-gauge-value">{{ uptime ?? '–' }}</span>
          <span
            v-if="container"
            class="hg-gauge-sub"
            :class="{ 'hg-warn-text': container.restartCount > 0 }"
            >{{
              container.restartCount === 0
                ? 'No crashes since it started'
                : `Crashed and restarted ${container.restartCount} ${container.restartCount === 1 ? 'time' : 'times'}`
            }}</span
          >
          <span v-else class="hg-gauge-sub">{{
            insight ? 'No container running' : 'Reading…'
          }}</span>
        </dd>
      </div>
      <div v-if="project.addresses.length" class="hg-gauge">
        <dt>Answers in</dt>
        <dd>
          <span class="hg-gauge-value">{{
            reach.medianMs === null ? '–' : formatMs(reach.medianMs)
          }}</span>
          <span class="hg-gauge-sub">{{
            reach.checks
              ? `${formatShare(reach.answered, reach.checks)} of ${reach.checks} checks answered, last day`
              : 'Measured once a minute over the internet'
          }}</span>
        </dd>
      </div>
      <div class="hg-gauge">
        <dt>Deploys, 30 days</dt>
        <dd>
          <span class="hg-gauge-value">{{
            deploys && deploys.total ? formatShare(deploys.ready, deploys.total) : '–'
          }}</span>
          <span class="hg-gauge-sub">{{
            !deploys
              ? 'Reading…'
              : deploys.total === 0
                ? 'None in the last 30 days'
                : `${deploys.ready} of ${deploys.total} went live${deploys.medianTotalSeconds !== null ? `, typically in ${formatSeconds(deploys.medianTotalSeconds)}` : ''}`
          }}</span>
        </dd>
      </div>
    </dl>

    <!-- Uptime: 90 days at a glance, a bar per day, the way a status page draws it. -->
    <div v-if="uptimeDays.length" class="hg-uptime">
      <div class="hg-uptime-head">
        <h2 class="hg-routes-title">Uptime, 90 days</h2>
        <span class="hg-uptime-figure">
          <strong>{{
            uptime90?.percent === null ? '–' : formatPercent(uptime90!.percent!)
          }}</strong>
          <span class="hg-muted">{{
            project.addresses.length ? ' of checks answered' : ' of the time it should run'
          }}</span>
        </span>
      </div>
      <ol class="hg-uptime-bars" aria-label="Uptime per day, oldest first">
        <li
          v-for="day in uptimeDays"
          :key="day.date"
          v-hint.top="
            day.percent === null
              ? `${dayLabel(day.date)}: nothing to count`
              : `${dayLabel(day.date)}: ${formatPercent(day.percent)}`
          "
          class="hg-uptime-bar"
          :class="`is-${uptimeTone(day.percent)}`"
          tabindex="0"
          :aria-label="
            day.percent === null
              ? `${dayLabel(day.date)}, nothing to count`
              : `${dayLabel(day.date)}, ${formatPercent(day.percent)}`
          "
        />
      </ol>
      <div class="hg-uptime-scale" aria-hidden="true">
        <span>{{ uptimeSince ? `Counted since ${dayLabel(uptimeSince)}` : '90 days ago' }}</span>
        <span>Today</span>
      </div>
    </div>
  </section>
</template>

<style scoped>
.hg-cockpit {
  display: grid;
  grid-template-columns: minmax(0, 5fr) minmax(0, 7fr);
  gap: var(--hg-space-5) var(--hg-space-6);
  margin-bottom: var(--hg-space-6);
}

/* The primary display. Its left edge carries the state's color, like an annunciator. */
.hg-pfd {
  --tone: var(--hg-status-ready);
  display: grid;
  align-self: start;
  align-content: start;
  gap: var(--hg-space-4);
  padding: var(--hg-space-5);
  border-left: 3px solid var(--tone);
}
.hg-pfd.is-warn {
  --tone: var(--hg-caution);
}
.hg-pfd.is-bad {
  --tone: var(--hg-status-failed);
}
.hg-pfd.is-off {
  --tone: var(--hg-ink-muted);
}
.hg-pfd.is-active {
  --tone: var(--hg-accent);
}
.hg-pfd-state {
  display: grid;
  grid-template-columns: auto 1fr;
  align-items: center;
  column-gap: var(--hg-space-3);
}
.hg-pfd-lamp {
  width: 0.75rem;
  height: 0.75rem;
  border-radius: 50%;
  background: var(--tone);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--tone) 22%, transparent);
}
.is-active .hg-pfd-lamp {
  animation: lamp 1.4s ease-in-out infinite;
}
@keyframes lamp {
  50% {
    box-shadow: 0 0 0 7px color-mix(in srgb, var(--tone) 8%, transparent);
  }
}
.hg-pfd-word {
  font-family: var(--hg-display);
  font-weight: var(--hg-weight-semibold);
  font-size: var(--hg-size-xxl);
  line-height: var(--hg-lh-display);
  letter-spacing: -0.01em;
  color: var(--tone);
}
.is-off .hg-pfd-word {
  color: var(--hg-ink);
}
.hg-pfd-line {
  grid-column: 2;
  margin-top: var(--hg-space-1);
  color: var(--hg-ink-muted);
  font-size: var(--hg-size-sm);
}
.hg-pfd-facts {
  grid-template-columns: minmax(6.5rem, max-content) minmax(0, 1fr);
}
.hg-pfd-sha {
  margin-inline: var(--hg-space-2);
  color: var(--hg-ink-muted);
}
.hg-pfd-message {
  display: block;
  color: var(--hg-ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hg-warn-text {
  color: var(--hg-caution);
}

/* Addresses: on the chart, a list of waypoints. */
.hg-routes {
  display: grid;
  align-content: start;
  gap: var(--hg-space-3);
  min-width: 0;
}
.hg-routes-title {
  font-size: var(--hg-size-sm);
  font-weight: var(--hg-weight-regular);
  color: var(--hg-ink-muted);
  letter-spacing: 0;
  padding-bottom: var(--hg-space-2);
  border-bottom: 1px solid var(--hg-glass-edge);
}
.hg-routes-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
}
.hg-route {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--hg-space-3);
  padding: var(--hg-space-2) 0;
  border-bottom: 1px solid color-mix(in srgb, var(--hg-line) 55%, transparent);
}
.hg-route:last-child {
  border-bottom: 0;
}
.hg-route-dot {
  width: 0.625rem;
  height: 0.625rem;
  border-radius: 50%;
  border: 2px solid var(--hg-caution);
}
.hg-route-dot.is-live {
  border-color: var(--hg-status-ready);
  background: var(--hg-status-ready);
}
.hg-route-dot.is-checking,
.hg-route-dot.is-not_running {
  border-color: var(--hg-ink-muted);
}
.hg-route-dot.is-app_down {
  border-color: var(--hg-status-failed);
  background: var(--hg-status-failed);
}
.hg-route-dot.is-part-running {
  border-color: var(--hg-status-ready);
  background: var(--hg-status-ready);
}
.hg-route-dot.is-part-starting {
  border-color: var(--hg-status-building);
}
.hg-route-dot.is-part-unhealthy {
  border-color: var(--hg-status-failed);
  background: var(--hg-status-failed);
}
.hg-route-dot.is-part-stopped,
.hg-route-dot.is-part-missing {
  border-color: var(--hg-ink-muted);
}
/* A private address: a hollow waypoint in the link color. */
.hg-route-dot.is-private {
  border-color: var(--hg-link);
}
.hg-route-main {
  display: grid;
  gap: 0.1rem;
  min-width: 0;
  font-size: var(--hg-size-base);
}
.hg-route-link {
  display: inline-flex;
  align-items: center;
  gap: var(--hg-space-1);
  overflow-wrap: anywhere;
  justify-self: start;
}
.hg-route-copy {
  max-width: 24rem;
}
.hg-route-sub {
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
}
.hg-route-figures {
  display: grid;
  justify-items: end;
  gap: 0.1rem;
  font-size: var(--hg-size-xs);
  white-space: nowrap;
}
.hg-route-figures strong {
  font-weight: var(--hg-weight-bold);
  font-size: var(--hg-size-sm);
}
.hg-routes-note {
  font-size: var(--hg-size-base);
  color: var(--hg-ink-muted);
}

/* Readings across the full width, each column separated by a hairline like a gauge row. */
.hg-gauges {
  grid-column: 1 / -1;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(10.5rem, 1fr));
  margin: 0;
  border-top: 1px solid var(--hg-glass-edge);
  border-bottom: 1px solid var(--hg-glass-edge);
}
.hg-gauge {
  display: grid;
  align-content: start;
  gap: var(--hg-space-1);
  padding: var(--hg-space-4) var(--hg-space-5) var(--hg-space-3) 0;
  min-width: 0;
  container-type: inline-size;
}
.hg-gauge + .hg-gauge {
  padding-left: var(--hg-space-5);
  border-left: 1px solid color-mix(in srgb, var(--hg-line) 60%, transparent);
}
.hg-gauge dt {
  font-size: var(--hg-size-sm);
  color: var(--hg-ink-muted);
}
.hg-gauge dd {
  margin: 0;
  display: grid;
  gap: var(--hg-space-1);
}
/* One line always: a long reading like "12 h 47 min" shrinks to its column rather than
   wrapping and making its gauge taller than its neighbours. */
.hg-gauge-value {
  font-family: var(--hg-display);
  font-weight: var(--hg-weight-semibold);
  font-size: min(var(--hg-size-xxl), 17cqi);
  white-space: nowrap;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.01em;
}
.hg-uptime {
  grid-column: 1 / -1;
  display: grid;
  gap: var(--hg-space-2);
  margin-top: calc(var(--hg-space-2) * -1);
}
.hg-uptime-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--hg-space-2) var(--hg-space-4);
}
.hg-uptime-head .hg-routes-title {
  margin: 0;
}
.hg-uptime-figure {
  font-size: var(--hg-size-sm);
  font-variant-numeric: tabular-nums;
}
.hg-uptime-bars {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  gap: 2px;
  height: 2rem;
  margin: 0;
  padding: 0;
  list-style: none;
}
.hg-uptime-bar {
  border-radius: 1.5px;
  background: color-mix(in srgb, var(--hg-line) 35%, transparent);
  transition: transform var(--hg-motion-fast) var(--hg-motion-easing);
}
.hg-uptime-bar.is-ok {
  background: var(--hg-status-ready);
}
.hg-uptime-bar.is-warn {
  background: var(--hg-caution);
}
.hg-uptime-bar.is-bad {
  background: var(--hg-status-failed);
}
.hg-uptime-bar:hover,
.hg-uptime-bar:focus-visible {
  transform: scaleY(1.15);
  outline: none;
}
.hg-uptime-scale {
  display: flex;
  justify-content: space-between;
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
}
.hg-gauge-sub {
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
}
.hg-gauge-trend {
  margin-top: var(--hg-space-1);
}
.hg-meter {
  display: block;
  height: 4px;
  margin-top: var(--hg-space-1);
  border-radius: 2px;
  background: color-mix(in srgb, var(--hg-ink-muted) 22%, transparent);
  overflow: hidden;
}
.hg-meter > span {
  display: block;
  height: 100%;
  background: var(--hg-series-1);
  transition: inline-size var(--hg-motion-base) var(--hg-motion-easing);
}
.hg-meter.is-high > span {
  background: var(--hg-caution);
}

@media (max-width: 64rem) {
  .hg-cockpit {
    grid-template-columns: 1fr;
  }
}
@media (max-width: 40rem) {
  .hg-pfd {
    padding: var(--hg-space-4);
  }
  .hg-gauges {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .hg-gauge,
  .hg-gauge + .hg-gauge {
    padding: var(--hg-space-3) var(--hg-space-3) var(--hg-space-3) 0;
    border-left: 0;
  }
  .hg-gauge:nth-child(even) {
    padding-left: var(--hg-space-3);
    border-left: 1px solid color-mix(in srgb, var(--hg-line) 60%, transparent);
  }
  .hg-gauge:nth-child(n + 3) {
    border-top: 1px solid color-mix(in srgb, var(--hg-line) 60%, transparent);
  }
  .hg-route {
    grid-template-columns: auto minmax(0, 1fr);
  }
  .hg-gauge-value {
    font-size: var(--hg-size-xl);
  }
  .hg-route-figures {
    grid-column: 2;
    justify-items: start;
    grid-auto-flow: column;
    gap: var(--hg-space-3);
  }
}
</style>
