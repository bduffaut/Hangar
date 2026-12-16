<script setup lang="ts">
import type { ComputerView } from '@hangar/shared'
import { computed } from 'vue'
import { relativeTime } from '../../lib/format.ts'
import { BaseButton, BaseMessage, useNotify } from '../../ui/index.ts'

// Whether a computer comes back by itself (D91): when Windows and Linux last started, and whether
// each part Hangar needs is running there.
const props = defineProps<{ computer: ComputerView }>()
const notify = useNotify()
const health = computed(() => props.computer.health)

const NAMES: Record<string, string> = {
  tailscaled: 'Tailscale',
  'k3s-agent': 'Jobs',
  'hangar-charter': 'Hangar agent',
  'hangar-terminal': 'Terminal',
}
const KEEPER =
  'powershell -ExecutionPolicy Bypass -File C:\\ProgramData\\hangar-charter\\keeper.ps1'

async function copyKeeper() {
  try {
    await navigator.clipboard.writeText(KEEPER)
    notify.success('Copied. Paste it into PowerShell opened as administrator.')
  } catch {
    notify.error('This browser did not allow copying. Select the command and copy it yourself.')
  }
}
</script>

<template>
  <div class="hg-health">
    <p v-if="!health" class="hg-muted">
      No health report yet. Computers set up before the terminal arrived send one after you run
      their setup command again.
    </p>
    <template v-else>
      <p class="hg-muted">
        <template v-if="health.windowsStartedAt"
          >Windows started {{ relativeTime(health.windowsStartedAt) }}. </template
        ><template v-if="health.linuxStartedAt"
          >Linux started {{ relativeTime(health.linuxStartedAt) }}.</template
        >
      </p>
      <ul class="hg-health-parts" aria-label="Parts Hangar needs on this computer">
        <li
          v-for="s in health.services"
          :key="s.name"
          :class="s.running ? 'is-up' : 'is-down'"
          :title="s.restarts ? `Started again ${s.restarts} times since Linux started` : undefined"
        >
          <span class="hg-health-dot" aria-hidden="true" />
          {{ NAMES[s.name] ?? s.name }}
          <span class="hg-visually-hidden">{{ s.running ? 'running' : 'not running' }}</span>
          <small v-if="s.restarts">↻{{ s.restarts }}</small>
        </li>
      </ul>
      <BaseMessage v-if="health.startsWithWindows === false" tone="warn" class="hg-health-keeper">
        Linux does not start with Windows yet, so after an update or a power cut this PC stays
        offline until someone signs in. Run this once in PowerShell opened as administrator:
        <code>{{ KEEPER }}</code>
        <BaseButton size="sm" icon="copy" label="Copy" @click="copyKeeper" />
      </BaseMessage>
    </template>
  </div>
</template>

<style scoped>
.hg-health {
  display: grid;
  gap: var(--hg-space-2);
}
.hg-health p {
  margin: 0;
}
.hg-health-parts {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-wrap: wrap;
  gap: var(--hg-space-2);
}
.hg-health-parts li {
  display: inline-flex;
  align-items: center;
  gap: var(--hg-space-1);
  padding: 2px var(--hg-space-2);
  border: 1px solid var(--hg-line);
  border-radius: 999px;
  font-size: var(--hg-size-xs);
}
.hg-health-dot {
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 50%;
}
.is-up .hg-health-dot {
  background: var(--hg-status-ready);
}
.is-down {
  border-color: var(--hg-status-failed);
}
.is-down .hg-health-dot {
  background: var(--hg-status-failed);
}
.hg-health-keeper :deep(.p-message-text) {
  display: grid;
  gap: var(--hg-space-2);
  justify-items: start;
}
.hg-health-keeper code {
  overflow-wrap: anywhere;
}
</style>
