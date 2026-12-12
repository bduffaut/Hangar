<script setup lang="ts">
import {
  type InviteView,
  navCopy,
  type Quota,
  quotaCopy,
  type UserRole,
  type UserView,
  usersCopy,
} from '@hangar/shared'
import { onMounted, ref } from 'vue'
import { api, messageOf } from '../api/client.ts'
import CopyField from '../components/CopyField.vue'
import AccessPanel from '../components/AccessPanel.vue'
import HgPanel from '../components/HgPanel.vue'
import PageHeader from '../components/PageHeader.vue'
import ClassInvites from '../components/people/ClassInvites.vue'
import EveryonesApps from '../components/people/EveryonesApps.vue'
import QuotaFields from '../components/people/QuotaFields.vue'
import TeamsPanel from '../components/people/TeamsPanel.vue'
import { useDocumentTitle } from '../composables/useDocumentTitle.ts'
import { useSessionStore } from '../stores/session.ts'
import {
  BaseButton,
  BaseDialog,
  BaseField,
  BaseInput,
  BaseMessage,
  BaseSegmented,
  BaseSelect,
  BaseSkeleton,
  useConfirmAction,
  useNotify,
} from '../ui/index.ts'

useDocumentTitle(navCopy.users)
const session = useSessionStore()
const notify = useNotify()
const confirm = useConfirmAction()

const users = ref<UserView[] | null>(null)
const invites = ref<InviteView[]>([])
const inviteRole = ref<UserRole>('member')
const inviteLabel = ref('')
const created = ref<{ url: string; note: string } | null>(null)
const busy = ref<string | null>(null)
const error = ref<string | null>(null)

const roleOptions = (Object.keys(usersCopy.roles) as UserRole[]).map((value) => ({
  label: usersCopy.roles[value],
  value,
}))

/** The token goes after the #, so opening the link never sends it to a server. */
const linkFor = (token: string) => `${window.location.origin}/invite#${token}`

const memberQuota = ref<Quota | null>(null)
const everyone = ref<InstanceType<typeof EveryonesApps> | null>(null)
async function load() {
  let settings
  ;[users.value, invites.value, settings] = await Promise.all([
    api('listUsers'),
    api('listInvites'),
    api('getSettings'),
  ])
  memberQuota.value = settings.memberQuota
  void everyone.value?.load()
}
onMounted(() => load().catch((e: unknown) => (error.value = messageOf(e))))

async function act(key: string, action: () => Promise<void>) {
  busy.value = key
  error.value = null
  try {
    await action()
  } catch (e) {
    error.value = messageOf(e)
  } finally {
    busy.value = null
  }
}

const createInvite = () =>
  act('invite', async () => {
    const { token } = await api('createInvite', {
      body: { role: inviteRole.value, label: inviteLabel.value || undefined },
    })
    created.value = { url: linkFor(token), note: usersCopy.inviteReady }
    inviteLabel.value = ''
    await load()
  })

const revoke = (invite: InviteView) =>
  act(`invite:${invite.id}`, async () => {
    await api('revokeInvite', { params: { id: invite.id } })
    await load()
  })

const setRole = (user: UserView, role: UserRole) =>
  act(`role:${user.id}`, async () => {
    await api('updateUser', { params: { id: user.id }, body: { role } })
    await load()
  }).then(() => {
    if (error.value) void load()
  })

const resetLink = (user: UserView) =>
  act(`reset:${user.id}`, async () => {
    const { token } = await api('createResetLink', { params: { id: user.id } })
    created.value = { url: linkFor(token), note: usersCopy.resetReady(user.username) }
  })

// Limits (D64): the default for members, and one person's own limits instead of it.
const defaultDraft = ref<Quota | null>(null)
const defaultKey = ref(0)
function editDefault() {
  defaultDraft.value = { ...memberQuota.value! }
  defaultKey.value++
}
const saveDefault = () =>
  act('default-quota', async () => {
    const saved = await api('updateSettings', { body: { memberQuota: defaultDraft.value! } })
    memberQuota.value = saved.memberQuota
    defaultDraft.value = null
    notify.success(quotaCopy.saved)
    await load()
  })
