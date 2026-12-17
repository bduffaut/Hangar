<script setup lang="ts">
import {
  type ProjectInsight,
  type ProjectView,
  type ProjectVisitorsView,
  type StorageView,
} from '@hangar/shared'
import type { ChartData, ChartOptions } from '../../charts/index.ts'
import { computed, onMounted, ref, watch } from 'vue'
import { api } from '../../api/client.ts'
import { BaseChart, baseOptions, chartColors } from '../../charts/index.ts'
import { useNow } from '../../composables/useNow.ts'
import {
  formatBytes,
  formatMs,
  formatSeconds,
  formatShare,
  relativeTime,
} from '../../lib/format.ts'
import { fillBuckets } from '../../lib/series.ts'
import { BaseSkeleton } from '../../ui/index.ts'
import HgPanel from '../HgPanel.vue'
import TrendLine from '../TrendLine.vue'
import SeriesChart from './SeriesChart.vue'

// Overview: how the app has been doing, over a day and a month, from what Hangar measured. Each
// instrument says what it measures and how often; an empty one says when readings will appear.
const props = defineProps<{ project: ProjectView; insight: ProjectInsight | null }>()
const now = useNow(60_000)

const BUCKET_MS = 5 * 60_000
const BUCKETS = 288

const resources = computed(() => props.insight?.resources ?? [])
const window24h = computed(() => ({ to: now.value, count: BUCKETS, stepMs: BUCKET_MS }))
const cpuPoints = computed(() =>
  fillBuckets(
    resources.value.map((r) => ({ at: r.at, value: r.cpuPercent })),
    window24h.value,
  ),
)
const memoryPoints = computed(() =>
  fillBuckets(
    resources.value.map((r) => ({ at: r.at, value: r.memoryUsedBytes / 1024 / 1024 })),
    window24h.value,
  ),
)
const peak = (values: (number | null)[]) =>
  Math.max(0, ...values.filter((v): v is number => v !== null))
const cpuPeak = computed(() => peak(cpuPoints.value.map((p) => p.value)))
const memoryPeak = computed(() => peak(memoryPoints.value.map((p) => p.value)))
const memoryAverage = computed(() => {
  const values = resources.value.map((r) => r.memoryUsedBytes)
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null
})
const cpuAverage = computed(() => {
  const values = resources.value.map((r) => r.cpuPercent)
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null
})
const pct = (v: number) => `${v < 10 ? v.toFixed(1) : Math.round(v)}%`
const mb = (v: number) => `${Math.round(v)} MB`
// Show the limit line only when the app comes near it, so a small app is not a flat line.
const memoryLimit = computed(() =>
  memoryPeak.value > props.project.memoryLimitMb * 0.5
    ? { value: props.project.memoryLimitMb, label: 'Memory limit' }
    : null,
)

const addresses = computed(() => props.insight?.addresses ?? [])
const addressCharts = computed(() =>
  addresses.value.map((a) => {
    const filled = fillBuckets(
      a.series.map((s) => ({ at: s.at, value: s })),
      window24h.value,
    )
    return {
      ...a,
      strip: filled.map((b) => (b.value === null ? 'none' : b.value.live ? 'live' : 'down')),
      points: filled.map((b) => ({ at: b.at, value: b.value?.ms ?? null })),
      down: a.series.filter((s) => !s.live).length,
    }
  }),
)

const deploys = computed(() => props.insight?.deploys ?? null)
const deployChart = computed(() => () => {
  const c = chartColors()
  const base = baseOptions<'bar'>()
  const days = deploys.value?.days ?? []
  const label = (date: string) =>
    new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  const data: ChartData<'bar'> = {
    labels: days.map((d) => label(d.date)),
    datasets: [
      {
        label: 'Went live',
        data: days.map((d) => d.ready),
        backgroundColor: c.status('ready'),
        borderRadius: 2,
        maxBarThickness: 10,
      },
      {
        label: 'Failed',
        data: days.map((d) => d.failed),
        backgroundColor: c.status('failed'),
        borderRadius: 2,
        maxBarThickness: 10,
      },
    ],
  }
  const options: ChartOptions<'bar'> = {
    ...base,
    plugins: {
      ...base.plugins,
      legend: {
        display: true,
        position: 'bottom',
        align: 'start',
        labels: { color: c.muted, boxWidth: 10, boxHeight: 10 },
      },
      tooltip: { ...base.plugins?.tooltip, displayColors: true },
    },
    scales: {
      x: {
        stacked: true,
        grid: { display: false },
        border: { color: c.line },
        ticks: { color: c.muted, maxTicksLimit: 6, maxRotation: 0 },
      },
      y: {
        stacked: true,
        grid: { color: c.line },
        border: { display: false },
        ticks: { color: c.muted, precision: 0, maxTicksLimit: 4 },
      },
    },
  }
  return { data, options }
})

