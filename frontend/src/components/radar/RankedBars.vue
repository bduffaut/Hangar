<script setup lang="ts">
import { computed } from 'vue'
import { count } from '../../lib/watch.ts'

// A short list, biggest first, each with a thin bar and its number. The number is always written,
// so the bar only helps the eye.
const props = defineProps<{
  rows: { key: string; name: string; value: number; note?: string; mono?: boolean }[]
  empty: string
}>()
const top = computed(() => Math.max(1, ...props.rows.map((r) => r.value)))
</script>

<template>
  <p v-if="!rows.length" class="hg-muted">{{ empty }}</p>
  <ul v-else class="hg-ranked">
    <li v-for="r in rows" :key="r.key">
      <span class="hg-ranked-name" :class="{ 'hg-watch-mono': r.mono }">{{ r.name }}</span>
      <span class="hg-data">{{ count(r.value) }}</span>
      <span class="hg-ranked-track" aria-hidden="true"
        ><span :style="{ width: `${Math.max(1, (r.value / top) * 100)}%` }"
      /></span>
      <span v-if="r.note" class="hg-muted hg-ranked-note">{{ r.note }}</span>
    </li>
  </ul>
</template>

<style scoped>
.hg-ranked {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: var(--hg-space-3);
}
.hg-ranked li {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: var(--hg-space-1) var(--hg-space-3);
  align-items: baseline;
}
.hg-ranked-name {
  min-width: 0;
  overflow-wrap: anywhere;
}
.hg-ranked-track,
.hg-ranked-note {
  grid-column: 1 / -1;
}
.hg-ranked-note {
  font-size: var(--hg-size-sm);
}
.hg-ranked-track {
  height: 4px;
  border-radius: 2px;
  background: var(--hg-raised);
}
.hg-ranked-track span {
  display: block;
  height: 100%;
  border-radius: 2px;
  background: var(--hg-series-2);
}
</style>
