<script setup lang="ts">
import { type DeploymentStatus, parkedCopy, statusCopy } from '@hangar/shared'
import { computed } from 'vue'
import BaseIcon, { type IconName } from '../ui/BaseIcon.vue'

// A deploy status: one icon and one semantic color for each status, everywhere (D94), its label,
// and the plain meaning on hover and for screen readers. `parked` is an app stopped by hand,
// whatever its last deploy did.
const props = defineProps<{ status: DeploymentStatus | 'parked'; size?: 'sm' | 'md' }>()
const copy = computed(() => (props.status === 'parked' ? parkedCopy : statusCopy[props.status]))
const inProgress = computed(() => ['building', 'deploying'].includes(props.status))
const ICONS: Record<DeploymentStatus | 'parked', IconName> = {
  queued: 'clock',
  building: 'progress',
  deploying: 'progress',
  ready: 'check-circle',
  failed: 'x-circle',
  cancelled: 'minus-circle',
  parked: 'stop-circle',
}
</script>

<template>
  <span
    v-hint.top="copy.meaning"
    tabindex="0"
    class="hg-status"
    :class="[`is-${status}`, size === 'sm' && 'is-small']"
    :data-status="status"
  >
    <BaseIcon :name="ICONS[status]" class="hg-status-icon" :class="{ 'is-spinning': inProgress }" />
    <span>{{ copy.label }}</span>
    <span class="hg-visually-hidden">: {{ copy.meaning }}</span>
  </span>
</template>

<style scoped>
.hg-status {
  --tone: var(--hg-status-queued);
  display: inline-flex;
  align-items: center;
  gap: var(--hg-space-1);
  padding: 0.125rem var(--hg-space-2);
  border-radius: var(--hg-radius-pill);
  background: color-mix(in srgb, var(--tone) 14%, transparent);
  color: var(--hg-ink);
  font-size: var(--hg-size-sm);
  font-weight: var(--hg-weight-medium);
  white-space: nowrap;
}
.is-small {
  padding: 0 var(--hg-space-2);
  font-size: var(--hg-size-xs);
}
.is-building {
  --tone: var(--hg-status-building);
}
.is-deploying {
  --tone: var(--hg-status-deploying);
}
.is-ready {
  --tone: var(--hg-status-ready);
}
.is-failed {
  --tone: var(--hg-status-failed);
}
.is-cancelled,
.is-parked {
  --tone: var(--hg-status-cancelled);
}
.hg-status-icon {
  width: 1em;
  height: 1em;
  color: var(--tone);
  flex: none;
}
.is-spinning {
  animation: hg-status-spin 1.2s linear infinite;
}
@keyframes hg-status-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
