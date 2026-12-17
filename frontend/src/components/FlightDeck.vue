<script setup lang="ts">
import { deckCopy, type FlightStats } from '@hangar/shared'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { api } from '../api/client.ts'
import { formatBytes, formatDuration } from '../lib/format.ts'
import { useLiveStore } from '../stores/live.ts'
import { useMetricsStore } from '../stores/metrics.ts'
import { useProjectsStore } from '../stores/projects.ts'
import { useSessionStore } from '../stores/session.ts'
import BarSpark from './BarSpark.vue'

// The top of the home screen, in two parts. On the left, the machine's live readings on a pane of
// instrument glass: each one a big number over a tape scale with its caution range marked, and
// the last minutes as a trace. On the right, straight on the chart, the traffic: how many apps
// are live and how the last two weeks of deploys went. Members get no server readings (they are
// the admins'), so for them the traffic takes the whole width.
const session = useSessionStore()
const metrics = useMetricsStore()
const projects = useProjectsStore()
const live = useLiveStore()

const stats = ref<FlightStats | null>(null)
async function loadStats() {
  stats.value = await api('flightStats').catch(() => stats.value)
}
let unsubscribe: (() => void) | null = null
onMounted(() => {
  metrics.acquire()
  void loadStats()
  // A finished deploy changes the numbers.
  unsubscribe = live.onDeployment((d) => {
    if (d.status === 'ready' || d.status === 'failed') void loadStats()
  }) as () => void
})
onBeforeUnmount(() => {
  metrics.release()
  unsubscribe?.()
})

const host = computed(() => metrics.latest?.host ?? null)
const pct = (used: number, total: number) => (total > 0 ? (used / total) * 100 : 0)
const series = (pick: (h: NonNullable<typeof host.value>) => number) =>
  metrics.samples.map((s) => (s.host ? pick(s.host) : null))

/** Where each scale's caution range starts, in percent. */
const CAUTION = { cpu: 85, memory: 90, disk: 85 } as const

const readings = computed(() => {
  const h = host.value
  return [
    {
      key: 'cpu' as const,
      label: deckCopy.readings.cpu,
      value: h ? h.cpuPercent : null,
      detail: h ? `Load ${h.loadAverage.toFixed(2)}` : null,
      series: series((x) => x.cpuPercent),
    },
    {
      key: 'memory' as const,
      label: deckCopy.readings.memory,
      value: h ? pct(h.memoryUsedBytes, h.memoryTotalBytes) : null,
      detail: h ? `${formatBytes(h.memoryUsedBytes)} of ${formatBytes(h.memoryTotalBytes)}` : null,
      series: series((x) => pct(x.memoryUsedBytes, x.memoryTotalBytes)),
    },
    {
      key: 'disk' as const,
      label: deckCopy.readings.disk,
      value: h ? pct(h.diskUsedBytes, h.diskTotalBytes) : null,
      detail: h ? `${formatBytes(h.diskTotalBytes - h.diskUsedBytes)} free` : null,
      series: series((x) => pct(x.diskUsedBytes, x.diskTotalBytes)),
    },
  ].map((r) => ({
    ...r,
    shown: r.value === null ? null : Math.round(r.value),
    caution: CAUTION[r.key],
    warn: r.value !== null && r.value >= CAUTION[r.key],
  }))
})

const appsLive = computed(
  () => projects.projects.filter((p) => p.current && p.desiredState === 'running').length,
)
const successRate = computed(() => {
  const s = stats.value
  if (!s || s.ready7d + s.failed7d === 0) return null
  return Math.round((s.ready7d / (s.ready7d + s.failed7d)) * 100)
})
const days = computed(() => stats.value?.days ?? [])
const dayMax = computed(() => Math.max(1, ...days.value.map((d) => d.ready + d.failed)))
const dayLabel = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
const historyLabel = computed(() => {
  const total = days.value.reduce((n, d) => n + d.ready + d.failed, 0)
  const failed = days.value.reduce((n, d) => n + d.failed, 0)
  return `${deckCopy.history}: ${total} deploys, ${failed} failed`
})
</script>