// Kept folders: their size, read from Docker when the page opens.
const storage = ref<StorageView | null>(null)
const largestVolume = computed(() =>
  Math.max(1, ...(storage.value?.volumes.map((v) => v.sizeBytes ?? 0) ?? [])),
)
const totalStorage = computed(() =>
  (storage.value?.volumes ?? []).reduce((sum, v) => sum + (v.sizeBytes ?? 0), 0),
)
// Visitors, when Umami counts this app (D59).
const visitors = ref<ProjectVisitorsView | null>(null)
async function loadExtras() {
  const id = props.project.id
  const [kept, seen] = await Promise.all([
    props.project.volumes.length
      ? api('projectStorage', { params: { id } }).catch(() => null)
      : Promise.resolve(null),
    props.project.visitorsTracked
      ? api('projectVisitors', { params: { id }, query: { range: '24h' } }).catch(() => null)
      : Promise.resolve(null),
  ])
  storage.value = kept
  visitors.value = seen?.tracked ? seen : null
}
onMounted(loadExtras)
watch(() => props.project.id, loadExtras)

// The lower instruments in two columns, so neither runs much longer than the other: public
// addresses (the tallest) on the left with the kept folders, deploys and visitors on the right.
type Panel = 'addresses' | 'deploys' | 'storage' | 'visitors'
const columns = computed<Panel[][]>(() => {
  const addresses = props.project.web && props.project.hostnames.length > 0
  const storageOn = props.project.volumes.length > 0
  const left: Panel[] = addresses ? ['addresses'] : ['deploys']
  const right: Panel[] = addresses ? ['deploys'] : []
  if (storageOn) (addresses ? left : right).push('storage')
  if (visitors.value) right.push('visitors')
  return right.length ? [left, right] : [left]
})

const number = new Intl.NumberFormat()
const visitorChange = computed(() => {
  const v = visitors.value
  if (!v || v.previous.visitors === 0) return null
  return Math.round(((v.totals.visitors - v.previous.visitors) / v.previous.visitors) * 100)
})
</script>

