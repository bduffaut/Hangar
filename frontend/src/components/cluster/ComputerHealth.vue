<script setup lang="ts">
import type { ComputerView } from '@hangar/shared'
import { computed } from 'vue'
import { useClipboard } from '../../composables/useClipboard.ts'
import { relativeTime } from '../../lib/format.ts'
import { BaseButton, BaseMessage } from '../../ui/index.ts'

// Whether a computer comes back by itself (D91): when Windows and Linux last started, and whether
// each part Hangar needs is running there.
const props = defineProps<{ computer: ComputerView }>()
const health = computed(() => props.computer.health)

const PARTS: Record<string, { name: string; does: string }> = {
  tailscaled: { name: 'Tailscale', does: 'the private link between this PC and Hangar' },
  'k3s-agent': { name: 'Jobs', does: 'runs the jobs Hangar sends (k3s)' },
  'hangar-charter': {
    name: 'Hangar agent',
    does: 'tells Hangar whether someone is using the PC, and stops jobs when they are',
  },
  'hangar-terminal': {
    name: 'Terminal',
    does: 'the terminal below, and the programs kept running',
  },
}
const KEEPER = `& ([scriptblock]::Create((irm ${location.origin}/api/m/cluster/files/keeper.ps1)))`

const toClipboard = useClipboard()
const copyKeeper = () =>
  toClipboard(KEEPER, 'Copied. Paste it into PowerShell opened as administrator.')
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
      <p v-if="health.services.every((s) => s.running)" class="hg-muted">
        Every part Hangar needs on this computer is running, and each starts again by itself if it
        stops.
      </p>
      <BaseMessage v-else tone="warn">
        A part marked in red is not running. It usually starts again within seconds; if it stays
        red, open a terminal on the PC and run <code>sudo systemctl status</code> with its name.
      </BaseMessage>
      <ul class="hg-health-parts" aria-label="Parts Hangar needs on this computer">
        <li
          v-for="s in health.services"
          :key="s.name"
          :class="s.running ? 'is-up' : 'is-down'"
          :title="s.restarts ? `Started again ${s.restarts} times since Linux started` : undefined"
        >
          <span class="hg-health-dot" aria-hidden="true" />
          <strong>{{ PARTS[s.name]?.name ?? s.name }}</strong>
          <span class="hg-visually-hidden">{{ s.running ? 'running' : 'not running' }}</span>
          <span v-if="PARTS[s.name]" class="hg-muted">{{ PARTS[s.name]!.does }}</span>
          <small v-if="s.restarts" class="hg-muted"
            >· started again by itself {{ s.restarts }}
            {{ s.restarts === 1 ? 'time' : 'times' }}</small
          >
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
  display: grid;
  gap: var(--hg-space-1);
  font-size: var(--hg-size-base);
}
.hg-health-parts li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 var(--hg-space-2);
}
.hg-health-dot {
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 50%;
}
.is-up .hg-health-dot {
  background: var(--hg-status-ready);
}
.is-down strong {
  color: var(--hg-status-failed);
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
