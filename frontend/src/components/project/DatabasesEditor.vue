<script setup lang="ts">
import { ADDONS, type AddonKind, addonsCopy, findAddon, type ProjectView } from '@hangar/shared'
import { computed, ref } from 'vue'
import { api, messageOf } from '../../api/client.ts'
import { useProjectsStore } from '../../stores/projects.ts'
import { BaseButton, BaseDialog, BaseIcon, BaseSegmented, useNotify } from '../../ui/index.ts'
import HgPanel from '../HgPanel.vue'

// Databases beside an app (D63): one click runs Postgres, MySQL, Redis or MongoDB next to it on
// its own private network, keeps the data across deploys, and gives the app the address it needs.
const props = defineProps<{ project: ProjectView }>()
const projects = useProjectsStore()
const notify = useNotify()

const added = computed(() => props.project.addons.flatMap((k) => findAddon(k) ?? []))
const available = computed(() => ADDONS.filter((a) => !props.project.addons.includes(a.kind)))
/** The variables an add-on gives the app, as names only; their values hold the password. */
const envNames = (kind: AddonKind) => Object.keys(findAddon(kind)!.env('•'))

const busy = ref<AddonKind | null>(null)
async function add(kind: AddonKind) {
  busy.value = kind
  try {
    const result = await api('addAddon', { params: { id: props.project.id }, body: { kind } })
    await projects.refresh(props.project.id)
    const name = findAddon(kind)!.name
    notify.success(
      result.deploying ? addonsCopy.addedDeploying(name) : addonsCopy.added(name),
      result.kept.length ? addonsCopy.kept(result.kept) : undefined,
    )
  } catch (e) {
    notify.error(messageOf(e))
  } finally {
    busy.value = null
  }
}

const removing = ref<AddonKind | null>(null)
const keepData = ref<'keep' | 'delete'>('keep')
const removingName = computed(() => (removing.value ? findAddon(removing.value)!.name : ''))
function askRemove(kind: AddonKind) {
  keepData.value = 'keep'
  removing.value = kind
}
async function remove() {
  const kind = removing.value
  if (!kind) return
  busy.value = kind
  try {
    await api('removeAddon', {
      params: { id: props.project.id, kind },
      query: { data: keepData.value },
    })
    await projects.refresh(props.project.id)
    notify.success(addonsCopy.removed(findAddon(kind)!.name))
    removing.value = null
  } catch (e) {
    notify.error(messageOf(e))
  } finally {
    busy.value = null
  }
}
</script>

<template>
  <HgPanel v-if="!project.catalogId" :title="addonsCopy.title" :description="addonsCopy.meaning">
    <ul v-if="added.length" class="hg-addons-added" role="list">
      <li v-for="a in added" :key="a.kind" class="hg-addon-row">
        <span class="hg-addon-mark" :data-kind="a.kind" aria-hidden="true">
          <BaseIcon name="database" :size="16" />
        </span>
        <div class="hg-addon-text">
          <strong>{{ a.name }}</strong>
          <span class="hg-muted">
            {{ addonsCopy.gives }}
            <code v-for="(n, i) in envNames(a.kind)" :key="n"
              >{{ n }}<template v-if="i < envNames(a.kind).length - 1">, </template></code
            >
          </span>
        </div>
        <BaseButton
          size="sm"
          variant="ghost"
          icon="trash"
          :label="addonsCopy.remove"
          :disabled="busy !== null"
          @click="askRemove(a.kind)"
        />
      </li>
    </ul>

    <div v-if="available.length" class="hg-addons-choices">
      <button
        v-for="a in available"
        :key="a.kind"
        type="button"
        class="hg-addon-choice"
        :data-kind="a.kind"
        :disabled="busy !== null"
        :aria-busy="busy === a.kind"
        @click="add(a.kind)"
      >
        <span class="hg-addon-mark" :data-kind="a.kind" aria-hidden="true">
          <BaseIcon :name="busy === a.kind ? 'restart' : 'plus'" :size="14" />
        </span>
        <span class="hg-addon-choice-text">
          <strong>{{ a.name }}</strong>
          <span class="hg-muted">{{ a.summary }}</span>
        </span>
      </button>
    </div>
    <p class="hg-muted hg-addons-note">{{ addonsCopy.note }}</p>

    <BaseDialog
      :visible="removing !== null"
      :title="addonsCopy.removeTitle(removingName)"
      @update:visible="(v) => !v && (removing = null)"
    >
      <div class="hg-addon-remove">
        <p>{{ addonsCopy.removeBody }}</p>
        <BaseSegmented
          v-model="keepData"
          :label="addonsCopy.dataLabel"
          :options="[
            { label: addonsCopy.keepData, value: 'keep' },
            { label: addonsCopy.deleteData, value: 'delete' },
          ]"
        />
        <p class="hg-muted">
          {{ keepData === 'keep' ? addonsCopy.keepMeaning : addonsCopy.deleteMeaning }}
        </p>
      </div>
      <template #footer>
        <BaseButton variant="ghost" label="Cancel" @click="removing = null" />
        <BaseButton
          :variant="keepData === 'delete' ? 'danger' : 'primary'"
          :label="addonsCopy.remove"
          :loading="busy === removing"
          @click="remove"
        />
      </template>
    </BaseDialog>
  </HgPanel>
