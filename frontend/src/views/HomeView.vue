<script setup lang="ts">
import { dashboardCopy, deckCopy, navCopy } from '@hangar/shared'
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import DashboardBoard from '../components/dashboard/DashboardBoard.vue'
import FlightDeck from '../components/FlightDeck.vue'
import PageHeader from '../components/PageHeader.vue'
import { useMachine } from '../composables/useMachine.ts'
import { useDocumentTitle } from '../composables/useDocumentTitle.ts'
import { useHelp } from '../composables/useHelp.ts'
import { useTour } from '../composables/useTour.ts'
import { isDemo } from '../demo/mode.ts'
import { useDashboardLayout } from '../dashboard/index.ts'
import { formatUptime } from '../lib/format.ts'
import { useLiveStore } from '../stores/live.ts'
import { useMetricsStore } from '../stores/metrics.ts'
import { useProjectsStore } from '../stores/projects.ts'
import { useSessionStore } from '../stores/session.ts'
import { BaseButton, BaseSkeleton, useConfirmAction, useNotify } from '../ui/index.ts'

useDocumentTitle(navCopy.overview)
const projects = useProjectsStore()
const tour = useTour()
const notify = useNotify()
const confirm = useConfirmAction()
const layout = useDashboardLayout()
const board = useTemplateRef<InstanceType<typeof DashboardBoard>>('board')
const editing = ref(false)

const session = useSessionStore()
const live = useLiveStore()
const metrics = useMetricsStore()

// The page is named after the machine, like a tower after its airfield. Its name and system are
// for admins; members see the server's generic name.
const info = useMachine(session.isAdmin)
const name = computed(() => info.value?.hostname ?? navCopy.thisServer)
const system = computed(() => info.value?.os ?? null)
const uptime = computed(() => {
  const host = metrics.latest?.host
  return host ? `Up for ${formatUptime(host.uptimeSeconds)}` : null
})

onMounted(async () => {
  await Promise.all([layout.load(), projects.ensureLoaded().catch(() => {})])
  // The sample hangar has its guided tour; a real server opens the tutorials once instead.
  if (isDemo()) tour.startIfNew()
  else useHelp().showTutorialsIfNew()
})

async function finish() {
  editing.value = false
  await layout.saveNow().catch(() => notify.error('The layout was not saved', 'Try again.'))
}
async function reset() {
  if (await confirm({ ...dashboardCopy.resetConfirm })) layout.reset()
}
// Leaving mid-customization keeps the changes, like pressing Done.
onBeforeRouteLeave(() => {
  if (editing.value) void finish()
})
onBeforeUnmount(() => {
  if (editing.value) void layout.saveNow().catch(() => {})
})
</script>

<template>
  <PageHeader help="overview" :title="name">
    <template #meta>
      <span class="hg-home-status" :class="{ 'is-offline': !live.connected }" role="status">
        <span class="hg-live-dot" :class="{ 'is-off': !live.connected }" aria-hidden="true" />
        {{ live.connected ? 'Online' : deckCopy.offline }}
      </span>
      <span v-if="system" class="hg-muted hg-home-fact">{{ system }}</span>
      <span v-if="uptime" class="hg-muted hg-home-fact">{{ uptime }}</span>
    </template>
    <template #actions>
      <div v-if="!editing" class="hg-home-actions">
        <BaseButton
          variant="ghost"
          icon="layout"
          class="hg-home-customize"
          :label="dashboardCopy.customize"
          :aria-label="dashboardCopy.customize"
          data-tour="customize"
          :disabled="!layout.loaded.value"
          @click="editing = true"
        />
        <!-- One way to add something: the chooser (D94). -->
        <RouterLink v-slot="{ navigate }" :to="{ name: 'add' }" custom>
          <BaseButton
            variant="primary"
            icon="plus"
            :label="navCopy.addApp"
            data-tour="new-project"
            @click="navigate"
          />
        </RouterLink>
      </div>
      <div v-else class="hg-home-actions" role="toolbar" aria-label="Customize the home screen">
        <BaseButton
          v-hint.bottom="dashboardCopy.undo"
          variant="ghost"
          size="sm"
          icon="undo"
          :aria-label="dashboardCopy.undo"
          :disabled="!board?.canUndo"
          @click="board?.undo()"
        />
        <BaseButton
          v-hint.bottom="dashboardCopy.redo"
          variant="ghost"
          size="sm"
          icon="redo"
          :aria-label="dashboardCopy.redo"
          :disabled="!board?.canRedo"
          @click="board?.redo()"
        />
        <BaseButton variant="ghost" :label="dashboardCopy.reset" @click="reset" />
        <BaseButton variant="primary" icon="check" :label="dashboardCopy.done" @click="finish" />
      </div>
    </template>
  </PageHeader>

  <FlightDeck />

  <div v-if="!layout.loaded.value" class="hg-home-loading" aria-busy="true">
    <BaseSkeleton height="4rem" />
    <BaseSkeleton height="12rem" />
  </div>
  <DashboardBoard
    v-else
    ref="board"
    v-model="layout.widgets.value"
    :editing="editing"
    @changed="layout.save()"
  />
</template>

<style scoped>
.hg-home-status {
  display: inline-flex;
  align-items: center;
  gap: var(--hg-space-2);
  font-size: var(--hg-size-base);
}
.hg-home-fact {
  font-size: var(--hg-size-base);
}
.hg-home-status.is-offline {
  color: var(--hg-caution);
}
.hg-home-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--hg-space-2);
}
/* On a phone the two buttons stay on one line: Customize shows only its icon. */
@media (max-width: 40rem) {
  .hg-home-actions {
    flex-wrap: nowrap;
  }
  .hg-home-customize :deep(.p-button-label) {
    display: none;
  }
}
.hg-home-loading {
  display: grid;
  gap: var(--hg-space-4);
}
</style>
