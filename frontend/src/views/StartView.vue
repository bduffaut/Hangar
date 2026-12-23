<script setup lang="ts">
import { type AccountView, type SettingsView, startCopy } from '@hangar/shared'
import { computed, onMounted, ref } from 'vue'
import { api } from '../api/client.ts'
import CopyField from '../components/CopyField.vue'
import PageHeader from '../components/PageHeader.vue'
import { useDocumentTitle } from '../composables/useDocumentTitle.ts'
import { goToGithub } from '../lib/github.ts'
import { BaseButton, BaseExpand, BaseIcon, BaseSkeleton } from '../ui/index.ts'

// First steps, in order. Each one is checked against the real state (the private address, GitHub,
// settings and projects), so the list checks itself off as things happen.
useDocumentTitle(startCopy.title)
const steps = startCopy.steps

const account = ref<AccountView | null>(null)
const repoCount = ref<number | null>(null)
const internetReady = ref<boolean | null>(null)
const settings = ref<SettingsView | null>(null)
const projectCount = ref<number | null>(null)
const loaded = ref(false)
const open = ref<string | null>(null)

/** Opened through the private Tailscale address: this device is set up already. */
const onPrivateAddress = window.location.hostname.endsWith('.ts.net')

async function check() {
  account.value = await api('getAccount').catch(() => null)
  repoCount.value = account.value?.github.connected
    ? await api('githubRepos')
        .then((r) => r.length)
        .catch(() => null)
    : null
  const [found, projects] = await Promise.all([
    api('getSettings').catch(() => null),
    api('listProjects').catch(() => null),
  ])
  settings.value = found
  internetReady.value = found ? found.tunnelConfigured && found.publicDomains.length > 0 : null
  projectCount.value = projects?.length ?? null
  loaded.value = true
}
onMounted(check)

// A beginner's order (decision in plan.md): the first app can come from the catalog, so GitHub and
// repositories are only for people who publish their own code, and come last as optional steps.
type Key = 'devices' | 'firstApp' | 'internet' | 'github' | 'repos'
const rows = computed(() => {
  const github = account.value?.github.connected ?? false
  const list: { key: Key; done: boolean; optional?: boolean }[] = [
    { key: 'devices', done: onPrivateAddress, optional: !settings.value?.privateUrl },
    { key: 'firstApp', done: (projectCount.value ?? 0) > 0 },
    { key: 'internet', done: internetReady.value === true, optional: true },
    { key: 'github', done: github, optional: true },
    { key: 'repos', done: github && (repoCount.value ?? 0) > 0, optional: true },
  ]
  return list
})
/** The first step not done yet; optional ones count once everything else is. */
const current = computed(
  () =>
    rows.value.find((r) => !r.done && !r.optional)?.key ??
    rows.value.find((r) => !r.done)?.key ??
    null,
)
const expanded = (key: Key) => (open.value ?? current.value) === key

const doneCount = computed(() => rows.value.filter((r) => r.done).length)

const chooseRepos = () =>
  account.value?.githubApp && window.open(account.value.githubApp.installUrl, '_blank', 'noopener')
</script>

