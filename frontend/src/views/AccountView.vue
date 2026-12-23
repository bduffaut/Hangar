<script setup lang="ts">
import { type AccountView, accountCopy, navCopy, toastCopy } from '@hangar/shared'
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api, messageOf } from '../api/client.ts'
import HgPanel from '../components/HgPanel.vue'
import PageHeader from '../components/PageHeader.vue'
import MyLimits from '../components/people/MyLimits.vue'
import AlertSettingsPanel from '../components/alerts/AlertSettingsPanel.vue'
import { useDocumentTitle } from '../composables/useDocumentTitle.ts'
import { goToGithub } from '../lib/github.ts'
import { useSessionStore } from '../stores/session.ts'
import { type Density, type ThemePreference, useDensity, useTheme } from '../theme/useTheme.ts'
import { resize } from '../lib/expand.ts'
import {
  BaseButton,
  BaseField,
  BaseInput,
  BaseMessage,
  BasePassword,
  BaseSegmented,
  useConfirmAction,
  useNotify,
} from '../ui/index.ts'

useDocumentTitle(navCopy.account)
const session = useSessionStore()
const router = useRouter()
const route = useRoute()
const notify = useNotify()
const confirm = useConfirmAction()
const theme = useTheme()
const density = useDensity()

const currentPassword = ref('')
const newPassword = ref('')
const firstPassword = ref('')
const githubToken = ref('')
const account = ref<AccountView | null>(null)
const githubApp = computed(() => account.value?.githubApp ?? null)
const showToken = ref(false)
const githubForm = ref<HTMLElement | null>(null)
const busy = ref<string | null>(null)
const errors = ref<Record<string, string | null>>({})

const githubConnected = computed(() => account.value?.github.connected ?? false)

async function loadAccount() {
  account.value = await api('getAccount').catch(() => null)
}

onMounted(async () => {
  // GitHub brings people back here after they connect, or choose repositories.
  const back = route.query.github
  if (back === 'linked') notify.success(accountCopy.linkedToast)
  if (back === 'installed') notify.success(accountCopy.installedToast)
  if (back) void router.replace({ query: {} })
  await loadAccount()
})

async function act(key: string, action: () => Promise<void>) {
  busy.value = key
  errors.value = { ...errors.value, [key]: null }
  try {
    await action()
    notify.success(toastCopy.saved)
  } catch (e) {
    errors.value = { ...errors.value, [key]: messageOf(e) }
  } finally {
    busy.value = null
  }
}

const changePassword = () =>
  act('password', async () => {
    session.apply(
      await api('changePassword', {
        body: { currentPassword: currentPassword.value, newPassword: newPassword.value },
      }),
    )
    currentPassword.value = ''
    newPassword.value = ''
  })

const setPassword = () =>
  act('first-password', async () => {
    session.apply(await api('setFirstPassword', { body: { password: firstPassword.value } }))
    firstPassword.value = ''
    await loadAccount()
  })

const saveGithub = (token: string | null) =>
  act('github', async () => {
    await api('setGithubToken', { body: { token } })
    githubToken.value = ''
    showToken.value = false
    await loadAccount()
  })

async function connectWithGithub() {
  busy.value = 'github-app'
  errors.value = { ...errors.value, github: null }
  try {
    await goToGithub({ purpose: 'link' })
  } catch (e) {
    errors.value = { ...errors.value, github: messageOf(e) }
    busy.value = null
  }
}

const chooseRepos = () => window.open(githubApp.value!.installUrl, '_blank', 'noopener')

async function signOutEverywhere() {
  if (!(await confirm({ ...accountCopy.signOutConfirm, danger: true }))) return
  try {
    await api('signOutEverywhere')
  } catch (e) {
    notify.error(messageOf(e))
    return
  }
  session.apply(null)
  await router.push({ name: 'login' })
}

const deleteConfirm = ref('')
async function deleteAccount() {
  const username = session.username ?? ''
  if (deleteConfirm.value.trim() !== username) {
    errors.value = { ...errors.value, delete: accountCopy.deleteMismatch }
    return
  }
  if (!(await confirm({ ...accountCopy.deleteConfirm, danger: true }))) return
  busy.value = 'delete'
  errors.value = { ...errors.value, delete: null }
  try {
    await api('deleteAccount', { body: { confirm: deleteConfirm.value.trim() } })
    // A full load, so nothing of the account stays in memory.
    window.location.assign('/login')
  } catch (e) {
    errors.value = { ...errors.value, delete: messageOf(e) }
    busy.value = null
  }
}

