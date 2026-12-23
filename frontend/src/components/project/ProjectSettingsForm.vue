<script setup lang="ts">
import {
  confirmCopy,
  BUILD_TIMEOUT_MAX_MINUTES,
  BUILD_TIMEOUT_MIN_MINUTES,
  errorCopy,
  imageRepository,
  isMemberCatalogApp,
  isPinnedImage,
  isValidImageRef,
  MEMORY_LIMIT_MAX_MB,
  MEMORY_LIMIT_MIN_MB,
  parseWholeNumber,
  type ProjectView,
  type SettingsView,
  toastCopy,
  TUNNEL_SERVICE_URL,
  type TriggerMode,
  triggerModeCopy,
} from '@hangar/shared'
import { computed, nextTick, onBeforeUnmount, onMounted, onUpdated, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api, messageOf } from '../../api/client.ts'
import { useProjectsStore } from '../../stores/projects.ts'
import { useSessionStore } from '../../stores/session.ts'
import {
  BaseButton,
  BaseDialog,
  BaseField,
  BaseInput,
  BaseMessage,
  BaseSelect,
  type SelectOption,
  useNotify,
} from '../../ui/index.ts'
import CopyField from '../CopyField.vue'
import AddressEditor from './AddressEditor.vue'
import AppMove from './AppMove.vue'
import AppTeam from './AppTeam.vue'
import AddressStatus from './AddressStatus.vue'
import HgPanel from '../HgPanel.vue'
import DeviceEditor from './DeviceEditor.vue'
import HttpsEditor from './HttpsEditor.vue'
import VisitorsSwitch from './VisitorsSwitch.vue'
import PreviewsSwitch from './PreviewsSwitch.vue'
import AdvancedSettings from './AdvancedSettings.vue'
import AppWidgetSetup from './AppWidgetSetup.vue'
import DatabasesEditor from './DatabasesEditor.vue'
import StorageEditor from './StorageEditor.vue'
import AppBackups from './AppBackups.vue'

const props = defineProps<{ project: ProjectView }>()
const session = useSessionStore()
/** Only the owner deletes or moves an app (D85); a teammate's settings stop before that. */
const isOwner = computed(() => props.project.owner.id === session.session?.user.id)
const isImage = computed(() => props.project.kind === 'image')
const image = ref(props.project.image ?? '')
// Admins may change the image; a member may change the version of a standard catalog app (D43).
const canEditImage = computed(
  () => session.isAdmin || isMemberCatalogApp(props.project.catalogId, props.project.image),
)
const imageError = computed(() => {
  const value = image.value.trim()
  if (!isImage.value) return null
  if (!isValidImageRef(value)) return 'Enter an image like jellyfin/jellyfin:12.4, lowercase.'
  if (!session.isAdmin && !isMemberCatalogApp(props.project.catalogId, value)) {
    return `Only the version can change: keep ${imageRepository(props.project.image ?? '')}.`
  }
  return null
})
const imageHint = computed(() =>
  isValidImageRef(image.value.trim()) && !isPinnedImage(image.value.trim())
    ? 'No version given, so each update takes whatever is newest. Pin one, like :12.4, to choose when to upgrade.'
    : 'Update pulls this image. Change the version here, then press Update.',
)
const projects = useProjectsStore()
const router = useRouter()
const notify = useNotify()

const branch = ref(props.project.branch)
const rootDir = ref(props.project.rootDir)
const port = ref(props.project.port === null ? '' : String(props.project.port))
const memory = ref(String(props.project.memoryLimitMb))
const triggerMode = ref<TriggerMode>(props.project.triggerMode)
const portValue = computed(() =>
  port.value.trim() ? parseWholeNumber(port.value, 1, 65535) : null,
)
const portError = computed(() =>
  port.value.trim() && portValue.value === null ? errorCopy.port : null,
)
const memoryValue = computed(() =>
  parseWholeNumber(memory.value, MEMORY_LIMIT_MIN_MB, MEMORY_LIMIT_MAX_MB),
)
const memoryError = computed(() => (memoryValue.value === null ? errorCopy.memory : null))
const buildTimeout = ref(String(props.project.buildTimeoutMinutes))
const buildTimeoutValue = computed(() =>
  parseWholeNumber(buildTimeout.value, BUILD_TIMEOUT_MIN_MINUTES, BUILD_TIMEOUT_MAX_MINUTES),
)
const buildTimeoutError = computed(() =>
  buildTimeoutValue.value === null
    ? `Enter a whole number of minutes from ${BUILD_TIMEOUT_MIN_MINUTES} to ${BUILD_TIMEOUT_MAX_MINUTES}.`
    : null,
)
const busy = ref(false)
const error = ref<string | null>(null)

