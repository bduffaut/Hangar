<script setup lang="ts">
import {
  CLAUDE_KEPT_SESSION,
  type ComputerUpdate,
  type ComputerView,
  type KeptSession,
  keptSession,
  terminalSessionName,
} from '@hangar/shared'
import { computed, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { relativeTime } from '../../lib/format.ts'
import { nextSessionName } from '../../lib/terminal.ts'
import {
  BaseButton,
  BaseExpand,
  BaseField,
  BaseInput,
  BaseMessage,
  BaseSwitch,
  useConfirmAction,
} from '../../ui/index.ts'

// A computer's terminal (D91): its tmux sessions, and the programs Hangar keeps running there,
// such as Claude Code's remote control.
const props = defineProps<{ computer: ComputerView; busy: boolean }>()
const emit = defineEmits<{ update: [body: ComputerUpdate]; end: [session: string] }>()
const router = useRouter()
const confirm = useConfirmAction()

const t = computed(() => props.computer.terminal)
const hasClaude = computed(() => t.value.kept.some((k) => k.name === CLAUDE_KEPT_SESSION.name))

const STATES: Record<string, string> = {
  running: 'Running',
  starting: 'Starting',
  failing: 'Keeps stopping',
  unknown: 'Not known',
}

// Opening a session.
const nextName = computed(() => nextSessionName(t.value.sessions.map((s) => s.name)))
const fresh = ref(nextName.value)
// The free name moves on with the list, unless the person typed one.
watch(nextName, (now, before) => {
  if (fresh.value === before) fresh.value = now
})
const freshError = computed(() => {
  const checked = terminalSessionName.safeParse(fresh.value)
  return checked.success ? null : checked.error.issues[0]?.message
})
const open = (session: string) =>
  router.push({ name: 'terminal', params: { id: props.computer.id, session } })

async function end(session: string) {
  const ok = await confirm({
    title: `End the session ${session}?`,
    body: 'Whatever runs in it stops now. A program Hangar keeps running starts again shortly.',
    action: 'End session',
  })
  if (ok) emit('end', session)
}

// Programs kept running.
const adding = ref(false)
const form = reactive<KeptSession>({ name: '', folder: '~', command: '' })
const formError = ref<string | null>(null)
function claudePreset() {
  Object.assign(form, CLAUDE_KEPT_SESSION, {
    command: `${CLAUDE_KEPT_SESSION.command} --name "${props.computer.name}"`,
  })
  adding.value = true
}
function saveKept() {
  const checked = keptSession.safeParse(form)
  if (!checked.success) {
    formError.value = checked.error.issues[0]?.message ?? 'Check the fields.'
    return
  }
  const others = t.value.kept
    .filter((k) => k.name !== checked.data.name)
    .map(({ name, folder, command }) => ({ name, folder, command }))
  formError.value = null
  emit('update', { kept: [...others, checked.data] })
  adding.value = false
  Object.assign(form, { name: '', folder: '~', command: '' })
}
async function removeKept(name: string) {
  const ok = await confirm({
    title: `Stop keeping ${name} running?`,
    body: 'Hangar stops starting it again. If it is running now, it keeps running until it stops or you end its session.',
    action: 'Stop keeping it',
  })
  if (!ok) return
  emit('update', {
    kept: t.value.kept
      .filter((k) => k.name !== name)
      .map(({ name, folder, command }) => ({ name, folder, command })),
  })
}
</script>

<template>
  <div class="hg-cterm">
    <div class="hg-switch-row">
      <BaseSwitch
        :id="`terminal-${computer.id}`"
        :model-value="t.enabled"
        :disabled="busy"
        @update:model-value="(on: boolean) => emit('update', { terminal: on })"
      />
      <label :for="`terminal-${computer.id}`">Allow a terminal from Hangar</label>
    </div>
    <p v-if="computer.isServer" class="hg-muted">
      A command line on the server itself, in your browser, from your Mac or phone over Tailscale.
      It runs as the account that set it up, so it can do whatever that account can, to Hangar and
      to anything else on this server. Each session keeps running when you close the page. Turning
      this off closes every session and stops the programs below.
    </p>
    <p v-else class="hg-muted">
      A command line on this PC, in your browser, from your Mac or phone over Tailscale. It runs as
      your Ubuntu account. Each session keeps running when you close the page, so you can pick it up
      later from anywhere. Turning this off closes every session and stops the programs below.
    </p>
    <template v-if="t.enabled">
      <p v-if="!t.connected" class="hg-muted">
        <template v-if="computer.isServer">
          Its terminal agent is not connected. Run <code>sudo hangar-terminal</code> on the server
          to start it again.
        </template>
        <template v-else>
          Its terminal agent is not connected. Check that the computer is on, or run its setup
          command again to add the agent.
        </template>
      </p>
      <template v-else>
        <p v-if="!t.sessions.length" class="hg-muted">No sessions open. Start one below.</p>
        <ul class="hg-cterm-list" aria-label="Sessions">
          <li v-for="s in t.sessions" :key="s.name">
            <code>{{ s.name }}</code>
            <span class="hg-muted">
              <template v-if="s.running">running {{ s.running }}, </template
              ><template v-if="s.createdAt">started {{ relativeTime(s.createdAt) }}</template
              ><template v-if="s.attached">, open in {{ s.attached }} place(s)</template>
            </span>
            <span class="hg-cterm-actions">
              <BaseButton size="sm" icon="terminal" label="Open" @click="open(s.name)" />
              <BaseButton
                size="sm"
                variant="ghost"
                label="End"
                :disabled="busy"
                @click="end(s.name)"
              />
            </span>
          </li>
        </ul>
        <form class="hg-cterm-new" @submit.prevent="open(fresh)">
          <BaseField
            label="Name"
            :for="`session-${computer.id}`"
            :error="freshError ?? undefined"
            help="Its tab's name. The name of a session above opens that one."
          >
            <BaseInput :id="`session-${computer.id}`" v-model="fresh" autocapitalize="none" />
          </BaseField>
          <BaseButton type="submit" icon="plus" label="New terminal" :disabled="!!freshError" />
        </form>
      </template>

      <h4>Programs kept running</h4>
      <p class="hg-muted">
        Long-running programs, such as Claude Code's remote control, that Hangar starts when the
        computer starts and starts again whenever they stop. Each runs in its own session, so you
        can open it above to see what it is doing.
      </p>
      <ul v-if="t.kept.length" class="hg-cterm-list">
        <li v-for="k in t.kept" :key="k.name">
          <code>{{ k.name }}</code>
          <span>
            <strong :class="`is-${k.state}`">{{ STATES[k.state] }}</strong>
            <span class="hg-muted">
              in {{ k.folder
              }}<template v-if="k.restarts">, started again {{ k.restarts }} times</template>
            </span>
          </span>
          <span class="hg-cterm-actions">
            <BaseButton v-if="t.connected" size="sm" label="Open" @click="open(k.name)" />
            <BaseButton
              size="sm"
              variant="ghost"
              label="Remove"
              :disabled="busy"
              @click="removeKept(k.name)"
            />
          </span>
        </li>
      </ul>
      <BaseExpand swap>
        <div v-if="!adding" class="hg-cterm-actions">
          <BaseButton
            v-if="!hasClaude"
            size="sm"
            label="Keep Claude Code running"
            @click="claudePreset"
          />
          <BaseButton
            size="sm"
            variant="ghost"
            icon="plus"
            label="Another program"
            @click="adding = true"
          />
        </div>
        <form v-else class="hg-cterm-form" @submit.prevent="saveKept">
          <BaseMessage v-if="form.command.startsWith('claude')" tone="info">
            Sign Claude Code in on this computer first: open a terminal, run <code>claude</code>,
            then <code>/login</code>. Then run <code>claude remote-control</code> there once and
            answer its two questions. After that it shows up in the Claude app on your phone and
            Mac.
          </BaseMessage>
          <BaseField label="Name" :for="`kept-name-${computer.id}`" help="Its session name.">
            <BaseInput :id="`kept-name-${computer.id}`" v-model="form.name" autocapitalize="none" />
          </BaseField>
          <BaseField label="Folder" :for="`kept-folder-${computer.id}`" help="Like ~/code/hangar.">
            <BaseInput
              :id="`kept-folder-${computer.id}`"
              v-model="form.folder"
              autocapitalize="none"
            />
          </BaseField>
          <BaseField label="Command" :for="`kept-command-${computer.id}`">
            <BaseInput
              :id="`kept-command-${computer.id}`"
              v-model="form.command"
              autocapitalize="none"
            />
          </BaseField>
          <BaseMessage v-if="formError" tone="error">{{ formError }}</BaseMessage>
          <div class="hg-cterm-actions">
            <BaseButton type="submit" label="Keep it running" :loading="busy" />
            <BaseButton variant="ghost" label="Cancel" @click="adding = false" />
          </div>
        </form>
      </BaseExpand>
    </template>
  </div>
</template>

<style scoped>
.hg-cterm {
  display: grid;
  gap: var(--hg-space-3);
}
.hg-switch-row {
  display: flex;
  align-items: center;
  gap: var(--hg-space-2);
}
.hg-cterm h4 {
  margin: var(--hg-space-2) 0 0;
  font-size: var(--hg-size-sm);
}
.hg-cterm p {
  margin: 0;
}
.hg-cterm-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: var(--hg-space-2);
}
.hg-cterm-list li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--hg-space-2) var(--hg-space-3);
}
.hg-cterm-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--hg-space-2);
  margin-left: auto;
}
.hg-cterm-new,
.hg-cterm-form {
  display: grid;
  gap: var(--hg-space-3);
  justify-items: start;
}
.hg-cterm-new > :first-child,
.hg-cterm-form > :deep(.hg-field) {
  width: 100%;
}
.is-running {
  color: var(--hg-status-ready);
}
.is-failing {
  color: var(--hg-status-failed);
}
.is-starting {
  color: var(--hg-status-building);
}
</style>