</template>

<style scoped>
.hg-addons-added {
  list-style: none;
  margin: 0 0 var(--hg-space-4);
  padding: 0;
  display: grid;
  gap: var(--hg-space-2);
}
.hg-addon-row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--hg-space-3);
  padding: var(--hg-space-3);
  border: 1px solid var(--hg-line);
  border-radius: var(--hg-radius-md);
}
.hg-addon-text {
  display: grid;
  gap: 2px;
  font-size: var(--hg-size-base);
  min-width: 0;
}
.hg-addon-text code {
  font-size: var(--hg-size-xs);
}
.hg-addon-mark {
  display: grid;
  place-items: center;
  width: 2rem;
  height: 2rem;
  border-radius: var(--hg-radius-sm);
  color: var(--addon-ink);
  background: color-mix(in srgb, var(--addon-ink) 14%, transparent);
  flex: none;
  --addon-ink: var(--hg-accent);
}
[data-kind='postgres'] {
  --addon-ink: var(--hg-addon-postgres);
}
[data-kind='mysql'] {
  --addon-ink: var(--hg-addon-mysql);
}
[data-kind='redis'] {
  --addon-ink: var(--hg-addon-redis);
}
[data-kind='mongodb'] {
  --addon-ink: var(--hg-addon-mongodb);
}
.hg-addons-choices {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
  gap: var(--hg-space-2);
}
.hg-addon-choice {
  display: flex;
  align-items: flex-start;
  gap: var(--hg-space-3);
  padding: var(--hg-space-3);
  text-align: left;
  color: inherit;
  font: inherit;
  background: transparent;
  border: 1px dashed var(--hg-line);
  border-radius: var(--hg-radius-md);
  cursor: pointer;
  transition:
    border-color 120ms ease,
    background-color 120ms ease,
    transform 120ms ease,
    scale var(--hg-motion-snap) var(--hg-motion-spring);
}
.hg-addon-choice:hover:not(:disabled) {
  border-style: solid;
  border-color: var(--addon-ink);
  background: color-mix(in srgb, var(--addon-ink) 6%, transparent);
}
.hg-addon-choice:active:not(:disabled) {
  transform: translateY(1px);
}
.hg-addon-choice:disabled {
  opacity: 0.6;
  cursor: default;
}
.hg-addon-choice[aria-busy='true'] .hg-addon-mark :deep(svg) {
  animation: hg-addon-spin 0.9s linear infinite;
}
@keyframes hg-addon-spin {
  to {
    transform: rotate(360deg);
  }
}
.hg-addon-choice-text {
  display: grid;
  gap: 2px;
  font-size: var(--hg-size-base);
}
.hg-addons-note {
  margin: var(--hg-space-3) 0 0;
  font-size: var(--hg-size-xs);
}
.hg-addon-remove {
  display: grid;
  gap: var(--hg-space-3);
}
.hg-addon-remove p {
  margin: 0;
}
@media (prefers-reduced-motion: reduce) {
  .hg-addon-choice,
  .hg-addon-choice[aria-busy='true'] .hg-addon-mark :deep(svg) {
    transition: none;
    animation: none;
  }
}
</style>
