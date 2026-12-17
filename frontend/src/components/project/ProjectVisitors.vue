<script setup lang="ts">
import {
  type ProjectView,
  type ProjectVisitorsView,
  VISITOR_RANGES,
  type VisitorRange,
  type VisitorTotals,
} from '@hangar/shared'
import type { ChartData, ChartOptions } from '../../charts/index.ts'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { api, messageOf } from '../../api/client.ts'
import { BaseChart, baseOptions, chartColors } from '../../charts/index.ts'
import HgPanel from '../HgPanel.vue'
import { BaseIcon, BaseMessage, BaseSegmented, BaseSkeleton } from '../../ui/index.ts'

// Visitors (D59): what the computer's Umami counted on this app's public addresses, read through
// Hangar. Refreshes on its own while the tab is open and the page is visible.
const props = defineProps<{ project: ProjectView }>()

const RANGE_LABELS: Record<VisitorRange, string> = {
  '24h': 'Last 24 hours',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
}
const ranges = VISITOR_RANGES.map((value) => ({ value, label: RANGE_LABELS[value] }))
const range = ref<VisitorRange>('24h')
const view = ref<ProjectVisitorsView | null>(null)
const error = ref<string | null>(null)
const loading = ref(false)

async function load() {
  loading.value = true
  const asked = range.value
  try {
    const answer = await api('projectVisitors', {
      params: { id: props.project.id },
      query: { range: asked },
    })
    // A slow answer for another period must not replace the one chosen since.
    if (asked !== range.value) return
    view.value = answer
    error.value = null
  } catch (e) {
    error.value = messageOf(e)
  } finally {
    loading.value = false
  }
}
watch(range, load)

const REFRESH_MS = 30_000
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  void load()
  timer = setInterval(() => {
    if (document.visibilityState === 'visible') void load()
  }, REFRESH_MS)
})
onBeforeUnmount(() => clearInterval(timer))

const number = new Intl.NumberFormat()
const fmt = (n: number) => number.format(n)
function duration(seconds: number): string {
  const s = Math.round(seconds)
  if (s < 60) return `${s} s`
  const m = Math.floor(s / 60)
  return m < 60 ? `${m} min ${s % 60} s` : `${Math.floor(m / 60)} h ${m % 60} min`
}

interface Tile {
  label: string
  value: string
  /** How it moved from the period before, as words; null when there is nothing to compare. */
  change: string | null
  /** Whether the move is good news (more visitors, fewer bounces). */
  good: boolean | null
}
function changeOf(
  now: number,
  before: number,
  higherIsBetter = true,
): Pick<Tile, 'change' | 'good'> {
  if (!before) return { change: null, good: null }
  const ratio = (now - before) / before
  if (Math.abs(ratio) < 0.005) return { change: 'same as before', good: null }
  const pct = `${ratio > 0 ? '+' : '−'}${Math.round(Math.abs(ratio) * 100)}%`
  return { change: pct, good: ratio > 0 === higherIsBetter }
}
const tiles = computed<Tile[]>(() => {
  const v = view.value
  if (!v) return []
  const t: VisitorTotals = v.totals
  const p: VisitorTotals = v.previous
  return [
    { label: 'Visitors', value: fmt(t.visitors), ...changeOf(t.visitors, p.visitors) },
    { label: 'Page views', value: fmt(t.views), ...changeOf(t.views, p.views) },
    { label: 'Visits', value: fmt(t.visits), ...changeOf(t.visits, p.visits) },
    {
      label: 'Left after one page',
      value: `${Math.round(t.bounceRate * 100)}%`,
      ...changeOf(t.bounceRate, p.bounceRate, false),
    },
    {
      label: 'Typical visit',
      value: duration(t.averageSeconds),
      ...changeOf(t.averageSeconds, p.averageSeconds),
    },
  ]
})

const hasVisits = computed(() => (view.value?.totals.views ?? 0) > 0)

