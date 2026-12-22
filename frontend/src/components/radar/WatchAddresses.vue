<script setup lang="ts">
import {
  dangerLevel,
  dangerLevelCopy,
  nicknameOf,
  WATCH_RANGES,
  type WatchRange,
  watchRangeCopy,
} from '@hangar/shared'
import { ref, watch } from 'vue'
import { api } from '../../api/client.ts'
import { usePolled } from '../../composables/usePolled.ts'
import { relativeTime } from '../../lib/format.ts'
import { count, countryName, kindNames } from '../../lib/watch.ts'
import { BaseMessage, BaseSegmented, BaseSkeleton } from '../../ui/index.ts'
import HgPanel from '../HgPanel.vue'

const emit = defineEmits<{ open: [address: string] }>()
const range = ref<WatchRange>('7d')
const show = ref<'odd' | 'all'>('odd')
const { data, error, refresh } = usePolled(
  () => api('watchAddresses', { query: { range: range.value, show: show.value } }),
  30_000,
)
watch([range, show], () => void refresh())
defineExpose({ refresh })
const ranges = WATCH_RANGES.map((value) => ({ value, label: watchRangeCopy[value] }))
const shows = [
  { value: 'odd' as const, label: 'Out of the ordinary' },
  { value: 'all' as const, label: 'Everyone' },
]
</script>

<template>
  <BaseMessage v-if="error && !data" tone="error">{{ error }}</BaseMessage>
  <BaseSkeleton v-else-if="!data" height="18rem" />
  <HgPanel
    v-else
    title="Addresses"
    description="Who asked for something, the most dangerous first. The names are made up by Hangar, so you can tell them apart."
  >
    <div class="hg-watch-bar">
      <BaseSegmented v-model="show" :options="shows" label="Which addresses" />
      <BaseSegmented v-model="range" :options="ranges" label="Time window" />
    </div>
    <p v-if="!data.addresses.length" class="hg-muted hg-addresses-empty">
      Nobody did anything out of the ordinary.
    </p>
    <div v-else class="hg-watch-scroll" tabindex="0" role="region" aria-label="Addresses">
      <table class="hg-watch-table">
        <thead>
          <tr>
            <th scope="col">Who</th>
            <th scope="col">Danger</th>
            <th scope="col">What it did</th>
            <th scope="col">Country</th>
            <th scope="col" class="is-number">Requests</th>
            <th scope="col">Last seen</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="a in data.addresses" :key="a.address">
            <td>
              <button type="button" class="hg-watch-link" @click="emit('open', a.address)">
                {{ nicknameOf(a.address) }}
              </button>
              <div class="hg-muted hg-watch-mono">{{ a.address }}</div>
            </td>
            <td class="hg-nowrap">
              <span class="hg-data">{{ a.score }}</span
              >{{ ' ' }}
              <span class="hg-watch-pill" :class="`is-${dangerLevel(a.score)}`">{{
                dangerLevelCopy[dangerLevel(a.score)]
              }}</span
              >{{ ' ' }}
              <span v-if="a.blocked" class="hg-watch-pill is-blocked">Blocked</span>
            </td>
            <td>
              {{
                a.kinds.length
                  ? kindNames(a.kinds)
                  : a.refused || a.errors
                    ? `${count(a.refused)} refused, ${count(a.errors)} errors`
                    : 'Nothing odd'
              }}
            </td>
            <td>{{ countryName(a.country) }}</td>
            <td class="is-number">{{ count(a.requests) }}</td>
            <td class="hg-nowrap">{{ relativeTime(a.lastSeenAt) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </HgPanel>
</template>

<style scoped>
.hg-watch-scroll,
.hg-addresses-empty {
  margin-top: var(--hg-space-4);
}
</style>
