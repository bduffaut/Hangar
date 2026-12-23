<script setup lang="ts">
import {
  type InstrumentPoint,
  type InstrumentRange,
  type InstrumentsOverview,
  INSTRUMENT_RANGE_IDS,
} from '@hangar/shared'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { api, messageOf } from '../api/client.ts'
import HgPanel from '../components/HgPanel.vue'
import PageHeader from '../components/PageHeader.vue'
import SeriesChart from '../components/project/SeriesChart.vue'
import { useDocumentTitle } from '../composables/useDocumentTitle.ts'
import { formatBytes } from '../lib/format.ts'
import { useModulesStore } from '../stores/modules.ts'
import { useSessionStore } from '../stores/session.ts'
import { BaseMessage, BaseSegmented, BaseSkeleton } from '../ui/index.ts'

// Instruments (D81): the computer's readings and each app's over an hour, a day or a week, from
// the module's Prometheus. The live 5-second readings on the home page stay as they are.
useDocumentTitle('Metrics')
const session = useSessionStore()
const modules = useModulesStore()

const rangeLabels: Record<InstrumentRange, string> = { '1h': 'Hour', '24h': 'Day', '7d': 'Week' }
const rangeOptions = INSTRUMENT_RANGE_IDS.map((value) => ({ value, label: rangeLabels[value] }))
const range = ref<InstrumentRange>('1h')
const data = ref<InstrumentsOverview | null>(null)
const error = ref<string | null>(null)
let timer: ReturnType<typeof setInterval> | null = null

async function load() {
  try {
    const asked = range.value
    const answer = await api('instrumentsOverview', { query: { range: asked } })
    // A slow answer for another range must not replace the one chosen since.
    if (asked !== range.value) return
    data.value = answer
    error.value = null
  } catch (e) {
    error.value = messageOf(e)
  }
}

onMounted(() => {
  void modules.load()
  void load()
  // The newest point moves on every 30 seconds in the hour view; the others change slowly.
  timer = setInterval(() => void load(), 30_000)
})
onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
})
watch(range, () => {
  data.value = null
  void load()
})

const toPoints = (series: InstrumentPoint[]) =>
  series.map(([at, value]) => ({ at: at * 1000, value }))

const pct = (v: number) => `${v.toFixed(v < 10 ? 1 : 0)}%`
const celsius = (v: number) => `${v.toFixed(0)} °C`
const bytes = (v: number) => formatBytes(v)

function summary(series: InstrumentPoint[]) {
  const values = series.map(([, v]) => v).filter((v): v is number => v !== null)
  if (!values.length) return null
  return {
    now: values[values.length - 1]!,
    peak: Math.max(...values),
    average: values.reduce((a, b) => a + b, 0) / values.length,
  }
}

const windowWords: Record<InstrumentRange, string> = {
  '1h': 'the last hour',
  '24h': 'the last day',
  '7d': 'the last week',
}

const hostCharts = computed(() => {
  const host = data.value?.host
  if (!host) return []
  return [
    {
      key: 'cpu',
      title: 'CPU',
      series: host.cpu,
      format: pct,
      color: '--hg-series-0',
      max: 100,
      note: 'of all cores',
    },
    {
      key: 'memory',
      title: 'Memory',
      series: host.memory,
      format: pct,
      color: '--hg-series-1',
      max: 100,
      note: 'in use',
    },
    {
      key: 'disk',
      title: 'Disk',
      series: host.disk,
      format: pct,
      color: '--hg-series-2',
      max: 100,
      note: 'of the system disk',
    },
    {
      key: 'temperature',
      title: 'Temperature',
      series: host.temperature,
      format: celsius,
      color: '--hg-series-3',
      max: undefined,
      note: 'hottest sensor',
    },
  ]
    .filter((c) => c.key !== 'temperature' || c.series.length)
    .map((c) => ({ ...c, points: toPoints(c.series), stats: summary(c.series) }))
})

const apps = computed(() =>
  (data.value?.apps ?? []).map((a) => ({
    ...a,
    cpuPoints: toPoints(a.cpu),
    memoryPoints: toPoints(a.memory),
    cpuStats: summary(a.cpu),
    memoryStats: summary(a.memory),
  })),
)

const off = computed(() => modules.loaded && !modules.isOn('instruments'))
</script>

