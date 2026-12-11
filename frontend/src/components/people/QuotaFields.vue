<script setup lang="ts">
import { type Quota, quotaCopy } from '@hangar/shared'
import { reactive, watch } from 'vue'
import { BaseField, BaseInput } from '../../ui/index.ts'

// Three limits as plain numbers; a box left empty means no limit on that one (D64).
const model = defineModel<Quota>({ required: true })
const props = defineProps<{ idPrefix: string }>()

const toText = (n: number | null) => (n === null ? '' : String(n))
const fields = reactive({
  memoryGb: model.value.memoryMb === null ? '' : String(model.value.memoryMb / 1024),
  apps: toText(model.value.apps),
  storageGb: toText(model.value.storageGb),
})
const parse = (text: string) => {
  const n = Number(text.trim())
  return text.trim() === '' || !Number.isFinite(n) || n <= 0 ? null : n
}
watch(fields, () => {
  const memoryGb = parse(fields.memoryGb)
  const apps = parse(fields.apps)
  const storageGb = parse(fields.storageGb)
  model.value = {
    memoryMb: memoryGb === null ? null : Math.max(128, Math.round(memoryGb * 1024)),
    apps: apps === null ? null : Math.round(apps),
    storageGb: storageGb === null ? null : Math.round(storageGb),
  }
})
const id = (name: string) => `${props.idPrefix}-${name}`
</script>

<template>
  <div class="hg-quota-fields">
    <BaseField :label="`${quotaCopy.memory} (GB)`" :for="id('memory')">
      <BaseInput
        :id="id('memory')"
        v-model="fields.memoryGb"
        inputmode="numeric"
        :placeholder="quotaCopy.unlimited"
      />
    </BaseField>
    <BaseField :label="quotaCopy.apps" :for="id('apps')">
      <BaseInput
        :id="id('apps')"
        v-model="fields.apps"
        inputmode="numeric"
        :placeholder="quotaCopy.unlimited"
      />
    </BaseField>
    <BaseField :label="`${quotaCopy.storage} (GB)`" :for="id('storage')">
      <BaseInput
        :id="id('storage')"
        v-model="fields.storageGb"
        inputmode="numeric"
        :placeholder="quotaCopy.unlimited"
      />
    </BaseField>
    <p class="hg-muted hg-quota-hint">{{ quotaCopy.emptyMeans }}</p>
  </div>
</template>

<style scoped>
.hg-quota-fields {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--hg-space-3);
}
.hg-quota-hint {
  grid-column: 1 / -1;
  margin: 0;
  font-size: var(--hg-size-xs);
}
@media (max-width: 36rem) {
  .hg-quota-fields {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
