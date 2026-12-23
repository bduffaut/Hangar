<script setup lang="ts">
import {
  alertnessCopy,
  ATTACK_KINDS,
  dangerLevel,
  dangerLevelCopy,
  nicknameOf,
  trafficSourceCopy,
  WATCH_RANGES,
  type WatchBoost,
  watchBoostCopy,
  type WatchRange,
  watchRangeCopy,
} from '@hangar/shared'
import { computed, ref, watch } from 'vue'
import { type RouteLocationRaw } from 'vue-router'
import { api, messageOf } from '../../api/client.ts'
import { usePolled } from '../../composables/usePolled.ts'
import { formatBytes, formatMs, relativeTime } from '../../lib/format.ts'
import { clockTime } from '../../lib/series.ts'
import { change, count, countryName, times } from '../../lib/watch.ts'
import {
  BaseButton,
  BaseIcon,
  BaseMessage,
  BaseSegmented,
  BaseSkeleton,
  useNotify,
} from '../../ui/index.ts'
import HgPanel from '../HgPanel.vue'
import BarsOverTime from './BarsOverTime.vue'
import RadarScope from './RadarScope.vue'
import RankedBars from './RankedBars.vue'

// The front of the Security page for admins (D101): how things look right now, how safe this Hangar
// is, then who asked for what. The findings sit between the two, in the slot.
const emit = defineEmits<{ open: [address: string] }>()
const notify = useNotify()

const range = ref<WatchRange>('24h')
const { data, error, refresh } = usePolled(
  () => api('watchOverview', { query: { range: range.value } }),
  30_000,
)
watch(range, () => void refresh())
defineExpose({ refresh })

const ranges = WATCH_RANGES.map((value) => ({ value, label: watchRangeCopy[value] }))
const mood = computed(() => alertnessCopy[data.value?.alertness ?? 'calm'])
const alarmed = computed(() => ['busy', 'attack'].includes(data.value?.alertness ?? ''))
const grade = computed(() => {
  const s = data.value?.score ?? 0
  return s >= 95 ? 'Excellent' : s >= 80 ? 'Good' : s >= 60 ? 'Fair' : 'Needs work'
})
const todo = computed(() => (data.value?.boosts ?? []).filter((b) => !b.done))

const turningOn = ref(false)
async function autoBlock() {
  turningOn.value = true
  try {
    await api('setAutoBlock', { body: { on: true } })
    notify.success('Attackers are blocked automatically from now on.')
    await refresh()
  } catch (e) {
    notify.error(messageOf(e))
  } finally {
    turningOn.value = false
  }
}
const boostPage: Partial<Record<WatchBoost['id'], { label: string; to: RouteLocationRaw }>> = {
  metrics: { label: 'Open Modules', to: { name: 'settings', params: { section: 'system' } } },
  backups: { label: 'Open Backups', to: { name: 'settings', params: { section: 'backups' } } },
  'alert-channel': { label: 'Open Account', to: { name: 'account' } },
}

const labels = computed(() =>
  (data.value?.series ?? []).map((p) => {
    const at = Date.parse(p.at)
    if (range.value === '24h') return clockTime(at)
    const day = new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
    return range.value === '7d' ? `${day}, ${clockTime(at)}` : day
  }),
)
const requests = computed(() => [
  {
    name: 'Requests',
    color: '--hg-series-2',
    values: (data.value?.series ?? []).map((p) => p.ok + p.refused + p.attacks + p.blocked),
  },
])
const trouble = computed(() => {
  const s = data.value?.series ?? []
  return [
    { name: 'Attack attempts', color: '--hg-status-failed', values: s.map((p) => p.attacks) },
    { name: 'Blocked', color: '--hg-status-building', values: s.map((p) => p.blocked) },
    { name: 'Refused', color: '--hg-caution', values: s.map((p) => p.refused) },
  ]
})
const kinds = computed(() =>
  (data.value?.kinds ?? []).map((k) => ({
    key: k.kind,
    name: ATTACK_KINDS[k.kind].name,
    value: k.requests,
    note: ATTACK_KINDS[k.kind].detail,
  })),
)
const sources = computed(() =>
  (data.value?.sources ?? []).map((s) => ({
    key: s.source,
    name: trafficSourceCopy[s.source],
    value: s.requests,
  })),
)
const tiles = computed(() => {
  const d = data.value
  if (!d) return []
  const { totals: t, previous: p } = d
  return [
    { name: 'Requests', value: count(t.requests), note: change(t.requests, p.requests) },
    { name: 'Attack attempts', value: count(t.attacks), note: change(t.attacks, p.attacks) },
    { name: 'Turned away', value: count(t.blocked), note: `${count(d.blockedNow)} blocked now` },
    { name: 'Refused', value: count(t.refused), note: change(t.refused, p.refused) },
    { name: 'Sent', value: formatBytes(t.bytes), note: change(t.bytes, p.bytes) },
    {
      name: 'Time to answer',
      value: t.averageMs === null ? 'None yet' : formatMs(t.averageMs),
      note: t.averageMs === null ? null : 'On average',
    },
  ]
})
</script>