const limitsLine = (q: Quota | null) => {
  if (!q) return quotaCopy.none
  const parts = [
    q.apps !== null ? `${q.apps} ${q.apps === 1 ? 'app' : 'apps'}` : null,
    q.memoryMb !== null ? `${+(q.memoryMb / 1024).toFixed(1)} GB memory` : null,
    q.storageGb !== null ? `${q.storageGb} GB storage` : null,
  ].filter(Boolean)
  return parts.length ? `Up to ${parts.join(', ')}` : quotaCopy.none
}
const quotaUser = ref<UserView | null>(null)
const quotaMode = ref<'default' | 'custom'>('default')
const quotaDraft = ref<Quota>({ memoryMb: null, apps: null, storageGb: null })
function editQuota(user: UserView) {
  quotaUser.value = user
  quotaMode.value = user.quota ? 'custom' : 'default'
  quotaDraft.value = { ...(user.quota ?? memberQuota.value!) }
}
const saveQuota = () =>
  act(`quota:${quotaUser.value!.id}`, async () => {
    await api('setUserQuota', {
      params: { id: quotaUser.value!.id },
      body: { quota: quotaMode.value === 'custom' ? quotaDraft.value : null },
    })
    quotaUser.value = null
    notify.success(quotaCopy.saved)
    await load()
  })

async function remove(user: UserView) {
  const copy = usersCopy.deleteConfirm(user.username, user.projectCount)
  if (!(await confirm({ ...copy, danger: true }))) return
  await act(`delete:${user.id}`, async () => {
    await api('deleteUser', { params: { id: user.id } })
    notify.success(`${user.username} was deleted`)
    await load()
  })
}
</script>

