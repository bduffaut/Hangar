<script setup lang="ts">
import {
  ALERT_KINDS,
  type AlertChannel,
  type AlertSettings,
  COMPUTER_ALERT_KINDS,
  MAX_ALERT_CHANNELS,
  alertsCopy,
} from '@hangar/shared'
import { computed, onMounted, ref } from 'vue'
import { api, messageOf } from '../../api/client.ts'
import { useSessionStore } from '../../stores/session.ts'
import {
  BaseButton,
  BaseField,
  BaseIcon,
  BaseInput,
  BaseMessage,
  BaseSkeleton,
  BaseSwitch,
  useNotify,
} from '../../ui/index.ts'
import HgPanel from '../HgPanel.vue'
import AlertChannelEditor from './AlertChannelEditor.vue'

// Where a person's alerts go besides the bell (D66): up to five links, each with the kinds it gets,
// and quiet hours. Nothing is saved until Save, so a half-typed link never gets an alert.
const session = useSessionStore()
const notify = useNotify()
const settings = ref<AlertSettings | null>(null)
const saving = ref(false)
const error = ref<string | null>(null)

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
const kinds = computed(() =>
  ALERT_KINDS.filter((k) => session.isAdmin || !COMPUTER_ALERT_KINDS.includes(k)),
)

onMounted(async () => {
  try {
    settings.value = structuredClone(await api('getAlertSettings'))
  } catch (e) {
    error.value = messageOf(e)
  }
})

function addChannel() {
  settings.value?.channels.push({
    id: Math.random().toString(36).slice(2, 10),
    kind: 'webhook',
    name: '',
    url: '',
    kinds: kinds.value.filter((k) => k !== 'app_recovered'),
    enabled: true,
  })
}
function removeChannel(id: string) {
  if (!settings.value) return
  settings.value.channels = settings.value.channels.filter((c) => c.id !== id)
}
const named = (c: AlertChannel) => ({ ...c, name: c.name.trim() || alertsCopy.kind[c.kind] })

const quietTime = (part: 'start' | 'end') =>
  computed({
    get: () => settings.value?.quietHours?.[part] ?? '',
    set: (value: string) => {
      if (settings.value?.quietHours) settings.value.quietHours[part] = value
    },
  })
const quietStart = quietTime('start')
const quietEnd = quietTime('end')

const quiet = computed({
  get: () => settings.value?.quietHours !== null,
  set: (on: boolean) => {
    if (!settings.value) return
    settings.value.quietHours = on ? { start: '22:00', end: '07:00', timezone: zone } : null
  },
})

async function save() {
  if (!settings.value) return
  saving.value = true
  error.value = null
  try {
    const body = {
      ...settings.value,
      channels: settings.value.channels.map(named),
      quietHours: settings.value.quietHours && { ...settings.value.quietHours, timezone: zone },
    }
    settings.value = structuredClone(await api('updateAlertSettings', { body }))
    notify.success(alertsCopy.saved)
  } catch (e) {
    error.value = messageOf(e)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <HgPanel :title="alertsCopy.settingsTitle" :description="alertsCopy.settingsMeaning">
    <BaseSkeleton v-if="!settings && !error" height="6rem" />
    <BaseMessage v-if="error" tone="error">{{ error }}</BaseMessage>
    <div v-if="settings" class="hg-alert-settings">
      <p v-if="settings.channels.length === 0" class="hg-alert-settings-none">
        {{ alertsCopy.channelsNone }}
      </p>
      <AlertChannelEditor
        v-for="(channel, i) in settings.channels"
        :key="channel.id"
        :channel="channel"
        :kinds="kinds"
        @update:channel="settings.channels[i] = $event"
        @remove="removeChannel(channel.id)"
      />
      <BaseButton
        v-if="settings.channels.length < MAX_ALERT_CHANNELS"
        variant="ghost"
        @click="addChannel"
      >
        <BaseIcon name="plus" :size="16" /> {{ alertsCopy.add }}
      </BaseButton>

      <div class="hg-quiet">
        <label class="hg-channel-on" for="alerts-quiet">
          <BaseSwitch id="alerts-quiet" v-model="quiet" />
          <strong>{{ alertsCopy.quietTitle }}</strong>
        </label>
        <p class="hg-quiet-meaning">{{ alertsCopy.quietMeaning }}</p>
        <div v-if="settings.quietHours" class="hg-quiet-times">
          <BaseField :label="alertsCopy.quietFrom" for="alerts-quiet-from">
            <BaseInput id="alerts-quiet-from" v-model="quietStart" type="time" />
          </BaseField>
          <BaseField :label="alertsCopy.quietTo" for="alerts-quiet-to">
            <BaseInput id="alerts-quiet-to" v-model="quietEnd" type="time" />
          </BaseField>
          <p class="hg-quiet-zone">{{ alertsCopy.quietZone(zone) }}</p>
        </div>
      </div>

      <div class="hg-alert-settings-save">
        <BaseButton :loading="saving" @click="save">{{ alertsCopy.save }}</BaseButton>
      </div>
    </div>
  </HgPanel>
</template>

<style scoped>
.hg-alert-settings {
  display: grid;
  gap: var(--hg-space-4);
}
.hg-alert-settings-none,
.hg-quiet-meaning,
.hg-quiet-zone {
  margin: 0;
  color: var(--hg-ink-muted);
  font-size: var(--hg-size-sm);
}
.hg-channel-on {
  display: inline-flex;
  align-items: center;
  gap: var(--hg-space-2);
  font-size: var(--hg-size-sm);
}
.hg-quiet {
  display: grid;
  gap: var(--hg-space-2);
  padding-top: var(--hg-space-4);
  border-top: 1px solid var(--hg-line);
}
.hg-quiet-times {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 9rem));
  gap: var(--hg-space-3);
  align-items: end;
}
.hg-quiet-zone {
  grid-column: 1 / -1;
}
.hg-alert-settings-save {
  display: flex;
  justify-content: flex-end;
}
</style>