function bucketLabel(at: string): string {
  const date = new Date(at)
  return range.value === '24h'
    ? date.toLocaleTimeString(undefined, { hour: 'numeric' })
    : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

const build = computed(() => () => {
  const c = chartColors()
  const base = baseOptions<'bar'>()
  const series = view.value?.series ?? []
  const data: ChartData<'bar'> = {
    labels: series.map((s) => bucketLabel(s.at)),
    datasets: [
      {
        label: 'Page views',
        data: series.map((s) => s.views),
        backgroundColor: c.series[1],
        borderRadius: 1,
        maxBarThickness: 14,
      },
      {
        label: 'Visitors',
        data: series.map((s) => s.visitors),
        backgroundColor: c.series[0],
        borderRadius: 1,
        maxBarThickness: 14,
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
        labels: { color: c.muted, boxWidth: 10, boxHeight: 10 },
      },
      tooltip: { ...base.plugins?.tooltip, displayColors: true },
    },
    scales: {
      x: {
        grid: { display: false },
        ticks: { color: c.muted, maxRotation: 0, autoSkipPadding: 12 },
        border: { display: false },
      },
      y: {
        beginAtZero: true,
        grid: { color: c.line },
        ticks: { color: c.muted, precision: 0 },
        border: { display: false },
      },
    },
  }
  return { data, options }
})

const share = (value: number, rows: { visitors: number }[]) => {
  const top = Math.max(1, ...rows.map((r) => r.visitors))
  return `${Math.max(2, (value / top) * 100)}%`
}
</script>

<template>
  <div class="hg-visitors">
    <BaseMessage v-if="error" tone="error">
      {{ error }}
      <template v-if="view">The numbers below are from the last time Umami answered.</template>
    </BaseMessage>

    <BaseSkeleton v-if="!view && !error" height="16rem" />

    <template v-if="view">
      <BaseMessage v-if="view.reason" :tone="view.tracked ? 'info' : 'warn'">
        {{ view.reason }}
      </BaseMessage>

      <div class="hg-visitors-bar">
        <p class="hg-visitors-now" role="status">
          <span
            class="hg-live-dot"
            :class="{ 'is-off': !view.tracked || view.now === 0 }"
            aria-hidden="true"
          />
          <strong>{{ fmt(view.now) }}</strong>
          {{ view.now === 1 ? 'person' : 'people' }} on it now
        </p>
        <div class="hg-visitors-actions">
          <BaseSegmented v-model="range" :options="ranges" label="Period" />
          <a v-if="view.consoleUrl" :href="view.consoleUrl" target="_blank" rel="noopener">
            Open in Umami <BaseIcon name="external" :size="14" />
          </a>
        </div>
      </div>

      <dl class="hg-visitors-tiles" :aria-busy="loading">
        <div v-for="tile in tiles" :key="tile.label" class="hg-visitors-tile">
          <dt>{{ tile.label }}</dt>
          <dd>
            <span class="hg-visitors-value">{{ tile.value }}</span>
            <span
              v-if="tile.change"
              class="hg-visitors-change"
              :class="{ 'is-good': tile.good === true, 'is-bad': tile.good === false }"
              :title="`Compared with the ${RANGE_LABELS[range].toLowerCase().replace('last ', '')} before`"
              >{{ tile.change }}</span
            >
          </dd>
        </div>
      </dl>

      <HgPanel title="Over time">
        <div v-if="hasVisits" class="hg-visitors-chart">
          <BaseChart
            type="bar"
            :build="build"
            :label="`Page views and visitors, ${RANGE_LABELS[range].toLowerCase()}`"
            height="100%"
          />
        </div>
        <p v-else class="hg-muted hg-visitors-empty">
          No visits in this period yet. Open one of its public addresses to see the first one
          arrive.
        </p>
      </HgPanel>

      <div class="hg-visitors-lists">
        <HgPanel title="Top pages">
          <ol v-if="view.pages.length" class="hg-visitors-list">
            <li v-for="row in view.pages" :key="row.path">
              <span class="hg-visitors-meter" :style="{ width: share(row.visitors, view.pages) }" />
              <code>{{ row.path }}</code>
              <span>{{ fmt(row.visitors) }}</span>
            </li>
          </ol>
          <p v-else class="hg-muted hg-visitors-empty">Nothing yet.</p>
        </HgPanel>
        <HgPanel title="Where they came from">
          <ol v-if="view.referrers.length" class="hg-visitors-list">
            <li v-for="row in view.referrers" :key="row.source">
              <span
                class="hg-visitors-meter"
                :style="{ width: share(row.visitors, view.referrers) }"
              />
              <span>{{ row.source }}</span>
              <span>{{ fmt(row.visitors) }}</span>
            </li>
          </ol>
          <p v-else class="hg-muted hg-visitors-empty">
            Only direct visits so far: typed in, bookmarked, or from an app.
          </p>
        </HgPanel>
      </div>
      <p class="hg-muted hg-visitors-note">
        <BaseIcon name="globe" :size="14" />
        Counted by Umami on this computer, with no cookies. Visits to the private address are not
        counted.
      </p>
    </template>
  </div>
</template>

<style scoped>
.hg-visitors {
  display: grid;
  gap: var(--hg-space-4);
}
.hg-visitors-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--hg-space-3);
}
.hg-visitors-now {
  display: flex;
  align-items: center;
  gap: var(--hg-space-2);
  margin: 0;
}
.hg-visitors-now strong {
  font-size: var(--hg-size-lg);
  font-variant-numeric: tabular-nums;
}
.hg-visitors-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--hg-space-2);
}
.hg-visitors-tiles {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
  gap: var(--hg-space-3);
  margin: 0;
}
.hg-visitors-tile {
  padding: var(--hg-space-3) var(--hg-space-4);
  border: 1px solid var(--hg-line);
  border-radius: var(--hg-radius-md);
  background: var(--hg-panel);
}
.hg-visitors-tile dt {
  color: var(--hg-ink-muted);
  font-size: var(--hg-size-sm);
}
.hg-visitors-tile dd {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: var(--hg-space-2);
  margin: var(--hg-space-1) 0 0;
}
.hg-visitors-value {
  font-size: var(--hg-size-lg);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.hg-visitors-change {
  color: var(--hg-ink-muted);
  font-size: var(--hg-size-sm);
}
.hg-visitors-change.is-good {
  color: var(--hg-status-ready);
}
.hg-visitors-change.is-bad {
  color: var(--hg-status-failed);
}
.hg-visitors-chart {
  height: 15rem;
}
.hg-visitors-empty {
  margin: 0;
}
.hg-visitors-lists {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr));
  gap: var(--hg-space-4);
}
.hg-visitors-list {
  display: grid;
  gap: var(--hg-space-1);
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: var(--hg-size-base);
}
.hg-visitors-list li {
  position: relative;
  display: flex;
  justify-content: space-between;
  gap: var(--hg-space-3);
  padding: var(--hg-space-1) var(--hg-space-2);
  overflow: hidden;
}
.hg-visitors-list li > :not(.hg-visitors-meter) {
  position: relative;
  min-width: 0;
  overflow-wrap: anywhere;
}
.hg-visitors-list li > :last-child {
  font-variant-numeric: tabular-nums;
}
.hg-visitors-meter {
  position: absolute;
  inset: 0 auto 0 0;
  background: var(--hg-canvas);
  border-radius: var(--hg-radius-sm);
}
.hg-visitors-note {
  display: flex;
  align-items: center;
  gap: var(--hg-space-2);
  margin: 0;
  font-size: var(--hg-size-base);
}
</style>