const themeChoice = computed<ThemePreference>({
  get: () => theme.preference.value,
  set: (value) => theme.setPreference(value),
})
const themeOptions: { label: string; value: ThemePreference }[] = [
  { label: 'Dark', value: 'dark' },
  { label: 'Light', value: 'light' },
  { label: 'Match system', value: 'system' },
]
const densityChoice = computed<Density>({
  get: () => density.density.value,
  set: (value) => density.setDensity(value),
})
const densityOptions: { label: string; value: Density }[] = [
  { label: accountCopy.densityComfortable, value: 'comfortable' },
  { label: accountCopy.densityCompact, value: 'compact' },
]
</script>

<template>
  <PageHeader
    help="account"
    :title="accountCopy.title"
    :subtitle="session.username ? `Signed in as ${session.username}.` : undefined"
  >
    <template #meta>
      <span class="hg-account-role">{{ session.isAdmin ? 'Admin' : 'Member' }}</span>
      <span v-if="githubConnected" class="hg-account-fact">
        <span class="hg-live-dot" aria-hidden="true" />
        {{ account?.github.login ? `GitHub: ${account.github.login}` : 'GitHub connected' }}
      </span>
    </template>
  </PageHeader>
  <!-- How you sign in on the left (what you change); how the tower looks and your sessions on
       the right; deleting the account sits apart at the end. -->
  <div class="hg-account">
    <div class="hg-account-col">
      <HgPanel
        v-if="account && !account.hasPassword"
        :title="accountCopy.firstPasswordTitle"
        :description="accountCopy.firstPasswordBody"
      >
        <form class="hg-form" @submit.prevent="setPassword">
          <BaseField
            :label="accountCopy.newPassword"
            for="acc-first"
            help="At least 10 characters."
          >
            <BasePassword id="acc-first" v-model="firstPassword" autocomplete="new-password" />
          </BaseField>
          <BaseMessage v-if="errors['first-password']" tone="error">{{
            errors['first-password']
          }}</BaseMessage>
          <div>
            <BaseButton
              type="submit"
              :label="accountCopy.setPassword"
              :disabled="!firstPassword || busy !== null"
              :loading="busy === 'first-password'"
            />
          </div>
        </form>
      </HgPanel>

      <HgPanel
        v-else-if="account"
        :title="accountCopy.passwordTitle"
        :description="accountCopy.passwordBody"
      >
        <form class="hg-form" @submit.prevent="changePassword">
          <BaseField :label="accountCopy.currentPassword" for="acc-current">
            <BasePassword
              id="acc-current"
              v-model="currentPassword"
              autocomplete="current-password"
            />
          </BaseField>
          <BaseField :label="accountCopy.newPassword" for="acc-new" help="At least 10 characters.">
            <BasePassword id="acc-new" v-model="newPassword" autocomplete="new-password" />
          </BaseField>
          <BaseMessage v-if="errors.password" tone="error">{{ errors.password }}</BaseMessage>
          <div>
            <BaseButton
              type="submit"
              :label="accountCopy.changePassword"
              :disabled="!currentPassword || !newPassword || busy !== null"
              :loading="busy === 'password'"
            />
          </div>
        </form>
      </HgPanel>

      <HgPanel
        class="hg-account-github"
        title="GitHub"
        :description="githubApp ? accountCopy.githubAppDescription : accountCopy.githubDescription"
      >
        <div ref="githubForm" class="hg-form">
          <p v-if="account?.github.login && githubConnected" class="hg-connected">
            {{ accountCopy.connectedAs(account.github.login) }}
          </p>
          <p v-else-if="githubConnected" class="hg-connected">{{ accountCopy.connectedToken }}</p>

          <div v-if="githubApp" class="hg-actions">
            <BaseButton
              :variant="githubConnected ? 'secondary' : 'primary'"
              icon="github"
              :label="githubConnected ? accountCopy.reconnectGithub : accountCopy.connectGithub"
              :loading="busy === 'github-app'"
              :disabled="busy !== null"
              @click="connectWithGithub"
            />
            <BaseButton
              v-if="account?.github.kind === 'app'"
              :label="accountCopy.chooseRepos"
              :disabled="busy !== null"
              @click="chooseRepos"
            />
            <BaseButton
              v-if="!showToken"
              variant="ghost"
              :label="accountCopy.useToken"
              @click="resize(githubForm, () => (showToken = true))"
            />
          </div>
          <p v-if="githubApp && account?.github.kind === 'app'" class="hg-muted hg-note">
            {{ accountCopy.chooseReposHelp }}
          </p>

          <template v-if="!githubApp || showToken">
            <BaseField
              :label="githubConnected ? 'Replace token' : 'Token'"
              for="acc-github"
              help="A fine-grained token with read access to Contents and Metadata."
            >
              <BasePassword id="acc-github" v-model="githubToken" autocomplete="off" />
            </BaseField>
          </template>
          <BaseMessage v-if="errors.github" tone="error">{{ errors.github }}</BaseMessage>
          <div
            v-if="!githubApp || showToken || githubConnected || account?.github.login"
            class="hg-actions"
          >
            <BaseButton
              v-if="!githubApp || showToken"
              icon="github"
              label="Save token"
              :disabled="!githubToken.trim() || busy !== null"
              :loading="busy === 'github'"
              @click="saveGithub(githubToken.trim())"
            />
            <BaseButton
              v-if="githubConnected || account?.github.login"
              variant="ghost"
              label="Disconnect"
              :disabled="busy !== null"
              @click="saveGithub(null)"
            />
          </div>
        </div>
      </HgPanel>
    </div>
    <div class="hg-account-col">
      <MyLimits />
      <AlertSettingsPanel />
      <HgPanel :title="accountCopy.appearanceTitle">
        <div class="hg-form">
          <BaseSegmented
            v-model="themeChoice"
            :options="themeOptions"
            :label="accountCopy.themeLabel"
          />
          <div class="hg-density">
            <BaseSegmented
              v-model="densityChoice"
              :options="densityOptions"
              :label="accountCopy.densityLabel"
            />
            <p class="hg-muted">{{ accountCopy.densityHelp }}</p>
          </div>
        </div>
      </HgPanel>

      <HgPanel :title="accountCopy.sessionsTitle" :description="accountCopy.sessionsBody">
        <div>
          <BaseButton :label="accountCopy.signOutEverywhere" @click="signOutEverywhere" />
        </div>
      </HgPanel>

      <HgPanel
        class="hg-account-danger"
        surface="bare"
        :title="accountCopy.deleteTitle"
        :description="accountCopy.deleteBody"
      >
        <form class="hg-form" @submit.prevent="deleteAccount">
          <BaseField :label="accountCopy.deleteLabel(session.username ?? '')" for="delete-confirm">
            <BaseInput id="delete-confirm" v-model="deleteConfirm" autocomplete="off" />
          </BaseField>
          <BaseMessage v-if="errors.delete" tone="error">{{ errors.delete }}</BaseMessage>
          <div>
            <BaseButton
              type="submit"
              variant="danger"
              :loading="busy === 'delete'"
              :label="accountCopy.deleteAction"
            />
          </div>
        </form>
      </HgPanel>
    </div>
  </div>
