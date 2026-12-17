<script setup lang="ts">
import type { ComposeNote, ComposePlan } from '@hangar/shared'
import { computed, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { api, messageOf } from '../api/client.ts'
import HgPanel from '../components/HgPanel.vue'
import PageHeader from '../components/PageHeader.vue'
import GithubComposePicker from '../components/apps/GithubComposePicker.vue'
import { useDocumentTitle } from '../composables/useDocumentTitle.ts'
import {
  BaseButton,
  BaseField,
  BaseIcon,
  BaseInput,
  BaseMessage,
  BaseSelect,
  BaseTextarea,
  useNotify,
} from '../ui/index.ts'

// Compose import (D67): paste a docker-compose.yml, see exactly what Hangar would create and
// what it refuses, then create it. Nothing is created until the plan is clean and you say so.
useDocumentTitle('Import a compose file')
const router = useRouter()
const notify = useNotify()

const EXAMPLE = `services:
  app:
    image: ghcr.io/owner/app:1.2
    ports: ["8080:8080"]
    environment:
      DATABASE_URL: postgres://app:secret@db:5432/app
    depends_on: [db]
  db:
    image: postgres:16
    environment:
      POSTGRES_PASSWORD: secret
    volumes:
      - pgdata:/var/lib/postgresql/data
`

const yaml = ref('')
const name = ref('')
const appService = ref<string | null>(null)
const plan = ref<ComposePlan | null>(null)
const checking = ref(false)
const importing = ref(false)
const error = ref<string | null>(null)
/** The plan is for the text as it was checked; any edit asks for a new check. */
const checked = ref('')
const stale = computed(() => plan.value !== null && JSON.stringify(body()) !== checked.value)

const body = () => ({
  yaml: yaml.value,
  ...(name.value.trim() ? { name: name.value.trim() } : {}),
  ...(appService.value ? { appService: appService.value } : {}),
})

async function check() {
  checking.value = true
  error.value = null
  try {
    const sent = body()
    const result = await api('planCompose', { body: sent })
    if (!appService.value && result.appService) appService.value = result.appService
    checked.value = JSON.stringify({
      ...sent,
      ...(result.appService ? { appService: result.appService } : {}),
    })
    plan.value = result
  } catch (e) {
    error.value = messageOf(e)
  } finally {
    checking.value = false
  }
}

async function create() {
  importing.value = true
  error.value = null
  try {
    const project = await api('importCompose', { body: body() })
    notify.success(`Importing ${project.name}. Its first update is starting.`)
    await router.push({ name: 'project', params: { name: project.name } })
  } catch (e) {
    error.value = messageOf(e)
  } finally {
    importing.value = false
  }
}

const fromGithub = ref(false)
async function loadedFromGithub(text: string, repo: string) {
  yaml.value = text
  if (!name.value.trim())
    name.value = repo
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40)
  fromGithub.value = false
  await check()
}

async function readFile(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (!file) return
  yaml.value = await file.text()
  await check()
}

const serviceOptions = computed(() =>
  (plan.value?.services ?? []).map((s) => ({ label: s.name, value: s.name })),
)
const notesFor = (service: string | null) =>
  (plan.value?.notes ?? []).filter((n) => n.service === service)
const refusedCount = computed(
  () => plan.value?.notes.filter((n) => n.severity === 'refused').length ?? 0,
)
const NOTE_ICON: Record<ComposeNote['severity'], 'x' | 'alert' | 'check'> = {
  refused: 'x',
  changed: 'alert',
  info: 'check',
}
</script>

