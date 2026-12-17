<script setup lang="ts">
import {
  BACKUP_KEEP_DEFAULTS,
  BACKUP_TIME_DEFAULT,
  type BackupDestinationKind,
  type BackupRunView,
  type BackupSettingsInput,
  type BackupsView,
  type LibraryView,
} from '@hangar/shared'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { api, messageOf } from '../../api/client.ts'
import { useClipboard } from '../../composables/useClipboard.ts'
import { absoluteTime, formatBytes, relativeTime } from '../../lib/format.ts'
import {
  BaseButton,
  BaseField,
  BaseIcon,
  BaseInput,
  BaseMessage,
  BasePassword,
  BaseSegmented,
  BaseSelect,
  BaseSkeleton,
  BaseSwitch,
  useNotify,
} from '../../ui/index.ts'
import HgPanel from '../HgPanel.vue'

// Backups (D68): where they go, when, how many to keep, and how the last ones went. The
// recovery password is shown on request: without it nobody, Hangar included, can read them.
const notify = useNotify()
const copy = useClipboard()

const view = ref<BackupsView | null>(null)
const libraries = ref<LibraryView[]>([])
const error = ref<string | null>(null)
const busy = ref<'save' | 'run' | 'password' | null>(null)
const revealed = ref<{ password: string; repository: string } | null>(null)

const enabled = ref(true)
const time = ref(BACKUP_TIME_DEFAULT)
const timezone = ref(Intl.DateTimeFormat().resolvedOptions().timeZone)
const kind = ref<BackupDestinationKind>('disk')
const libraryId = ref<string | null>(null)
const endpoint = ref('')
const bucket = ref('')
const prefix = ref('hangar')
const region = ref('')
const accessKeyId = ref('')
const secret = ref('')
const hasSecret = ref(false)
const sftpHost = ref('')
const sftpPort = ref('22')
const sftpUser = ref('')
const sftpPath = ref('backups/hangar')
const sftpKey = ref<string | null>(null)
const sftpFingerprints = ref<string[]>([])
const keepDaily = ref(String(BACKUP_KEEP_DEFAULTS.daily))
const keepWeekly = ref(String(BACKUP_KEEP_DEFAULTS.weekly))
const keepMonthly = ref(String(BACKUP_KEEP_DEFAULTS.monthly))

function apply(next: BackupsView) {
  view.value = next
  const s = next.settings
  if (!s) return
  enabled.value = s.enabled
  time.value = s.time
  timezone.value = s.timezone
  kind.value = s.destination.kind
  keepDaily.value = String(s.keep.daily)
  keepWeekly.value = String(s.keep.weekly)
  keepMonthly.value = String(s.keep.monthly)
  if (s.destination.kind === 'library') libraryId.value = s.destination.libraryId
  if (s.destination.kind === 's3') {
    endpoint.value = s.destination.endpoint
    bucket.value = s.destination.bucket
    prefix.value = s.destination.prefix
    region.value = s.destination.region
    accessKeyId.value = s.destination.accessKeyId
    hasSecret.value = s.destination.hasSecret
  }
  if (s.destination.kind === 'sftp') {
    sftpHost.value = s.destination.host
    sftpPort.value = String(s.destination.port)
    sftpUser.value = s.destination.user
    sftpPath.value = s.destination.path
    sftpKey.value = s.destination.publicKey
    sftpFingerprints.value = s.destination.hostKeyFingerprints
  }
}

async function load() {
  try {
    apply(await api('getBackups'))
  } catch (e) {
    error.value = messageOf(e)
  }
}

// While something runs, its row updates on its own.
let timer: ReturnType<typeof setInterval> | undefined
const running = computed(() => view.value?.runs.some((r) => r.status === 'running') ?? false)
onMounted(async () => {
  await load()
  libraries.value = (await api('listLibraries').catch(() => [])).filter((l) => l.writable)
  timer = setInterval(() => {
    if (running.value && document.visibilityState === 'visible') void load()
  }, 5000)
})
onBeforeUnmount(() => clearInterval(timer))

const destinationOptions: { label: string; value: BackupDestinationKind }[] = [
  { label: 'This computer', value: 'disk' },
  { label: 'A drive or folder', value: 'library' },
  { label: 'Off-site (S3)', value: 's3' },
  { label: 'Another computer (SFTP)', value: 'sftp' },
]
const libraryOptions = computed(() =>
  libraries.value.map((l) => ({ label: l.name, value: l.id, hint: l.path })),
)