<template>
  <PageHeader :title="startCopy.title" :subtitle="startCopy.subtitle" />

  <div v-if="!loaded" class="hg-start-loading">
    <BaseSkeleton v-for="n in 5" :key="n" height="4rem" />
  </div>

  <div v-else class="hg-start-layout">
    <!-- How far along you are, as a course: one waypoint per step, flown ones in magenta. -->
    <aside class="hg-start-progress" aria-label="Progress">
      <p class="hg-start-count">
        <span class="hg-display">{{ doneCount }}</span>
        <span class="hg-muted">{{ startCopy.progress(rows.length) }}</span>
      </p>
      <ol class="hg-start-course" aria-hidden="true">
        <li
          v-for="row in rows"
          :key="row.key"
          :class="{ 'is-done': row.done, 'is-current': current === row.key }"
        />
      </ol>
      <p v-if="current" class="hg-muted hg-start-next">
        {{ startCopy.next }}: {{ steps[current].title }}
      </p>
      <template v-else>
        <p class="hg-start-next">{{ startCopy.allDone }}</p>
        <RouterLink :to="{ name: 'apps' }">{{ startCopy.publishNext }}</RouterLink>
      </template>
    </aside>
    <ol class="hg-start">
      <li
        v-for="(row, i) in rows"
        :key="row.key"
        class="hg-step"
        :class="{
          'is-done': row.done,
          'is-current': current === row.key,
          'is-open': expanded(row.key),
        }"
      >
        <button
          type="button"
          class="hg-step-head"
          :aria-expanded="expanded(row.key)"
          @click="open = expanded(row.key) ? '' : row.key"
        >
          <span class="hg-step-mark" aria-hidden="true">
            <BaseIcon v-if="row.done" name="check" :size="14" />
            <template v-else>{{ i + 1 }}</template>
          </span>
          <span class="hg-step-title">{{ steps[row.key].title }}</span>
          <span class="hg-step-state">
            {{
              row.done
                ? startCopy.done
                : current === row.key
                  ? startCopy.next
                  : row.optional
                    ? startCopy.optional
                    : ''
            }}
          </span>
        </button>

        <BaseExpand>
          <div v-if="expanded(row.key)" class="hg-step-body">
            <p class="hg-muted">{{ steps[row.key].body }}</p>

            <template v-if="row.key === 'github' && !row.done">
              <BaseButton
                v-if="account?.githubApp"
                variant="primary"
                icon="github"
                :label="steps.github.action"
                @click="goToGithub({ purpose: 'link' })"
              />
              <p v-else>
                {{ steps.github.tokenInstead }}
                <RouterLink :to="{ name: 'account' }">{{ steps.github.toAccount }}</RouterLink>
              </p>
            </template>

            <template v-if="row.key === 'devices'">
              <template v-if="settings?.privateUrl">
                <CopyField :value="settings.privateUrl" :label="steps.devices.label" />
                <ol class="hg-step-list">
                  <li v-for="line in steps.devices.how" :key="line">{{ line }}</li>
                </ol>
              </template>
              <p v-else class="hg-muted">{{ steps.devices.noTailscale }}</p>
            </template>

            <p v-if="row.key === 'repos' && !account?.github.connected" class="hg-step-note">
              {{ steps.repos.needsGithub }}
            </p>
            <div v-else-if="row.key === 'repos'" class="hg-step-actions">
              <p v-if="row.done" class="hg-step-ok">{{ steps.repos.found(repoCount ?? 0) }}</p>
              <BaseButton
                v-if="account?.githubApp"
                :variant="row.done ? 'secondary' : 'primary'"
                icon="github"
                :label="steps.repos.action"
                @click="chooseRepos"
              />
              <BaseButton
                variant="ghost"
                icon="restart"
                :label="steps.repos.check"
                @click="check"
              />
            </div>

            <div v-if="row.key === 'internet' && !row.done" class="hg-step-actions">
              <RouterLink
                v-slot="{ navigate }"
                :to="{ name: 'settings', params: { section: 'public' } }"
                custom
              >
                <BaseButton icon="cloud" :label="steps.internet.action" @click="navigate" />
              </RouterLink>
              <p class="hg-muted hg-step-note">{{ steps.internet.skip }}</p>
            </div>

            <p v-if="row.key === 'firstApp' && row.done" class="hg-step-ok">
              {{ steps.firstApp.ok }}
            </p>
            <div v-else-if="row.key === 'firstApp'" class="hg-step-actions">
              <RouterLink v-slot="{ navigate }" :to="{ name: 'apps' }" custom>
                <BaseButton
                  variant="primary"
                  icon="grid"
                  :label="steps.firstApp.action"
                  @click="navigate"
                />
              </RouterLink>
              <RouterLink :to="{ name: 'publish' }">{{ steps.firstApp.orPublish }}</RouterLink>
            </div>
          </div>
        </BaseExpand>
      </li>
    </ol>
  </div>
</template>