<template>
  <PageHeader
    title="Import a compose file"
    subtitle="Paste a docker-compose.yml or pick one from GitHub. Hangar shows what it would create before it creates anything."
  >
    <template #before>
      <RouterLink :to="{ name: 'apps' }" class="hg-back">
        <BaseIcon name="chevron" :size="14" class="hg-back-icon" /> Apps
      </RouterLink>
    </template>
  </PageHeader>

  <div class="hg-compose">
    <HgPanel title="The file">
      <form class="hg-form" @submit.prevent="check">
        <BaseField
          label="docker-compose.yml"
          for="compose-yaml"
          help="Images only: a service built from source is refused. Folders of the computer must become libraries."
        >
          <BaseTextarea id="compose-yaml" v-model="yaml" :rows="14" mono :placeholder="EXAMPLE" />
        </BaseField>
        <div class="hg-compose-row">
          <BaseField
            label="App name"
            for="compose-name"
            help="Leave empty to use the app service’s."
          >
            <BaseInput id="compose-name" v-model="name" placeholder="my-app" mono />
          </BaseField>
          <BaseField
            v-if="serviceOptions.length > 1"
            label="Which service is the app"
            for="compose-app"
            help="It gets the address. The others run beside it."
          >
            <BaseSelect id="compose-app" v-model="appService" :options="serviceOptions" />
          </BaseField>
        </div>
        <div class="hg-actions">
          <BaseButton
            type="submit"
            :variant="plan && !stale ? 'secondary' : 'primary'"
            label="Check the file"
            :loading="checking"
            :disabled="!yaml.trim() || importing"
          />
          <label class="hg-compose-file">
            <input type="file" accept=".yml,.yaml,text/yaml" @change="readFile" />
            <BaseIcon name="upload" :size="18" /> Open a file
          </label>
          <BaseButton
            variant="ghost"
            icon="github"
            label="From GitHub"
            :aria-expanded="fromGithub"
            @click="fromGithub = !fromGithub"
          />
        </div>
        <GithubComposePicker v-if="fromGithub" @loaded="loadedFromGithub" />
      </form>
    </HgPanel>

    <HgPanel
      title="What Hangar would create"
      :live="plan && !stale ? (plan.canImport ? 'on' : 'warn') : null"
      class="hg-compose-plan"
    >
      <p v-if="!plan" class="hg-muted">
        Check the file to see its app, the services that run beside it, the storage each keeps, and
        anything Hangar changes or refuses.
      </p>
      <template v-else>
        <BaseMessage v-if="stale" tone="info">You changed the file. Check it again.</BaseMessage>
        <BaseMessage v-else-if="refusedCount" tone="warn">
          {{
            refusedCount === 1
              ? 'One thing in this file is refused.'
              : `${refusedCount} things in this file are refused.`
          }}
          Change the file and check it again.
        </BaseMessage>

        <ul v-if="notesFor(null).length" class="hg-compose-notes">
          <li v-for="(n, i) in notesFor(null)" :key="i" :class="`is-${n.severity}`">
            <BaseIcon :name="NOTE_ICON[n.severity]" :size="14" />{{ n.message }}
          </li>
        </ul>

        <ol class="hg-compose-services">
          <li v-for="s in plan.services" :key="s.name" class="hg-compose-service">
            <div class="hg-compose-head">
              <span class="hg-compose-name">{{ s.name }}</span>
              <span class="hg-compose-role" :class="`is-${s.role}`">{{
                s.role === 'app' ? `The app: ${plan.name}` : 'Runs beside it'
              }}</span>
            </div>
            <code class="hg-compose-image">{{ s.image }}</code>
            <p class="hg-compose-facts">
              <span v-if="s.memoryLimitMb">{{ s.memoryLimitMb }} MB of memory</span>
              <span v-if="s.envKeys.length">{{ s.envKeys.length }} env vars</span>
              <span v-for="v in s.volumes" :key="v.name">
                Keeps <b>{{ v.name }}</b> at <code>{{ v.mountPath }}</code>
              </span>
            </p>
            <ul v-if="notesFor(s.name).length" class="hg-compose-notes">
              <li v-for="(n, i) in notesFor(s.name)" :key="i" :class="`is-${n.severity}`">
                <BaseIcon :name="NOTE_ICON[n.severity]" :size="14" />{{ n.message }}
              </li>
            </ul>
          </li>
        </ol>

        <div class="hg-actions">
          <BaseButton
            variant="primary"
            icon="rocket"
            :label="`Create ${plan.name} and start it`"
            :disabled="!plan.canImport || stale || checking"
            :loading="importing"
            @click="create"
          />
        </div>
      </template>
      <BaseMessage v-if="error" tone="error">{{ error }}</BaseMessage>
    </HgPanel>
  </div>
</template>

<style scoped>
.hg-compose {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: var(--hg-space-5);
  align-items: start;
}
@media (max-width: 960px) {
  .hg-compose {
    grid-template-columns: minmax(0, 1fr);
  }
}
.hg-compose-row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
  gap: var(--hg-space-4);
}
.hg-back {
  display: inline-flex;
  align-items: center;
  gap: var(--hg-space-1);
  color: var(--hg-ink-muted);
  font-size: var(--hg-size-base);
  text-decoration: none;
}
.hg-back:hover {
  color: var(--hg-ink);
}
.hg-back-icon {
  transform: rotate(180deg);
}
.hg-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--hg-space-1) var(--hg-space-2);
}
.hg-compose-file {
  display: inline-flex;
  align-items: center;
  gap: var(--hg-space-2);
  min-height: 2.5rem;
  padding: 0 var(--hg-space-3);
  border-radius: var(--hg-radius-md);
  color: var(--hg-ink-muted);
  font-size: var(--hg-size-base);
  cursor: pointer;
  transition: color var(--hg-motion-fast) var(--hg-motion-easing);
}
.hg-compose-file:hover,
.hg-compose-file:focus-within {
  color: var(--hg-ink);
}
.hg-compose-file input {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
}
.hg-compose-plan :deep(.hg-message) {
  margin-bottom: var(--hg-space-4);
}
.hg-compose-services {
  display: grid;
  gap: var(--hg-space-3);
  margin: 0 0 var(--hg-space-5);
  padding: 0;
  list-style: none;
}
.hg-compose-service {
  display: grid;
  gap: var(--hg-space-2);
  padding: var(--hg-space-4);
  border: 1px solid var(--hg-line);
  border-radius: var(--hg-radius-md);
  background: var(--hg-raised);
}
.hg-compose-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--hg-space-2);
}
.hg-compose-name {
  font-weight: var(--hg-weight-semibold);
}
.hg-compose-role {
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
}
.hg-compose-role.is-app {
  color: var(--hg-accent);
}
.hg-compose-image {
  font-family: var(--hg-mono);
  font-size: var(--hg-size-sm);
  overflow-wrap: anywhere;
}
.hg-compose-facts {
  display: flex;
  flex-wrap: wrap;
  gap: var(--hg-space-1) var(--hg-space-4);
  margin: 0;
  color: var(--hg-ink-muted);
  font-size: var(--hg-size-base);
}
.hg-compose-facts code {
  font-family: var(--hg-mono);
}
.hg-compose-notes {
  display: grid;
  gap: var(--hg-space-2);
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: var(--hg-size-base);
}
.hg-compose-notes li {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: var(--hg-space-2);
  align-items: baseline;
}
.hg-compose-notes .is-refused {
  color: var(--hg-danger);
}
.hg-compose-notes .is-changed {
  color: var(--hg-caution);
}
.hg-compose-notes .is-info {
  color: var(--hg-ink-muted);
}
</style>
