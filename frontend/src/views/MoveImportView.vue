<script setup lang="ts">
import { APP_ARCHIVE_EXTENSION, ARCHIVE_PASSPHRASE_MIN, moveCopy } from '@hangar/shared'
import { computed, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { messageOf, uploadAppArchive } from '../api/client.ts'
import HgPanel from '../components/HgPanel.vue'
import PageHeader from '../components/PageHeader.vue'
import { useDocumentTitle } from '../composables/useDocumentTitle.ts'
import { formatBytes } from '../lib/format.ts'
import { useProjectsStore } from '../stores/projects.ts'
import {
  BaseButton,
  BaseField,
  BaseIcon,
  BaseInput,
  BaseMessage,
  BasePassword,
  useNotify,
} from '../ui/index.ts'

// Bringing in an app from another Hangar (D71): its .hangar file, the passphrase it was locked
// with, and optionally a new name. The server checks the whole file before it makes anything.
useDocumentTitle(moveCopy.importTitle)
const router = useRouter()
const notify = useNotify()
const projects = useProjectsStore()

const file = ref<File | null>(null)
const passphrase = ref('')
const name = ref('')
const busy = ref(false)
const progress = ref(0)
const error = ref<string | null>(null)
const notes = ref<string[]>([])

const progressLabel = computed(() =>
  progress.value < 1 ? `Sending, ${Math.round(progress.value * 100)}%` : moveCopy.bringing,
)

function picked(event: Event) {
  file.value = (event.target as HTMLInputElement).files?.[0] ?? null
  error.value = null
}

async function bringIn() {
  error.value = null
  if (!file.value) {
    error.value = 'Pick the app file first.'
    return
  }
  if (passphrase.value.length < ARCHIVE_PASSPHRASE_MIN) {
    error.value = 'Enter the passphrase the file was made with.'
    return
  }
  busy.value = true
  progress.value = 0
  try {
    const result = await uploadAppArchive(file.value, passphrase.value, name.value.trim(), (s) => {
      progress.value = s
    })
    notes.value = result.notes
    notify.success(moveCopy.done(result.name))
    await projects.load().catch(() => {})
    await router.push({ name: 'project', params: { id: result.projectId } })
  } catch (e) {
    error.value = messageOf(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <PageHeader :title="moveCopy.importTitle" :subtitle="moveCopy.importMeaning">
    <template #before>
      <RouterLink :to="{ name: 'apps' }" class="hg-back">
        <BaseIcon name="chevron" :size="14" class="hg-back-icon" /> Apps
      </RouterLink>
    </template>
  </PageHeader>

  <HgPanel class="hg-move-in">
    <form class="hg-form" @submit.prevent="bringIn">
      <BaseField :label="moveCopy.file" for="move-file">
        <label class="hg-move-file" :class="{ 'is-picked': file }">
          <input
            id="move-file"
            type="file"
            :accept="APP_ARCHIVE_EXTENSION"
            class="hg-visually-hidden"
            @change="picked"
          />
          <BaseIcon name="upload" :size="18" />
          <span v-if="file" class="hg-move-file-name">
            {{ file.name }} <span class="hg-muted">{{ formatBytes(file.size) }}</span>
          </span>
          <span v-else>Choose a {{ APP_ARCHIVE_EXTENSION }} file</span>
        </label>
      </BaseField>
      <BaseField :label="moveCopy.passphrase" for="move-in-passphrase">
        <BasePassword id="move-in-passphrase" v-model="passphrase" autocomplete="off" />
      </BaseField>
      <BaseField :label="moveCopy.name" for="move-in-name" :help="moveCopy.nameHelp">
        <BaseInput id="move-in-name" v-model="name" mono autocomplete="off" />
      </BaseField>
      <BaseMessage v-if="error" tone="error">{{ error }}</BaseMessage>
      <ul v-if="notes.length" class="hg-move-notes">
        <li v-for="note in notes" :key="note">{{ note }}</li>
      </ul>
      <div class="hg-move-submit">
        <BaseButton
          type="submit"
          icon="upload"
          :label="busy ? progressLabel : moveCopy.bringIn"
          :loading="busy"
        />
      </div>
    </form>
  </HgPanel>
</template>

<style scoped>
.hg-move-in {
  max-width: 40rem;
}
.hg-move-file {
  display: flex;
  align-items: center;
  gap: var(--hg-space-3);
  padding: var(--hg-space-4);
  border: 1px dashed var(--hg-line);
  border-radius: var(--hg-radius-md);
  color: var(--hg-ink-muted);
  cursor: pointer;
  transition:
    border-color var(--hg-motion-fast) var(--hg-motion-easing),
    color var(--hg-motion-fast) var(--hg-motion-easing);
}
.hg-move-file:hover,
.hg-move-file:focus-within {
  border-color: var(--hg-accent);
  color: var(--hg-accent);
}
.hg-move-file.is-picked {
  border-style: solid;
}
.hg-move-file-name {
  font-family: var(--hg-mono);
  overflow-wrap: anywhere;
}
.hg-move-notes {
  margin: 0;
  padding-left: var(--hg-space-5);
  color: var(--hg-ink-muted);
  font-size: var(--hg-size-sm);
}
.hg-move-submit {
  display: flex;
}
</style>