<style scoped>
.hg-start-loading {
  display: grid;
  gap: var(--hg-space-3);
  max-width: 52rem;
}
/* The steps on the left; on the right, straight on the chart, how far along you are. */
.hg-start-layout {
  display: grid;
  grid-template-columns: minmax(0, 52rem) minmax(14rem, 20rem);
  align-items: start;
  gap: var(--hg-space-6) clamp(var(--hg-space-5), 4vw, 5rem);
}
.hg-start-progress {
  grid-column: 2;
  grid-row: 1;
  position: sticky;
  top: var(--hg-space-6);
  display: grid;
  gap: var(--hg-space-3);
  justify-items: start;
}
.hg-start-count {
  display: grid;
  gap: var(--hg-space-1);
}
.hg-start-count .hg-display {
  font-size: var(--hg-size-hero);
}
.hg-start-course {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  align-items: center;
  width: 100%;
}
.hg-start-course li {
  flex: 1;
  display: flex;
  align-items: center;
}
.hg-start-course li::before {
  content: '';
  flex: none;
  width: 0.7rem;
  height: 0.7rem;
  transform: rotate(45deg);
  border: 1.5px solid var(--hg-ink-muted);
  background: var(--hg-canvas);
}
.hg-start-course li:not(:last-child)::after {
  content: '';
  flex: 1;
  height: 2px;
  margin-inline: 0.2rem;
  background: var(--hg-line);
}
.hg-start-course li:last-child {
  flex: none;
}
.hg-start-course li.is-done::before {
  background: var(--hg-accent);
  border-color: var(--hg-accent);
}
.hg-start-course li.is-done:not(:last-child)::after {
  background: var(--hg-accent);
}
.hg-start-course li.is-current::before {
  border-color: var(--hg-accent);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--hg-accent) 22%, transparent);
}
.hg-start-next {
  font-size: var(--hg-size-base);
}
@media (max-width: 64rem) {
  .hg-start-layout {
    grid-template-columns: minmax(0, 1fr);
  }
  .hg-start-progress {
    grid-column: auto;
    grid-row: auto;
    position: static;
  }
  .hg-start-count .hg-display {
    font-size: var(--hg-size-xxxl);
  }
}
.hg-start {
  list-style: none;
  margin: 0;
  padding: 0;
  max-width: 52rem;
  position: relative;
}
/* The course from the first step to the last. */
.hg-start::before {
  content: '';
  position: absolute;
  left: calc(1.1rem + var(--hg-space-4) - 1px);
  top: 2rem;
  bottom: 2rem;
  border-left: 2px dashed var(--hg-line);
}
.hg-step {
  position: relative;
  margin-bottom: var(--hg-space-2);
  background: color-mix(in srgb, var(--hg-panel) 70%, transparent);
  border: 1px solid transparent;
}
.hg-step.is-open {
  background: var(--hg-panel);
  border-color: var(--hg-line);
}
.hg-step-head {
  --hg-press: 0.985;
  width: 100%;
  display: flex;
  align-items: center;
  gap: var(--hg-space-4);
  padding: var(--hg-space-3) var(--hg-space-4);
  font: inherit;
  color: var(--hg-ink);
  text-align: left;
  background: none;
  border: 0;
  cursor: pointer;
}
.hg-step-head:hover {
  background: color-mix(in srgb, var(--hg-raised) 55%, transparent);
}
.hg-step-mark {
  position: relative;
  isolation: isolate;
  flex: none;
  display: grid;
  place-items: center;
  width: 2.2rem;
  height: 2.2rem;
  font-size: var(--hg-size-sm);
  font-weight: var(--hg-weight-bold);
  color: var(--hg-ink-muted);
}
.hg-step-mark::before {
  content: '';
  position: absolute;
  inset: 0.32rem;
  z-index: -1;
  background: var(--hg-canvas);
  border: 2px solid var(--hg-line);
  transform: rotate(45deg);
}
.is-current .hg-step-mark {
  color: var(--hg-accent);
}
.is-current .hg-step-mark::before {
  border-color: var(--hg-accent);
}
.is-done .hg-step-mark {
  color: var(--hg-canvas);
}
.is-done .hg-step-mark::before {
  background: var(--hg-status-ready);
  border-color: var(--hg-status-ready);
}
.hg-step-title {
  flex: 1;
  font-size: var(--hg-size-md);
  font-weight: var(--hg-weight-bold);
}
.is-done .hg-step-title {
  color: var(--hg-ink-muted);
}
.hg-step-state {
  font-size: var(--hg-size-base);
  color: var(--hg-ink-muted);
}
.is-current .hg-step-state {
  color: var(--hg-accent);
}
.is-done .hg-step-state {
  color: var(--hg-status-ready);
}
.hg-step-body {
  display: grid;
  gap: var(--hg-space-4);
  padding: 0 var(--hg-space-5) var(--hg-space-5) calc(2.2rem + var(--hg-space-4) * 2);
}
.hg-step-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--hg-space-3);
}
.hg-step-ok {
  color: var(--hg-status-ready);
  flex-basis: 100%;
}
.hg-step-note {
  font-size: var(--hg-size-base);
}
@media (max-width: 36rem) {
  .hg-step-body {
    padding-left: var(--hg-space-4);
  }
}
.hg-step-list {
  margin: var(--hg-space-3) 0 0;
  padding-left: 1.2rem;
  display: grid;
  gap: var(--hg-space-1);
}
</style>
