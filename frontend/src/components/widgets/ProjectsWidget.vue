<script setup lang="ts">
import { appsListCopy, emptyCopy, type ProjectView } from '@hangar/shared'
import { computed } from 'vue'
import type { DashboardWidgetProps } from '../../dashboard/index.ts'
import { useNow } from '../../composables/useNow.ts'
import { relativeTime } from '../../lib/format.ts'
import { BaseButton, BaseSkeleton } from '../../ui/index.ts'
import EmptyState from '../EmptyState.vue'
import StatusBadge from '../StatusBadge.vue'

// Your apps on the overview: a table with column headers, the apps that need you first. A row's
// name opens the app's page, its address opens the app. Long text ends with an ellipsis and keeps
// the whole text in a tooltip; nothing is cut mid-word. The commit, recent deploys and memory are
// on the app's own page.
const props = defineProps<DashboardWidgetProps>()
const loaded = computed(() => props.data.projectsLoaded.value)
const now = useNow()

/** Failed first, then deploys under way, then the rest by name. */
const rank = (p: ProjectView) => {
  const s = p.desiredState === 'stopped' ? 'stopped' : (p.latest?.status ?? 'none')
  if (s === 'failed') return 0
  if (s === 'queued' || s === 'building' || s === 'deploying') return 1
  return 2
}
const projects = computed(() =>
  [...props.data.projects.value].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name)),
)

const address = (url: string) => url.replace(/^https?:\/\//, '')
const isLive = (p: ProjectView) => !!p.url && !!p.current && p.desiredState === 'running'
const linkOf = (p: ProjectView) => p.publicUrls[0] ?? p.url ?? null
/** An app that is not a web page (D51) still has an address to connect to, like host:25565. */
const portAddress = (p: ProjectView) =>
  !p.web && p.current && p.desiredState === 'running'
    ? (p.ports.find((port) => port.address)?.address ?? null)
    : null
</script>

<template>
  <div class="hg-apps-widget" data-tour="projects">
    <div v-if="!loaded" class="hg-apps-loading" aria-busy="true">
      <BaseSkeleton v-for="i in 3" :key="i" height="2.75rem" />
    </div>
    <EmptyState
      v-else-if="projects.length === 0"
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
    <table v-else class="hg-apps-table">
      <thead>
        <tr>
          <th scope="col">{{ appsListCopy.columns.name }}</th>
          <th scope="col">{{ appsListCopy.columns.status }}</th>
          <th scope="col" class="hg-apps-col-address">{{ appsListCopy.columns.address }}</th>
          <th scope="col" class="hg-apps-col-deploy">{{ appsListCopy.columns.deploy }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="project in projects" :key="project.id" :data-project="project.name">
          <th scope="row">
            <RouterLink
              :to="{ name: 'project', params: { name: project.name } }"
              class="hg-apps-name"
              :title="project.name"
              >{{ project.name }}</RouterLink
            >
          </th>
          <td>
            <StatusBadge v-if="project.desiredState === 'stopped'" status="parked" />
            <StatusBadge v-else-if="project.latest" :status="project.latest.status" />
            <span v-else class="hg-muted">{{ appsListCopy.noDeploys }}</span>
          </td>
          <td class="hg-apps-col-address">
            <a
              v-if="isLive(project) && linkOf(project)"
              class="hg-apps-clip"
              :href="linkOf(project)!"
              target="_blank"
              rel="noopener"
              :title="address(linkOf(project)!)"
              >{{ address(linkOf(project)!) }}</a
            >
            <code v-else-if="portAddress(project)" class="hg-apps-clip">{{
              portAddress(project)
            }}</code>
            <span v-else class="hg-muted">{{
              project.desiredState === 'stopped' ? appsListCopy.stopped : appsListCopy.notLive
            }}</span>
          </td>
          <td class="hg-apps-col-deploy hg-muted">
            {{ project.latest ? relativeTime(project.latest.createdAt, now) : '–' }}
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.hg-apps-widget {
  container-type: inline-size;
  padding: 0;
}
.hg-apps-loading {
  display: grid;
  gap: var(--hg-space-2);
  padding: var(--hg-space-3);
}
.hg-apps-table {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
}
.hg-apps-table th,
.hg-apps-table td {
  padding: var(--hg-space-2) var(--hg-space-4);
  text-align: left;
  vertical-align: middle;
  border-bottom: 1px solid var(--hg-line);
}
.hg-apps-table thead th {
  color: var(--hg-ink-muted);
  font-size: var(--hg-size-sm);
  font-weight: var(--hg-weight-medium);
}
.hg-apps-table tbody tr:last-child > * {
  border-bottom: 0;
}
.hg-apps-table tbody tr:hover {
  background: var(--hg-raised);
}
.hg-apps-table tbody th {
  font-weight: var(--hg-weight-medium);
}
.hg-apps-table thead th:nth-child(2) {
  width: 8.5rem;
}
.hg-apps-table thead th:nth-child(4) {
  width: 8rem;
}
.hg-apps-name,
.hg-apps-clip {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hg-apps-name {
  color: var(--hg-ink);
}
/* In a table every row is a link: the column says so, and the line shows on the one you are at. */
a.hg-apps-name,
a.hg-apps-clip {
  text-decoration-color: transparent;
}
a.hg-apps-name:hover,
a.hg-apps-clip:hover {
  text-decoration-color: currentColor;
}
.hg-apps-col-deploy {
  white-space: nowrap;
}
/* The widget can be resized: narrow, it keeps the name and status, then the address. */
@container (max-width: 34rem) {
  .hg-apps-col-deploy {
    display: none;
  }
}
@container (max-width: 24rem) {
  .hg-apps-col-address {
    display: none;
  }
}
</style>
