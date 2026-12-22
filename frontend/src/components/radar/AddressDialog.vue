<script setup lang="ts">
import {
  ATTACK_KINDS,
  dangerLevel,
  dangerLevelCopy,
  nicknameOf,
  type WatchAddressDetail,
} from '@hangar/shared'
import { computed, ref, watch } from 'vue'
import { api, messageOf } from '../../api/client.ts'
import { relativeTime } from '../../lib/format.ts'
import { count, countryName } from '../../lib/watch.ts'
import {
  BaseButton,
  BaseDialog,
  BaseField,
  BaseMessage,
  BaseSelect,
  BaseSkeleton,
  useNotify,
} from '../../ui/index.ts'

// Everything Hangar knows about one address, and the button that blocks it.
const address = defineModel<string | null>({ required: true })
const emit = defineEmits<{ changed: [] }>()
const notify = useNotify()

const data = ref<WatchAddressDetail | null>(null)
const error = ref<string | null>(null)
const busy = ref(false)
const hours = ref<'24' | '168' | '720' | 'always'>('168')
const lengths = [
  { label: 'For a day', value: '24' as const },
  { label: 'For a week', value: '168' as const },
  { label: 'For a month', value: '720' as const },
  { label: 'Until I unblock it', value: 'always' as const },
]

const open = computed({
  get: () => address.value !== null,
  set: (on) => {
    if (!on) address.value = null
  },
})
watch(
  address,
  async (wanted) => {
    data.value = null
    error.value = null
    if (!wanted) return
    try {
      const loaded = await api('watchAddress', { params: { address: wanted } })
      if (address.value === wanted) data.value = loaded
    } catch (e) {
      if (address.value === wanted) error.value = messageOf(e)
    }
  },
  { immediate: true },
)
const a = computed(() => data.value?.address ?? null)

async function block() {
  busy.value = true
  try {
    const length = hours.value === 'always' ? null : (Number(hours.value) as 24 | 168 | 720)
    const reason = a.value!.kinds.map((k) => ATTACK_KINDS[k].name).join(', ')
    await api('blockAddress', { body: { address: a.value!.address, hours: length, reason } })
    notify.success(`${nicknameOf(a.value!.address)} is blocked.`)
    emit('changed')
    address.value = null
  } catch (e) {
    notify.error(messageOf(e))
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <BaseDialog v-model:visible="open" :title="address ? nicknameOf(address) : ''" width="46rem">
    <BaseMessage v-if="error" tone="error">{{ error }}</BaseMessage>
    <BaseSkeleton v-else-if="!a" height="12rem" />
    <div v-else class="hg-watch-stack">
      <p>
        <span class="hg-watch-mono">{{ a.address }}</span
        >{{ ' ' }}
        <span class="hg-watch-pill" :class="`is-${dangerLevel(a.score)}`">{{
          dangerLevelCopy[dangerLevel(a.score)]
        }}</span
        >{{ ' ' }}
        <span v-if="a.blocked" class="hg-watch-pill is-blocked">Blocked</span>
      </p>
      <dl class="hg-readout">
        <dt>Danger</dt>
        <dd>{{ a.score }} out of 100</dd>
        <dt>Country</dt>
        <dd>{{ countryName(a.country) }}</dd>
        <dt>Requests</dt>
        <dd>
          {{ count(a.requests) }} in the last month, {{ count(a.attacks) }} of them attack attempts
        </dd>
        <dt>Calls itself</dt>
        <dd>{{ a.agent ?? 'Nothing' }}</dd>
        <dt>Seen</dt>
        <dd>First {{ relativeTime(a.firstSeenAt) }}, last {{ relativeTime(a.lastSeenAt) }}</dd>
      </dl>
      <ul v-if="a.kinds.length" class="hg-address-kinds">
        <li v-for="k in a.kinds" :key="k">
          <strong>{{ ATTACK_KINDS[k].name }}.</strong> {{ ATTACK_KINDS[k].detail }}
        </li>
      </ul>
      <p v-if="!a.canBlock" class="hg-muted">
        This address is on your own network or belongs to Cloudflare, so Hangar never blocks it.
      </p>
      <form v-else-if="!a.blocked" class="hg-address-block" @submit.prevent="block">
        <BaseField label="Block it" for="block-hours">
          <BaseSelect id="block-hours" v-model="hours" :options="lengths" />
        </BaseField>
        <BaseButton type="submit" variant="danger" label="Block" :loading="busy" />
      </form>
      <div
        v-if="data!.requests.length"
        class="hg-address-log"
        tabindex="0"
        role="region"
        aria-label="Its refused and suspicious requests"
      >
        <table class="hg-watch-table">
          <thead>
            <tr>
              <th scope="col">When</th>
              <th scope="col">Asked for</th>
              <th scope="col">App</th>
              <th scope="col">Answer</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(r, i) in data!.requests" :key="i">
              <td class="hg-nowrap">{{ relativeTime(r.at) }}</td>
              <td class="hg-watch-mono">{{ r.method }} {{ r.path }}</td>
              <td>{{ r.app ?? 'None' }}</td>
              <td class="hg-data">{{ r.status }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </BaseDialog>
</template>

<style scoped>
.hg-address-kinds {
  margin: 0;
  padding-left: var(--hg-space-5);
}
.hg-address-log {
  max-height: 18rem;
  overflow: auto;
}
.hg-address-block {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--hg-space-3);
}
</style>
