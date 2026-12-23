<script setup lang="ts">
import { STARTERS, type StarterId, starterCopy } from '@hangar/shared'
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { api, messageOf } from '../../api/client.ts'
import { useProjectsStore } from '../../stores/projects.ts'
import {
  BaseButton,
  BaseDialog,
  BaseField,
  BaseInput,
  BaseMessage,
  BaseSwitch,
  useNotify,
} from '../../ui/index.ts'

// Starter templates (D72): a small app in a new repository of the person's own GitHub, deployed.
const router = useRouter()
const notify = useNotify()
const projects = useProjectsStore()

const chosen = ref<StarterId | null>(null)
const repoName = ref('')
const isPrivate = ref(true)
const busy = ref(false)
const error = ref<string | null>(null)

function open(id: StarterId) {
  chosen.value = id
  repoName.value = repoName.value || 'my-app'
  error.value = null
}

async function create() {
  if (!chosen.value) return
  busy.value = true
  error.value = null
  try {
    const project = await api('createStarter', {
      body: { starter: chosen.value, repoName: repoName.value.trim(), private: isPrivate.value },
    })
    projects.upsert(project)
    notify.success(starterCopy.made(project.name))
    chosen.value = null
    if (project.latest) await router.push({ name: 'deployment', params: { id: project.latest.id } })
    else await router.push({ name: 'project', params: { name: project.name } })
  } catch (e) {
    error.value = messageOf(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section class="hg-starters" :aria-label="starterCopy.title">
    <div class="hg-starters-head">
      <h2 class="hg-starters-title">{{ starterCopy.title }}</h2>
      <p class="hg-muted">{{ starterCopy.meaning }}</p>
    </div>
    <ul class="hg-starters-list">
      <li v-for="starter in STARTERS" :key="starter.id">
        <button type="button" class="hg-starter" @click="open(starter.id)">
          <span class="hg-starter-mark" :data-starter="starter.id" aria-hidden="true">{{
            starter.mark
          }}</span>
          <span class="hg-starter-text">
            <span class="hg-starter-name">{{ starter.name }}</span>
            <span class="hg-starter-summary">{{ starter.summary }}</span>
          </span>
        </button>
      </li>
    </ul>
  </section>

  <BaseDialog
    :visible="chosen !== null"
    :title="starterCopy.dialogTitle(STARTERS.find((s) => s.id === chosen)?.name ?? '')"
    @update:visible="(v: boolean) => !v && (chosen = null)"
  >
    <form class="hg-form" @submit.prevent="create">
      <BaseField :label="starterCopy.repoName" for="starter-repo" :help="starterCopy.repoHelp">
        <BaseInput id="starter-repo" v-model="repoName" mono autocomplete="off" />
      </BaseField>
      <label class="hg-starter-private">
        <BaseSwitch id="starter-private" v-model="isPrivate" />
        <span>
          {{ starterCopy.private }}
          <span class="hg-muted">{{ starterCopy.privateHelp }}</span>
        </span>
      </label>
      <BaseMessage v-if="error" tone="error">{{ error }}</BaseMessage>
      <div class="hg-starter-actions">
        <BaseButton variant="ghost" :label="starterCopy.cancel" @click="chosen = null" />
        <BaseButton
          type="submit"
          variant="primary"
          icon="rocket"
          :label="busy ? starterCopy.making : starterCopy.make"
          :loading="busy"
        />
      </div>
    </form>
  </BaseDialog>
</template>

<style scoped>
.hg-starters {
  display: grid;
  gap: var(--hg-space-3);
  margin-top: var(--hg-space-6);
}
.hg-starters-head p {
  margin: 0;
  font-size: var(--hg-size-base);
}
.hg-starters-title {
  margin: 0 0 var(--hg-space-1);
  font-size: var(--hg-size-sm);
  color: var(--hg-ink-muted);
  letter-spacing: 0;
}
.hg-starters-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 14rem), 1fr));
  gap: var(--hg-space-3);
}
.hg-starter {
  width: 100%;
  display: flex;
  align-items: center;
  gap: var(--hg-space-3);
  padding: var(--hg-space-3) var(--hg-space-4);
  border: 1px solid var(--hg-line);
  border-radius: var(--hg-radius-md);
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition:
    border-color var(--hg-motion-fast) var(--hg-motion-easing),
    transform var(--hg-motion-fast) var(--hg-motion-easing),
    scale var(--hg-motion-snap) var(--hg-motion-spring);
}
.hg-starter:hover,
.hg-starter:focus-visible {
  border-color: var(--hg-accent);
}
.hg-starter:active {
  transform: translateY(1px);
}
.hg-starter-mark {
  flex: none;
  display: grid;
  place-items: center;
  width: 2.5rem;
  height: 2.5rem;
  border-radius: var(--hg-radius-md);
  font-family: var(--hg-mono);
  font-size: var(--hg-size-sm);
  font-weight: 700;
  color: var(--hg-accent);
  background: color-mix(in srgb, var(--hg-accent) 12%, transparent);
}
.hg-starter-text {
  display: grid;
  gap: 2px;
  min-width: 0;
}
.hg-starter-name {
  font-weight: 600;
}
.hg-starter-summary {
  color: var(--hg-ink-muted);
  font-size: var(--hg-size-base);
}
.hg-starter-private {
  display: flex;
  align-items: flex-start;
  gap: var(--hg-space-3);
}
.hg-starter-private .hg-muted {
  display: block;
  font-size: var(--hg-size-sm);
}
.hg-starter-actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--hg-space-2);
}
</style>
