<script setup lang="ts">
import type { ProjectView } from '@hangar/shared'
import { computed, ref } from 'vue'
import { api, messageOf } from '../../api/client.ts'
import { useProjectsStore } from '../../stores/projects.ts'
import HgPanel from '../HgPanel.vue'
import { BaseMessage, BaseSwitch } from '../../ui/index.ts'

// Preview deploys (D73): each pull request from a branch of this app's repository gets an app of
// its own, built from that branch, until the pull request closes.
const props = defineProps<{ project: ProjectView }>()
const projects = useProjectsStore()

const previews = computed(() => projects.projects.filter((p) => p.preview?.of === props.project.id))

const busy = ref(false)
const error = ref<string | null>(null)
async function toggle(next: boolean) {
  busy.value = true
  error.value = null
  try {
    projects.upsert(
      await api('updateProject', { params: { id: props.project.id }, body: { previews: next } }),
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
    v-if="project.kind === 'source' && !project.preview"
    title="Pull request previews"
    description="Each pull request from a branch of this repository gets its own app, built from that branch with this app's variables and empty storage. It goes away when the pull request closes. Pull requests from forks get none."
  >
    <div class="hg-previews">
      <div class="hg-previews-row">
        <BaseSwitch
          id="previews-switch"
          :model-value="project.previews"
          :disabled="busy"
          @update:model-value="toggle"
        />
        <label for="previews-switch">Make a preview for each pull request</label>
      </div>
      <p v-if="project.previews && project.triggerMode !== 'webhook'" class="hg-muted">
        Previews come from the GitHub webhook, so set New commits to GitHub webhook above for them
        to start.
      </p>
      <p v-else-if="project.previews" class="hg-muted">
        The webhook needs the Pull requests event as well as Pushes. Hangar asks for both when it
        sets the webhook up for you.
      </p>
      <ul v-if="previews.length" class="hg-previews-list">
        <li v-for="p in previews" :key="p.id">
          <RouterLink :to="{ name: 'project', params: { name: p.name } }">{{ p.name }}</RouterLink>
          <span class="hg-muted">pull request #{{ p.preview?.number }}</span>
        </li>
      </ul>
      <BaseMessage v-if="error" tone="error">{{ error }}</BaseMessage>
    </div>
  </HgPanel>
</template>

<style scoped>
.hg-previews {
  display: grid;
  gap: var(--hg-space-3);
  max-width: 36rem;
}
.hg-previews p {
  margin: 0;
  font-size: var(--hg-size-base);
}
.hg-previews-row {
  display: flex;
  align-items: center;
  gap: var(--hg-space-3);
  font-size: var(--hg-size-base);
}
.hg-previews-list {
  display: grid;
  gap: var(--hg-space-2);
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: var(--hg-size-base);
}
.hg-previews-list li {
  display: flex;
  align-items: baseline;
  gap: var(--hg-space-3);
}
</style>
