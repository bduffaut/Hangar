<script setup lang="ts">
import {
  type AccountView,
  checkProjectName,
  navCopy,
  publishCopy,
  schemas,
  addCopy,
} from '@hangar/shared'
import { computed, onMounted, ref } from 'vue'
import type { z } from 'zod'
import { useRouter } from 'vue-router'
import { api, messageOf } from '../api/client.ts'
import EmptyState from '../components/EmptyState.vue'
import PageHeader from '../components/PageHeader.vue'
import StarterPicker from '../components/publish/StarterPicker.vue'
import { useDocumentTitle } from '../composables/useDocumentTitle.ts'
import { useNow } from '../composables/useNow.ts'
import { goToGithub } from '../lib/github.ts'
import { relativeTime } from '../lib/format.ts'
import { useProjectsStore } from '../stores/projects.ts'
import {
  BaseButton,
  BaseIcon,
  BaseInput,
  BaseMessage,
  BaseSkeleton,
  useNotify,
} from '../ui/index.ts'

// Every repository shared with Hangar, one click from running on the chosen server. Publishing
// uses the defaults (detected framework, default branch, the server's default domain) and opens
// the build; "More options" opens the full form with the repository filled in.
type Repo = z.output<typeof schemas.githubRepo>

useDocumentTitle(publishCopy.title)
const router = useRouter()
const notify = useNotify()
const projects = useProjectsStore()
const now = useNow()

const account = ref<AccountView | null>(null)
const repos = ref<Repo[] | null>(null)
const query = ref('')
const busy = ref<string | null>(null)
const error = ref<string | null>(null)

const serverName = navCopy.thisServer.toLowerCase()

async function load() {
  error.value = null
  try {
    account.value = await api('getAccount')
  } catch (e) {
    // Not the same as "GitHub is not connected", so it says what happened.
    error.value = messageOf(e)
    repos.value = []
    return
  }
  await projects.ensureLoaded().catch(() => {})
  if (!account.value?.github.connected) {
    repos.value = []
    return
  }
  try {
    repos.value = await api('githubRepos')
  } catch (e) {
    error.value = messageOf(e)
    repos.value = []
  }
}
onMounted(load)

const normalize = (url: string) =>
  url
    .toLowerCase()
    .replace(/\.git$/, '')
    .replace(/\/$/, '')
const projectFor = (repo: Repo) =>
  projects.projects.find((p) => normalize(p.repoUrl) === normalize(repo.url)) ?? null

const shown = computed(() => {
  const q = query.value.trim().toLowerCase()
  return (repos.value ?? []).filter((r) => !q || r.fullName.toLowerCase().includes(q))
})
// Repositories not on Hangar yet come first: they are what this page is for.
const groups = computed(() =>
  [
    { key: 'ready', title: publishCopy.ready, repos: shown.value.filter((r) => !projectFor(r)) },
    { key: 'running', title: publishCopy.running, repos: shown.value.filter((r) => projectFor(r)) },
  ].filter((g) => g.repos.length > 0),
)

/** A project name from the repository's, made unique on this server. */
function nameFor(repo: Repo) {
  const base =
    repo.fullName
      .split('/')
      .at(-1)!
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 34) || 'app'
  const taken = new Set(projects.projects.map((p) => p.name))
  let name = checkProjectName(base) === 'reserved' ? `${base}-app` : base
  for (let n = 2; taken.has(name); n++) name = `${base}-${n}`
  return name
}

async function publish(repo: Repo) {
  busy.value = repo.fullName
  error.value = null
  try {
    const project = await api('createProject', {
      body: { name: nameFor(repo), repoUrl: repo.url, branch: repo.defaultBranch, deploy: true },
    })
    projects.upsert(project)
    notify.success(publishCopy.published(project.name))
    if (project.latest) await router.push({ name: 'deployment', params: { id: project.latest.id } })
    else await router.push({ name: 'project', params: { name: project.name } })
  } catch (e) {
    error.value = messageOf(e)
  } finally {
    busy.value = null
  }
}

const chooseRepos = () =>
  account.value?.githubApp && window.open(account.value.githubApp.installUrl, '_blank', 'noopener')
</script>