</template>

<style scoped>
.hg-density {
  display: grid;
  gap: var(--hg-space-2);
}
.hg-account {
  display: grid;
  grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr);
  align-items: start;
  gap: var(--hg-space-5) clamp(var(--hg-space-5), 3vw, var(--hg-space-7));
}
.hg-account-col {
  display: grid;
  gap: var(--hg-space-5);
  min-width: 0;
}
/* The account's own order: GitHub first, it is how most people sign in and pick repositories. */
.hg-account-col:first-child {
  display: flex;
  flex-direction: column-reverse;
  justify-content: flex-end;
}
.hg-account-danger {
  margin-top: var(--hg-space-4);
}
.hg-account-danger :deep(.hg-panel-header) {
  border-bottom-color: color-mix(in srgb, var(--hg-danger) 55%, transparent);
}
.hg-account-role {
  padding: 0.1rem 0.55rem;
  border: 1px solid var(--hg-glass-edge);
  border-radius: var(--hg-radius-pill);
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
}
.hg-account-fact {
  display: inline-flex;
  align-items: center;
  gap: var(--hg-space-2);
  font-size: var(--hg-size-base);
  color: var(--hg-ink-muted);
}
@media (max-width: 64rem) {
  .hg-account {
    grid-template-columns: minmax(0, 1fr);
  }
}
.hg-form {
  display: grid;
  gap: var(--hg-space-5);
}
.hg-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--hg-space-2);
}
.hg-note {
  font-size: var(--hg-size-base);
}
.hg-connected {
  color: var(--hg-status-ready);
}
</style>
