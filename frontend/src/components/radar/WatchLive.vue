<script setup lang="ts">
import { ATTACK_KINDS, type LiveRequest, type WatchLive } from '@hangar/shared'
import { computed, ref } from 'vue'
import { api } from '../../api/client.ts'
import { usePolled } from '../../composables/usePolled.ts'
import { whoOf } from '../../lib/watch.ts'
import { BaseButton, BaseMessage, BaseSegmented, BaseSkeleton } from '../../ui/index.ts'
import HgPanel from '../HgPanel.vue'

// Requests as they come in, a few seconds behind. Pausing stops asking, so a line can be read.
const emit = defineEmits<{ open: [address: string] }>()
const KEPT = 200
const requests = ref<LiveRequest[]>([])
const paused = ref(false)
const show = ref<'internet' | 'odd' | 'all'>('internet')
const options = [
  { value: 'internet' as const, label: 'From the internet' },
  { value: 'odd' as const, label: 'Attacks and blocked' },
  { value: 'all' as const, label: 'Everything' },
]

const { data, error } = usePolled(async (): Promise<WatchLive> => {
  if (paused.value && data.value) return data.value
  const live = await api('watchLive', { query: { after: requests.value[0]?.id ?? 0 } })
  // Hangar restarted and counts from the start again.
  const restarted = (live.requests.at(-1)?.id ?? Infinity) <= (requests.value[0]?.id ?? 0)
  requests.value = [...live.requests, ...(restarted ? [] : requests.value)].slice(0, KEPT)
  return live
}, 3000)

const shown = computed(() =>
  requests.value.filter((r) =>
    show.value === 'all'
      ? true
      : show.value === 'odd'
        ? r.kind !== null || r.blocked
        : r.source === 'internet',
  ),
)
const time = (iso: string) => new Date(iso).toLocaleTimeString()
</script>

<template>
  <BaseMessage v-if="error && !data" tone="error">{{ error }}</BaseMessage>
  <BaseSkeleton v-else-if="!data" height="18rem" />
  <HgPanel
    v-else
    title="Live requests"
    :live="error ? 'warn' : paused ? 'off' : 'on'"
    :description="`${data.perSecond.toFixed(1)} requests a second over the last minute.`"
  >
    <template #actions>
      <BaseButton
        size="sm"
        :icon="paused ? 'play' : 'stop'"
        :label="paused ? 'Resume' : 'Pause'"
        @click="paused = !paused"
      />
    </template>
    <BaseSegmented v-model="show" :options="options" label="Which requests" />
    <p v-if="!shown.length" class="hg-muted hg-live-empty">
      Nothing yet. Requests show up here a few seconds after they come in.
    </p>
    <div v-else class="hg-live" tabindex="0" role="region" aria-label="Live requests">
      <table class="hg-watch-table">
        <thead>
          <tr>
            <th scope="col">Time</th>
            <th scope="col">Who</th>
            <th scope="col">Asked for</th>
            <th scope="col">App</th>
            <th scope="col">Answer</th>
            <th scope="col"><span class="hg-visually-hidden">What it was</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in shown" :key="r.id">
            <td class="hg-nowrap hg-data">{{ time(r.at) }}</td>
            <td>
              <button
                v-if="r.address"
                type="button"
                class="hg-watch-link hg-watch-mono"
                @click="emit('open', r.address)"
              >
                {{ r.address }}
              </button>
              <template v-else>{{ whoOf(r) }}</template>
            </td>
            <td class="hg-watch-mono">{{ r.method }} {{ r.path }}</td>
            <td>{{ r.app ?? 'None' }}</td>
            <td class="hg-nowrap hg-data">{{ r.status }} in {{ r.ms }} ms</td>
            <td>
              <span v-if="r.blocked" class="hg-watch-pill is-blocked">Blocked</span>
              <span v-else-if="r.kind" class="hg-watch-pill is-attack">{{
                ATTACK_KINDS[r.kind].name
              }}</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </HgPanel>
</template>

<style scoped>
.hg-live {
  margin-top: var(--hg-space-4);
  max-height: 36rem;
  overflow: auto;
}
.hg-live-empty {
  margin-top: var(--hg-space-4);
}
</style>