<template>
  <div v-if="!insight" class="hg-overview">
    <BaseSkeleton class="hg-span-all" height="16rem" />
    <BaseSkeleton height="14rem" />
    <BaseSkeleton height="14rem" />
  </div>
  <div v-else class="hg-overview">
    <HgPanel
      class="hg-span-all"
      title="CPU and memory"
      description="The last 24 hours, averaged per 5 minutes. Hangar reads the running app once a minute."
    >
      <div v-if="resources.length" class="hg-pair">
        <figure class="hg-figure">
          <figcaption>
            <span class="hg-figure-title">CPU</span>
            <span class="hg-figure-stats"
              >Average <strong>{{ pct(cpuAverage ?? 0) }}</strong
              >, peak <strong>{{ pct(cpuPeak) }}</strong
              >{{ ' ' }} <span class="hg-muted">(100% is one core)</span></span
            >
          </figcaption>
          <SeriesChart
            :points="cpuPoints"
            label="CPU use over the last 24 hours, per 5 minutes"
            :format="pct"
            color="--hg-series-0"
            :suggested-max="5"
            height="10rem"
          />
        </figure>
        <figure class="hg-figure">
          <figcaption>
            <span class="hg-figure-title">Memory</span>
            <span class="hg-figure-stats"
              >Average <strong>{{ formatBytes(memoryAverage ?? 0) }}</strong
              >, peak <strong>{{ mb(memoryPeak) }}</strong
              >{{ ' ' }} <span class="hg-muted">of {{ project.memoryLimitMb }} MB</span></span
            >
          </figcaption>
          <SeriesChart
            :points="memoryPoints"
            label="Memory use over the last 24 hours, per 5 minutes"
            :format="mb"
            color="--hg-series-1"
            :limit="memoryLimit"
            :suggested-max="32"
            height="10rem"
          />
        </figure>
      </div>
      <p v-else class="hg-empty-note">
        {{
          project.desiredState === 'running' && project.current
            ? 'The first readings arrive within a minute or two. Hangar keeps a day of them.'
            : 'Readings appear while the app runs. Hangar keeps a day of them.'
        }}
      </p>
    </HgPanel>

    <div v-for="(column, c) in columns" :key="c" class="hg-column">
      <template v-for="key in column" :key="key">
        <HgPanel
          v-if="key === 'addresses'"
          title="Public addresses"
          description="Requested over the internet once a minute, the way a visitor would."
        >
          <p v-if="!addressCharts.some((a) => a.checks)" class="hg-empty-note">
            No checks recorded in the last day yet. They start within a minute while the app runs.
          </p>
          <div v-else class="hg-address-list">
            <section v-for="a in addressCharts" :key="a.hostname" class="hg-address">
              <header class="hg-address-head">
                <h3>{{ a.hostname }}</h3>
                <span class="hg-address-stats">
                  <span
                    ><strong>{{ formatShare(a.live, a.checks) }}</strong> answered</span
                  >
                  <span v-if="a.medianMs !== null"
                    ><strong>{{ formatMs(a.medianMs) }}</strong> typical</span
                  >
                </span>
              </header>
              <!-- Availability: one cell per 5 minutes; a hollow cell is a gap without checks. -->
              <div
                class="hg-strip"
                role="img"
                :aria-label="
                  a.down
                    ? `${a.hostname}: did not answer in ${a.down} of the last day's 5-minute periods`
                    : `${a.hostname}: answered in every checked 5-minute period of the last day`
                "
              >
                <span v-for="(cell, i) in a.strip" :key="i" :class="`is-${cell}`" />
              </div>
              <div class="hg-strip-scale" aria-hidden="true">
                <span>24 h ago</span><span>Now</span>
              </div>
              <SeriesChart
                :points="a.points"
                :label="`Time for ${a.hostname} to answer over the last 24 hours`"
                :format="formatMs"
                color="--hg-series-2"
                :suggested-max="300"
                height="7rem"
              />
            </section>
          </div>
        </HgPanel>
        <HgPanel v-if="key === 'deploys'" title="Deploys" description="The last 30 days.">
          <dl class="hg-readout hg-deploy-figures">
            <dt>Went live</dt>
            <dd>
              <template v-if="deploys && deploys.total"
                >{{ deploys.ready }} of {{ deploys.total }}
                <span class="hg-muted"
                  >({{ formatShare(deploys.ready, deploys.total) }})</span
                ></template
              >
              <span v-else class="hg-muted">No deploys in the last 30 days</span>
            </dd>
            <template v-if="project.kind === 'source'">
              <dt>Typical build</dt>
              <dd>
                {{
                  deploys?.medianBuildSeconds != null
                    ? formatSeconds(deploys.medianBuildSeconds)
                    : 'Not measured yet'
                }}
              </dd>
            </template>
            <dt>Typical start</dt>
            <dd>
              {{
                deploys?.medianStartSeconds != null
                  ? formatSeconds(deploys.medianStartSeconds)
                  : 'Not measured yet'
              }}
              <span class="hg-muted">until it answers</span>
            </dd>
            <dt>Last failure</dt>
            <dd>
              {{
                deploys?.lastFailureAt ? relativeTime(deploys.lastFailureAt, now) : 'None recorded'
              }}
            </dd>
          </dl>
          <BaseChart
            v-if="deploys && deploys.total"
            class="hg-deploy-chart"
            type="bar"
            :build="deployChart"
            label="Deployments per day over the last 30 days, by outcome"
            height="9rem"
          />
        </HgPanel>
        <HgPanel
          v-if="key === 'storage'"
          title="Kept folders"
          :description="
            storage ? `${formatBytes(totalStorage)} in all, measured just now.` : 'Measuring…'
          "
        >
          <ul v-if="storage" class="hg-bars">
            <li v-for="v in storage.volumes" :key="v.dockerName">
              <span class="hg-bar-label">
                <code>{{ v.mountPath }}</code>
                <span v-if="v.service" class="hg-muted"> ({{ v.service }})</span>
              </span>
              <span class="hg-bar-value">{{
                v.sizeBytes === null ? 'Unknown' : formatBytes(v.sizeBytes)
              }}</span>
              <span class="hg-bar" aria-hidden="true"
                ><span :style="{ inlineSize: `${((v.sizeBytes ?? 0) / largestVolume) * 100}%` }"
              /></span>
            </li>
          </ul>
          <BaseSkeleton v-else height="5rem" />
        </HgPanel>
        <HgPanel
          v-if="key === 'visitors' && visitors"
          title="Visitors"
          description="The last 24 hours, counted by Umami."
        >
          <div class="hg-visitors">
            <p class="hg-visitors-figure">
              <span class="hg-reading">{{ number.format(visitors.totals.visitors) }}</span>
              <span class="hg-muted"
                >people, {{ number.format(visitors.totals.views) }} page views<template
                  v-if="visitorChange !== null"
                  >, {{ visitorChange >= 0 ? 'up' : 'down' }} {{ Math.abs(visitorChange) }}% on the
                  day before</template
                ></span
              >
            </p>
            <TrendLine
              :values="visitors.series.map((s) => s.visitors)"
              label="Visitors per hour over the last 24 hours"
              color="--hg-series-3"
              height="3.5rem"
            />
            <RouterLink :to="{ name: 'project', params: { name: project.name, tab: 'visitors' } }"
              >See pages and where visitors came from</RouterLink
            >
          </div>
        </HgPanel>
      </template>
    </div>
  </div>
