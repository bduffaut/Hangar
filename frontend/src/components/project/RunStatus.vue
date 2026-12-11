<script setup lang="ts">
import { jobsCopy, type RunStatus } from '@hangar/shared'

// A run's state as a small dot and word (D65).
defineProps<{ status: RunStatus; compact?: boolean }>()
</script>

<template>
  <span class="hg-run-status" :data-status="status">
    <span class="hg-run-dot" aria-hidden="true" />
    <span :class="{ 'hg-visually-hidden': compact }">{{ jobsCopy.statuses[status] }}</span>
  </span>
</template>

<style scoped>
.hg-run-status {
  display: inline-flex;
  align-items: center;
  gap: var(--hg-space-1);
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
  white-space: nowrap;
}
.hg-run-dot {
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 50%;
  background: var(--hg-line);
}
[data-status='succeeded'] .hg-run-dot {
  background: var(--hg-status-ready);
}
[data-status='failed'] .hg-run-dot {
  background: var(--hg-status-failed);
}
[data-status='running'] .hg-run-dot {
  background: var(--hg-accent);
  animation: hg-run-pulse 1.2s ease-in-out infinite;
}
@keyframes hg-run-pulse {
  50% {
    opacity: 0.35;
  }
}
@media (prefers-reduced-motion: reduce) {
  [data-status='running'] .hg-run-dot {
    animation: none;
  }
}
</style>
