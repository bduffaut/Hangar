<script setup lang="ts">
import { catalogApp, type ProjectView, type SettingsView } from '@hangar/shared'
import { computed, onMounted, ref } from 'vue'
import { api, messageOf } from '../../api/client.ts'
import { useProjectsStore } from '../../stores/projects.ts'
import CopyField from '../CopyField.vue'
import HgPanel from '../HgPanel.vue'
import { BaseMessage, BaseSwitch } from '../../ui/index.ts'

// Private HTTPS (D57): the app on the machine's Tailscale name at a port of its own, with a
// certificate Tailscale makes and renews. Some apps only work on an https:// page.
const props = defineProps<{ project: ProjectView }>()
const projects = useProjectsStore()

const settings = ref<SettingsView | null>(null)
onMounted(async () => {
  settings.value = await api('getSettings').catch(() => null)
})
/** HTTPS certificates are on for the tailnet when the Control Tower itself has an https name. */
const available = computed(() => settings.value?.privateUrl?.startsWith('https://') ?? false)
const hasTailscale = computed(() => Boolean(settings.value?.privateUrl))
const required = computed(() => catalogApp(props.project.catalogId ?? '')?.privateHttps ?? null)

const on = computed(() => props.project.httpsPort !== null)
const busy = ref(false)
const error = ref<string | null>(null)
async function toggle(next: boolean) {
  busy.value = true
  error.value = null
  try {
    projects.upsert(
      await api('updateProject', {
        params: { id: props.project.id },
        body: { privateHttps: next },
      }),
    )
  } catch (e) {
    error.value = messageOf(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <HgPanel
    v-if="project.web && hasTailscale"
    title="Private https:// address"
    description="The app on this computer's Tailscale name, with a certificate Tailscale makes and renews. Only your own devices can open it."
  >
    <div class="hg-https">
      <p v-if="required" class="hg-muted">{{ required.why }}</p>
      <BaseMessage v-if="!available && !on" tone="info">
        HTTPS is not turned on for your Tailscale network yet. Turn on
        <strong>HTTPS Certificates</strong> at
        <a href="https://login.tailscale.com/admin/dns" target="_blank" rel="noopener"
          >login.tailscale.com/admin/dns</a
        >, then run <code>sudo hangar-tailscale</code> on the computer.
      </BaseMessage>
      <div class="hg-https-switch">
        <BaseSwitch
          id="https-switch"
          :model-value="on"
          :disabled="busy || (!available && !on) || (on && !!required)"
          @update:model-value="toggle"
        />
        <label for="https-switch">Give this app an https:// address</label>
      </div>
      <template v-if="project.httpsUrl">
        <CopyField :value="project.httpsUrl" label="Address" />
        <BaseMessage v-if="project.httpsProblem" tone="warn">
          The computer could not set it up: {{ project.httpsProblem }}
        </BaseMessage>
        <p class="hg-muted">
          It can take a few seconds to start answering. An app that tells people its own address
          picks the new one up on its next update.
        </p>
      </template>
      <BaseMessage v-if="error" tone="error">{{ error }}</BaseMessage>
    </div>
  </HgPanel>
</template>

<style scoped>
.hg-https {
  display: grid;
  gap: var(--hg-space-3);
  max-width: 36rem;
}
.hg-https-switch {
  display: flex;
  align-items: center;
  gap: var(--hg-space-3);
  font-size: var(--hg-size-base);
}
</style>