<template>
  <BaseMessage v-if="error && !data" tone="error">{{ error }}</BaseMessage>
  <BaseSkeleton v-else-if="!data" height="18rem" />
  <div v-else class="hg-watch-stack">
    <BaseMessage v-if="data.problem" tone="warn">{{ data.problem }}</BaseMessage>

    <HgPanel surface="solid">
      <div class="hg-now">
        <RadarScope
          :addresses="data.mostWanted"
          :alarmed="alarmed"
          @open="(address) => emit('open', address)"
        />
        <div class="hg-now-words">
          <h2 class="hg-display">{{ mood.label }}</h2>
          <p>{{ mood.meaning }}</p>
          <p v-if="data.lastHour.attacks" class="hg-muted">
            {{ count(data.lastHour.attacks) }}
            {{ data.lastHour.attacks === 1 ? 'attempt' : 'attempts' }} from
            {{ count(data.lastHour.attackers) }}
            {{ data.lastHour.attackers === 1 ? 'address' : 'addresses' }} in the last hour.
          </p>
          <h3>
            Safety score <span class="hg-reading">{{ data.score }}</span>
            <span class="hg-muted hg-now-grade">out of 100. {{ grade }}</span>
          </h3>
          <div
            class="hg-now-track"
            role="meter"
            aria-label="Safety score"
            :aria-valuenow="data.score"
            aria-valuemin="0"
            aria-valuemax="100"
          >
            <span :style="{ width: `${data.score}%` }" />
          </div>
          <p v-if="data.lost" class="hg-muted">The findings below cost {{ data.lost }} points.</p>
          <ul v-if="todo.length" class="hg-boosts">
            <li v-for="b in todo" :key="b.id">
              <span class="hg-watch-pill">+{{ b.points }}</span>
              <div>
                <strong>{{ watchBoostCopy[b.id].title }}</strong>
                <p class="hg-muted">{{ watchBoostCopy[b.id].detail }}</p>
              </div>
              <BaseButton
                v-if="b.id === 'auto-block'"
                size="sm"
                label="Turn on"
                :loading="turningOn"
                @click="autoBlock"
              />
              <RouterLink v-else :to="boostPage[b.id]!.to">{{ boostPage[b.id]!.label }}</RouterLink>
            </li>
          </ul>
          <p v-else class="hg-now-done"><BaseIcon name="check-circle" /> Every protection is on.</p>
        </div>
      </div>
    </HgPanel>

    <slot />

    <div class="hg-watch-bar">
      <h2>Who asked for what</h2>
      <BaseSegmented v-model="range" :options="ranges" label="Time window" />
    </div>
    <p v-if="!data.since" class="hg-muted">
      Nothing counted yet. The first requests show up here within a minute.
    </p>
    <dl class="hg-tiles">
      <div v-for="t in tiles" :key="t.name" class="hg-glass">
        <dt class="hg-muted">{{ t.name }}</dt>
        <dd>
          <span class="hg-reading">{{ t.value }}</span>
          <span v-if="t.note" class="hg-muted hg-tile-note">{{ t.note }}</span>
        </dd>
      </div>
    </dl>
    <div class="hg-watch-grid">
      <HgPanel title="Requests">
        <BarsOverTime
          :labels="labels"
          :parts="requests"
          :label="`Requests over time: ${count(data.totals.requests)} in all`"
        />
      </HgPanel>
      <HgPanel title="Trouble">
        <BarsOverTime
          :labels="labels"
          :parts="trouble"
          :label="`Trouble over time: ${count(data.totals.attacks)} attack attempts, ${count(data.totals.blocked)} blocked and ${count(data.totals.refused)} refused`"
        />
      </HgPanel>
    </div>

    <HgPanel title="Most wanted" description="The addresses that tried the hardest.">
      <p v-if="!data.mostWanted.length" class="hg-muted">Nobody attacked. Long may it last.</p>
      <ol v-else class="hg-wanted">
        <li v-for="a in data.mostWanted" :key="a.address">
          <button type="button" class="hg-wanted-card" @click="emit('open', a.address)">
            <strong>{{ nicknameOf(a.address) }}</strong>
            <span>
              <span class="hg-watch-pill" :class="`is-${dangerLevel(a.score)}`">{{
                dangerLevelCopy[dangerLevel(a.score)]
              }}</span
              >{{ ' ' }}
              <span v-if="a.blocked" class="hg-watch-pill is-blocked">Blocked</span>
            </span>
            <span class="hg-watch-mono">{{ a.address }}</span>
            <span class="hg-muted"
              >{{ ATTACK_KINDS[a.kinds[0]!].name }}, {{ times(a.attacks) }}.
              {{ countryName(a.country) }}, {{ relativeTime(a.lastSeenAt) }}.</span
            >
          </button>
        </li>
      </ol>
    </HgPanel>

    <div class="hg-watch-grid">
      <HgPanel title="What they were after">
        <RankedBars :rows="kinds" empty="No attack attempts." />
      </HgPanel>
      <HgPanel title="Favourite targets" description="What attackers asked for most.">
        <RankedBars
          :rows="
            data.paths.map((p) => ({ key: p.path, name: p.path, value: p.requests, mono: true }))
          "
          empty="No attack attempts."
        />
      </HgPanel>
      <HgPanel title="Where attacks come from">
        <RankedBars
          :rows="
            data.countries.map((c) => ({
              key: c.country,
              name: countryName(c.country),
              value: c.attacks,
              note: `${count(c.addresses)} ${c.addresses === 1 ? 'address' : 'addresses'}`,
            }))
          "
          empty="No country is known. Cloudflare adds it for apps with a public address."
        />
      </HgPanel>
      <HgPanel title="Ways in">
        <RankedBars :rows="sources" empty="No requests." />
      </HgPanel>
    </div>

    <HgPanel title="Apps">
      <p v-if="!data.apps.length" class="hg-muted">No requests.</p>
      <div
        v-else
        class="hg-watch-scroll"
        tabindex="0"
        role="region"
        aria-label="Requests for each app"
      >
        <table class="hg-watch-table">
          <thead>
            <tr>
              <th scope="col">App</th>
              <th scope="col" class="is-number">Requests</th>
              <th scope="col" class="is-number">Attack attempts</th>
              <th scope="col" class="is-number">Errors</th>
              <th scope="col" class="is-number">Sent</th>
              <th scope="col" class="is-number">Time to answer</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="a in data.apps" :key="a.name ?? ''">
              <td>{{ a.name ?? 'No app at that address' }}</td>
              <td class="is-number">{{ count(a.requests) }}</td>
              <td class="is-number">{{ count(a.attacks) }}</td>
              <td class="is-number">{{ count(a.errors) }}</td>
              <td class="is-number">{{ formatBytes(a.bytes) }}</td>
              <td class="is-number">{{ a.averageMs === null ? '' : formatMs(a.averageMs) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </HgPanel>
  </div>
</template>

<style scoped>
.hg-now {
  display: grid;
  grid-template-columns: minmax(12rem, 17rem) 1fr;
  gap: var(--hg-space-6);
  align-items: center;
}
.hg-now-words {
  display: grid;
  gap: var(--hg-space-3);
}
.hg-now-words h2,
.hg-now-words h3 {
  margin: 0;
}
.hg-now-words h3 {
  margin-top: var(--hg-space-3);
}
.hg-now-grade {
  margin-left: var(--hg-space-2);
  font-size: var(--hg-size-base);
  font-weight: var(--hg-weight-regular);
}
.hg-now-track {
  height: 8px;
  max-width: 28rem;
  border-radius: 4px;
  background: var(--hg-raised);
}
.hg-now-track span {
  display: block;
  height: 100%;
  border-radius: 4px;
  background: var(--hg-status-ready);
}
.hg-now-done {
  display: flex;
  align-items: center;
  gap: var(--hg-space-2);
  color: var(--hg-status-ready);
}
.hg-boosts {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: var(--hg-space-3);
}
.hg-boosts li {
  display: grid;
  grid-template-columns: 2.75rem 1fr auto;
  gap: var(--hg-space-3);
  align-items: center;
}
.hg-boosts .hg-watch-pill {
  color: var(--hg-status-ready);
  text-align: center;
}
.hg-watch-bar h2 {
  margin: 0;
}
.hg-tiles {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: var(--hg-space-4);
  margin: 0;
}
.hg-tiles > div {
  padding: var(--hg-space-4);
}
.hg-tiles dd {
  margin: var(--hg-space-2) 0 0;
  display: grid;
  gap: var(--hg-space-2);
}
.hg-tile-note {
  font-size: var(--hg-size-sm);
}
.hg-wanted {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 16rem), 1fr));
  gap: var(--hg-space-4);
}
.hg-wanted-card {
  --hg-press: 0.985;
  appearance: none;
  width: 100%;
  height: 100%;
  display: grid;
  align-content: start;
  gap: var(--hg-space-2);
  padding: var(--hg-space-4);
  font: inherit;
  text-align: left;
  color: inherit;
  background: none;
  border: 1px solid var(--hg-line);
  border-radius: var(--hg-radius-md);
  cursor: pointer;
}
.hg-wanted-card:hover {
  background: var(--hg-raised);
}
@media (max-width: 44rem) {
  .hg-tiles {
    grid-template-columns: 1fr 1fr;
  }
  .hg-now {
    grid-template-columns: 1fr;
    justify-items: center;
  }
  .hg-now-words {
    width: 100%;
  }
  .hg-boosts li {
    grid-template-columns: 2.75rem 1fr;
  }
  .hg-boosts li > :last-child {
    grid-column: 2;
    justify-self: start;
  }
}
</style>
