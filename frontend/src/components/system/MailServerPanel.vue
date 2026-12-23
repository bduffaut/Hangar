<script setup lang="ts">
import {
  MAIL_PORTS,
  MAIL_SECURITY,
  type MailSecurity,
  type MailSettingsView,
  mailCopy,
} from '@hangar/shared'
import { computed, onMounted, ref } from 'vue'
import { api, messageOf } from '../../api/client.ts'
import {
  BaseButton,
  BaseExpand,
  BaseField,
  BaseInput,
  BaseMessage,
  BasePassword,
  BaseSegmented,
  BaseSkeleton,
  useNotify,
} from '../../ui/index.ts'
import HgPanel from '../HgPanel.vue'

// The mail server alert emails go through (D69). Closed until an admin opens it, since most
// people use ntfy or a chat and never need it.
const notify = useNotify()
const view = ref<MailSettingsView | null>(null)
const error = ref<string | null>(null)
const editing = ref(false)
const busy = ref<'save' | 'remove' | null>(null)

const host = ref('')
const port = ref(String(MAIL_PORTS.starttls))
const security = ref<MailSecurity>('starttls')
const username = ref('')
const password = ref('')
const from = ref('')

const securities = MAIL_SECURITY.map((value) => ({ value, label: mailCopy.securities[value] }))
const saved = computed(() => view.value?.settings ?? null)

function apply(next: MailSettingsView) {
  view.value = next
  const s = next.settings
  editing.value = false
  password.value = ''
  if (!s) return
  host.value = s.host
  port.value = String(s.port)
  security.value = s.security
  username.value = s.username
  from.value = s.from
}

function pickSecurity(next: MailSecurity) {
  // Follow the usual port, unless the admin typed one of their own.
  if (Object.values(MAIL_PORTS).includes(Number(port.value))) port.value = String(MAIL_PORTS[next])
  security.value = next
}

onMounted(async () => {
  try {
    apply(await api('getMailSettings'))
  } catch (e) {
    error.value = messageOf(e)
  }
})

async function save() {
  busy.value = 'save'
  error.value = null
  try {
    const settings = {
      host: host.value.trim(),
      port: Number(port.value),
      security: security.value,
      username: username.value.trim(),
      from: from.value.trim(),
      ...(password.value || !saved.value?.hasPassword ? { password: password.value } : {}),
    }
    apply(await api('updateMailSettings', { body: { settings } }))
    notify.success(mailCopy.saved)
  } catch (e) {
    error.value = messageOf(e)
  } finally {
    busy.value = null
  }
}

async function remove() {
  busy.value = 'remove'
  error.value = null
  try {
    apply(await api('updateMailSettings', { body: { settings: null } }))
    notify.success(mailCopy.removed)
  } catch (e) {
    error.value = messageOf(e)
  } finally {
    busy.value = null
  }
}
</script>

<template>
  <HgPanel :title="mailCopy.title" :description="mailCopy.meaning">
    <BaseSkeleton v-if="!view && !error" height="3rem" />
    <BaseMessage v-if="error" tone="error">{{ error }}</BaseMessage>
    <template v-if="view">
      <BaseExpand swap>
        <div v-if="!editing" class="hg-mail-summary">
          <p v-if="saved" class="hg-mail-line">
            <strong>{{ saved.from }}</strong>
            <span class="hg-muted">
              through <code>{{ saved.host }}:{{ saved.port }}</code
              >,
              {{ mailCopy.securities[saved.security] }}
            </span>
          </p>
          <p v-else class="hg-muted hg-mail-line">{{ mailCopy.none }}</p>
          <div class="hg-mail-actions">
            <BaseButton
              variant="secondary"
              :label="saved ? 'Change' : mailCopy.add"
              @click="editing = true"
            />
            <BaseButton
              v-if="saved"
              variant="ghost"
              :loading="busy === 'remove'"
              :label="mailCopy.remove"
              @click="remove"
            />
          </div>
          <p v-if="saved" class="hg-muted hg-mail-hint">{{ mailCopy.testHint }}</p>
        </div>

        <form v-else class="hg-mail-form" @submit.prevent="save">
          <div class="hg-mail-row">
            <BaseField :label="mailCopy.host" for="mail-host" :help="mailCopy.hostHelp">
              <BaseInput id="mail-host" v-model="host" mono placeholder="smtp.example.com" />
            </BaseField>
            <BaseField :label="mailCopy.port" for="mail-port">
              <BaseInput id="mail-port" v-model="port" inputmode="numeric" mono />
            </BaseField>
          </div>
          <BaseField :label="mailCopy.security" for="mail-security" :help="mailCopy.securityHelp">
            <BaseSegmented
              id="mail-security"
              :model-value="security"
              :options="securities"
              :label="mailCopy.security"
              @update:model-value="pickSecurity"
            />
          </BaseField>
          <div class="hg-mail-row is-even">
            <BaseField :label="mailCopy.username" for="mail-user">
              <BaseInput id="mail-user" v-model="username" autocomplete="off" />
            </BaseField>
            <BaseField
              :label="mailCopy.password"
              for="mail-password"
              :help="saved?.hasPassword ? mailCopy.passwordKept : mailCopy.passwordHelp"
            >
              <BasePassword id="mail-password" v-model="password" autocomplete="new-password" />
            </BaseField>
          </div>
          <BaseField :label="mailCopy.from" for="mail-from" :help="mailCopy.fromHelp">
            <BaseInput id="mail-from" v-model="from" placeholder="Hangar <hangar@example.com>" />
          </BaseField>
          <div class="hg-mail-actions">
            <BaseButton type="submit" :loading="busy === 'save'" :label="mailCopy.save" />
            <BaseButton variant="ghost" label="Cancel" @click="apply(view)" />
          </div>
        </form>
      </BaseExpand>
    </template>
  </HgPanel>
</template>

<style scoped>
.hg-mail-summary,
.hg-mail-form {
  display: grid;
  gap: var(--hg-space-3);
}
.hg-mail-line,
.hg-mail-hint {
  margin: 0;
  font-size: var(--hg-size-base);
}
.hg-mail-line code {
  font-family: var(--hg-mono);
}
.hg-mail-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 6rem;
  gap: var(--hg-space-3);
}
.hg-mail-row.is-even {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.hg-mail-actions {
  display: flex;
  gap: var(--hg-space-2);
}
@media (max-width: 40rem) {
  .hg-mail-row.is-even {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
