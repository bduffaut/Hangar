<script setup lang="ts">
import type { VisitorsSettingsView, VisitorsState } from '@hangar/shared'
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { api, messageOf } from '../api/client.ts'
import EmptyState from './EmptyState.vue'
import HgPanel from './HgPanel.vue'
import { BaseButton, BaseMessage, BaseSkeleton, BaseSwitch } from '../ui/index.ts'

// Visitor tracking for the whole computer (D59): one Umami counts the visits to every public site,
// and Hangar adds its script to their pages. Admins only.
const router = useRouter()
const view = ref<VisitorsSettingsView | null>(null)
const error = ref<string | null>(null)
const busy = ref(false)

async function run(action: () => Promise<VisitorsSettingsView>) {
  busy.value = true
  error.value = null
  try {
    view.value = await action()
  } catch (e) {
    error.value = messageOf(e)
  } finally {
    busy.value = false
  }
}
const load = () => run(() => api('getVisitors'))
const toggle = (on: boolean) => run(() => api('updateVisitors', { body: { on } }))
onMounted(load)

const STATE: Record<VisitorsState, { label: string; live: 'on' | 'off' | 'warn' }> = {
  ready: { label: 'Counting', live: 'on' },
  off: { label: 'Off', live: 'off' },
  not_installed: { label: 'Umami is not installed', live: 'off' },
  not_running: { label: 'Umami is not running', live: 'warn' },
  signin_failed: { label: 'Hangar cannot sign in to Umami', live: 'warn' },
  unreachable: { label: 'Umami is not answering', live: 'warn' },
  plugin_missing: { label: 'Waiting for the proxy', live: 'warn' },
}
</script>

<template>
  <HgPanel
    title="Visitor tracking"
    description="Count who opens the apps on your public addresses: how many people, which pages, and which sites sent them. Hangar adds Umami's small script to their pages, so nobody changes their code. It sets no cookies, and everything stays on this computer."
    :live="view ? STATE[view.state].live : null"
  >
    <BaseSkeleton v-if="!view && !error" height="6rem" />
    <BaseMessage v-if="error" tone="error">{{ error }}</BaseMessage>

    <div v-if="view" class="hg-visitors-settings">
      <template v-if="!view.app">
        <p class="hg-muted">
          Install <strong>Umami</strong> from Apps. Once it is live, every app with a public address
          is counted, and each one gets a Visitors tab.
        </p>
        <div>
          <BaseButton
            variant="primary"
            icon="download"
            label="Install Umami"
            @click="router.push({ name: 'app-install', params: { id: 'umami' } })"
          />
        </div>
      </template>

      <template v-else>
        <div class="hg-visitors-settings-row">
          <BaseSwitch
            id="visitors-on"
            :model-value="view.on"
            :disabled="busy"
            @update:model-value="toggle"
          />
          <label for="visitors-on">Count visitors on every public site</label>
        </div>
        <p class="hg-muted">
          {{ STATE[view.state].label }}, with
          <RouterLink :to="{ name: 'project', params: { name: view.app.name } }">{{
            view.app.name
          }}</RouterLink
          ><template v-if="view.app.url">
            (its console:
            <a :href="view.app.url" target="_blank" rel="noopener">{{
              view.app.url.replace(/^https?:\/\//, '')
            }}</a
            >)</template
          >. Owners can turn it off for one app under its Settings.
        </p>
        <BaseMessage v-if="view.message" tone="warn">{{ view.message }}</BaseMessage>
      </template>

      <table v-if="view.sites.length" class="hg-visitors-sites">
        <thead>
          <tr>
            <th>App</th>
            <th>Owner</th>
            <th>Public addresses</th>
            <th>Counted</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="site in view.sites" :key="site.app">
            <td>
              <RouterLink :to="{ name: 'project', params: { name: site.app } }">{{
                site.app
              }}</RouterLink>
            </td>
            <td>{{ site.owner }}</td>
            <td>
              <code v-for="h in site.hostnames" :key="h" class="hg-visitors-host">{{ h }}</code>
            </td>
            <td>
              <span v-if="site.tracked">Yes</span>
              <span v-else class="hg-muted">{{ site.reason }}</span>
            </td>
          </tr>
        </tbody>
      </table>
      <EmptyState
        v-else
        title="No app has a public address yet"
        body="Visitors are counted only for apps people reach from the internet."
      >
        <RouterLink
          v-slot="{ navigate }"
          :to="{ name: 'settings', params: { section: 'public' } }"
          custom
        >
          <BaseButton label="Set up public access" @click="navigate" />
        </RouterLink>
      </EmptyState>

      <div>
        <BaseButton
          size="sm"
          variant="ghost"
          icon="restart"
          label="Check again"
          :loading="busy"
          @click="load"
        />
      </div>
    </div>
  </HgPanel>
</template>

<style scoped>
.hg-visitors-settings {
  display: grid;
  gap: var(--hg-space-3);
}
.hg-visitors-settings p {
  margin: 0;
}
.hg-visitors-settings-row {
  display: flex;
  align-items: center;
  gap: var(--hg-space-3);
  font-size: var(--hg-size-base);
}
.hg-visitors-sites {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--hg-size-base);
}
.hg-visitors-sites th,
.hg-visitors-sites td {
  text-align: left;
  vertical-align: top;
  padding: var(--hg-space-2) var(--hg-space-3) var(--hg-space-2) 0;
  border-bottom: 1px solid var(--hg-line);
}
.hg-visitors-sites th {
  color: var(--hg-ink-muted);
  font-weight: 500;
}
.hg-visitors-host {
  display: block;
  overflow-wrap: anywhere;
}
</style>