</template>

<style scoped>
.hg-overview {
  display: grid;
  grid-template-columns: minmax(0, 7fr) minmax(0, 5fr);
  gap: var(--hg-space-5);
  align-items: start;
}
.hg-span-all {
  grid-column: 1 / -1;
}
.hg-column {
  display: grid;
  gap: var(--hg-space-5);
  align-content: start;
  min-width: 0;
}
.hg-pair {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--hg-space-6);
}
.hg-figure {
  margin: 0;
  display: grid;
  gap: var(--hg-space-3);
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
.hg-figure-stats strong,
.hg-address-stats strong {
  color: var(--hg-ink);
  font-weight: var(--hg-weight-bold);
}
.hg-empty-note {
  color: var(--hg-ink-muted);
  font-size: var(--hg-size-base);
}
.hg-address-list {
  display: grid;
  gap: var(--hg-space-6);
}
.hg-address {
  display: grid;
  gap: var(--hg-space-2);
}
.hg-address-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--hg-space-1) var(--hg-space-4);
}
.hg-address-head h3 {
  font-size: var(--hg-size-base);
  overflow-wrap: anywhere;
}
.hg-address-stats {
  display: flex;
  gap: var(--hg-space-4);
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
}
.hg-strip {
  display: grid;
  grid-template-columns: repeat(288, minmax(0, 1fr));
  gap: 1px;
  height: 1.25rem;
}
.hg-strip > span {
  border-radius: 1px;
  background: color-mix(in srgb, var(--hg-ink-muted) 14%, transparent);
}
.hg-strip > .is-live {
  background: color-mix(in srgb, var(--hg-status-ready) 75%, transparent);
}
.hg-strip > .is-down {
  background: var(--hg-status-failed);
}
.hg-strip-scale {
  display: flex;
  justify-content: space-between;
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
}
.hg-deploy-figures {
  margin-bottom: var(--hg-space-4);
}
.hg-bars {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: var(--hg-space-3);
}
.hg-bars li {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: var(--hg-space-1) var(--hg-space-3);
  font-size: var(--hg-size-base);
}
.hg-bar-label {
  overflow-wrap: anywhere;
}
.hg-bar-value {
  font-variant-numeric: tabular-nums;
}
.hg-bar {
  grid-column: 1 / -1;
  height: 6px;
  border-radius: 2px;
  background: color-mix(in srgb, var(--hg-ink-muted) 14%, transparent);
  overflow: hidden;
}
.hg-bar > span {
  display: block;
  height: 100%;
  min-inline-size: 2px;
  background: var(--hg-series-2);
  border-radius: 2px;
}
.hg-visitors {
  display: grid;
  gap: var(--hg-space-3);
  font-size: var(--hg-size-sm);
}
.hg-visitors-figure {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--hg-space-2);
}
.hg-visitors-figure .hg-reading {
  font-size: var(--hg-size-xxl);
}
@media (max-width: 64rem) {
  .hg-overview,
  .hg-pair {
    grid-template-columns: 1fr;
  }
}
@media (max-width: 40rem) {
  /* 288 cells do not fit a phone: every cell still counts, they just get thinner. */
  .hg-strip {
    gap: 0;
  }
}
</style>
