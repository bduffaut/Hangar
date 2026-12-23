<script setup lang="ts">
import type { AppBackupsView, ProjectView } from '@hangar/shared'
import { onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { api, messageOf } from '../../api/client.ts'
import { absoluteTime, formatBytes, relativeTime } from '../../lib/format.ts'
import { useSessionStore } from '../../stores/session.ts'
import { resize } from '../../lib/expand.ts'
import { BaseButton, BaseSkeleton, useConfirmAction, useNotify } from '../../ui/index.ts'
import HgPanel from '../HgPanel.vue'

// An app's backups (D68): the nights its storage was copied, and a way to go back to one.
const props = defineProps<{ project: ProjectView }>()
const session = useSessionStore()
const notify = useNotify()
const confirm = useConfirmAction()

const view = ref<AppBackupsView | null>(null)
const restoring = ref<string | null>(null)
const SHOWN = 7
const showAll = ref(false)
const list = ref<HTMLElement | null>(null)

onMounted(async () => {
  view.value = await api('appBackups', { params: { id: props.project.id } }).catch(() => null)
})

async function restore(runId: string, at: string) {
  const ok = await confirm({
    title: `Put ${props.project.name} back as it was ${absoluteTime(at)}?`,
    body: 'The app stops, everything it keeps now is replaced by that copy, and it starts again. What it saved since then is lost.',
    action: 'Restore',
    danger: true,
  })
  if (!ok) return
  restoring.value = runId
  try {
    await api('restoreApp', { params: { id: props.project.id }, body: { runId } })
    notify.success(`Restoring ${props.project.name}. It will be back in a few minutes.`)
  } catch (e) {
    notify.error(messageOf(e))
  } finally {
    restoring.value = null
  }
}
</script>

<template>
  <HgPanel
    title="Backups"
    description="The nights this app’s storage was copied. Going back replaces what it keeps now."
  >
    <BaseSkeleton v-if="!view" height="5rem" />
    <template v-else>
      <p v-if="view.volumes === 0" class="hg-muted">
        This app keeps no storage, so there is nothing to back up. Its code or image is enough to
        bring it back.
      </p>
      <p v-else-if="!view.enabled && view.points.length === 0" class="hg-muted">
        Backups are off on this computer.
        <RouterLink
          v-if="session.isAdmin"
          :to="{ name: 'settings', params: { section: 'backups' } }"
          >Turn them on in Settings</RouterLink
        >
        <template v-else>An admin can turn them on.</template>
      </p>
      <p v-else-if="view.points.length === 0" class="hg-muted">
        No copy yet. The first one is made tonight.
      </p>
      <ol v-else ref="list" class="hg-app-backups">
        <li v-for="point in showAll ? view.points : view.points.slice(0, SHOWN)" :key="point.runId">
          <div>
            <strong :title="absoluteTime(point.at)">{{ absoluteTime(point.at) }}</strong>
            <span class="hg-muted"
              >{{ relativeTime(point.at) }}, {{ formatBytes(point.bytes) }} of
              {{ point.volumes.join(', ') }}</span
            >
          </div>
          <BaseButton
            variant="ghost"
            icon="rewind"
            label="Restore"
            :loading="restoring === point.runId"
            :disabled="restoring !== null"
            @click="restore(point.runId, point.at)"
          />
        </li>
      </ol>
      <BaseButton
        v-if="!showAll && (view.points.length ?? 0) > SHOWN"
        variant="ghost"
        :label="`Show all ${view.points.length}`"
        @click="resize(list, () => (showAll = true))"
      />
    </template>
  </HgPanel>
</template>

<style scoped>
.hg-app-backups {
  display: grid;
  margin: 0;
  padding: 0;
  list-style: none;
}
.hg-app-backups li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--hg-space-3);
  padding: var(--hg-space-3) 0;
  border-top: 1px solid var(--hg-line);
}
.hg-app-backups li:first-child {
  border-top: 0;
}
.hg-app-backups div {
  display: grid;
  gap: 2px;
  min-width: 0;
  font-size: var(--hg-size-base);
}
</style>
