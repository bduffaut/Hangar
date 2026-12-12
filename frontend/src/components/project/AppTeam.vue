<script setup lang="ts">
import { type MyTeamView, type ProjectView, teamsCopy } from '@hangar/shared'
import { computed, onMounted, ref } from 'vue'
import { api, messageOf } from '../../api/client.ts'
import { useProjectsStore } from '../../stores/projects.ts'
import { useSessionStore } from '../../stores/session.ts'
import { BaseMessage, BaseSelect, useNotify } from '../../ui/index.ts'
import HgPanel from '../HgPanel.vue'

// Sharing an app with a team (D85). Only its owner chooses; a teammate sees whose app it is.
const props = defineProps<{ project: ProjectView }>()
const projects = useProjectsStore()
const session = useSessionStore()
const notify = useNotify()

const isOwner = computed(() => props.project.owner.id === session.session?.user.id)
const teams = ref<MyTeamView[] | null>(null)
const busy = ref(false)
const error = ref<string | null>(null)

onMounted(async () => {
  if (!isOwner.value) return
  try {
    teams.value = await api('myTeams')
  } catch (e) {
    error.value = messageOf(e)
  }
})

const NONE = 'none'
const options = computed(() => [
  { label: teamsCopy.notShared, value: NONE },
  ...(teams.value ?? []).map((t) => ({ label: t.name, value: t.id })),
])

async function choose(value: string | null | undefined) {
  const teamId = value && value !== NONE ? value : null
  busy.value = true
  error.value = null
  try {
    const updated = await api('setProjectTeam', {
      params: { id: props.project.id },
      body: { teamId },
    })
    projects.upsert(updated)
    notify.success(teamsCopy.saved(updated.team?.name ?? null))
  } catch (e) {
    error.value = messageOf(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <HgPanel
    v-if="!isOwner || (teams && (teams.length > 0 || project.team))"
    :title="teamsCopy.shareTitle"
    :description="isOwner ? teamsCopy.shareMeaning : undefined"
  >
    <BaseMessage v-if="error" tone="error">{{ error }}</BaseMessage>
    <p v-if="!isOwner" class="hg-muted">
      {{ teamsCopy.sharedBy(project.owner.username, project.team?.name ?? '') }}.
      {{ teamsCopy.ownerOnly(project.owner.username) }}
    </p>
    <BaseSelect
      v-else
      id="app-team"
      :model-value="project.team?.id ?? NONE"
      :options="options"
      aria-label="Share with a team"
      :disabled="busy"
      @update:model-value="choose"
    />
  </HgPanel>
</template>
