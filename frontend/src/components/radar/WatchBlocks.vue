<script setup lang="ts">
import { nicknameOf, type WatchBlock } from '@hangar/shared'
import { ref } from 'vue'
import { api, messageOf } from '../../api/client.ts'
import { usePolled } from '../../composables/usePolled.ts'
import { absoluteTime, relativeTime } from '../../lib/format.ts'
import { count } from '../../lib/watch.ts'
import {
  BaseButton,
  BaseField,
  BaseInput,
  BaseMessage,
  BaseSelect,
  BaseSkeleton,
  BaseSwitch,
  useNotify,
} from '../../ui/index.ts'
import HgPanel from '../HgPanel.vue'

const notify = useNotify()
const { data, error, refresh } = usePolled(() => api('watchBlocks'), 30_000)
defineExpose({ refresh })
const busy = ref<string | null>(null)
const address = ref('')
const hours = ref<'24' | '168' | '720' | 'always'>('168')
const lengths = [
  { label: 'For a day', value: '24' as const },
  { label: 'For a week', value: '168' as const },
  { label: 'For a month', value: '720' as const },
  { label: 'Until I unblock it', value: 'always' as const },
]

async function act(key: string, run: () => ReturnType<typeof api<'watchBlocks'>>, done: string) {
  busy.value = key
  try {
    data.value = await run()
    notify.success(done)
    return true
  } catch (e) {
    notify.error(messageOf(e))
    return false
  } finally {
    busy.value = null
  }
}
const setAuto = (on: boolean) =>
  act(
    'auto',
    () => api('setAutoBlock', { body: { on } }),
    on ? 'Attackers are blocked automatically.' : 'Hangar no longer blocks by itself.',
  )
async function block() {
  const length = hours.value === 'always' ? null : (Number(hours.value) as 24 | 168 | 720)
  const body = { address: address.value, hours: length }
  if (await act('add', () => api('blockAddress', { body }), 'Blocked.')) address.value = ''
}
const unblock = (b: WatchBlock) =>
  act(b.id, () => api('unblockAddress', { params: { id: b.id } }), `${b.address} is let in again.`)
</script>

<template>
  <BaseMessage v-if="error && !data" tone="error">{{ error }}</BaseMessage>
  <BaseSkeleton v-else-if="!data" height="12rem" />
  <div v-else class="hg-watch-stack">
    <HgPanel title="Automatic blocking">
      <div class="hg-auto">
        <BaseSwitch
          id="auto-block"
          :model-value="data.autoBlock"
          :disabled="busy !== null"
          @update:model-value="(on: boolean) => setAuto(on)"
        />
        <div>
          <label for="auto-block">Block attackers automatically</label>
          <p class="hg-muted">
            An address with at least three attack attempts and a danger score of 80 or more is
            blocked for a day, then a week, then a month if it comes back. Wrong passwords and
            missing pages alone never block anyone.
          </p>
        </div>
      </div>
    </HgPanel>

    <HgPanel
      title="Blocked addresses"
      description="They get an empty answer from the proxy and never reach an app."
    >
      <form class="hg-block-form" @submit.prevent="block">
        <BaseField label="Address or range" for="block-address">
          <BaseInput
            id="block-address"
            v-model="address"
            placeholder="203.0.113.7 or 203.0.113.0/24"
            autocomplete="off"
            mono
          />
        </BaseField>
        <BaseField label="How long" for="block-length">
          <BaseSelect id="block-length" v-model="hours" :options="lengths" />
        </BaseField>
        <BaseButton
          type="submit"
          label="Block"
          :disabled="!address.trim()"
          :loading="busy === 'add'"
        />
      </form>
      <p v-if="!data.blocks.length" class="hg-muted">Nobody is blocked.</p>
      <div v-else class="hg-watch-scroll" tabindex="0" role="region" aria-label="Blocked addresses">
        <table class="hg-watch-table">
          <thead>
            <tr>
              <th scope="col">Who</th>
              <th scope="col">Why</th>
              <th scope="col">Blocked by</th>
              <th scope="col">Until</th>
              <th scope="col" class="is-number">Turned away</th>
              <th scope="col"><span class="hg-visually-hidden">Unblock</span></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="b in data.blocks" :key="b.id">
              <td>
                {{ nicknameOf(b.address) }}
                <div class="hg-muted hg-watch-mono">{{ b.address }}</div>
              </td>
              <td>{{ b.reason }}</td>
              <td>{{ b.by ?? 'Hangar' }}, {{ relativeTime(b.createdAt) }}</td>
              <td>{{ b.expiresAt ? absoluteTime(b.expiresAt) : 'You unblock it' }}</td>
              <td class="is-number">{{ count(b.hits) }}</td>
              <td>
                <BaseButton
                  size="sm"
                  variant="ghost"
                  label="Unblock"
                  :aria-label="`Unblock ${b.address}`"
                  :loading="busy === b.id"
                  @click="unblock(b)"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </HgPanel>
  </div>
</template>

<style scoped>
.hg-auto {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: var(--hg-space-4);
}
.hg-auto label {
  font-weight: var(--hg-weight-medium);
}
.hg-block-form > :first-child {
  flex: 1 1 18rem;
  max-width: 24rem;
}
.hg-block-form {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--hg-space-3);
  margin-bottom: var(--hg-space-5);
}
</style>
