<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { api, messageOf } from '../../api/client.ts'
import { BaseButton, BaseField, BaseMessage, BaseSelect } from '../../ui/index.ts'

// Picks a compose file from one of your GitHub repositories (D67): the repository, its branch,
// then one of the compose files found in it. Reads it with your own GitHub connection.
const emit = defineEmits<{ loaded: [yaml: string, repo: string] }>()

interface Repo {
  fullName: string
  private: boolean
  defaultBranch: string
}
const repos = ref<Repo[]>([])
const branches = ref<string[]>([])
const files = ref<string[] | null>(null)
const repo = ref<string | null>(null)
const branch = ref<string | null>(null)
const path = ref<string | null>(null)
const loading = ref<'repos' | 'branches' | 'files' | 'file' | null>('repos')
const error = ref<string | null>(null)

const repoOptions = computed(() =>
  repos.value.map((r) => ({
    label: r.fullName,
    value: r.fullName,
    hint: r.private ? 'private' : undefined,
  })),
)
const branchOptions = computed(() => branches.value.map((b) => ({ label: b, value: b })))
const fileOptions = computed(() => (files.value ?? []).map((f) => ({ label: f, value: f })))

onMounted(async () => {
  try {
    repos.value = await api('githubRepos')
  } catch (e) {
    error.value = messageOf(e)
  } finally {
    loading.value = null
  }
})

watch(repo, async (slug) => {
  branches.value = []
  files.value = null
  path.value = null
  branch.value = null
  if (!slug) return
  loading.value = 'branches'
  error.value = null
  try {
    branches.value = await api('githubBranches', { query: { repo: slug } })
    branch.value =
      repos.value.find((r) => r.fullName === slug)?.defaultBranch ?? branches.value[0] ?? null
  } catch (e) {
    error.value = messageOf(e)
  } finally {
    loading.value = null
  }
})

watch(branch, async (ref) => {
  files.value = null
  path.value = null
  if (!repo.value || !ref) return
  loading.value = 'files'
  error.value = null
  try {
    files.value = await api('githubComposeFiles', { query: { repo: repo.value, ref } })
    path.value = files.value[0] ?? null
  } catch (e) {
    error.value = messageOf(e)
  } finally {
    loading.value = null
  }
})

async function load() {
  if (!repo.value || !branch.value || !path.value) return
  loading.value = 'file'
  error.value = null
  try {
    const { yaml } = await api('githubComposeFile', {
      query: { repo: repo.value, ref: branch.value, path: path.value },
    })
    emit('loaded', yaml, repo.value.split('/')[1] ?? repo.value)
  } catch (e) {
    error.value = messageOf(e)
  } finally {
    loading.value = null
  }
}
</script>

<template>
  <div class="hg-gh-compose">
    <div class="hg-gh-compose-row">
      <BaseField label="Repository" for="gh-compose-repo">
        <BaseSelect
          id="gh-compose-repo"
          v-model="repo"
          :options="repoOptions"
          :loading="loading === 'repos'"
          filter
          mono
          placeholder="Choose a repository"
        />
      </BaseField>
      <BaseField label="Branch" for="gh-compose-branch">
        <BaseSelect
          id="gh-compose-branch"
          v-model="branch"
          :options="branchOptions"
          :loading="loading === 'branches'"
          mono
          placeholder="Branch"
        />
      </BaseField>
      <BaseField label="File" for="gh-compose-file">
        <BaseSelect
          id="gh-compose-file"
          v-model="path"
          :options="fileOptions"
          :loading="loading === 'files'"
          mono
          :placeholder="files && files.length === 0 ? 'No compose file here' : 'File'"
        />
      </BaseField>
    </div>
    <BaseMessage v-if="error" tone="error">{{ error }}</BaseMessage>
    <div>
      <BaseButton
        label="Load and check"
        icon="github"
        :loading="loading === 'file'"
        :disabled="!path || loading !== null"
        @click="load"
      />
    </div>
  </div>
</template>

<style scoped>
.hg-gh-compose {
  display: grid;
  gap: var(--hg-space-3);
  padding: var(--hg-space-4);
  border: 1px solid var(--hg-line);
  border-radius: var(--hg-radius-md);
}
.hg-gh-compose-row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 9rem), 1fr));
  gap: var(--hg-space-3);
}
.hg-gh-compose-row > * {
  min-width: 0;
}
</style>
