<script setup lang="ts">
import { type LogAdvice, logAdviceFor, type LogLineView, type ProjectView } from '@hangar/shared'
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { api, messageOf } from '../../api/client.ts'
import { BaseButton, BaseIcon, useConfirmAction, useNotify } from '../../ui/index.ts'

// Known warnings in an app's output (D96): what each means, and a Fix it button for the ones
// Hangar can fix. The change is shown before it is made; the server takes only the fix's id, so
// it decides what changes. The steps by hand stay under Do it yourself.
const props = defineProps<{ project: ProjectView; lines: LogLineView[] }>()
const router = useRouter()
const notify = useNotify()
const confirm = useConfirmAction()
const busy = ref<string | null>(null)

// eslint-disable-next-line no-control-regex -- colour codes start with ESC
const plain = (text: string) => text.replace(/\u001b\[[0-9;]*m/g, '')
const found = computed(() => {
  const seen = new Map<string, LogAdvice>()
  for (const line of props.lines) {
    const advice = logAdviceFor(plain(line.line))
    if (advice && !seen.has(advice.id)) seen.set(advice.id, advice)
  }
  return [...seen.values()]
})

async function fix(advice: LogAdvice) {
  const change = Object.entries(advice.fix!.env)
    .map(([k, v]) => `${k}=${v}`)
    .join(', ')
  const ok = await confirm({
    title: `${advice.fix!.label}?`,
    body: `${advice.fix!.effect} The change: ${change}.`,
    action: advice.fix!.label,
  })
  if (!ok) return
  busy.value = advice.id
  try {
    const deployment = await api('applyLogFix', {
      params: { id: props.project.id, advice: advice.id },
    })
    notify.success('Fixed. The deploy is on its way.')
    await router.push({ name: 'deployment', params: { id: deployment.id } })
  } catch (e) {
    notify.error(messageOf(e))
  } finally {
    busy.value = null
  }
}
</script>

<template>
  <section
    v-for="advice in found"
    :key="advice.id"
    class="hg-advice"
    :aria-labelledby="`advice-${advice.id}`"
  >
    <BaseIcon name="alert" :size="20" class="hg-advice-icon" />
    <div class="hg-advice-text">
      <h3 :id="`advice-${advice.id}`">{{ advice.title }}</h3>
      <p>{{ advice.meaning }}</p>
      <details v-if="advice.fix" class="hg-advice-manual">
        <summary>Do it yourself</summary>
        <p>{{ advice.fix.manual }}</p>
      </details>
    </div>
    <BaseButton
      v-if="advice.fix"
      icon="wrench"
      :label="advice.fix.label"
      :loading="busy === advice.id"
      :disabled="busy !== null"
      @click="fix(advice)"
    />
  </section>
</template>

<style scoped>
.hg-advice {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  gap: var(--hg-space-3);
  align-items: start;
  padding: var(--hg-space-4);
  border: 1px solid var(--hg-line);
  border-left: 3px solid var(--hg-caution);
  border-radius: var(--hg-radius-md);
  background: var(--hg-panel);
}
.hg-advice-icon {
  color: var(--hg-caution);
  margin-top: 0.15rem;
}
.hg-advice h3 {
  margin: 0;
  font-size: var(--hg-size-md);
}
.hg-advice p {
  margin: var(--hg-space-1) 0 0;
  max-width: 70ch;
}
.hg-advice-manual {
  margin-top: var(--hg-space-2);
}
.hg-advice-manual summary {
  cursor: pointer;
}
@media (max-width: 40rem) {
  .hg-advice {
    grid-template-columns: auto minmax(0, 1fr);
  }
  .hg-advice > :last-child {
    grid-column: 1 / -1;
    justify-self: start;
  }
}
</style>
