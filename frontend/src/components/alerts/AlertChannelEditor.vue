<script setup lang="ts">
import {
  type AlertChannel,
  type AlertKind,
  alertsCopy,
  channelLink,
  guessChannelKind,
} from '@hangar/shared'
import { ref } from 'vue'
import { api, messageOf } from '../../api/client.ts'
import { BaseButton, BaseField, BaseInput, BaseSwitch } from '../../ui/index.ts'

// One place alerts go (D66): its link (the kind follows from it), a name, what it gets, and a test.
const props = defineProps<{ channel: AlertChannel; kinds: readonly AlertKind[] }>()
const emit = defineEmits<{ 'update:channel': [AlertChannel]; remove: [] }>()

const set = (patch: Partial<AlertChannel>) => emit('update:channel', { ...props.channel, ...patch })
const label = () => props.channel.name.trim() || alertsCopy.kind[props.channel.kind]

function toggleKind(kind: AlertKind, on: boolean) {
  const kinds = props.channel.kinds.filter((k) => k !== kind)
  set({ kinds: on ? [...kinds, kind] : kinds })
}

const testing = ref(false)
const testResult = ref<string | null>(null)
async function test() {
  testing.value = true
  try {
    const result = await api('testAlertChannel', {
      body: { channel: { ...props.channel, name: label() } },
    })
    testResult.value = result.ok ? alertsCopy.testSent : result.error
  } catch (e) {
    testResult.value = messageOf(e)
  } finally {
    testing.value = false
  }
}
</script>

<template>
  <fieldset class="hg-channel">
    <legend class="hg-visually-hidden">{{ label() }}</legend>
    <div class="hg-channel-head">
      <span class="hg-channel-kind">{{ alertsCopy.kind[channel.kind] }}</span>
      <label class="hg-channel-on" :for="`ch-on-${channel.id}`">
        <BaseSwitch
          :id="`ch-on-${channel.id}`"
          :model-value="channel.enabled"
          @update:model-value="set({ enabled: $event })"
        />
        {{ alertsCopy.on }}
      </label>
      <BaseButton
        variant="ghost"
        icon="trash"
        :aria-label="`${alertsCopy.remove} ${label()}`"
        @click="emit('remove')"
      />
    </div>
    <BaseField :label="alertsCopy.link" :for="`ch-url-${channel.id}`" :help="alertsCopy.linkHelp">
      <BaseInput
        :id="`ch-url-${channel.id}`"
        :model-value="channel.url.replace(/^mailto:/i, '')"
        type="text"
        inputmode="url"
        autocapitalize="off"
        mono
        placeholder="you@example.com or https://ntfy.sh/your-topic"
        @update:model-value="set({ url: channelLink($event), kind: guessChannelKind($event) })"
      />
    </BaseField>
    <BaseField :label="alertsCopy.name" :for="`ch-name-${channel.id}`">
      <BaseInput
        :id="`ch-name-${channel.id}`"
        :model-value="channel.name"
        :placeholder="alertsCopy.kind[channel.kind]"
        @update:model-value="set({ name: $event })"
      />
    </BaseField>
    <div class="hg-channel-kinds" role="group" :aria-label="alertsCopy.sends">
      <span class="hg-channel-kinds-label" aria-hidden="true">{{ alertsCopy.sends }}</span>
      <label v-for="kind in kinds" :key="kind" class="hg-check">
        <input
          type="checkbox"
          :checked="channel.kinds.includes(kind)"
          @change="toggleKind(kind, ($event.target as HTMLInputElement).checked)"
        />
        {{ alertsCopy.kinds[kind] }}
      </label>
    </div>
    <div class="hg-channel-test">
      <BaseButton
        variant="secondary"
        :disabled="!channel.url"
        :loading="testing"
        :label="alertsCopy.test"
        @click="test"
      />
      <span v-if="testResult" role="status">{{ testResult }}</span>
    </div>
  </fieldset>
</template>

<style scoped>
.hg-channel {
  display: grid;
  gap: var(--hg-space-3);
  margin: 0;
  padding: var(--hg-space-4);
  border: 1px solid var(--hg-line);
  border-radius: var(--hg-radius-md);
}
.hg-channel-head {
  display: flex;
  align-items: center;
  gap: var(--hg-space-3);
}
.hg-channel-kind {
  margin-right: auto;
  font-family: var(--hg-mono);
  font-size: var(--hg-size-xs);
  color: var(--hg-accent);
}
.hg-channel-on {
  display: inline-flex;
  align-items: center;
  gap: var(--hg-space-2);
  font-size: var(--hg-size-base);
}
/* A grid, so the boxes line up in columns rather than ragged rows. */
.hg-channel-kinds {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(11rem, 1fr));
  gap: var(--hg-space-2) var(--hg-space-4);
}
.hg-channel-kinds-label {
  grid-column: 1 / -1;
  font-size: var(--hg-size-sm);
}
.hg-check {
  display: inline-flex;
  align-items: center;
  min-height: 1.75rem;
  cursor: pointer;
  gap: var(--hg-space-2);
  font-size: var(--hg-size-base);
  color: var(--hg-ink-muted);
}
.hg-check input {
  width: 1.125rem;
  height: 1.125rem;
  margin: 0;
  accent-color: var(--hg-accent);
}
.hg-channel-test {
  display: flex;
  align-items: center;
  gap: var(--hg-space-3);
  font-size: var(--hg-size-base);
  color: var(--hg-ink-muted);
}
</style>