const triggerOptions = computed<SelectOption<TriggerMode>[]>(() =>
  (Object.keys(triggerModeCopy) as TriggerMode[]).map((mode) => ({
    label: triggerModeCopy[mode].label,
    value: mode,
    hint: triggerModeCopy[mode].meaning,
  })),
)

async function save() {
  if (portError.value || memoryError.value || imageError.value || buildTimeoutError.value) return
  busy.value = true
  error.value = null
  try {
    const updated = await api('updateProject', {
      params: { id: props.project.id },
      body: isImage.value
        ? {
            port: portValue.value,
            memoryLimitMb: memoryValue.value!,
            buildTimeoutMinutes: buildTimeoutValue.value!,
            ...(canEditImage.value ? { image: image.value.trim() } : {}),
          }
        : {
            branch: branch.value.trim(),
            rootDir: rootDir.value.trim(),
            port: portValue.value,
            memoryLimitMb: memoryValue.value!,
            buildTimeoutMinutes: buildTimeoutValue.value!,
            triggerMode: triggerMode.value,
          },
    })
    projects.upsert(updated)
    notify.success(toastCopy.saved, 'Changes apply on the next deploy.')
  } catch (e) {
    error.value = messageOf(e)
  } finally {
    busy.value = false
  }
}

// Public addresses: applied as soon as they are saved, no deploy needed.
const hostnames = ref([...props.project.hostnames])
const addressesBusy = ref(false)
const addressesError = ref<string | null>(null)
const addressEditor = ref<InstanceType<typeof AddressEditor> | null>(null)
const addressesChanged = computed(() => hostnames.value.join() !== props.project.hostnames.join())
const settings = ref<SettingsView | null>(null)
onMounted(async () => {
  settings.value = await api('getSettings').catch(() => null)
})
async function saveAddresses() {
  addressesBusy.value = true
  addressesError.value = null
  try {
    const updated = await api('updateProject', {
      params: { id: props.project.id },
      body: { hostnames: hostnames.value },
    })
    projects.upsert(updated)
    hostnames.value = [...updated.hostnames]
    notify.success(toastCopy.saved, 'Addresses apply right away.')
  } catch (e) {
    addressesError.value = messageOf(e)
  } finally {
    addressesBusy.value = false
  }
}

// GitHub webhook details, for projects that deploy on push.
const webhook = ref<{ url: string | null; secret: string } | null>(null)
onMounted(async () => {
  if (isImage.value) return
  webhook.value = await api('projectWebhook', { params: { id: props.project.id } }).catch(
    () => null,
  )
})

// Deleting needs the project's name typed out.
const deleting = ref(false)
const confirmName = ref('')
const deleteBusy = ref(false)
/** Kept by default: reinstalling an app of the same name picks its data up again. */
const deleteData = ref(false)
async function remove() {
  deleteBusy.value = true
  try {
    await api('deleteProject', {
      params: { id: props.project.id },
      query: { data: deleteData.value ? 'delete' : 'keep' },
    })
    projects.remove(props.project.id)
    notify.success(toastCopy.projectDeleted)
    await router.push({ name: 'home' })
  } catch (e) {
    notify.error(messageOf(e))
  } finally {
    deleteBusy.value = false
  }
}

