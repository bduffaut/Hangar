<script setup lang="ts">
import { addCopy, appsListCopy, emptyCopy, type ProjectView } from '@hangar/shared'
import { computed, onMounted, ref } from 'vue'
import EmptyState from '../components/EmptyState.vue'
import PageHeader from '../components/PageHeader.vue'
import StatusBadge from '../components/StatusBadge.vue'
import { useDocumentTitle } from '../composables/useDocumentTitle.ts'
import { useNow } from '../composables/useNow.ts'
import { relativeTime, shortSha } from '../lib/format.ts'
import { useProjectsStore } from '../stores/projects.ts'
import { BaseButton, BaseInput, BaseMessage, BaseSkeleton } from '../ui/index.ts'
import { messageOf } from '../api/client.ts'

// Your apps (D94): every app in one table with column headers. A row's name opens its page, its
// address opens the app. Text that does not fit ends with an ellipsis, never mid-word.
useDocumentTitle(appsListCopy.title)
const projects = useProjectsStore()
const now = useNow()
const query = ref('')
const error = ref<string | null>(null)

async function load() {
  error.value = null
  try {
    await projects.ensureLoaded()
  } catch (e) {
    error.value = messageOf(e)
  }
}
onMounted(load)

const rows = computed(() => {
  const q = query.value.trim().toLowerCase()
  const all = [...projects.projects].sort((a, b) => a.name.localeCompare(b.name))
  return q ? all.filter((p) => p.name.toLowerCase().includes(q)) : all
})

const address = (url: string) => url.replace(/^https?:\/\//, '')
const isLive = (p: ProjectView) => !!p.url && !!p.current && p.desiredState === 'running'
const linkOf = (p: ProjectView) => p.publicUrls[0] ?? p.url ?? null
</script>

<template>
  <PageHeader help="your-apps" :title="appsListCopy.title" :subtitle="appsListCopy.subtitle">
    <template #actions>
      <RouterLink v-slot="{ navigate }" :to="{ name: 'add' }" custom>
        <BaseButton variant="primary" icon="plus" :label="addCopy.title" @click="navigate" />
      </RouterLink>
    </template>
  </PageHeader>

  <BaseMessage v-if="error" tone="error">
    {{ error }}
    <template #action>
      <BaseButton size="sm" label="Try again" @click="load" />
    </template>
  </BaseMessage>

  <div v-else-if="!projects.loaded" class="hg-applist-loading" aria-busy="true">
    <BaseSkeleton v-for="i in 4" :key="i" height="3rem" />
  </div>

  <EmptyState
    v-else-if="projects.projects.length === 0"
    :title="emptyCopy.projects.title"
    :body="emptyCopy.projects.body"
  >
    <RouterLink v-slot="{ navigate }" :to="{ name: 'add' }" custom>
      <BaseButton
        variant="primary"
        icon="plus"
        :label="emptyCopy.projects.action"
        @click="navigate"
      />
    </RouterLink>
  </EmptyState>

  <template v-else>
    <div class="hg-applist-tools">
      <label class="hg-visually-hidden" for="applist-filter">{{ appsListCopy.filter }}</label>
      <BaseInput
        id="applist-filter"
        v-model="query"
        type="search"
        :placeholder="appsListCopy.filter"
      />
    </div>
    <div class="hg-applist-wrap">
      <table class="hg-applist">
        <thead>
          <tr>
            <th scope="col">{{ appsListCopy.columns.name }}</th>
            <th scope="col">{{ appsListCopy.columns.status }}</th>
            <th scope="col">{{ appsListCopy.columns.address }}</th>
            <th scope="col">{{ appsListCopy.columns.deploy }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="project in rows" :key="project.id" :data-project="project.name">
            <th scope="row">
              <RouterLink
                :to="{ name: 'project', params: { name: project.name } }"
                class="hg-applist-name"
                :title="project.name"
                >{{ project.name }}</RouterLink
              >
            </th>
            <td>
              <StatusBadge v-if="project.desiredState === 'stopped'" status="parked" />
              <StatusBadge v-else-if="project.latest" :status="project.latest.status" />
              <span v-else class="hg-muted">{{ appsListCopy.noDeploys }}</span>
            </td>
            <td class="hg-applist-address">
              <a
                v-if="isLive(project) && linkOf(project)"
                :href="linkOf(project)!"
                target="_blank"
                rel="noopener"
                :title="address(linkOf(project)!)"
                >{{ address(linkOf(project)!) }}</a
              >
              <span v-else class="hg-muted">{{
                project.desiredState === 'stopped' ? appsListCopy.stopped : appsListCopy.notLive
              }}</span>
            </td>
            <td class="hg-applist-deploy">
              <template v-if="project.latest">
                <span class="hg-applist-message" :title="project.latest.commitMessage ?? ''">{{
                  project.latest.commitMessage ?? shortSha(project.latest.commitSha)
                }}</span>
                <span class="hg-muted hg-applist-when">{{
                  relativeTime(project.latest.createdAt, now)
                }}</span>
              </template>
              <span v-else class="hg-muted">{{ appsListCopy.noDeploys }}</span>
            </td>
          </tr>
        </tbody>
      </table>
      <p v-if="rows.length === 0" class="hg-muted hg-applist-none">{{ appsListCopy.noMatch }}</p>
    </div>
  </template>
</template>

<style scoped>
.hg-applist-loading {
  display: grid;
  gap: var(--hg-space-2);
}
.hg-applist-tools {
  max-width: 20rem;
  margin-bottom: var(--hg-space-4);
}
.hg-applist-wrap {
  border: 1px solid var(--hg-line);
  border-radius: var(--hg-radius-lg);
  background: var(--hg-panel);
  overflow-x: auto;
}
.hg-applist {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
}
.hg-applist th,
.hg-applist td {
  padding: var(--hg-space-3) var(--hg-space-4);
  text-align: left;
  vertical-align: middle;
  border-bottom: 1px solid var(--hg-line);
}
.hg-applist thead th {
  color: var(--hg-ink-muted);
  font-size: var(--hg-size-sm);
  font-weight: var(--hg-weight-medium);
  background: var(--hg-raised);
}
.hg-applist tbody tr:last-child th,
.hg-applist tbody tr:last-child td {
  border-bottom: 0;
}
.hg-applist tbody tr:hover {
  background: color-mix(in srgb, var(--hg-raised) 60%, transparent);
}
.hg-applist th:nth-child(1) {
  width: 22%;
}
.hg-applist th:nth-child(2) {
  width: 9rem;
}
.hg-applist th:nth-child(3) {
  width: 28%;
}
.hg-applist tbody th {
  font-weight: var(--hg-weight-medium);
}
.hg-applist-name,
.hg-applist-address a,
.hg-applist-address span,
.hg-applist-message {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hg-applist-name {
  color: var(--hg-ink);
}
/* In a table every row is a link: the column says so, and the line shows on the one you are at. */
.hg-applist-name,
.hg-applist-address a {
  text-decoration-color: transparent;
}
.hg-applist-name:hover,
.hg-applist-address a:hover {
  text-decoration-color: currentColor;
}
.hg-applist-deploy {
  display: grid;
}
.hg-applist-when {
  font-size: var(--hg-size-sm);
}
.hg-applist-none {
  padding: var(--hg-space-4);
}
@media (max-width: 44rem) {
  .hg-applist {
    min-width: 40rem;
  }
}
</style>
