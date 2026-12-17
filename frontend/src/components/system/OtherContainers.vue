<script setup lang="ts">
import { type OtherContainer, computerCopy } from '@hangar/shared'
import { onMounted, ref } from 'vue'
import { api } from '../../api/client.ts'
import { formatBytes } from '../../lib/format.ts'
import { BaseSkeleton } from '../../ui/index.ts'
import HgPanel from '../HgPanel.vue'

// Containers on this computer that Hangar did not start (phase 5): read only, so nobody wonders
// what is using the memory, and nobody thinks Hangar manages them.
const containers = ref<OtherContainer[] | null>(null)
onMounted(async () => {
  containers.value = await api('otherContainers').catch(() => [])
})
</script>

<template>
  <HgPanel :title="computerCopy.othersTitle" :description="computerCopy.othersMeaning">
    <BaseSkeleton v-if="!containers" height="5rem" />
    <p v-else-if="containers.length === 0" class="hg-others-none">{{ computerCopy.othersNone }}</p>
    <ul v-else class="hg-others">
      <li v-for="c in containers" :key="c.name" :class="{ 'is-stopped': !c.running }">
        <span class="hg-others-dot" aria-hidden="true" />
        <div class="hg-others-name">
          <strong>{{ c.name }}</strong>
          <span>{{ c.image }}</span>
        </div>
        <div class="hg-others-use">
          <span v-if="c.running && c.cpuPercent !== null">{{ c.cpuPercent.toFixed(1) }}% CPU</span>
          <span v-if="c.running && c.memoryBytes !== null">{{ formatBytes(c.memoryBytes) }}</span>
          <span v-if="!c.running">{{ c.status }}</span>
          <span class="hg-visually-hidden">{{
            c.running ? computerCopy.running : computerCopy.stopped
          }}</span>
        </div>
      </li>
    </ul>
  </HgPanel>
</template>

<style scoped>
.hg-others-none {
  margin: 0;
  font-size: var(--hg-size-base);
  color: var(--hg-ink-muted);
}
.hg-others {
  display: grid;
  margin: 0;
  padding: 0;
  list-style: none;
}
.hg-others li {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--hg-space-3);
  padding: var(--hg-space-3) 0;
  border-top: 1px solid var(--hg-line);
  font-size: var(--hg-size-base);
}
.hg-others li:first-child {
  border-top: 0;
}
.hg-others-dot {
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 50%;
  background: var(--hg-status-ready);
}
.is-stopped .hg-others-dot {
  background: color-mix(in srgb, var(--hg-ink) 30%, transparent);
}
.hg-others-name {
  display: grid;
  min-width: 0;
}
.hg-others-name span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--hg-mono);
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
}
.hg-others-use {
  display: flex;
  gap: var(--hg-space-3);
  font-variant-numeric: tabular-nums;
  color: var(--hg-ink-muted);
  font-size: var(--hg-size-xs);
}
</style>
