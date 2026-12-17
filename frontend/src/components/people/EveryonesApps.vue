<script setup lang="ts">
import { catalogApp, type PeopleAppsView, quotaCopy } from '@hangar/shared'
import { onMounted, ref } from 'vue'
import { api, messageOf } from '../../api/client.ts'
import { formatBytes } from '../../lib/format.ts'
import { BaseMessage, BaseSkeleton } from '../../ui/index.ts'
import HgPanel from '../HgPanel.vue'

// Everyone's apps on one page (D64), so a teacher can see who is stuck without opening anyone's
// work. Names, states and what each account uses; never code, logs or variables.
const people = ref<PeopleAppsView | null>(null)
const error = ref<string | null>(null)
async function load() {
  try {
    people.value = await api('peopleApps')
  } catch (e) {
    error.value = messageOf(e)
  }
}
onMounted(load)
defineExpose({ load })

const gb = (mb: number) => `${(mb / 1024).toFixed(mb % 1024 === 0 ? 0 : 1)} GB`
const appLabel = (a: PeopleAppsView[number]['apps'][number]) =>
  a.catalogId ? (catalogApp(a.catalogId)?.name ?? a.name) : null
/** How full a limit is, 0 to 1, for the thin bar under each figure. */
const fill = (used: number, limit: number | null) => (limit ? Math.min(1, used / limit) : 0)
</script>

<template>
  <HgPanel :title="quotaCopy.everyone" :description="quotaCopy.everyoneMeaning">
    <BaseMessage v-if="error" tone="error">{{ error }}</BaseMessage>
    <BaseSkeleton v-else-if="!people" height="8rem" />
    <div v-else class="hg-everyone">
      <article v-for="p in people" :key="p.userId" class="hg-everyone-person">
        <header>
          <strong>{{ p.username }}</strong>
          <dl class="hg-everyone-usage">
            <div>
              <dt>{{ quotaCopy.apps }}</dt>
              <dd>
                {{ quotaCopy.of(String(p.usage.apps), p.limits.apps?.toString() ?? null) }}
                <span class="hg-meter" :style="{ '--fill': fill(p.usage.apps, p.limits.apps) }" />
              </dd>
            </div>
            <div>
              <dt>{{ quotaCopy.memory }}</dt>
              <dd>
                {{
                  quotaCopy.of(
                    gb(p.usage.memoryMb),
                    p.limits.memoryMb === null ? null : gb(p.limits.memoryMb),
                  )
                }}

                <span
                  class="hg-meter"
                  :style="{ '--fill': fill(p.usage.memoryMb, p.limits.memoryMb) }"
                />
              </dd>
            </div>
            <div>
              <dt>{{ quotaCopy.storage }}</dt>
              <dd>
                {{
                  quotaCopy.of(
                    formatBytes(p.usage.storageBytes),
                    p.limits.storageGb === null ? null : `${p.limits.storageGb} GB`,
                  )
                }}

                <span
                  class="hg-meter"
                  :style="{
                    '--fill': fill(
                      p.usage.storageBytes,
                      p.limits.storageGb === null ? null : p.limits.storageGb * 1024 ** 3,
                    ),
                  }"
                />
              </dd>
            </div>
          </dl>
        </header>
        <ul v-if="p.apps.length" class="hg-everyone-apps" role="list">
          <li v-for="a in p.apps" :key="a.name" :data-state="a.state">
            <span class="hg-everyone-dot" aria-hidden="true" />
            <span class="hg-everyone-name">{{ a.name }}</span>
            <span v-if="appLabel(a)" class="hg-muted">{{ appLabel(a) }}</span>
            <span class="hg-everyone-state">{{ quotaCopy.appStates[a.state] }}</span>
          </li>
        </ul>
        <p v-else class="hg-muted hg-everyone-none">{{ quotaCopy.noApps }}</p>
      </article>
    </div>
  </HgPanel>
</template>

<style scoped>
.hg-everyone {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(19rem, 1fr));
  gap: var(--hg-space-4);
}
.hg-everyone-person {
  display: grid;
  gap: var(--hg-space-3);
  align-content: start;
  padding: var(--hg-space-4);
  border: 1px solid var(--hg-line);
  border-radius: var(--hg-radius-md);
}
.hg-everyone-person header {
  display: grid;
  gap: var(--hg-space-3);
}
.hg-everyone-usage {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--hg-space-3);
  margin: 0;
}
.hg-everyone-usage dt {
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
}
.hg-everyone-usage dd {
  margin: 2px 0 0;
  font-size: var(--hg-size-sm);
  font-variant-numeric: tabular-nums;
}
.hg-meter {
  display: block;
  margin-top: 4px;
  height: 3px;
  border-radius: 2px;
  background:
    linear-gradient(
      90deg,
      var(--hg-accent) calc(var(--fill) * 100%),
      transparent calc(var(--fill) * 100%)
    ),
    var(--hg-line);
}
.hg-everyone-apps {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 2px;
  font-size: var(--hg-size-sm);
}
.hg-everyone-apps li {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto auto;
  align-items: center;
  gap: var(--hg-space-2);
  padding: var(--hg-space-1) 0;
}
.hg-everyone-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hg-everyone-state {
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
}
.hg-everyone-dot {
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 50%;
  background: var(--hg-line);
}
[data-state='running'] .hg-everyone-dot {
  background: var(--hg-status-ready);
}
[data-state='failed'] .hg-everyone-dot {
  background: var(--hg-status-failed);
}
[data-state='deploying'] .hg-everyone-dot {
  background: var(--hg-accent);
}
.hg-everyone-none {
  margin: 0;
  font-size: var(--hg-size-base);
}
</style>
