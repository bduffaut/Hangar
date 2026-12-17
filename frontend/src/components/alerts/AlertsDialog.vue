<script setup lang="ts">
import { type AlertKind, alertsCopy } from '@hangar/shared'
import { ref, watch } from 'vue'
import { useAlerts } from '../../composables/useAlerts.ts'
import { useNow } from '../../composables/useNow.ts'
import { absoluteTime, relativeTime } from '../../lib/format.ts'
import { BaseButton, BaseDialog, BaseIcon, type IconName } from '../../ui/index.ts'

// The list behind the bell: newest first. Opening it marks everything read, but what was new when
// it opened keeps its mark until it closes, so the eye can still find it.
const visible = defineModel<boolean>('visible', { default: false })
const { alerts, markAllRead } = useAlerts()
const now = useNow(30_000)
const newOnOpen = ref(new Set<string>())

watch(
  visible,
  (open) => {
    if (!open) return
    newOnOpen.value = new Set(alerts.value.filter((a) => !a.readAt).map((a) => a.id))
    void markAllRead()
  },
  { immediate: true },
)

const look: Record<AlertKind, { icon: IconName; tone: 'bad' | 'warn' | 'good' }> = {
  deploy_failed: { icon: 'rocket', tone: 'bad' },
  job_failed: { icon: 'terminal', tone: 'bad' },
  app_down: { icon: 'alert', tone: 'bad' },
  app_recovered: { icon: 'check', tone: 'good' },
  disk_nearly_full: { icon: 'database', tone: 'warn' },
  temperature_high: { icon: 'server', tone: 'warn' },
  backup_failed: { icon: 'cloud', tone: 'bad' },
  config_invalid: { icon: 'settings', tone: 'bad' },
  security_finding: { icon: 'radar', tone: 'bad' },
}
</script>

<template>
  <BaseDialog v-model:visible="visible" :title="alertsCopy.title" width="30rem">
    <p v-if="alerts.length === 0" class="hg-alerts-none">{{ alertsCopy.none }}</p>
    <ol v-else class="hg-alerts">
      <li
        v-for="alert in alerts"
        :key="alert.id"
        class="hg-alert"
        :class="[`is-${look[alert.kind].tone}`, { 'is-new': newOnOpen.has(alert.id) }]"
      >
        <span class="hg-alert-icon" aria-hidden="true">
          <BaseIcon :name="look[alert.kind].icon" :size="16" />
        </span>
        <div class="hg-alert-text">
          <strong>{{ alert.title }}</strong>
          <span v-if="alert.body">{{ alert.body }}</span>
          <span class="hg-alert-meta">
            <time :datetime="alert.createdAt" :title="absoluteTime(alert.createdAt)">{{
              relativeTime(alert.createdAt, now)
            }}</time>
            <RouterLink
              v-if="alert.projectName"
              :to="{ name: 'project', params: { name: alert.projectName } }"
              @click="visible = false"
              >{{ alertsCopy.openApp }}</RouterLink
            >
          </span>
        </div>
      </li>
    </ol>
    <template #footer>
      <RouterLink class="hg-alerts-settings" :to="{ name: 'account' }" @click="visible = false">
        {{ alertsCopy.settingsTitle }}
      </RouterLink>
      <BaseButton variant="secondary" label="Close" @click="visible = false" />
    </template>
  </BaseDialog>
</template>

<style scoped>
.hg-alerts-none {
  margin: 0;
  color: var(--hg-ink-muted);
  font-size: var(--hg-size-base);
}
.hg-alerts {
  display: grid;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
  max-height: min(28rem, 60vh);
  overflow-y: auto;
}
.hg-alert {
  --tone: var(--hg-status-failed);
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: var(--hg-space-3);
  padding: var(--hg-space-3);
  border-radius: var(--hg-radius-md);
}
.hg-alert.is-warn {
  --tone: var(--hg-caution);
}
.hg-alert.is-good {
  --tone: var(--hg-status-ready);
}
.hg-alert.is-new {
  background: color-mix(in srgb, var(--tone) 8%, transparent);
}
.hg-alert-icon {
  display: grid;
  place-items: center;
  width: 2rem;
  height: 2rem;
  border-radius: 50%;
  color: var(--tone);
  background: color-mix(in srgb, var(--tone) 14%, transparent);
}
.hg-alert-text {
  display: grid;
  gap: 2px;
  font-size: var(--hg-size-base);
}
.hg-alert-text strong {
  font-weight: 600;
}
.hg-alert-text > span:not(.hg-alert-meta) {
  color: var(--hg-ink-muted);
}
.hg-alert-meta {
  display: flex;
  gap: var(--hg-space-3);
  margin-top: 2px;
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
}
.hg-alerts-settings {
  margin-right: auto;
  align-self: center;
  font-size: var(--hg-size-base);
}
</style>
