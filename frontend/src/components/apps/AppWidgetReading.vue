<script setup lang="ts">
import type { AppWidgetReading } from '@hangar/shared'
import { computed } from 'vue'
import { formatBytes } from '../../lib/format.ts'

// One app widget's reading (D74), drawn the same on the home screen and in the app's settings.
const props = defineProps<{ reading: AppWidgetReading }>()

const count = (n: number) => n.toLocaleString()

const monitors = computed(() => {
  if (props.reading.kind !== 'uptime-kuma') return []
  const order = { down: 0, pending: 1, maintenance: 2, up: 3 }
  return [...props.reading.monitors].sort((a, b) => order[a.state] - order[b.state])
})
const down = computed(() => monitors.value.filter((m) => m.state === 'down').length)
</script>

<template>
  <div class="hg-app-reading">
    <template v-if="reading.kind === 'jellyfin'">
      <p v-if="!reading.playing.length" class="hg-muted hg-app-reading-line">
        Nothing playing{{ reading.sessions ? `, ${reading.sessions} signed in` : '' }}.
      </p>
      <ul v-else class="hg-app-reading-list">
        <li v-for="(p, i) in reading.playing" :key="i" class="hg-playing">
          <div class="hg-playing-head">
            <span class="hg-playing-title">
              <template v-if="p.series">{{ p.series }} · </template>{{ p.title }}
            </span>
            <span class="hg-muted">{{ p.paused ? 'paused, ' : '' }}{{ p.user }}</span>
          </div>
          <div v-if="p.progress !== null" class="hg-playing-bar" aria-hidden="true">
            <span :style="{ width: `${Math.round(p.progress * 100)}%` }" />
          </div>
        </li>
      </ul>
    </template>

    <dl v-else-if="reading.kind === 'immich'" class="hg-app-reading-figures">
      <div>
        <dt>Photos</dt>
        <dd>{{ count(reading.photos) }}</dd>
      </div>
      <div>
        <dt>Videos</dt>
        <dd>{{ count(reading.videos) }}</dd>
      </div>
      <div v-if="reading.usageBytes !== null">
        <dt>Space</dt>
        <dd>{{ formatBytes(reading.usageBytes) }}</dd>
      </div>
    </dl>

    <template v-else-if="reading.kind === 'home-assistant'">
      <ul v-if="reading.entities.length" class="hg-app-reading-list">
        <li v-for="e in reading.entities" :key="e.id" class="hg-app-reading-row">
          <span>{{ e.name }}</span>
          <span class="hg-app-reading-value" :class="{ 'is-on': e.state === 'on' }">
            {{ e.state }}<template v-if="e.unit"> {{ e.unit }}</template>
          </span>
        </li>
      </ul>
      <p v-else class="hg-app-reading-line">
        <strong>{{ reading.lightsOn }}</strong>
        {{ reading.lightsOn === 1 ? 'light' : 'lights' }} on
        <span class="hg-muted">across {{ count(reading.total) }} entities</span>
      </p>
    </template>

    <template v-else-if="reading.kind === 'uptime-kuma'">
      <p class="hg-app-reading-line">
        <template v-if="!monitors.length"><span class="hg-muted">No monitors yet.</span></template>
        <template v-else-if="down">
          <strong class="is-down">{{ down }} down</strong>
          <span class="hg-muted"> of {{ monitors.length }}</span>
        </template>
        <template v-else>
          <strong class="is-up">All {{ monitors.length }} up</strong>
        </template>
      </p>
      <ul v-if="monitors.length" class="hg-app-reading-list">
        <li v-for="m in monitors.slice(0, 8)" :key="m.name" class="hg-app-reading-row">
          <span class="hg-monitor"
            ><span class="hg-dot" :class="`is-${m.state}`" />{{ m.name }}</span
          >
          <span class="hg-muted">{{ m.state }}</span>
        </li>
      </ul>
    </template>
  </div>
</template>

<style scoped>
.hg-app-reading {
  display: grid;
  gap: var(--hg-space-3);
  font-size: var(--hg-size-sm);
}
.hg-app-reading-line {
  margin: 0;
}
.hg-app-reading-list {
  display: grid;
  gap: var(--hg-space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}
.hg-app-reading-row {
  display: flex;
  justify-content: space-between;
  gap: var(--hg-space-3);
  min-width: 0;
}
.hg-app-reading-row > :first-child {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hg-app-reading-value {
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.hg-app-reading-value.is-on {
  color: var(--hg-status-ready);
}
.hg-playing {
  display: grid;
  gap: var(--hg-space-1);
}
.hg-playing-head {
  display: flex;
  justify-content: space-between;
  gap: var(--hg-space-3);
}
.hg-playing-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hg-playing-bar {
  height: 3px;
  border-radius: 2px;
  background: var(--hg-line);
  overflow: hidden;
}
.hg-playing-bar span {
  display: block;
  height: 100%;
  background: var(--hg-accent);
  transition: width var(--hg-motion-base) var(--hg-motion-easing);
}
.hg-app-reading-figures {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(5.5rem, 1fr));
  gap: var(--hg-space-3);
  margin: 0;
}
.hg-app-reading-figures dt {
  color: var(--hg-ink-muted);
  font-size: var(--hg-size-xs);
}
.hg-app-reading-figures dd {
  margin: 0;
  font-size: var(--hg-size-lg);
  font-weight: var(--hg-weight-semibold);
  font-variant-numeric: tabular-nums;
}
.hg-monitor {
  display: inline-flex;
  align-items: center;
  gap: var(--hg-space-2);
}
.hg-dot {
  flex: none;
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 50%;
  background: var(--hg-status-cancelled);
}
.hg-dot.is-up {
  background: var(--hg-status-ready);
}
.hg-dot.is-down {
  background: var(--hg-status-failed);
}
.hg-dot.is-pending {
  background: var(--hg-caution);
}
.is-up {
  color: var(--hg-status-ready);
}
.is-down {
  color: var(--hg-status-failed);
}
</style>
