<script setup lang="ts">
import { type QuotaView, quotaCopy } from '@hangar/shared'
import { computed, onMounted, ref } from 'vue'
import { api } from '../../api/client.ts'
import { formatBytes } from '../../lib/format.ts'
import HgPanel from '../HgPanel.vue'

// What a member's account may use and what it uses now (D64). Hidden when there are no limits.
const view = ref<QuotaView | null>(null)
onMounted(async () => {
  view.value = await api('myQuota').catch(() => null)
})
const rows = computed(() => {
  const v = view.value
  if (!v) return []
  const gb = (mb: number) => `${+(mb / 1024).toFixed(1)} GB`
  return [
    {
      label: quotaCopy.apps,
      text: quotaCopy.of(String(v.usage.apps), v.limits.apps?.toString() ?? null),
      fill: v.limits.apps ? v.usage.apps / v.limits.apps : null,
    },
    {
      label: quotaCopy.memory,
      text: quotaCopy.of(
        gb(v.usage.memoryMb),
        v.limits.memoryMb === null ? null : gb(v.limits.memoryMb),
      ),
      fill: v.limits.memoryMb ? v.usage.memoryMb / v.limits.memoryMb : null,
    },
    {
      label: quotaCopy.storage,
      text: quotaCopy.of(
        formatBytes(v.usage.storageBytes),
        v.limits.storageGb === null ? null : `${v.limits.storageGb} GB`,
      ),
      fill: v.limits.storageGb ? v.usage.storageBytes / (v.limits.storageGb * 1024 ** 3) : null,
    },
  ]
})
const limited = computed(() => rows.value.some((r) => r.fill !== null))
</script>

<template>
  <HgPanel v-if="limited" :title="quotaCopy.yours">
    <dl class="hg-limits">
      <div v-for="r in rows" :key="r.label">
        <dt>{{ r.label }}</dt>
        <dd>{{ r.text }}</dd>
        <span
          v-if="r.fill !== null"
          class="hg-limits-meter"
          :class="{ 'is-full': r.fill >= 0.9 }"
          :style="{ '--fill': Math.min(1, r.fill) }"
        />
      </div>
    </dl>
  </HgPanel>
</template>

<style scoped>
.hg-limits {
  display: grid;
  gap: var(--hg-space-3);
  margin: 0;
}
.hg-limits div {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 4px var(--hg-space-3);
}
.hg-limits dt {
  color: var(--hg-ink-muted);
  font-size: var(--hg-size-sm);
}
.hg-limits dd {
  margin: 0;
  font-size: var(--hg-size-base);
  font-variant-numeric: tabular-nums;
}
.hg-limits-meter {
  grid-column: 1 / -1;
  height: 3px;
  border-radius: 2px;
  background:
    linear-gradient(
      90deg,
      var(--meter) calc(var(--fill) * 100%),
      transparent calc(var(--fill) * 100%)
    ),
    var(--hg-line);
  --meter: var(--hg-accent);
}
.hg-limits-meter.is-full {
  --meter: var(--hg-caution);
}
</style>