<template>
  <PageHeader :title="usersCopy.title" :subtitle="usersCopy.subtitle" />
  <div class="hg-people">
    <BaseMessage v-if="error" tone="error">{{ error }}</BaseMessage>

    <div v-if="created" class="hg-people-link">
      <BaseMessage tone="success">{{ created.note }} {{ usersCopy.linkHint }}</BaseMessage>
      <CopyField :value="created.url" label="link" />
    </div>

    <AccessPanel class="hg-people-access" />

    <HgPanel
      class="hg-people-accounts"
      :title="usersCopy.accounts"
      :description="usersCopy.roleHelp"
    >
      <BaseSkeleton v-if="!users" height="6rem" />
      <ul v-else class="hg-people-list is-roster">
        <li
          v-for="user in users"
          :key="user.id"
          :data-user="user.username"
          :class="{ 'has-controls': user.id !== session.session?.user.id }"
        >
          <span class="hg-people-badge" :class="`is-${user.role}`" aria-hidden="true">{{
            user.username.charAt(0).toUpperCase()
          }}</span>
          <div class="hg-people-who">
            <strong>{{ user.username }}</strong>
            <span class="hg-muted">
              {{ usersCopy.projects(user.projectCount) }}
              <template v-if="user.role === 'member'">
                · {{ limitsLine(user.quota ?? memberQuota) }}</template
              >
            </span>
          </div>
          <div class="hg-people-actions">
            <BaseSelect
              :id="`role-${user.id}`"
              :model-value="user.role"
              :options="roleOptions"
              :aria-label="`Role of ${user.username}`"
              :disabled="busy !== null"
              @update:model-value="(role) => role && setRole(user, role as UserRole)"
            />
            <BaseButton
              v-if="user.role === 'member' && memberQuota"
              size="sm"
              variant="ghost"
              :label="quotaCopy.edit"
              :disabled="busy !== null"
              @click="editQuota(user)"
            />
            <template v-if="user.id !== session.session?.user.id">
              <BaseButton
                size="sm"
                variant="ghost"
                :label="usersCopy.resetPassword"
                :disabled="busy !== null"
                @click="resetLink(user)"
              />
              <BaseButton
                size="sm"
                variant="ghost"
                icon="x"
                :aria-label="`Delete ${user.username}`"
                :disabled="busy !== null"
                @click="remove(user)"
              />
            </template>
          </div>
        </li>
      </ul>
    </HgPanel>

    <HgPanel
      class="hg-people-invite-panel"
      :title="usersCopy.invites"
      :description="usersCopy.inviteDescription"
    >
      <div class="hg-people-invites">
        <ul v-if="invites.length" class="hg-people-list">
          <li v-for="invite in invites" :key="invite.id">
            <div class="hg-people-who">
              <strong>{{ invite.label ?? 'Unnamed invite' }}</strong>
              <span class="hg-muted">
                {{ usersCopy.roles[invite.role] }}, until
                {{ new Date(invite.expiresAt).toLocaleDateString() }}
              </span>
            </div>
            <BaseButton
              size="sm"
              variant="ghost"
              label="Revoke"
              :disabled="busy !== null"
              @click="revoke(invite)"
            />
          </li>
        </ul>
        <p v-else class="hg-muted">{{ usersCopy.noInvites }}</p>
        <form class="hg-people-form" @submit.prevent="createInvite">
          <BaseField :label="usersCopy.inviteLabel" for="invite-label">
            <BaseInput id="invite-label" v-model="inviteLabel" />
          </BaseField>
          <BaseField label="Role" for="invite-role">
            <BaseSelect id="invite-role" v-model="inviteRole" :options="roleOptions" />
          </BaseField>
          <div>
            <BaseButton
              type="submit"
              variant="primary"
              icon="plus"
              :label="usersCopy.invite"
              :loading="busy === 'invite'"
              :disabled="busy !== null"
            />
          </div>
        </form>
      </div>
    </HgPanel>

    <HgPanel
      v-if="memberQuota"
      class="hg-people-limits"
      :title="quotaCopy.defaultTitle"
      :description="quotaCopy.defaultMeaning"
    >
      <form v-if="defaultDraft" class="hg-people-form is-stacked" @submit.prevent="saveDefault">
        <QuotaFields :key="defaultKey" v-model="defaultDraft" id-prefix="default-quota" />
        <div class="hg-people-row">
          <BaseButton
            type="submit"
            variant="primary"
            label="Save limits"
            :loading="busy === 'default-quota'"
            :disabled="busy !== null"
          />
          <BaseButton variant="ghost" label="Cancel" @click="defaultDraft = null" />
        </div>
      </form>
      <div v-else class="hg-people-row">
        <span>{{ limitsLine(memberQuota) }}</span>
        <BaseButton size="sm" label="Change" @click="editDefault" />
      </div>
    </HgPanel>

    <ClassInvites
      v-if="memberQuota"
      class="hg-people-class"
      :defaults="memberQuota"
      @created="load"
    />

    <TeamsPanel class="hg-people-teams" :users="users" />

    <EveryonesApps ref="everyone" class="hg-people-everyone" />

    <BaseDialog
      :visible="quotaUser !== null"
      :title="quotaCopy.editTitle(quotaUser?.username ?? '')"
      width="36rem"
      @update:visible="(v) => !v && (quotaUser = null)"
    >
      <div class="hg-people-form is-stacked">
        <BaseSegmented
          v-model="quotaMode"
          :label="quotaCopy.edit"
          :options="[
            { label: quotaCopy.useDefault, value: 'default' },
            { label: quotaCopy.custom, value: 'custom' },
          ]"
        />
        <p v-if="quotaMode === 'default'" class="hg-muted">{{ limitsLine(memberQuota) }}</p>
        <QuotaFields
          v-else
          :key="quotaUser?.id"
          v-model="quotaDraft"
          :id-prefix="`quota-${quotaUser?.id}`"
        />
      </div>
      <template #footer>
        <BaseButton variant="ghost" label="Cancel" @click="quotaUser = null" />
        <BaseButton
          variant="primary"
          label="Save limits"
          :loading="busy?.startsWith('quota:')"
          @click="saveQuota"
        />
      </template>
    </BaseDialog>
  </div>