function input(): BackupSettingsInput {
  const count = (value: string) => Math.max(0, Math.round(Number(value) || 0))
  const keep = {
    daily: count(keepDaily.value),
    weekly: count(keepWeekly.value),
    monthly: count(keepMonthly.value),
  }
  const base = { enabled: enabled.value, time: time.value, timezone: timezone.value, keep }
  if (kind.value === 'library') {
    return { ...base, destination: { kind: 'library', libraryId: libraryId.value ?? '' } }
  }
  if (kind.value === 's3') {
    return {
      ...base,
      destination: {
        kind: 's3',
        endpoint: endpoint.value,
        bucket: bucket.value,
        prefix: prefix.value,
        region: region.value,
        accessKeyId: accessKeyId.value,
        ...(secret.value ? { secretAccessKey: secret.value } : {}),
      },
    }
  }
  if (kind.value === 'sftp') {
    return {
      ...base,
      destination: {
        kind: 'sftp',
        host: sftpHost.value.trim(),
        port: Math.round(Number(sftpPort.value) || 22),
        user: sftpUser.value.trim(),
        path: sftpPath.value.trim(),
      },
    }
  }
  return { ...base, destination: { kind: 'disk' } }
}

async function save() {
  busy.value = 'save'
  error.value = null
  try {
    apply(await api('updateBackups', { body: input() }))
    secret.value = ''
    notify.success(enabled.value ? 'Backups saved. They run every night.' : 'Backups saved.')
  } catch (e) {
    error.value = messageOf(e)
  } finally {
    busy.value = null
  }
}

async function runNow() {
  busy.value = 'run'
  try {
    await api('runBackup')
    notify.success('Backing up now. This page follows along.')
    await load()
  } catch (e) {
    notify.error(messageOf(e))
  } finally {
    busy.value = null
  }
}

async function reveal() {
  busy.value = 'password'
  try {
    revealed.value = await api('revealBackupPassword')
  } catch (e) {
    notify.error(messageOf(e))
  } finally {
    busy.value = null
  }
}

const RUN_LABEL: Record<BackupRunView['kind'], string> = {
  backup: 'Backup',
  check: 'Monthly check',
  restore: 'Restore',
}
const STATUS: Record<
  BackupRunView['status'],
  { label: string; icon: 'check' | 'x' | 'alert' | 'restart' }
> = {
  running: { label: 'Running', icon: 'restart' },
  succeeded: { label: 'Done', icon: 'check' },
  partial: { label: 'Partly done', icon: 'alert' },
  failed: { label: 'Failed', icon: 'x' },
}
const runSummary = (run: BackupRunView) => {
  if (run.kind === 'restore') return run.projectName ? `Put ${run.projectName} back` : 'An app'
  if (run.kind === 'check') return 'Read back part of the data and the newest database copy'
  if (run.bytesTotal === null) return ''
  return `${formatBytes(run.bytesTotal)} copied, ${formatBytes(run.bytesAdded ?? 0)} of it new`
}
</script>