// A side index of the sections, and one section at a time (D95): the settings read as a short
// list of groups, and the page shows only the group you picked, with its own save button. The
// group is in the address (#ps-storage), so links and the back button work. Sections that have
// nothing to show for this app (no Tailscale, no USB stick) are left out of the index.
const route = useRoute()
const sectionsEl = ref<HTMLElement | null>(null)
const index = ref<{ id: string; label: string }[]>([])
function readIndex() {
  const found = [...(sectionsEl.value?.querySelectorAll<HTMLElement>('[data-section]') ?? [])]
    .filter((el) => el.children.length > 0)
    .map((el) => ({ id: el.id, label: el.dataset.section ?? '' }))
  if (found.map((f) => f.id).join() !== index.value.map((f) => f.id).join()) index.value = found
}
const activeSection = computed(() => {
  const wanted = route.hash.replace(/^#/, '')
  return index.value.some((i) => i.id === wanted) ? wanted : (index.value[0]?.id ?? 'ps-build')
})
// The sections' own panels decide whether to show (after loading what they need), so the index
// is read again whenever what is inside the sections changes.
let mutations: MutationObserver | null = null
onMounted(async () => {
  await nextTick()
  readIndex()
  if (sectionsEl.value && typeof MutationObserver !== 'undefined') {
    mutations = new MutationObserver(readIndex)
    mutations.observe(sectionsEl.value, { childList: true, subtree: true })
  }
})
onUpdated(readIndex)
onBeforeUnmount(() => mutations?.disconnect())
async function goTo(id: string) {
  await router.replace({ ...route, hash: `#${id}` })
  await nextTick()
  // Move focus to the section's heading, so keyboard users land where they asked to go.
  const heading = document.getElementById(id)?.querySelector<HTMLElement>('h2')
  if (heading) {
    heading.tabIndex = -1
    heading.focus({ preventScroll: true })
  }
}
</script>

<template>
  <div class="hg-settings">
    <nav class="hg-settings-index" aria-label="Settings sections">
      <ol>
        <li v-for="item in index" :key="item.id">
          <a
            :href="`#${item.id}`"
            :aria-current="activeSection === item.id ? 'page' : undefined"
            @click.prevent="goTo(item.id)"
            >{{ item.label }}</a
          >
        </li>
      </ol>
    </nav>
    <div ref="sectionsEl" class="hg-settings-sections">
      <section
        v-show="activeSection === 'ps-build'"
        id="ps-build"
        class="hg-settings-section hg-swap"
        :data-section="isImage ? 'Image' : 'Build'"
      >
        <HgPanel
          :title="isImage ? 'Image and resources' : 'Build and run'"
          description="Changes apply on the next deploy."
        >
          <form class="hg-settings-form" @submit.prevent="save">
            <div v-if="isImage" class="hg-settings-wide">
              <BaseField label="Image" for="ps-image" :error="imageError" :help="imageHint">
                <BaseInput
                  id="ps-image"
                  v-model="image"
                  mono
                  :invalid="!!imageError"
                  :disabled="!canEditImage"
                />
              </BaseField>
            </div>
            <template v-else>
              <BaseField label="Branch" for="ps-branch">
                <BaseInput id="ps-branch" v-model="branch" mono />
              </BaseField>
              <BaseField
                label="Root directory"
                for="ps-root"
                help="Leave empty for the repository root."
              >
                <BaseInput id="ps-root" v-model="rootDir" mono placeholder="(repository root)" />
              </BaseField>
            </template>
            <BaseField
              v-if="project.web"
              label="Port"
              for="ps-port"
              :error="portError"
              help="Leave empty to detect it, falling back to 3000."
            >
              <BaseInput
                id="ps-port"
                v-model="port"
                :invalid="!!portError"
                mono
                inputmode="numeric"
                placeholder="auto"
              />
            </BaseField>
            <BaseField label="Memory limit (MB)" for="ps-memory" :error="memoryError">
              <BaseInput
                id="ps-memory"
                v-model="memory"
                :invalid="!!memoryError"
                mono
                inputmode="numeric"
              />
            </BaseField>
            <BaseField
              :label="isImage ? 'Download time limit (minutes)' : 'Build time limit (minutes)'"
              for="ps-build-timeout"
              :error="buildTimeoutError"
              :help="
                isImage
                  ? 'How long downloading the image may take before Hangar stops it.'
                  : 'How long a build may run before Hangar stops it. Raise it for big builds.'
              "
            >
              <BaseInput
                id="ps-build-timeout"
                v-model="buildTimeout"
                :invalid="!!buildTimeoutError"
                mono
                inputmode="numeric"
              />
            </BaseField>
            <div v-if="!isImage" class="hg-settings-wide">
              <BaseField
                label="New commits"
                for="ps-trigger"
                :help="triggerModeCopy[triggerMode].meaning"
              >
                <BaseSelect id="ps-trigger" v-model="triggerMode" :options="triggerOptions" />
              </BaseField>
            </div>
            <div v-if="error" class="hg-settings-wide">
              <BaseMessage tone="error">{{ error }}</BaseMessage>
            </div>
            <div class="hg-settings-wide">
              <BaseButton
                type="submit"
                variant="primary"
                label="Save changes"
                :loading="busy"
                :disabled="!!portError || !!memoryError || !!imageError || !!buildTimeoutError"
              />
            </div>
          </form>
        </HgPanel>
      </section>
      <section
        v-show="activeSection === 'ps-addresses'"
        id="ps-addresses"
        class="hg-settings-section hg-swap"
        data-section="Addresses"
      >
        <template v-if="!project.web">
          <!-- An app that is not a web page (D51): its ports instead of web addresses. -->
          <HgPanel
            title="Ports on this computer"
            description="Published on this computer's Tailscale address only: your devices, and people you share it with in Tailscale, can connect. Nothing is opened to your home network or the internet."
          >
            <ul class="hg-settings-ports">
              <li v-for="p in project.ports" :key="`${p.port}/${p.protocol}`">
                <CopyField v-if="p.address" :value="p.address" :label="`port ${p.hostPort}`" />
                <code v-else>{{ p.hostPort }}</code>
                <span v-if="p.protocol === 'udp'" class="hg-muted">UDP</span>
              </li>
            </ul>
          </HgPanel>
        </template>
        <template v-else>
          <HgPanel
            title="Public addresses"
            description="Where the app answers on the internet. Changes apply right away, without a deploy."
          >
            <form class="hg-addresses-form" @submit.prevent="saveAddresses">
              <p v-if="project.url" class="hg-addresses-lan">
                On your network:
                <a :href="project.url" target="_blank" rel="noopener">{{ project.url }}</a>
              </p>
              <template v-if="settings && settings.publicDomains.length">
                <AddressStatus :project="project" />
                <AddressEditor
                  ref="addressEditor"
                  v-model="hostnames"
                  :domains="settings.publicDomains"
                  :suggested-name="project.name"
                  id-prefix="ps-address"
                />
                <BaseMessage v-if="!settings.tunnelConfigured" tone="info">
                  Addresses answer once a tunnel token is saved in Settings, under Public access.
                </BaseMessage>
                <details class="hg-addresses-help">
                  <summary>A new address does not load?</summary>
                  <p>
                    Names under a domain work once the domain's <code>*</code> hostname is in
                    Hangar's tunnel (Settings, Public access). The domain itself, like
                    <code>example.com</code>, needs its own public hostname in the tunnel, with this
                    service:
                  </p>
                  <CopyField :value="TUNNEL_SERVICE_URL" label="service" />
                  <p>
                    If Cloudflare says the address already exists, it points somewhere else (another
                    tunnel or server). Replacing it moves the address to this app. The status above
                    shows what answers.
                  </p>
                </details>
                <BaseMessage v-if="addressesError" tone="error">{{ addressesError }}</BaseMessage>
                <div>
                  <BaseButton
                    type="submit"
                    variant="primary"
                    label="Save addresses"
                    :loading="addressesBusy"
                    :disabled="!addressesChanged || addressEditor?.valid === false"
                  />
                </div>
              </template>
              <p v-else-if="settings" class="hg-muted">
                This app is on your network only.
                <RouterLink :to="{ name: 'settings', hash: '#public-access' }"
                  >Set up public access</RouterLink
                >
                to give it addresses on your own domains.
              </p>
            </form>
          </HgPanel>
        </template>
      </section>
      <section
        v-show="activeSection === 'ps-https'"
        id="ps-https"
        class="hg-settings-section hg-swap"
        data-section="Private https"
      >
        <HttpsEditor :project="project" />
      </section>
      <section
        v-show="activeSection === 'ps-databases'"
        id="ps-databases"
        class="hg-settings-section hg-swap"
        data-section="Databases"
      >
        <DatabasesEditor :project="project" />
      </section>
      <section
        v-show="activeSection === 'ps-storage'"
        id="ps-storage"
        class="hg-settings-section hg-swap"
        data-section="Storage"
      >
        <StorageEditor :project="project" />
      </section>
      <section
        v-show="activeSection === 'ps-backups'"
        id="ps-backups"
        class="hg-settings-section hg-swap"
        data-section="Backups"
      >
        <AppBackups :project="project" />
      </section>
      <section
        v-show="activeSection === 'ps-devices'"
        id="ps-devices"
        class="hg-settings-section hg-swap"
        data-section="USB device"
      >
        <DeviceEditor v-if="session.isAdmin && project.devices.length" :project="project" />
      </section>
      <section
        v-show="activeSection === 'ps-visitors'"
        id="ps-visitors"
        class="hg-settings-section hg-swap"
        data-section="Visitors"
      >
        <VisitorsSwitch :project="project" />
      </section>
      <section
        v-show="activeSection === 'ps-widget'"
        id="ps-widget"
        class="hg-settings-section hg-swap"
        data-section="Widget"
      >
        <AppWidgetSetup :project="project" />
      </section>
      <section
        v-show="activeSection === 'ps-webhook'"
        id="ps-webhook"
        class="hg-settings-section hg-swap"
        data-section="Webhook"
      >
        <HgPanel
          v-if="webhook"
          title="GitHub webhook"
          description="Add this in the repository's Settings, under Webhooks, with content type application/json and the push and pull request events."
        >
          <BaseMessage v-if="!webhook.url" tone="info">
            Webhooks need public access. Set a public domain in Settings first. Until then, Hangar
            checks for new commits every minute.
          </BaseMessage>
          <div v-else class="hg-webhook">
            <div class="hg-webhook-item">
              <span class="hg-webhook-label">Payload URL</span>
              <CopyField :value="webhook.url" label="payload URL" />
            </div>
            <div class="hg-webhook-item">
              <span class="hg-webhook-label">Secret</span>
              <CopyField :value="webhook.secret" label="webhook secret" secret />
            </div>
          </div>
        </HgPanel>
        <PreviewsSwitch :project="project" />
      </section>
      <section
        v-show="activeSection === 'ps-advanced'"
        id="ps-advanced"
        class="hg-settings-section hg-swap"
        data-section="Advanced"
      >
        <AdvancedSettings :project="project" />
      </section>
      <section
        v-show="activeSection === 'ps-team'"
        id="ps-team"
        class="hg-settings-section hg-swap"
        data-section="Team"
      >
        <AppTeam :project="project" />
      </section>
      <template v-if="isOwner">
        <section
          v-show="activeSection === 'ps-move'"
          id="ps-move"
          class="hg-settings-section hg-swap"
          data-section="Move"
        >
          <AppMove :project="project" />
        </section>
        <section
          v-show="activeSection === 'ps-delete'"
          id="ps-delete"
          class="hg-settings-section hg-swap"
          data-section="Delete"
        >
          <HgPanel title="Delete app" class="hg-danger">
            <p class="hg-muted hg-danger-body">{{ confirmCopy.deleteProject.body }}</p>
            <div class="hg-danger-action">
              <BaseButton
                variant="danger"
                icon="trash"
                :label="confirmCopy.deleteProject.action"
                @click="deleting = true"
              />
            </div>
          </HgPanel>
        </section>
      </template>
    </div>

    <BaseDialog v-model:visible="deleting" :title="confirmCopy.deleteProject.title">
      <form class="hg-delete" @submit.prevent="remove">
        <p>{{ confirmCopy.deleteProject.body }}</p>
        <label v-if="project.volumes.length" class="hg-delete-data">
          <input v-model="deleteData" type="checkbox" />
          <span>
            Also delete its kept folders ({{ project.volumes.map((v) => v.name).join(', ') }})
            <span class="hg-muted"
              >Left unticked, they stay on this computer: an app installed again with the same name
              picks them up.</span
            >
          </span>
        </label>
        <BaseField
          :label="confirmCopy.deleteProject.typeToConfirm(project.name)"
          for="ps-delete-name"
        >
          <BaseInput id="ps-delete-name" v-model="confirmName" mono />
        </BaseField>
        <div class="hg-delete-actions">
          <BaseButton variant="ghost" label="Cancel" @click="deleting = false" />
          <BaseButton
            type="submit"
            variant="danger"
            :label="confirmCopy.deleteProject.action"
            :disabled="confirmName !== project.name"
            :loading="deleteBusy"
          />
        </div>
      </form>
    </BaseDialog>
  </div>
</template>

<style scoped>
.hg-settings-ports {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: var(--hg-space-2);
  max-width: 28rem;
}
.hg-settings-ports li {
  display: flex;
  align-items: center;
  gap: var(--hg-space-2);
}
.hg-addresses-form {
  display: grid;
  gap: var(--hg-space-4);
}
.hg-addresses-lan {
  font-size: var(--hg-size-base);
  overflow-wrap: anywhere;
}
.hg-addresses-help {
  font-size: var(--hg-size-base);
  color: var(--hg-ink-muted);
}
.hg-addresses-help summary {
  cursor: pointer;
  color: var(--hg-ink);
}
.hg-addresses-help[open] {
  display: grid;
  gap: var(--hg-space-2);
}
.hg-addresses-help p {
  margin-top: var(--hg-space-2);
}
.hg-settings {
  display: grid;
  grid-template-columns: minmax(9rem, 12rem) minmax(0, 52rem);
  gap: var(--hg-space-6);
  align-items: start;
}
.hg-settings-sections {
  display: grid;
  gap: var(--hg-space-5);
  min-width: 0;
}
.hg-settings-section {
  display: grid;
  gap: var(--hg-space-5);
}
.hg-settings-section:empty {
  display: none;
}
/* The index: a short column of sections, the one shown marked on the line. */
.hg-settings-index {
  position: sticky;
  top: var(--hg-space-5);
}
.hg-settings-index ol {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  border-left: 1px solid var(--hg-glass-edge);
}
.hg-settings-index a {
  display: flex;
  align-items: center;
  min-height: 2.25rem;
  margin-left: -1px;
  padding: 0 var(--hg-space-3);
  border-left: 2px solid transparent;
  color: var(--hg-ink-muted);
  font-size: var(--hg-size-base);
  text-decoration: none;
}
.hg-settings-index a:hover {
  color: var(--hg-ink);
}
.hg-settings-index a[aria-current='page'] {
  color: var(--hg-ink);
  border-left-color: var(--hg-accent);
}
@media (max-width: 52rem) {
  .hg-settings {
    grid-template-columns: 1fr;
    gap: var(--hg-space-4);
  }
  /* On phones the index is a row of chips that scrolls sideways under the tabs. */
  .hg-settings-index {
    position: static;
    overflow-x: auto;
    margin-inline: calc(var(--hg-space-4) * -1);
    padding-inline: var(--hg-space-4);
  }
  .hg-settings-index ol {
    display: flex;
    gap: var(--hg-space-2);
    border-left: 0;
    width: max-content;
  }
  .hg-settings-index a {
    min-height: 2.75rem;
    margin: 0;
    border: 1px solid var(--hg-line);
    border-radius: var(--hg-radius-md);
    white-space: nowrap;
  }
  .hg-settings-index a[aria-current='page'] {
    border-color: var(--hg-accent);
  }
}
.hg-settings-form {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--hg-space-5);
}
.hg-settings-wide {
  grid-column: 1 / -1;
}
.hg-webhook {
  display: grid;
  gap: var(--hg-space-4);
}
.hg-webhook-item {
  display: grid;
  gap: var(--hg-space-2);
}
.hg-webhook-label {
  font-weight: var(--hg-weight-regular);
  font-size: var(--hg-size-base);
}
.hg-danger {
  border-left: 3px solid var(--hg-danger);
}
.hg-danger-body {
  margin: 0;
  max-width: 62ch;
  font-size: var(--hg-size-base);
}
.hg-danger-action {
  margin-top: var(--hg-space-4);
}
.hg-delete {
  display: grid;
  gap: var(--hg-space-4);
}
.hg-delete-data {
  display: flex;
  align-items: flex-start;
  gap: var(--hg-space-2);
  font-size: var(--hg-size-base);
}
.hg-delete-data .hg-muted {
  display: block;
}
.hg-delete-actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--hg-space-2);
}
@media (max-width: 36rem) {
  .hg-settings-form {
    grid-template-columns: 1fr;
  }
}
</style>