<template>
  <PageHeader
    help="deploy-from-github"
    :title="publishCopy.title"
    :subtitle="publishCopy.subtitle(serverName)"
    :crumbs="[{ label: addCopy.title, to: { name: 'add' } }]"
  >
    <template #actions>
      <BaseButton
        v-if="account?.githubApp && account.github.connected"
        variant="ghost"
        icon="github"
        :label="publishCopy.chooseRepos"
        @click="chooseRepos"
      />
    </template>
  </PageHeader>

  <BaseMessage v-if="error" tone="error" class="hg-publish-error">{{ error }}</BaseMessage>

  <div v-if="repos === null" class="hg-publish-loading">
    <BaseSkeleton v-for="n in 6" :key="n" height="3.5rem" />
  </div>

  <div v-else class="hg-publish-layout">
    <div class="hg-publish-main">
      <div v-if="!account?.github.connected" class="hg-publish-empty hg-glass">
        <EmptyState :title="publishCopy.notConnected">
          <BaseButton
            v-if="account?.githubApp"
            variant="primary"
            icon="github"
            :label="publishCopy.connect"
            @click="goToGithub({ purpose: 'link' })"
          />
          <RouterLink v-else v-slot="{ navigate }" :to="{ name: 'account' }" custom>
            <BaseButton
              variant="primary"
              icon="github"
              :label="publishCopy.connect"
              @click="navigate"
            />
          </RouterLink>
        </EmptyState>
      </div>

      <template v-else>
        <div class="hg-publish-tools">
          <BaseInput
            id="publish-search"
            v-model="query"
            type="search"
            :placeholder="publishCopy.search"
            :aria-label="publishCopy.search"
          />
          <span class="hg-muted" aria-live="polite">{{ shown.length }} of {{ repos.length }}</span>
        </div>

        <div v-if="repos.length === 0" class="hg-publish-empty hg-glass">
          <EmptyState :title="publishCopy.empty">
            <BaseButton
              v-if="account.githubApp"
              variant="primary"
              icon="github"
              :label="publishCopy.chooseRepos"
              @click="chooseRepos"
            />
          </EmptyState>
        </div>
        <p v-else-if="shown.length === 0" class="hg-muted hg-publish-nomatch">
          {{ publishCopy.noMatch }}
        </p>

        <section
          v-for="group in groups"
          :key="group.key"
          class="hg-repo-group"
          :class="`is-${group.key}`"
          :aria-labelledby="`repos-${group.key}`"
        >
          <h2 :id="`repos-${group.key}`" class="hg-repo-group-title">
            {{ group.title }} <span class="hg-muted">{{ group.repos.length }}</span>
          </h2>
          <ul class="hg-repos hg-glass">
            <li v-for="repo in group.repos" :key="repo.fullName" class="hg-repo">
              <BaseIcon name="branch" :size="16" class="hg-repo-icon" />
              <div class="hg-repo-main">
                <strong class="hg-repo-name">
                  <span class="hg-muted">{{ repo.fullName.split('/')[0] }}/</span
                  >{{ repo.fullName.split('/')[1] }}
                </strong>
                <span class="hg-repo-meta">
                  <span v-if="repo.private" class="hg-repo-private">{{ publishCopy.private }}</span>
                  <span>{{ repo.defaultBranch }}</span>
                  <span v-if="repo.updatedAt">{{
                    publishCopy.updated(relativeTime(repo.updatedAt, now))
                  }}</span>
                </span>
              </div>
              <div class="hg-repo-actions">
                <RouterLink
                  v-if="projectFor(repo)"
                  v-slot="{ navigate }"
                  :to="{ name: 'project', params: { name: projectFor(repo)!.name } }"
                  custom
                >
                  <BaseButton :label="publishCopy.open" @click="navigate" />
                </RouterLink>
                <template v-else>
                  <RouterLink
                    class="hg-repo-more"
                    :to="{ name: 'new-project', query: { repo: repo.url } }"
                    >{{ publishCopy.advanced }}</RouterLink
                  >
                  <BaseButton
                    variant="secondary"
                    icon="upload"
                    :label="busy === repo.fullName ? publishCopy.publishing : publishCopy.publish"
                    :loading="busy === repo.fullName"
                    :disabled="busy !== null"
                    @click="publish(repo)"
                  />
                </template>
              </div>
            </li>
          </ul>
        </section>
        <StarterPicker />
      </template>
    </div>

    <aside class="hg-publish-aside" aria-labelledby="publish-how">
      <h2 id="publish-how">{{ publishCopy.how.title }}</h2>
      <ol class="hg-publish-steps">
        <li v-for="step in publishCopy.how.steps" :key="step">{{ step }}</li>
      </ol>
      <div class="hg-publish-byhand">
        <RouterLink :to="{ name: 'new-project' }">{{ publishCopy.byHand }}</RouterLink>
        <p class="hg-muted">{{ publishCopy.byHandBody }}</p>
      </div>
    </aside>
  </div>
</template>