<template>
  <PageHeader
    help="metrics"
    title="Metrics"
    :subtitle="
      session.isAdmin
        ? 'The computer and every app, over time. Kept for as long as hangar.yml says (15 days unless you change it).'
        : 'Your apps over time.'
    "
  >
    <template #actions>
      <BaseSegmented v-model="range" :options="rangeOptions" label="Time window" />
    </template>
  </PageHeader>

  <BaseMessage v-if="off" tone="info">
    Metrics is turned off.
    {{
      session.isAdmin ? 'Turn it on under Settings, System, Modules.' : 'An admin can turn it on.'
    }}
  </BaseMessage>
  <BaseMessage v-else-if="error" tone="error">{{ error }}</BaseMessage>
  <BaseMessage v-else-if="data && !data.ready" tone="info">{{ data.problem }}</BaseMessage>
  <p v-if="!off && session.isAdmin" class="hg-instruments-grafana hg-muted">
    Want dashboards of your own?
    <RouterLink :to="{ name: 'app-install', params: { id: 'grafana' } }"
      >Install Grafana</RouterLink
    >
    and it comes connected to these readings, with a dashboard of this computer.
  </p>

  <div v-if="!off" class="hg-instruments">
    <HgPanel v-if="session.isAdmin" title="This computer">
      <div
        v-if="data?.ready"
        class="hg-instruments-grid"
        :class="{ 'is-pairs': hostCharts.length % 2 === 0 }"
      >
        <figure v-for="c in hostCharts" :key="c.key" class="hg-figure">
          <figcaption>
            <span class="hg-figure-title">{{ c.title }}</span>
            <span v-if="c.stats" class="hg-figure-stats"
              >Now <strong>{{ c.format(c.stats.now) }}</strong
              >, peak <strong>{{ c.format(c.stats.peak) }}</strong
              >{{ ' ' }}<span class="hg-muted">{{ c.note }}</span></span
            >
          </figcaption>
          <SeriesChart
            :points="c.points"
            :label="`${c.title} over ${windowWords[range]}`"
            :format="c.format"
            :color="c.color"
            :suggested-max="c.max"
            height="10rem"
          />
        </figure>
      </div>
      <BaseSkeleton v-else-if="!data && !error" height="12rem" />
    </HgPanel>

    <HgPanel
      title="Apps"
      :description="`Each app's own use over ${windowWords[range]}. 100% CPU is one core.`"
    >
      <p v-if="data?.ready && !apps.length" class="hg-muted">No app ran in this window yet.</p>
      <ul v-else-if="data?.ready" class="hg-instruments-apps">
        <li v-for="a in apps" :key="a.projectId" class="hg-instruments-app">
          <RouterLink :to="{ name: 'project', params: { name: a.name } }" class="hg-app-name">
            {{ a.name }}
          </RouterLink>
          <figure class="hg-figure">
            <figcaption>
              <span class="hg-figure-title">CPU</span>
              <span v-if="a.cpuStats" class="hg-figure-stats"
                >Average <strong>{{ pct(a.cpuStats.average) }}</strong
                >, peak <strong>{{ pct(a.cpuStats.peak) }}</strong></span
              >
            </figcaption>
            <SeriesChart
              :points="a.cpuPoints"
              :label="`${a.name} CPU over ${windowWords[range]}`"
              :format="pct"
              color="--hg-series-0"
              :suggested-max="5"
              height="6rem"
            />
          </figure>
          <figure class="hg-figure">
            <figcaption>
              <span class="hg-figure-title">Memory</span>
              <span v-if="a.memoryStats" class="hg-figure-stats"
                >Average <strong>{{ bytes(a.memoryStats.average) }}</strong
                >, peak <strong>{{ bytes(a.memoryStats.peak) }}</strong></span
              >
            </figcaption>
            <SeriesChart
              :points="a.memoryPoints"
              :label="`${a.name} memory over ${windowWords[range]}`"
              :format="bytes"
              binary
              color="--hg-series-1"
              height="6rem"
            />
          </figure>
        </li>
      </ul>
      <BaseSkeleton v-else-if="!data && !error" height="12rem" />
    </HgPanel>
  </div>
</template>

<style scoped>
.hg-instruments {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--hg-space-5);
}
.hg-instruments-grafana {
  margin: 0 0 var(--hg-space-4);
  font-size: var(--hg-size-sm);
}
.hg-instruments-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(18rem, 1fr));
  gap: var(--hg-space-6);
}
/* Four charts sit two by two, so none is left alone on a row. */
.hg-instruments-grid.is-pairs {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
@media (max-width: 44rem) {
  .hg-instruments-grid.is-pairs {
    grid-template-columns: minmax(0, 1fr);
  }
}
.hg-instruments-apps {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: var(--hg-space-5);
}
.hg-instruments-app {
  display: grid;
  grid-template-columns: 10rem repeat(2, minmax(0, 1fr));
  gap: var(--hg-space-4);
  align-items: start;
  padding-top: var(--hg-space-4);
  border-top: 1px solid var(--hg-line);
}
.hg-instruments-app:first-child {
  border-top: 0;
  padding-top: 0;
}
.hg-app-name {
  font-weight: var(--hg-weight-semibold);
  overflow-wrap: anywhere;
}
.hg-figure {
  margin: 0;
  display: grid;
  gap: var(--hg-space-2);
  min-width: 0;
}
.hg-figure figcaption {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--hg-space-1) var(--hg-space-3);
}
.hg-figure-title {
  font-weight: var(--hg-weight-bold);
}
.hg-figure-stats {
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
}
.hg-figure-stats strong {
  color: var(--hg-ink);
}
@media (max-width: 52rem) {
  .hg-instruments-app {
    grid-template-columns: 1fr;
  }
}
</style>
