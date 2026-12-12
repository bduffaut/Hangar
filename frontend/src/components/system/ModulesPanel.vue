<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { messageOf } from '../../api/client.ts'
import { useModulesStore } from '../../stores/modules.ts'
import HgPanel from '../HgPanel.vue'
import { BaseMessage, BaseSwitch } from '../../ui/index.ts'

// Turns modules (D77) on and off. The same switch as modules.<id>.enabled in hangar.yml, which
// Hangar rewrites to match.
const store = useModulesStore()
const busy = ref<string | null>(null)
const error = ref<string | null>(null)

onMounted(() => void store.load(true))

async function toggle(id: string, enabled: boolean) {
  busy.value = id
  error.value = null
  try {
    await store.setEnabled(id, enabled)
  } catch (e) {
    error.value = messageOf(e)
  } finally {
    busy.value = null
  }
}
</script>

<template>
  <HgPanel
    title="Modules"
    description="Parts of Hangar you can turn on and off. Each is also modules.<name>.enabled in hangar.yml."
  >
    <p v-if="store.loaded && !store.modules.length" class="hg-muted">
      This build of Hangar has no modules.
    </p>
    <ul class="hg-modules">
      <li v-for="m in store.modules" :key="m.id" class="hg-module">
        <BaseSwitch
          :id="`module-${m.id}`"
          :model-value="m.enabled"
          :disabled="busy !== null"
          @update:model-value="(on: boolean) => toggle(m.id, on)"
        />
        <div>
          <label :for="`module-${m.id}`" class="hg-module-name">{{ m.name }}</label>
          <p class="hg-muted">{{ m.description }}</p>
          <p v-if="m.enabled && m.services.length" class="hg-module-services">
            <span v-for="s in m.services" :key="s.name" :class="s.running ? 'is-up' : 'is-down'">
              {{ s.name }} {{ s.running ? 'running' : 'starting' }}
            </span>
          </p>
        </div>
      </li>
    </ul>
    <BaseMessage v-if="error" tone="error">{{ error }}</BaseMessage>
  </HgPanel>
</template>

<style scoped>
.hg-modules {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: var(--hg-space-4);
}
.hg-module {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: var(--hg-space-3);
  align-items: start;
}
.hg-module p {
  margin: var(--hg-space-1) 0 0;
}
.hg-module-name {
  font-weight: var(--hg-weight-semibold);
}
.hg-module-services {
  display: flex;
  flex-wrap: wrap;
  gap: var(--hg-space-3);
  font-size: var(--hg-size-xs);
  font-family: var(--hg-mono);
}
.is-up {
  color: var(--hg-status-ready);
}
.is-down {
  color: var(--hg-status-building);
}
</style>
