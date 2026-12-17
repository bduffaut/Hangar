<script setup lang="ts">
import { type TeamView, teamsCopy, type UserView } from '@hangar/shared'
import { onMounted, ref } from 'vue'
import { api, messageOf } from '../../api/client.ts'
import {
  BaseButton,
  BaseField,
  BaseInput,
  BaseMessage,
  BaseSkeleton,
  useConfirmAction,
  useNotify,
} from '../../ui/index.ts'
import HgPanel from '../HgPanel.vue'

// Admins make teams and pick who is on them (D85); owners then share apps with a team.
const props = defineProps<{ users: UserView[] | null }>()

const teams = ref<TeamView[] | null>(null)
/** The team being made (id null) or edited. */
const draft = ref<{ id: string | null; name: string; memberIds: string[] } | null>(null)
const busy = ref(false)
const error = ref<string | null>(null)
const notify = useNotify()
const confirm = useConfirmAction()

async function load() {
  try {
    teams.value = await api('listTeams')
  } catch (e) {
    error.value = messageOf(e)
  }
}
onMounted(load)
defineExpose({ load })

function startNew() {
  draft.value = { id: null, name: '', memberIds: [] }
}
function startEdit(team: TeamView) {
  draft.value = { id: team.id, name: team.name, memberIds: team.members.map((m) => m.id) }
}

async function save() {
  if (!draft.value) return
  busy.value = true
  error.value = null
  const { id, name, memberIds } = draft.value
  try {
    if (id) await api('updateTeam', { params: { id }, body: { name, memberIds } })
    else await api('createTeam', { body: { name, memberIds } })
    draft.value = null
    await load()
  } catch (e) {
    error.value = messageOf(e)
  } finally {
    busy.value = false
  }
}

async function remove(team: TeamView) {
  if (!(await confirm({ ...teamsCopy.deleteConfirm(team.name, team.appCount), danger: true }))) {
    return
  }
  try {
    await api('deleteTeam', { params: { id: team.id } })
    await load()
  } catch (e) {
    notify.error(messageOf(e))
  }
}
</script>

<template>
  <HgPanel :title="teamsCopy.title" :description="teamsCopy.meaning">
    <div class="hg-teams">
      <BaseMessage v-if="error" tone="error">{{ error }}</BaseMessage>
      <BaseSkeleton v-if="!teams" height="4rem" />
      <template v-else>
        <ul v-if="teams.length" class="hg-teams-list">
          <li v-for="team in teams" :key="team.id" :data-team="team.name">
            <div class="hg-teams-who">
              <strong>{{ team.name }}</strong>
              <span class="hg-muted">
                {{ teamsCopy.people(team.members.length) }} ·
                {{ teamsCopy.apps(team.appCount) }}
              </span>
              <span class="hg-teams-members">
                {{ team.members.map((m) => m.username).join(', ') }}
              </span>
            </div>
            <div class="hg-teams-actions">
              <BaseButton
                size="sm"
                variant="ghost"
                :label="teamsCopy.edit"
                :disabled="busy"
                @click="startEdit(team)"
              />
              <BaseButton
                size="sm"
                variant="ghost"
                icon="x"
                :aria-label="`Delete ${team.name}`"
                :disabled="busy"
                @click="remove(team)"
              />
            </div>
          </li>
        </ul>
        <p v-else-if="!draft" class="hg-muted">{{ teamsCopy.none }}</p>
      </template>

      <form v-if="draft" class="hg-teams-form" @submit.prevent="save">
        <BaseField :label="teamsCopy.name" for="team-name">
          <BaseInput id="team-name" v-model="draft.name" />
        </BaseField>
        <fieldset class="hg-teams-pick">
          <legend>{{ teamsCopy.members }}</legend>
          <label v-for="user in props.users ?? []" :key="user.id" class="hg-teams-check">
            <input v-model="draft.memberIds" type="checkbox" :value="user.id" />
            <span>{{ user.username }}</span>
          </label>
        </fieldset>
        <div class="hg-teams-row">
          <BaseButton
            type="submit"
            variant="secondary"
            :label="draft.id ? teamsCopy.save : teamsCopy.create"
            :loading="busy"
            :disabled="busy || !draft.name.trim()"
          />
          <BaseButton variant="ghost" label="Cancel" @click="draft = null" />
        </div>
      </form>
      <div v-else>
        <BaseButton size="sm" icon="plus" :label="teamsCopy.create" @click="startNew" />
      </div>
    </div>
  </HgPanel>
</template>

<style scoped>
.hg-teams,
.hg-teams-form {
  display: grid;
  gap: var(--hg-space-3);
}
.hg-teams-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: var(--hg-space-2);
}
.hg-teams-list li {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--hg-space-3);
}
.hg-teams-who {
  display: grid;
  gap: 2px;
  min-width: 0;
}
.hg-teams-members {
  font-size: var(--hg-size-base);
  overflow-wrap: anywhere;
}
.hg-teams-actions,
.hg-teams-row {
  display: flex;
  gap: var(--hg-space-2);
}
.hg-teams-pick {
  border: 0;
  margin: 0;
  padding: 0;
  display: flex;
  flex-wrap: wrap;
  gap: var(--hg-space-2) var(--hg-space-4);
}
.hg-teams-pick legend {
  font-size: var(--hg-size-base);
  font-weight: 600;
  margin-bottom: var(--hg-space-2);
}
.hg-teams-check {
  display: inline-flex;
  align-items: center;
  gap: var(--hg-space-2);
}
</style>