<template>
  <section
    class="hg-deck"
    :class="{ 'is-member': !session.isAdmin }"
    aria-label="This server"
    data-tour="deck"
  >
    <div v-if="session.isAdmin" class="hg-deck-instrument hg-glass">
      <div
        v-for="r in readings"
        :key="r.key"
        class="hg-gauge"
        :class="{ 'is-warn': r.warn }"
        :data-reading="r.key"
      >
        <h2 class="hg-gauge-label">{{ r.label }}</h2>
        <p class="hg-gauge-value">
          <template v-if="r.shown !== null"
            ><span class="hg-reading">{{ r.shown }}</span
            ><small>%</small></template
          >
          <span v-else class="hg-muted hg-gauge-wait">{{ deckCopy.waiting }}</span>
        </p>
        <!-- The tape: 0 to 100 with ticks every quarter, the caution range in amber. -->
        <div class="hg-tape" aria-hidden="true">
          <span class="hg-tape-caution" :style="{ left: `${r.caution}%` }" />
          <span class="hg-tape-fill" :style="{ width: `${Math.min(100, r.value ?? 0)}%` }" />
          <span
            v-if="r.value !== null"
            class="hg-tape-pointer"
            :style="{ left: `${Math.min(100, r.value)}%` }"
          />
        </div>
        <p class="hg-gauge-detail hg-muted">{{ r.detail ?? '' }}&#8203;</p>
        <BarSpark class="hg-gauge-trace" :values="r.series" :max="100" :bars="40" />
      </div>
    </div>

    <div class="hg-deck-traffic">
      <h2 class="hg-traffic-title">Deploys</h2>
      <p class="hg-traffic-live">
        <span class="hg-display">{{ appsLive }}</span>
        <span class="hg-traffic-of">of {{ projects.projects.length }} apps live</span>
      </p>
      <dl class="hg-traffic-stats">
        <div>
          <dt>{{ deckCopy.stats.deploys }}</dt>
          <dd class="hg-reading">{{ stats?.deploys7d ?? '–' }}</dd>
        </div>
        <div>
          <dt>{{ deckCopy.stats.success }}</dt>
          <dd>
            <template v-if="successRate !== null"
              ><span class="hg-reading">{{ successRate }}</span
              ><small>%</small></template
            >
            <span v-else class="hg-muted hg-traffic-none">{{ deckCopy.stats.noData }}</span>
          </dd>
        </div>
        <div>
          <dt>{{ deckCopy.stats.median }}</dt>
          <dd>
            <span v-if="stats?.medianDeploySeconds != null" class="hg-reading">{{
              formatDuration(stats.medianDeploySeconds * 1000)
            }}</span>
            <span v-else class="hg-muted hg-traffic-none">{{ deckCopy.stats.noData }}</span>
          </dd>
        </div>
      </dl>
      <figure class="hg-history" role="img" :aria-label="historyLabel">
        <div class="hg-history-bars">
          <span
            v-for="day in days"
            :key="day.date"
            :title="`${dayLabel(day.date)}: ${day.ready} live, ${day.failed} failed`"
          >
            <i class="is-failed" :style="{ height: `${(day.failed / dayMax) * 100}%` }" /><i
              class="is-ready"
              :style="{ height: `${(day.ready / dayMax) * 100}%` }"
            />
          </span>
        </div>
        <figcaption>
          <span>{{ days[0] ? dayLabel(days[0].date) : '' }}</span>
          <span>{{ deckCopy.history }}</span>
          <span>Today</span>
        </figcaption>
      </figure>
    </div>
  </section>
</template>

<style scoped>
.hg-deck {
  display: grid;
  grid-template-columns: minmax(0, 1.7fr) minmax(17rem, 1fr);
  gap: var(--hg-space-6) clamp(var(--hg-space-5), 3vw, var(--hg-space-7));
  align-items: stretch;
  margin-bottom: var(--hg-space-7);
}
.hg-deck.is-member {
  grid-template-columns: minmax(0, 1fr);
}