</template>

<style scoped>
.hg-people {
  display: grid;
  gap: var(--hg-space-5);
  align-items: start;
}
/* Wide screens: the accounts on the left, who can get in and invites on the right. */
@media (min-width: 64rem) {
  .hg-people {
    grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
    grid-template-areas:
      'message message'
      'accounts access'
      'accounts invites'
      'limits class'
      'teams teams'
      'everyone everyone';
  }
  .hg-people-limits {
    grid-area: limits;
  }
  .hg-people-class {
    grid-area: class;
  }
  .hg-people-everyone {
    grid-area: everyone;
  }
  .hg-people-teams {
    grid-area: teams;
  }
  .hg-people > .hg-message,
  .hg-people-link {
    grid-area: message;
  }
  .hg-people-accounts {
    grid-area: accounts;
  }
  .hg-people-access {
    grid-area: access;
  }
  .hg-people-invite-panel {
    grid-area: invites;
  }
}
.hg-people-link,
.hg-people-invites,
.hg-people-form {
  display: grid;
  gap: var(--hg-space-3);
}
.hg-people-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
}
/* A roster, not a stack of boxes: one row per person, hairlines between. */
.hg-people-list li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--hg-space-3);
  padding: var(--hg-space-3) 0;
  border-bottom: 1px solid var(--hg-glass-edge);
}
.hg-people-list li:first-child {
  padding-top: 0;
}
.hg-people-list li:last-child {
  border-bottom: 0;
  padding-bottom: 0;
}
.hg-people-list.is-roster li {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
}
.hg-people-badge {
  display: grid;
  place-items: center;
  width: 2.25rem;
  height: 2.25rem;
  border-radius: 50%;
  border: 1.5px solid var(--hg-glass-edge);
  font-family: var(--hg-display);
  font-weight: var(--hg-weight-semibold);
  font-size: var(--hg-size-md);
  color: var(--hg-ink-muted);
}
/* Admins carry the course line: they set the route for everyone. */
.hg-people-badge.is-admin {
  border-color: var(--hg-accent);
  color: var(--hg-ink);
}
.hg-people-who {
  display: grid;
  min-width: 0;
}
.hg-people-who strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hg-people-who .hg-muted {
  font-size: var(--hg-size-sm);
}
.hg-people-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  align-items: center;
  gap: var(--hg-space-2);
}
.hg-people-list.is-roster .hg-people-actions {
  flex-wrap: nowrap;
}
.hg-people-actions :deep(.p-select) {
  width: 8.5rem;
  flex: none;
}
.hg-people-form {
  grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr);
  align-items: end;
  padding-top: var(--hg-space-4);
  border-top: 1px solid var(--hg-glass-edge);
}
.hg-people-form > :last-child {
  grid-column: 1 / -1;
}
.hg-people-form.is-stacked {
  grid-template-columns: minmax(0, 1fr);
  padding-top: 0;
  border-top: 0;
}
.hg-people-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--hg-space-3);
}
/* The roster sits in a half-width panel, so it answers to its own width, not the window's:
   when a member's controls would squeeze their name, the controls drop under it. */
.hg-people-list.is-roster {
  container-type: inline-size;
}
@container (max-width: 40rem) {
  .hg-people-list.is-roster li.has-controls {
    grid-template-columns: auto minmax(0, 1fr);
  }
  .hg-people-list.is-roster li.has-controls .hg-people-actions {
    grid-column: 2 / -1;
    flex-wrap: wrap;
    justify-content: flex-start;
  }
}
@media (max-width: 40rem) {
  .hg-people-form {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
