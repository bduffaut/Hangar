<script setup lang="ts">
import {
  ARCHIVE_PASSPHRASE_MIN,
  type ExportAppResult,
  type ProjectView,
  moveCopy,
} from '@hangar/shared'
import { ref } from 'vue'
import { api, messageOf } from '../../api/client.ts'
import { isDemo } from '../../demo/mode.ts'
import { formatBytes } from '../../lib/format.ts'
import { BaseButton, BaseExpand, BaseField, BaseMessage, BasePassword } from '../../ui/index.ts'
import HgPanel from '../HgPanel.vue'

// Moving an app to another Hangar (D71): one encrypted file, downloaded once.
const props = defineProps<{ project: ProjectView }>()

const passphrase = ref('')
const busy = ref(false)
const error = ref<string | null>(null)
const result = ref<ExportAppResult | null>(null)

async function make() {
  error.value = null
  if (passphrase.value.length < ARCHIVE_PASSPHRASE_MIN) {
    error.value = `Use at least ${ARCHIVE_PASSPHRASE_MIN} characters.`
    return
  }
  busy.value = true
  try {
    result.value = await api('exportApp', {
      params: { id: props.project.id },
      body: { passphrase: passphrase.value },
    })
    passphrase.value = ''
  } catch (e) {
    error.value = messageOf(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <HgPanel :title="moveCopy.exportTitle" :description="moveCopy.exportMeaning">
    <BaseExpand swap>
      <div v-if="result" class="hg-move-ready">
        <BaseMessage tone="success">{{ moveCopy.ready(formatBytes(result.bytes)) }}</BaseMessage>
        <ul v-if="result.notes.length" class="hg-move-notes">
          <li v-for="note in result.notes" :key="note">{{ note }}</li>
        </ul>
        <div class="hg-move-actions">
          <a
            v-if="!isDemo"
            class="hg-move-download"
            :href="`/api/moves/${result.downloadId}`"
            :download="result.fileName"
            @click="result = null"
            >{{ moveCopy.download }} {{ result.fileName }}</a
          >
          <span v-else class="hg-muted">Downloads are off in the tour.</span>
        </div>
      </div>
      <form v-else class="hg-move-form" @submit.prevent="make">
        <BaseField
          :label="moveCopy.passphrase"
          for="move-passphrase"
          :help="moveCopy.passphraseHelp"
          :error="error"
        >
          <BasePassword
            id="move-passphrase"
            v-model="passphrase"
            autocomplete="new-password"
            :invalid="Boolean(error)"
          />
        </BaseField>
        <div class="hg-move-actions">
          <BaseButton
            type="submit"
            icon="download"
            :label="busy ? moveCopy.making : moveCopy.make"
            :loading="busy"
          />
          <span class="hg-muted hg-move-pause">{{ moveCopy.pauseNote }}</span>
        </div>
      </form>
    </BaseExpand>
  </HgPanel>
</template>

<style scoped>
.hg-move-form,
.hg-move-ready {
  display: grid;
  gap: var(--hg-space-4);
  max-width: 34rem;
}
.hg-move-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--hg-space-3);
}
.hg-move-pause {
  font-size: var(--hg-size-sm);
}
.hg-move-notes {
  margin: 0;
  padding-left: var(--hg-space-5);
  color: var(--hg-ink-muted);
  font-size: var(--hg-size-base);
  display: grid;
  gap: var(--hg-space-1);
}
.hg-move-download {
  font-weight: 600;
  color: var(--hg-accent);
}
</style>
