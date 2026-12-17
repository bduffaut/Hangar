<script setup lang="ts">
import type { ProjectView } from '@hangar/shared'
import { ref } from 'vue'
import { api, messageOf } from '../../api/client.ts'
import { useProjectsStore } from '../../stores/projects.ts'
import HgPanel from '../HgPanel.vue'
import { BaseMessage, BaseSwitch } from '../../ui/index.ts'

// Visitor tracking (D59): the owner's choice for this app. The computer's Umami counts visits to
// its public addresses, with a script the proxy adds to its pages.
const props = defineProps<{ project: ProjectView }>()
const projects = useProjectsStore()

const busy = ref(false)
const error = ref<string | null>(null)
async function toggle(next: boolean) {
  busy.value = true
  error.value = null
  try {
    projects.upsert(
      await api('updateProject', {
        params: { id: props.project.id },
        body: { trackVisitors: next },
      }),
    )
  } catch (e) {
    error.value = messageOf(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <HgPanel
    v-if="project.web && project.catalogId !== 'umami'"
    title="Visitor tracking"
    description="Count the people who open this app's public addresses: how many, which pages, and where they came from. Umami adds a small script to its pages and sets no cookies."
  >
    <div class="hg-visitors-switch">
      <div class="hg-visitors-switch-row">
        <BaseSwitch
          id="visitors-switch"
          :model-value="project.trackVisitors"
          :disabled="busy"
          @update:model-value="toggle"
        />
        <label for="visitors-switch">Count visitors on its public addresses</label>
      </div>
      <p v-if="!project.hostnames.length" class="hg-muted">
        It has no public address yet, so there is nothing to count. Only public addresses are
        counted, never the private one.
      </p>
      <p v-else-if="project.visitorsTracked" class="hg-muted">
        Counting. The numbers are on the
        <RouterLink :to="{ name: 'project', params: { name: project.name, tab: 'visitors' } }"
          >Visitors</RouterLink
        >
        tab.
      </p>
      <p v-else-if="project.trackVisitors" class="hg-muted">
        Not counting yet: the
        <RouterLink :to="{ name: 'project', params: { name: project.name, tab: 'visitors' } }"
          >Visitors</RouterLink
        >
        tab says why.
      </p>
      <BaseMessage v-if="error" tone="error">{{ error }}</BaseMessage>
    </div>
  </HgPanel>
</template>

<style scoped>
.hg-visitors-switch {
  display: grid;
  gap: var(--hg-space-3);
  max-width: 36rem;
}
.hg-visitors-switch p {
  margin: 0;
  font-size: var(--hg-size-base);
}
.hg-visitors-switch-row {
  display: flex;
  align-items: center;
  gap: var(--hg-space-3);
  font-size: var(--hg-size-base);
}
</style>
