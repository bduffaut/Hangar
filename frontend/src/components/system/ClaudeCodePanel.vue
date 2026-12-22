<script setup lang="ts">
import {
  MCP_GRANTS,
  MCP_KEY_DAYS,
  MCP_KEY_DAYS_DEFAULT,
  MCP_MODULE_ID,
  type McpGrant,
  type McpKeyView,
  type McpOverview,
  mcpCopy as copy,
} from '@hangar/shared'
import { computed, onMounted, ref } from 'vue'
import { api, messageOf } from '../../api/client.ts'
import { useNow } from '../../composables/useNow.ts'
import { absoluteTime, relativeTime } from '../../lib/format.ts'
import { useModulesStore } from '../../stores/modules.ts'
import {
  BaseButton,
  BaseField,
  BaseInput,
  BaseMessage,
  BaseSelect,
  BaseSkeleton,
  useConfirmAction,
} from '../../ui/index.ts'
import CopyField from '../CopyField.vue'
import HgPanel from '../HgPanel.vue'

// Claude Code on the owner's computers (D100): its access keys, and what they were used for.
const modules = useModulesStore()
const confirm = useConfirmAction()
const now = useNow()

const data = ref<McpOverview | null>(null)
const loadError = ref('')
const on = computed(() => modules.isOn(MCP_MODULE_ID))

async function load() {
  loadError.value = ''
  try {
    await modules.load()
    if (on.value) data.value = await api('mcpOverview')
  } catch (e) {
    loadError.value = messageOf(e)
  }
}
onMounted(load)

async function turnOn() {
  await modules.setEnabled(MCP_MODULE_ID, true)
  await load()
}

const name = ref('')
const days = ref<number>(MCP_KEY_DAYS_DEFAULT)
const dayOptions = MCP_KEY_DAYS.map((value) => ({ value, label: copy.days(value) }))
const making = ref(false)
const makeError = ref('')
/** The command with the new key. Only here, and gone once the page is left. */
const made = ref<{ name: string; command: string } | null>(null)

async function make() {
  making.value = true
  makeError.value = ''
  try {
    const wanted = name.value.trim()
    const body = { name: wanted, days: days.value as (typeof MCP_KEY_DAYS)[number] }
    const { command, overview } = await api('createMcpKey', { body })
    data.value = overview
    made.value = { name: wanted, command }
    name.value = ''
  } catch (e) {
    makeError.value = messageOf(e)
  } finally {
    making.value = false
  }
}

const permissionsOf = (key: McpKeyView) =>
  key.permissions.map((p) => copy.permissions[p]).join(', ')

const may = (key: McpKeyView, grant: McpGrant) => key.permissions.includes(grant)
/** The key whose Claude Code has to reconnect before it notices a change. */
const changed = ref('')

async function toggleGrant(key: McpKeyView, grant: McpGrant) {
  const giving = !may(key, grant)
  if (giving) {
    const { title, body, give } = copy.grants[grant]
    if (!(await confirm({ title: title(key.name), body, action: give }))) return
  }
  const grants = MCP_GRANTS.filter((g) => (g === grant ? giving : may(key, g)))
  data.value = await api('updateMcpKey', { params: { id: key.id }, body: { grants } })
  changed.value = key.name
}

async function revoke(key: McpKeyView) {
  const ok = await confirm({
    title: copy.revokeTitle(key.name),
    body: copy.revokeBody,
    action: copy.revoke,
    danger: true,
  })
  if (!ok) return
  data.value = await api('revokeMcpKey', { params: { id: key.id } })
  if (made.value?.name === key.name) made.value = null
}
</script>