<template>
  <HgPanel
    title="Backups"
    description="Every night, each app’s kept storage and Hangar’s own database are copied, deduplicated, and encrypted with restic."
    :live="view?.settings?.enabled ? (view.runs[0]?.status === 'failed' ? 'warn' : 'on') : 'off'"
  >
    <BaseSkeleton v-if="!view && !error" height="12rem" />
    <form v-else class="hg-form hg-backups" @submit.prevent="save">
      <div class="hg-backups-facts">
        <div>
          <span class="hg-muted">Last good backup</span>
          <strong v-if="view?.lastSuccessAt" :title="absoluteTime(view.lastSuccessAt)">{{
            relativeTime(view.lastSuccessAt)
          }}</strong>
          <strong v-else>None yet</strong>
        </div>
        <div>
          <span class="hg-muted">Next</span>
          <strong v-if="view?.nextAt" :title="absoluteTime(view.nextAt)">{{
            absoluteTime(view.nextAt)
          }}</strong>
          <strong v-else>Off</strong>
        </div>
        <div>
          <span class="hg-muted">Last check</span>
          <strong v-if="view?.lastCheckAt" :title="absoluteTime(view.lastCheckAt)">{{
            relativeTime(view.lastCheckAt)
          }}</strong>
          <strong v-else>Not yet</strong>
        </div>
      </div>

      <div class="hg-backups-switch">
        <BaseSwitch id="bk-enabled" v-model="enabled" />
        <label for="bk-enabled">Back up every night</label>
      </div>

      <div class="hg-backups-row">
        <BaseField label="At" for="bk-time" :help="`In ${timezone}.`">
          <BaseInput id="bk-time" v-model="time" type="time" />
        </BaseField>
        <BaseField label="Keep" for="bk-daily" help="Daily, weekly, and monthly copies.">
          <div class="hg-backups-keep">
            <BaseInput
              id="bk-daily"
              v-model="keepDaily"
              type="number"
              inputmode="numeric"
              aria-label="Daily copies to keep"
            />
            <BaseInput
              id="bk-weekly"
              v-model="keepWeekly"
              type="number"
              inputmode="numeric"
              aria-label="Weekly copies to keep"
            />
            <BaseInput
              id="bk-monthly"
              v-model="keepMonthly"
              type="number"
              inputmode="numeric"
              aria-label="Monthly copies to keep"
            />
          </div>
        </BaseField>
      </div>

      <BaseField label="Where they go" for="bk-kind">
        <BaseSegmented v-model="kind" :options="destinationOptions" label="Where backups go" />
      </BaseField>

      <p v-if="kind === 'disk'" class="hg-muted hg-note">
        Kept on the main disk. Quick to restore, but gone if the disk fails: choose a drive or
        off-site for that.
      </p>
      <BaseField
        v-if="kind === 'library'"
        label="Library"
        for="bk-library"
        help="Backups go in a hangar-backups folder inside it. Add an external drive under Storage first."
      >
        <BaseSelect
          id="bk-library"
          v-model="libraryId"
          :options="libraryOptions"
          placeholder="Choose a library"
        />
      </BaseField>
      <template v-if="kind === 's3'">
        <p class="hg-muted hg-note">
          Any S3-compatible service: Amazon S3, Backblaze B2, Cloudflare R2, Wasabi, or MinIO.
          Everything is encrypted before it leaves this computer.
        </p>
        <div class="hg-backups-row">
          <BaseField label="Address" for="bk-endpoint">
            <BaseInput
              id="bk-endpoint"
              v-model="endpoint"
              type="url"
              mono
              placeholder="https://s3.us-west-004.backblazeb2.com"
            />
          </BaseField>
          <BaseField label="Bucket" for="bk-bucket">
            <BaseInput id="bk-bucket" v-model="bucket" mono placeholder="my-backups" />
          </BaseField>
          <BaseField label="Folder in the bucket" for="bk-prefix">
            <BaseInput id="bk-prefix" v-model="prefix" mono />
          </BaseField>
          <BaseField label="Region" for="bk-region" help="Only if the service asks for one.">
            <BaseInput id="bk-region" v-model="region" mono placeholder="us-east-1" />
          </BaseField>
          <BaseField label="Access key ID" for="bk-key">
            <BaseInput id="bk-key" v-model="accessKeyId" mono />
          </BaseField>
          <BaseField
            label="Secret access key"
            for="bk-secret"
            :help="hasSecret ? 'Saved. Leave empty to keep it.' : undefined"
          >
            <BasePassword id="bk-secret" v-model="secret" autocomplete="off" />
          </BaseField>
        </div>
      </template>

      <template v-if="kind === 'sftp'">
        <p class="hg-muted hg-note">
          A NAS, a friend’s server, or a rented box with SSH. Hangar makes its own key for it, and
          everything is encrypted before it leaves this computer.
        </p>
        <div class="hg-backups-row">
          <BaseField label="Computer" for="bk-sftp-host">
            <BaseInput id="bk-sftp-host" v-model="sftpHost" mono placeholder="nas.lan" />
          </BaseField>
          <BaseField label="Port" for="bk-sftp-port">
            <BaseInput id="bk-sftp-port" v-model="sftpPort" inputmode="numeric" mono />
          </BaseField>
          <BaseField label="User" for="bk-sftp-user">
            <BaseInput id="bk-sftp-user" v-model="sftpUser" mono placeholder="hangar" />
          </BaseField>
          <BaseField label="Folder" for="bk-sftp-path" help="Relative to the user’s home.">
            <BaseInput id="bk-sftp-path" v-model="sftpPath" mono />
          </BaseField>
        </div>
        <div v-if="sftpKey && view?.settings?.destination.kind === 'sftp'" class="hg-sftp-key">
          <p class="hg-note">
            Add this line to <code>~/.ssh/authorized_keys</code> for {{ sftpUser }} on
            {{ sftpHost }}, then press Back up now to check it.
          </p>
          <div class="hg-sftp-key-line">
            <code>{{ sftpKey }}</code>
            <BaseButton size="sm" icon="copy" label="Copy" @click="copy(sftpKey, 'Key copied')" />
          </div>
          <p class="hg-muted hg-note">
            Hangar trusts only the host key it read when you saved:
            <code v-for="print in sftpFingerprints" :key="print" class="hg-sftp-print">{{
              print
            }}</code>
          </p>
        </div>
        <p v-else class="hg-muted hg-note">
          Save to make the key. Hangar then shows the line to add on the other computer.
        </p>
      </template>

      <BaseMessage v-if="error" tone="error">{{ error }}</BaseMessage>
      <div class="hg-actions">
        <BaseButton
          type="submit"
          variant="primary"
          label="Save"
          :loading="busy === 'save'"
          :disabled="
            busy !== null ||
            (kind === 'library' && !libraryId) ||
            (kind === 'sftp' && (!sftpHost || !sftpUser))
          "
        />
        <BaseButton
          v-if="view?.settings"
          icon="cloud"
          label="Back up now"
          :loading="busy === 'run'"
          :disabled="busy !== null || running"
          @click="runNow"
        />
        <BaseButton
          v-if="view?.settings && !revealed"
          variant="ghost"
          icon="eye"
          label="Show the recovery password"
          :loading="busy === 'password'"
          :disabled="busy !== null"
          @click="reveal"
        />
      </div>

      <BaseMessage v-if="revealed" tone="warn">
        <p>
          Keep this somewhere safe, away from this computer. With it, restic can read these backups
          from anywhere, even if Hangar is gone.
        </p>
        <dl class="hg-backups-secret">
          <dt>Repository</dt>
          <dd>
            <code>{{ revealed.repository }}</code>
          </dd>
          <dt>Password</dt>
          <dd>
            <code>{{ revealed.password }}</code>
            <BaseButton variant="ghost" icon="copy" label="Copy" @click="copy(revealed.password)" />
          </dd>
        </dl>
      </BaseMessage>

      <ol v-if="view?.runs.length" class="hg-backups-runs" aria-label="Recent backups">
        <li v-for="run in view.runs" :key="run.id" :class="`is-${run.status}`">
          <BaseIcon
            :name="STATUS[run.status].icon"
            :size="16"
            :class="{ 'hg-spin': run.status === 'running' }"
          />
          <div class="hg-backups-run">
            <strong>{{ RUN_LABEL[run.kind] }}: {{ STATUS[run.status].label.toLowerCase() }}</strong>
            <span class="hg-muted">{{ runSummary(run) }}</span>
            <span v-if="run.error" class="hg-backups-error">{{ run.error }}</span>
          </div>
          <time class="hg-muted" :datetime="run.startedAt" :title="absoluteTime(run.startedAt)">{{
            relativeTime(run.startedAt)
          }}</time>
        </li>
      </ol>
    </form>
  </HgPanel>