/* The instrument: three readings side by side, divided by hairlines like a display's bezels. */
.hg-deck-instrument {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  border-top: 2px solid var(--hg-accent);
}
.hg-gauge {
  --tone: var(--hg-status-ready);
  display: grid;
  grid-template-rows: auto auto auto auto 1fr;
  gap: var(--hg-space-2);
  min-width: 0;
  padding: var(--hg-space-5) var(--hg-space-5) var(--hg-space-4);
  border-left: 1px solid var(--hg-glass-edge);
}
.hg-gauge:first-child {
  border-left: 0;
}
.hg-gauge.is-warn {
  --tone: var(--hg-caution);
}
.hg-gauge-label {
  font-size: var(--hg-size-sm);
  font-weight: var(--hg-weight-bold);
  color: var(--hg-ink-muted);
  letter-spacing: 0;
}
.hg-gauge-value {
  display: flex;
  align-items: baseline;
  gap: 0.15rem;
  min-height: 3.6rem;
}
.hg-gauge-value .hg-reading {
  font-size: clamp(2.5rem, 1.5rem + 2.4vw, 3.75rem);
  letter-spacing: -0.02em;
}
.is-warn .hg-gauge-value .hg-reading {
  color: var(--hg-caution);
}
.hg-gauge-value small {
  font-size: var(--hg-size-md);
  color: var(--hg-ink-muted);
}
.hg-gauge-wait {
  align-self: center;
  font-size: var(--hg-size-sm);
}
/* A tape scale: hairline ticks at each quarter, the reading as a filled run and a pointer. */
.hg-tape {
  position: relative;
  height: 0.5rem;
  margin-top: var(--hg-space-1);
  background:
    linear-gradient(var(--hg-ink-muted) 0 0) 0 100% / 1px 100% no-repeat,
    linear-gradient(var(--hg-line) 0 0) 25% 100% / 1px 60% no-repeat,
    linear-gradient(var(--hg-ink-muted) 0 0) 50% 100% / 1px 100% no-repeat,
    linear-gradient(var(--hg-line) 0 0) 75% 100% / 1px 60% no-repeat,
    linear-gradient(var(--hg-ink-muted) 0 0) 100% 100% / 1px 100% no-repeat,
    linear-gradient(var(--hg-line) 0 0) 0 100% / 100% 1px no-repeat;
}
.hg-tape-caution {
  position: absolute;
  right: 0;
  bottom: 0;
  height: 3px;
  background: repeating-linear-gradient(-45deg, var(--hg-caution) 0 2px, transparent 2px 4px);
  opacity: 0.7;
}
.hg-tape-fill {
  position: absolute;
  left: 0;
  bottom: 0;
  height: 3px;
  background: var(--tone);
  transition: width var(--hg-motion-base) var(--hg-motion-easing);
}
.hg-tape-pointer {
  position: absolute;
  bottom: 3px;
  width: 0;
  height: 0;
  margin-left: -5px;
  border-left: 5px solid transparent;
  border-right: 5px solid transparent;
  border-top: 6px solid var(--hg-ink);
  transition: left var(--hg-motion-base) var(--hg-motion-easing);
}
.hg-gauge-detail {
  font-size: var(--hg-size-xs);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
/* The trace takes the room the panel has, so a deck as tall as Traffic beside it reads as a
   chart rather than as empty space above a thin strip. */
.hg-gauge-trace {
  align-self: end;
  height: clamp(2.25rem, 100%, 6rem);
  margin-top: var(--hg-space-3);
}

/* Traffic: secondary readings, straight on the chart. */
.hg-deck-traffic {
  display: grid;
  align-content: start;
  gap: var(--hg-space-4);
  min-width: 0;
  padding-top: var(--hg-space-1);
}
.is-member .hg-deck-traffic {
  grid-template-columns: auto auto minmax(14rem, 1fr);
  align-items: end;
  gap: var(--hg-space-4) var(--hg-space-7);
}
.is-member .hg-traffic-title {
  grid-column: 1 / -1;
}
.hg-traffic-title {
  font-size: var(--hg-size-sm);
  font-weight: var(--hg-weight-bold);
  color: var(--hg-ink-muted);
  letter-spacing: 0;
  padding-bottom: var(--hg-space-2);
  border-bottom: 1px solid var(--hg-glass-edge);
}
.hg-traffic-live {
  display: flex;
  align-items: baseline;
  gap: var(--hg-space-3);
}
.hg-traffic-live .hg-display {
  font-size: clamp(2.75rem, 2rem + 2vw, 3.75rem);
  line-height: 0.9;
}
.hg-traffic-of {
  color: var(--hg-ink-muted);
}
.hg-traffic-stats {
  margin: 0;
  display: grid;
  grid-template-columns: repeat(3, auto);
  justify-content: start;
  gap: var(--hg-space-5);
}
.hg-traffic-stats div {
  display: grid;
  gap: var(--hg-space-1);
}
.hg-traffic-stats dt {
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
}
.hg-traffic-stats dd {
  margin: 0;
  display: flex;
  align-items: baseline;
  gap: 0.1rem;
}
.hg-traffic-stats small {
  color: var(--hg-ink-muted);
}
.hg-traffic-none {
  font-size: var(--hg-size-base);
}
.hg-history {
  margin: 0;
  display: grid;
  gap: var(--hg-space-2);
}
.hg-history-bars {
  display: flex;
  align-items: stretch;
  gap: 3px;
  height: 3.5rem;
  border-bottom: 1px solid var(--hg-glass-edge);
}
.hg-history-bars span {
  flex: 1;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
}
.hg-history-bars i {
  display: block;
}
.hg-history-bars .is-ready {
  background: var(--hg-status-ready);
}
.hg-history-bars .is-failed {
  background: var(--hg-status-failed);
}
.hg-history figcaption {
  display: flex;
  justify-content: space-between;
  gap: var(--hg-space-2);
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
}

@media (max-width: 72rem) {
  .hg-deck {
    grid-template-columns: minmax(0, 1fr);
  }
  .hg-deck-traffic {
    grid-template-columns: auto auto minmax(14rem, 1fr);
    align-items: end;
    gap: var(--hg-space-4) var(--hg-space-6);
  }
  .hg-traffic-title {
    grid-column: 1 / -1;
  }
}
@media (max-width: 52rem) {
  .hg-deck-traffic,
  .is-member .hg-deck-traffic {
    grid-template-columns: minmax(0, 1fr);
    align-items: start;
  }
}
@media (max-width: 40rem) {
  .hg-deck {
    margin-bottom: var(--hg-space-6);
  }
  .hg-deck-instrument {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .hg-gauge {
    padding: var(--hg-space-3) var(--hg-space-3) var(--hg-space-3);
  }
  .hg-gauge-value {
    min-height: 2.5rem;
  }
  .hg-gauge-value .hg-reading {
    font-size: var(--hg-size-xxl);
  }
  .hg-gauge-detail {
    white-space: normal;
  }
  .hg-gauge-trace {
    display: none;
  }
  .hg-traffic-stats {
    gap: var(--hg-space-4);
  }
}
</style>