<template>
  <BaseMessage v-if="loadError" tone="error">
    {{ loadError }}
    <template #action><BaseButton size="sm" label="Try again" @click="load" /></template>
  </BaseMessage>
  <BaseSkeleton v-else-if="!modules.loaded || (on && !data)" height="10rem" />

  <HgPanel v-else-if="!on" :title="copy.offTitle" :description="copy.offBody">
    <div><BaseButton variant="primary" :label="copy.turnOn" :action="turnOn" /></div>
  </HgPanel>

  <template v-else-if="data">
    <HgPanel :title="copy.keysTitle" :description="copy.keysBody">
      <div class="hg-mcp">
        <BaseMessage v-if="data.problem" tone="warn">{{ data.problem }}</BaseMessage>
        <form v-else class="hg-mcp-form" @submit.prevent="make">
          <BaseField :label="copy.name" for="mcp-name">
            <BaseInput id="mcp-name" v-model="name" placeholder="Mac" autocomplete="off" />
          </BaseField>
          <BaseField :label="copy.lasts" for="mcp-days">
            <BaseSelect id="mcp-days" v-model="days" :options="dayOptions" />
          </BaseField>
          <BaseButton type="submit" variant="primary" :loading="making" :label="copy.make" />
        </form>
        <BaseMessage v-if="makeError" tone="error">{{ makeError }}</BaseMessage>

        <div v-if="made" class="hg-mcp-made" role="status">
          <strong>{{ copy.madeTitle(made.name) }}</strong>
          <CopyField :value="made.command" secret :label="copy.command" />
          <p class="hg-muted">{{ copy.madeBody }}</p>
        </div>

        <BaseMessage v-if="changed" tone="success">{{ copy.reconnect(changed) }}</BaseMessage>
        <p v-if="!data.keys.length" class="hg-muted">{{ copy.noKeys }}</p>
        <ul v-else class="hg-mcp-list" :aria-label="copy.keysTitle">
          <li v-for="key in data.keys" :key="key.id">
            <div>
              <strong>{{ key.name }}</strong>
              <span class="hg-mcp-permission">{{ permissionsOf(key) }}</span>
              <p class="hg-muted">
                {{ copy.actsAs(key.username) }} ·
                <span :class="{ 'is-failed': key.expired }" :title="absoluteTime(key.expiresAt)">{{
                  key.expired
                    ? copy.expired
                    : copy.expires(new Date(key.expiresAt).toLocaleDateString())
                }}</span>
                ·
                {{ key.lastUsedAt ? copy.used(relativeTime(key.lastUsedAt, now)) : copy.neverUsed }}
              </p>
            </div>
            <div class="hg-mcp-actions">
              <template v-for="grant in MCP_GRANTS" :key="grant">
                <BaseButton
                  v-if="may(key, grant) || (!data.problem && !key.expired)"
                  size="sm"
                  :label="may(key, grant) ? copy.grants[grant].take : copy.grants[grant].give"
                  :aria-label="`${may(key, grant) ? copy.grants[grant].take : copy.grants[grant].give}: ${key.name}`"
                  :action="() => toggleGrant(key, grant)"
                />
              </template>
              <BaseButton
                size="sm"
                :label="copy.revoke"
                :aria-label="`${copy.revoke} ${key.name}`"
                :action="() => revoke(key)"
              />
            </div>
          </li>
        </ul>
      </div>
    </HgPanel>

    <HgPanel :title="copy.callsTitle" :description="copy.callsBody">
      <template #actions>
        <BaseButton size="sm" variant="ghost" icon="restart" label="Refresh" :action="load" />
      </template>
      <p v-if="!data.calls.length" class="hg-muted">{{ copy.noCalls }}</p>
      <ul v-else class="hg-mcp-list is-calls" :aria-label="copy.callsTitle">
        <li v-for="call in data.calls" :key="call.id">
          <div>
            <code>{{ call.tool }}</code>
            <span v-if="call.target" class="hg-mcp-target">{{ call.target }}</span>
            <p v-if="call.error" class="is-failed">{{ call.error }}</p>
          </div>
          <span class="hg-muted hg-mcp-when" :title="absoluteTime(call.at)">
            {{ copy.callStatuses[call.status] }} · {{ call.keyName }} ·
            {{ relativeTime(call.at, now) }}
          </span>
        </li>
      </ul>
    </HgPanel>
  </template>
</template>

<style scoped>
.hg-mcp {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--hg-space-4);
}
.hg-mcp-form {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 10rem auto;
  align-items: start;
  gap: var(--hg-space-3);
}
.hg-mcp-form > :last-child {
  align-self: end;
}
.hg-mcp-made {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--hg-space-2);
}
.hg-mcp p {
  margin: 0;
}
.hg-mcp-list {
  list-style: none;
  margin: 0;
  padding: 0;
}
.hg-mcp-list li {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: var(--hg-space-1) var(--hg-space-4);
  padding: var(--hg-space-3) 0;
  border-top: 1px solid var(--hg-line);
}
.hg-mcp-list li:first-child {
  border-top: 0;
}
.hg-mcp-list li > div {
  min-width: 0;
  overflow-wrap: anywhere;
}
.hg-mcp-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--hg-space-2);
}
.hg-mcp-list p {
  margin: var(--hg-space-1) 0 0;
}
.hg-mcp-list.is-calls {
  max-height: 32rem;
  overflow-y: auto;
}
.hg-mcp-list code {
  font-family: var(--hg-mono);
}
.hg-mcp-target {
  margin-left: var(--hg-space-2);
}
.hg-mcp-permission {
  margin-left: var(--hg-space-2);
  color: var(--hg-ink-muted);
}
.hg-mcp-when {
  font-size: var(--hg-size-xs);
}
.is-failed {
  color: var(--hg-status-failed);
}
@media (max-width: 40rem) {
  .hg-mcp-form {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
