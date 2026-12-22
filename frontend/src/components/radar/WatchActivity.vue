<script setup lang="ts">
import type { ActivityKind, WatchActivity } from '@hangar/shared'
import { computed, ref } from 'vue'
import { api, messageOf } from '../../api/client.ts'
import { usePolled } from '../../composables/usePolled.ts'
import { absoluteTime, relativeTime } from '../../lib/format.ts'
import {
  BaseButton,
  BaseMessage,
  BaseSegmented,
  BaseSkeleton,
  useConfirmAction,
  useNotify,
} from '../../ui/index.ts'
import HgPanel from '../HgPanel.vue'

// Who did what in the dashboard, and who is signed in to it.
const notify = useNotify()
const confirm = useConfirmAction()
const { data, error } = usePolled(() => api('watchActivity'), 30_000)
const busy = ref<string | null>(null)
const show = ref<'all' | 'sign-ins' | 'changes'>('all')
const options = [
  { value: 'all' as const, label: 'Everything' },
  { value: 'sign-ins' as const, label: 'Sign-ins' },
  { value: 'changes' as const, label: 'Changes' },
]
const isSignIn = (kind: ActivityKind) => kind === 'sign_in' || kind === 'sign_in_failed'
const events = computed(() =>
  (data.value?.events ?? []).filter(
    (e) => show.value === 'all' || isSignIn(e.kind) === (show.value === 'sign-ins'),
  ),
)

type Session = WatchActivity['sessions'][number]
async function end(s: Session) {
  const ok = await confirm({
    title: `Sign ${s.username} out?`,
    body: 'That browser has to sign in again. Change the password too if it was not them.',
    action: 'Sign out',
  })
  if (!ok) return
  busy.value = s.id
  try {
    data.value = await api('endSession', { params: { id: s.id } })
    notify.success('Signed out.')
  } catch (e) {
    notify.error(messageOf(e))
  } finally {
    busy.value = null
  }
}
</script>

<template>
  <BaseMessage v-if="error && !data" tone="error">{{ error }}</BaseMessage>
  <BaseSkeleton v-else-if="!data" height="18rem" />
  <div v-else class="hg-watch-stack">
    <HgPanel title="Signed in now">
      <ul class="hg-sessions">
        <li v-for="s in data.sessions" :key="s.id">
          <div>
            <strong>{{ s.username }}</strong>
            <div class="hg-muted">
              Signed in {{ relativeTime(s.signedInAt) }}, last active
              {{ relativeTime(s.lastSeenAt) }}
            </div>
          </div>
          <span v-if="s.current" class="hg-watch-pill">This browser</span>
          <BaseButton
            v-else
            size="sm"
            variant="ghost"
            label="Sign out"
            :aria-label="`Sign out ${s.username}, signed in ${relativeTime(s.signedInAt)}`"
            :loading="busy === s.id"
            @click="end(s)"
          />
        </li>
      </ul>
    </HgPanel>
    <HgPanel
      title="What happened"
      description="Sign-ins and changes in the dashboard. Hangar keeps them for 90 days, and refused ones for 7."
    >
      <BaseSegmented v-model="show" :options="options" label="Which events" />
      <p v-if="!events.length" class="hg-muted hg-activity">Nothing recorded yet.</p>
      <div
        v-else
        class="hg-watch-scroll hg-activity"
        tabindex="0"
        role="region"
        aria-label="What happened"
      >
        <table class="hg-watch-table">
          <thead>
            <tr>
              <th scope="col">When</th>
              <th scope="col">Who</th>
              <th scope="col">What</th>
              <th scope="col">From</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="e in events" :key="e.id">
              <td class="hg-nowrap" :title="absoluteTime(e.at)">{{ relativeTime(e.at) }}</td>
              <td>{{ e.username }}</td>
              <td>
                <template v-if="e.kind === 'sign_in'">Signed in</template>
                <span v-else-if="e.kind === 'sign_in_failed'" class="hg-watch-pill is-odd"
                  >Wrong name or password</span
                >
                <template v-else>
                  {{ e.what
                  }}<span v-if="e.target" class="hg-muted hg-activity-target">{{ e.target }}</span
                  >{{ ' ' }}
                  <span v-if="e.kind === 'refused'" class="hg-watch-pill is-odd">Refused</span>
                </template>
              </td>
              <td class="hg-watch-mono">{{ e.address }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </HgPanel>
  </div>
</template>

<style scoped>
.hg-sessions {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: var(--hg-space-3);
}
.hg-sessions li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--hg-space-4);
}
.hg-activity-target {
  margin-left: var(--hg-space-2);
}
.hg-activity {
  margin-top: var(--hg-space-4);
}
</style>