<style scoped>
.hg-publish-error {
  margin-bottom: var(--hg-space-4);
}
.hg-publish-loading {
  display: grid;
  gap: var(--hg-space-2);
}
/* The list on the left; how publishing works on the right, straight on the chart. */
.hg-publish-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(16rem, 22rem);
  align-items: start;
  gap: var(--hg-space-6) clamp(var(--hg-space-5), 3vw, var(--hg-space-7));
}
.hg-publish-main {
  display: grid;
  gap: var(--hg-space-5);
  min-width: 0;
}
.hg-publish-empty {
  padding: 0 var(--hg-space-5);
}
.hg-publish-nomatch {
  font-size: var(--hg-size-base);
}
.hg-repo-group {
  display: grid;
  gap: var(--hg-space-2);
}
.hg-repo-group-title {
  display: flex;
  align-items: baseline;
  gap: var(--hg-space-2);
  font-size: var(--hg-size-sm);
  color: var(--hg-ink-muted);
  letter-spacing: 0;
}
.hg-repo-group-title .hg-muted {
  font-weight: var(--hg-weight-regular);
}
.hg-publish-aside {
  position: sticky;
  top: var(--hg-space-6);
  display: grid;
  gap: var(--hg-space-4);
  padding-top: var(--hg-space-6);
}
.hg-publish-aside h2 {
  font-size: var(--hg-size-md);
  padding-bottom: var(--hg-space-2);
  border-bottom: 1px solid var(--hg-glass-edge);
}
/* A real sequence: numbered waypoints joined by the course line. */
.hg-publish-steps {
  list-style: none;
  counter-reset: step;
  margin: 0;
  padding: 0;
  display: grid;
  gap: var(--hg-space-4);
  font-size: var(--hg-size-base);
}
.hg-publish-steps li {
  counter-increment: step;
  position: relative;
  padding-left: 2.25rem;
}
.hg-publish-steps li::before {
  content: counter(step);
  position: absolute;
  left: 0;
  top: -0.1rem;
  display: grid;
  place-items: center;
  width: 1.5rem;
  height: 1.5rem;
  border: 1.5px solid var(--hg-accent);
  border-radius: 50%;
  font-family: var(--hg-display);
  font-weight: var(--hg-weight-semibold);
  font-size: var(--hg-size-xs);
  background: var(--hg-canvas);
}
.hg-publish-steps li:not(:last-child)::after {
  content: '';
  position: absolute;
  left: calc(0.75rem - 1px);
  top: 1.5rem;
  bottom: calc(-1 * var(--hg-space-4) - 0.1rem);
  width: 2px;
  background: repeating-linear-gradient(var(--hg-accent) 0 4px, transparent 4px 8px);
  opacity: 0.7;
}
.hg-publish-byhand {
  display: grid;
  gap: var(--hg-space-1);
  padding-top: var(--hg-space-4);
  border-top: 1px solid var(--hg-glass-edge);
  font-size: var(--hg-size-base);
}
@media (max-width: 64rem) {
  .hg-publish-layout {
    grid-template-columns: minmax(0, 1fr);
  }
  .hg-publish-aside {
    position: static;
    padding-top: 0;
  }
}
.hg-publish-tools {
  display: flex;
  align-items: center;
  gap: var(--hg-space-4);
  max-width: 32rem;
  font-size: var(--hg-size-base);
}
.hg-publish-tools :deep(input) {
  flex: 1;
}
.hg-repos {
  list-style: none;
  margin: 0;
  padding: 0;
}
.is-running .hg-repos {
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
  background: color-mix(in srgb, var(--hg-panel) 45%, transparent);
}
.hg-repo {
  display: flex;
  align-items: center;
  gap: var(--hg-space-4);
  padding: var(--hg-space-3) var(--hg-space-4);
  border-bottom: 1px solid var(--hg-glass-edge);
}
.hg-repo:last-child {
  border-bottom: 0;
}
.hg-repo:hover {
  background: color-mix(in srgb, var(--hg-raised) 50%, transparent);
}
.hg-repo-icon {
  color: var(--hg-ink-muted);
}
.hg-repo-main {
  flex: 1;
  display: grid;
  gap: 0.15rem;
  min-width: 0;
}
.hg-repo-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hg-repo-meta {
  display: flex;
  flex-wrap: wrap;
  gap: var(--hg-space-3);
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
}
.hg-repo-private {
  color: var(--hg-caution);
}
.hg-repo-actions {
  display: flex;
  align-items: center;
  gap: var(--hg-space-3);
}
.hg-repo-more {
  font-size: var(--hg-size-base);
  white-space: nowrap;
}
@media (max-width: 40rem) {
  .hg-repo {
    flex-wrap: wrap;
  }
  .hg-repo-icon {
    display: none;
  }
  .hg-repo-actions {
    width: 100%;
    justify-content: flex-end;
  }
}
</style>
