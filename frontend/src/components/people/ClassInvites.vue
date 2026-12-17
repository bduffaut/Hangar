<script setup lang="ts">
import { type Quota, quotaCopy } from '@hangar/shared'
import { computed, ref } from 'vue'
import { api, messageOf } from '../../api/client.ts'
import { useClipboard } from '../../composables/useClipboard.ts'
import { BaseButton, BaseField, BaseMessage, BaseTextarea } from '../../ui/index.ts'
import HgPanel from '../HgPanel.vue'
import QuotaFields from './QuotaFields.vue'

// A teacher invites a class at once (D64): one link per name, each made with the same limits.
const props = defineProps<{ defaults: Quota }>()
const emit = defineEmits<{ created: [] }>()

const namesText = ref('')
const quota = ref<Quota>({ ...props.defaults })
const names = computed(() =>
  [
    ...new Set(
      namesText.value
        .split('\n')
        .map((n) => n.trim())
        .filter(Boolean),
    ),
  ].slice(0, 100),
)
const links = ref<{ name: string; url: string }[]>([])
const busy = ref(false)
const error = ref<string | null>(null)
const copy = useClipboard()

async function make() {
  busy.value = true
  error.value = null
  try {
    const sameAsDefault = JSON.stringify(quota.value) === JSON.stringify(props.defaults)
    const made = await api('createClassInvites', {
      body: { names: names.value, ...(sameAsDefault ? {} : { quota: quota.value }) },
    })
    links.value = made.map((m) => ({
      name: m.name,
      url: `${window.location.origin}/invite#${m.token}`,
    }))
    namesText.value = ''
    emit('created')
  } catch (e) {
    error.value = messageOf(e)
  } finally {
    busy.value = false
  }
}
const allText = computed(() => links.value.map((l) => `${l.name}: ${l.url}`).join('\n'))
</script>

<template>
  <HgPanel :title="quotaCopy.classTitle" :description="quotaCopy.classMeaning">
    <div class="hg-class">
      <BaseMessage v-if="error" tone="error">{{ error }}</BaseMessage>
      <template v-if="links.length">
        <BaseMessage tone="success">{{ quotaCopy.classReady }}</BaseMessage>
        <ol class="hg-class-links">
          <li v-for="l in links" :key="l.url">
            <strong>{{ l.name }}</strong>
            <code>{{ l.url }}</code>
          </li>
        </ol>
        <div>
          <BaseButton size="sm" icon="copy" :label="quotaCopy.copyAll" @click="copy(allText)" />
        </div>
      </template>
      <form class="hg-class-form" @submit.prevent="make">
        <BaseField :label="quotaCopy.classNames" for="class-names">
          <BaseTextarea
            id="class-names"
            v-model="namesText"
            :rows="4"
            :placeholder="'Ada\nGrace\nLinus'"
          />
        </BaseField>
        <QuotaFields v-model="quota" id-prefix="class-quota" />
        <div>
          <BaseButton
            type="submit"
            variant="secondary"
            icon="people"
            :label="quotaCopy.classMake(names.length)"
            :loading="busy"
            :disabled="busy || names.length === 0"
          />
        </div>
      </form>
    </div>
  </HgPanel>
</template>

<style scoped>
.hg-class,
.hg-class-form {
  display: grid;
  gap: var(--hg-space-3);
}
.hg-class-links {
  margin: 0;
  padding-left: 1.3rem;
  display: grid;
  gap: var(--hg-space-2);
  font-size: var(--hg-size-sm);
  max-height: 14rem;
  overflow: auto;
}
.hg-class-links li {
  display: grid;
  gap: 2px;
}
.hg-class-links code {
  font-size: var(--hg-size-xs);
  word-break: break-all;
}
</style>
