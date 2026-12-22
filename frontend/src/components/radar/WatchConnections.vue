<script setup lang="ts">
import { ref } from 'vue'
import { api, messageOf } from '../../api/client.ts'
import { usePolled } from '../../composables/usePolled.ts'
import { formatBytes, relativeTime } from '../../lib/format.ts'
import { BaseButton, BaseMessage, BaseSkeleton, useNotify } from '../../ui/index.ts'
import HgPanel from '../HgPanel.vue'

// What each app is connected to right now. Looked at every five minutes, or on demand.
const notify = useNotify()
const { data, error } = usePolled(() => api('watchConnections'), 60_000)
const busy = ref(false)
async function look() {
  busy.value = true
  try {
    data.value = await api('checkConnections')
  } catch (e) {
    notify.error(messageOf(e))
  } finally {
    busy.value = false
  }
}
const speed = (bytes: number | null) =>
  bytes === null ? 'Not known yet' : `${formatBytes(bytes)}/s`
</script>

<template>
  <BaseMessage v-if="error && !data" tone="error">{{ error }}</BaseMessage>
  <BaseSkeleton v-else-if="!data" height="18rem" />
  <div v-else class="hg-watch-stack">
    <div class="hg-watch-bar">
      <p>
        Where your apps connect to by themselves. An app that was broken into often gives itself
        away here.
        <span v-if="data.checkedAt" class="hg-muted"
          >Checked {{ relativeTime(data.checkedAt) }}.</span
        >
      </p>
      <BaseButton icon="restart" size="sm" label="Look now" :loading="busy" @click="look" />
    </div>
    <BaseMessage v-if="data.problem" tone="warn">{{ data.problem }}</BaseMessage>
    <p v-if="!data.apps.length" class="hg-muted">
      Nothing to show yet. Hangar looks every five minutes, at apps that are running.
    </p>
    <div class="hg-watch-grid">
      <HgPanel v-for="a in data.apps" :key="a.name" :title="a.name">
        <p class="hg-muted">
          Sending {{ speed(a.sentPerSecond) }}, receiving {{ speed(a.receivedPerSecond) }}.
          {{ a.inside }} {{ a.inside === 1 ? 'connection stays' : 'connections stay' }} inside.
        </p>
        <p v-if="!a.outside.length" class="hg-connections">No connections to the internet.</p>
        <ul v-else class="hg-connections">
          <li v-for="c in a.outside" :key="`${c.address} ${c.port}`">
            <span class="hg-watch-mono">{{ c.address }}</span>
            <span class="hg-muted">
              {{ c.service ?? 'Port' }} {{ c.port
              }}<template v-if="c.connections > 1">, {{ c.connections }} open</template></span
            >
            <span v-if="c.warning" class="hg-connection-warning">{{ c.warning }}</span>
          </li>
        </ul>
      </HgPanel>
    </div>
  </div>
</template>

<style scoped>
.hg-connections {
  list-style: none;
  margin: var(--hg-space-3) 0 0;
  padding: 0;
  display: grid;
  gap: var(--hg-space-2);
}
.hg-connections li {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0 var(--hg-space-3);
}
.hg-connection-warning {
  flex-basis: 100%;
  color: var(--hg-status-failed);
}
</style>