</template>

<style scoped>
.hg-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--hg-space-2);
}
.hg-backups-facts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
  gap: var(--hg-space-3);
  padding: var(--hg-space-4);
  border: 1px solid var(--hg-line);
  border-radius: var(--hg-radius-md);
  background: var(--hg-raised);
}
.hg-backups-facts > div {
  display: grid;
  gap: var(--hg-space-1);
}
.hg-backups-facts span {
  font-size: var(--hg-size-xs);
}
.hg-backups-switch {
  display: flex;
  align-items: center;
  gap: var(--hg-space-3);
}
.hg-backups-row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
  gap: var(--hg-space-4);
}
.hg-backups-keep {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--hg-space-2);
}
.hg-note {
  margin: 0;
  font-size: var(--hg-size-base);
}
.hg-backups-secret {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: var(--hg-space-2) var(--hg-space-4);
  align-items: center;
  margin: var(--hg-space-3) 0 0;
}
.hg-backups-secret dd {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--hg-space-2);
  margin: 0;
}
.hg-backups-secret code {
  font-family: var(--hg-mono);
  overflow-wrap: anywhere;
}
.hg-backups-runs {
  display: grid;
  gap: var(--hg-space-1);
  margin: var(--hg-space-2) 0 0;
  padding: 0;
  list-style: none;
}
.hg-backups-runs li {
  display: grid;
  grid-template-columns: auto 1fr auto;
  gap: var(--hg-space-3);
  align-items: baseline;
  padding: var(--hg-space-3) 0;
  border-top: 1px solid var(--hg-line);
  font-size: var(--hg-size-base);
}
.hg-backups-runs .is-succeeded > :first-child {
  color: var(--hg-status-ready);
}
.hg-backups-runs .is-failed > :first-child {
  color: var(--hg-danger);
}
.hg-backups-runs .is-partial > :first-child {
  color: var(--hg-caution);
}
.hg-backups-run {
  display: grid;
  gap: 2px;
  min-width: 0;
}
.hg-backups-error {
  color: var(--hg-danger);
  overflow-wrap: anywhere;
}
.hg-spin {
  animation: hg-backup-spin 1.2s linear infinite;
}
@keyframes hg-backup-spin {
  to {
    transform: rotate(360deg);
  }
}
@media (prefers-reduced-motion: reduce) {
  .hg-spin {
    animation: none;
  }
}
.hg-sftp-key {
  display: grid;
  gap: var(--hg-space-2);
  padding: var(--hg-space-3);
  border: 1px solid var(--hg-line);
  border-radius: var(--hg-radius-md);
}
.hg-sftp-key-line {
  display: flex;
  align-items: center;
  gap: var(--hg-space-2);
}
.hg-sftp-key-line code {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
  font-family: var(--hg-mono);
  font-size: var(--hg-size-xs);
}
.hg-sftp-print {
  display: block;
  font-family: var(--hg-mono);
  font-size: var(--hg-size-xs);
}
</style>
