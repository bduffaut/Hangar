<script setup lang="ts">
import {
  appHostname,
  catalogApp,
  catalogImage,
  checkHostPort,
  checkLibraryPath,
  checkProjectName,
  type DeviceView,
  hostPortProblemCopy,
  imageTag,
  isPinnedImage,
  isValidImageRef,
  type LibraryView,
  libraryPathProblemCopy,
  MAX_INSTALL_ENV,
  MEMORY_LIMIT_MAX_MB,
  MEMORY_LIMIT_MIN_MB,
  parseWholeNumber,
  portLabel,
  type PortProtocol,
  reservedInstallEnv,
  type SettingsView,
  navCopy,
} from '@hangar/shared'
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api, ApiError, type CallResult, messageOf } from '../api/client.ts'
import AppPlate from '../components/apps/AppPlate.vue'
import {
  CATEGORIES,
  checkEnvRows,
  type EnvRow,
  envOf,
  fieldOfError,
  type FormField,
  hueOf,
  IMAGE_HUE,
  IMAGE_SYMBOL,
  memoryLabel,
  stackMemoryMb,
} from '../components/apps/catalog.ts'
import { glyphOf } from '../components/apps/glyphs.ts'
import InstallEnvEditor from '../components/apps/InstallEnvEditor.vue'
import StackDiagram from '../components/apps/StackDiagram.vue'
import EmptyState from '../components/EmptyState.vue'
import { useDocumentTitle } from '../composables/useDocumentTitle.ts'
import { useProjectsStore } from '../stores/projects.ts'
import { useSessionStore } from '../stores/session.ts'
import {
  BaseButton,
  BaseExpand,
  BaseField,
  BaseIcon,
  BaseInput,
  BaseMessage,
  BaseSelect,
  BaseSwitch,
  useNotify,
} from '../ui/index.ts'

// An app's page (D42, D43, D60): what it is, what it needs and keeps, who can reach it, and the
// install form beside it. The recommended install is one button; "More options" holds the rest.
// Members install standard templates as written (any version of the same image, extra env vars);
// admins may also change a template's image, port, and kept folders, or run any image.
const route = useRoute()
const router = useRouter()
const projects = useProjectsStore()
const session = useSessionStore()
const notify = useNotify()

const id = computed(() => String(route.params.id))
const template = computed(() => catalogApp(id.value))
const custom = computed(() => id.value === 'image')
/** Why this account cannot install it, if it cannot (the server checks the same). */
const lockedReason = computed(() => {
  const t = template.value
  if (session.isAdmin || !t || t.tier === 'standard') return null
  const what = t.device
    ? 'uses a USB stick plugged into this computer'
    : t.ports?.length
      ? 'uses a port on this computer'
      : t.visitorTracker
        ? 'counts visits to every site on this computer'
        : 'reads a folder on this computer'
  return `${t.name} ${what}, so an admin installs it.`
})
useDocumentTitle(computed(() => template.value?.name ?? 'Run an image'))

// The form

const name = ref(template.value?.id ?? '')
const nameTouched = ref(false)
const currentVersion = computed(() => (template.value ? imageTag(template.value.image) : null))
const version = ref<string | null>(currentVersion.value)
const versions = ref<CallResult<'catalogVersions'> | null>(null)
const image = ref(template.value?.image ?? '')
const imageTouched = ref(false)
/** The image the chosen version installs, unless an admin typed their own. */
watch(version, (v) => {
  if (template.value && !imageTouched.value)
    image.value = catalogImage(template.value, v ?? undefined)
})
const port = ref(template.value ? String(template.value.port) : '')
const memory = ref(String(template.value?.memoryLimitMb ?? 512))
const volumes = ref(
  template.value?.volumes.map((v) => ({ name: v.name, mountPath: v.mountPath })) ?? [],
)
const publish = ref(false)
const deploy = ref(true)
const moreOpen = ref(custom.value)
/** Required answers (D52), such as a licence: the `env` of each accepted question. */
const accepted = ref<Record<string, boolean>>({})
const questions = computed(() => template.value?.questions ?? [])
/** Any image (admins): a web page unless said otherwise, and ports of its own (D51). */
const webPage = ref(true)
const ownPorts = ref<{ port: string; protocol: PortProtocol }[]>([])
const isWeb = computed(() => (template.value ? template.value.web !== false : webPage.value))
const gpu = ref(true)
/** The computer's own network (D54): off unless an admin turns it on. */
const hostNetwork = ref(false)
const envRows = ref<EnvRow[]>([])

// A custom image suggests its own name: ghcr.io/owner/my-app:1.2 → my-app.
function onImage() {
  imageTouched.value = true
  if (!custom.value || nameTouched.value) return
  const base = image.value.trim().split('@')[0]!.split('/').pop()!.split(':')[0]!
  name.value = base
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
}

// What the computer has: libraries, drives, the graphics chip, USB sticks, and its addresses.

const libraries = ref<LibraryView[]>([])
const libraryId = ref<string | null>(null)
/** Drives set aside for apps' data (D56); `main` is the main disk. */
const drives = ref<LibraryView[]>([])
const storageLibraryId = ref('main')
const chosenDrive = computed(() =>
  storageLibraryId.value === 'main' ? '' : storageLibraryId.value,
)
const bulkVolumes = computed(() => template.value?.volumes.filter((v) => v.bulk) ?? [])
const driveOptions = computed(() => [
  { label: 'The main disk', value: 'main' },
  ...drives.value.map((d) => ({ label: d.name, value: d.id, hint: d.path })),
])
const settings = ref<SettingsView | null>(null)
const gpuAvailable = ref(false)
const devices = ref<DeviceView[] | null>(null)
const device = ref<string | null>(null)
const deviceOptions = computed(() =>
  (devices.value ?? []).map((d) => ({
    label: d.name,
    value: d.path,
    hint: d.usedBy.length ? `Used by ${d.usedBy.join(', ')}` : undefined,
  })),
)
async function loadDevices() {
  devices.value = await api('listDevices').catch(() => [])
  device.value = devices.value.find((d) => !d.usedBy.length)?.path ?? devices.value[0]?.path ?? null
}
onMounted(async () => {
  if (lockedReason.value) return
  if (template.value?.device && session.isAdmin) void loadDevices()
  if (template.value && currentVersion.value) {
    void api('catalogVersions', { params: { id: template.value.id } })
      .then((v) => (versions.value = v))
      .catch(() => {})
  }
  const [libs, info, s] = await Promise.all([
    session.isAdmin ? api('listLibraries').catch(() => [] as LibraryView[]) : [],
    api('systemInfo').catch(() => null),
    api('getSettings').catch(() => null),
    projects.ensureLoaded().catch(() => {}),
  ])
  libraries.value = libs.filter((l) => !l.storage)
  drives.value = libs.filter((l) => l.storage)
  libraryId.value = libraries.value[0]?.id ?? null
  // A second Jellyfin gets jellyfin-2, so the recommended install never starts blocked.
  if (name.value && projects.byName.has(name.value) && !nameTouched.value) {
    let n = 2
    while (projects.byName.has(`${name.value}-${n}`)) n++
    name.value = `${name.value}-${n}`
  }
  gpuAvailable.value = info?.gpu ?? false
  settings.value = s
})
const libraryOptions = computed(() =>
  libraries.value.map((l) => ({ label: l.name, value: l.id, hint: l.path })),
)
const versionOptions = computed(() => {
  const list = versions.value?.versions ?? (currentVersion.value ? [currentVersion.value] : [])
  const all =
    currentVersion.value && !list.includes(currentVersion.value)
      ? [currentVersion.value, ...list]
      : list
  return all.map((v) => ({
    label: v,
    value: v,
    hint: v === currentVersion.value ? 'Tested with Hangar' : undefined,
  }))
})
const otherVersion = computed(() =>
  Boolean(version.value && version.value !== currentVersion.value),
)
const versionHelp = computed(() => {
  if (imageTouched.value && template.value && image.value.trim() !== template.value.image)
    return 'You typed your own image under More options, so it decides the version.'
  if (otherVersion.value)
    return `Hangar tested ${currentVersion.value}. Newer usually works; an older one may not read data a newer one wrote.`
  if (versions.value && !versions.value.checkedAt)
    return 'Only the tested version is offered: the registry could not be read just now.'
  return 'The version Hangar tested with this template.'
})

// Adding a library right here, so a first install needs no detour through Settings.
const newLibrary = ref({ name: '', path: '' })
const addingLibrary = ref(false)
const libraryError = ref<string | null>(null)
const libraryBusy = ref(false)
const newPathProblem = computed(() => {
  const path = newLibrary.value.path.trim()
  const problem = path ? checkLibraryPath(path) : null
  return problem ? libraryPathProblemCopy[problem] : null
})
async function addLibrary() {
  libraryBusy.value = true
  libraryError.value = null
  try {
    const created = await api('createLibrary', {
      body: { name: newLibrary.value.name.trim(), path: newLibrary.value.path.trim() },
    })
    libraries.value = [...libraries.value, created]
    libraryId.value = created.id
    addingLibrary.value = false
    newLibrary.value = { name: '', path: '' }
  } catch (e) {
    libraryError.value = messageOf(e)
  } finally {
    libraryBusy.value = false
  }
}

// Checks, as the server makes them

const nameProblem = computed(() => {
  const value = name.value.trim()
  const problem = checkProjectName(value)
  if (problem === 'empty') return 'Give the app a name.'
  if (problem === 'reserved') return 'That name is reserved. Pick another.'
  if (problem) return 'Use lowercase letters, digits, and dashes, up to 40.'
  if (projects.byName.has(value)) return `You already have an app called ${value}.`
  return null
})
const imageProblem = computed(() =>
  isValidImageRef(image.value.trim())
    ? null
    : 'Enter an image like ghcr.io/owner/app:1.2, lowercase.',
)
const portValue = computed(() =>
  port.value.trim() ? parseWholeNumber(port.value, 1, 65535) : null,
)
const memoryValue = computed(() =>
  parseWholeNumber(memory.value, MEMORY_LIMIT_MIN_MB, MEMORY_LIMIT_MAX_MB),
)
const parsedPorts = computed(() =>
  ownPorts.value.map((p) => ({ port: parseWholeNumber(p.port, 1, 65535), protocol: p.protocol })),
)
const portsProblem = computed(() => {
  for (const p of parsedPorts.value) {
    if (p.port === null) return hostPortProblemCopy.invalid
    const problem = checkHostPort(p.port)
    if (problem) return hostPortProblemCopy[problem]
  }
  return null
})
/** Ports shown under "Who can reach it": the template's, or the admin's own. */
const shownPorts = computed(() =>
  template.value
    ? (template.value.ports ?? [])
    : parsedPorts.value
        .filter((p) => p.port !== null)
        .map((p) => ({ port: p.port!, protocol: p.protocol, purpose: 'Connect here' })),
)
/** Where ports are published (D51): the machine's Tailscale name, or its address. */
const portHost = computed(() => {
  const url = settings.value?.privateUrl
  return url ? new URL(url).hostname : (settings.value?.lanIp ?? 'this computer')
})
const privateAddress = computed(() =>
  settings.value?.lanDomain && name.value.trim()
    ? `http://${name.value.trim()}.${settings.value.lanDomain}`
    : null,
)
const publicAddress = computed(() =>
  settings.value?.defaultDomain && name.value.trim()
    ? appHostname(name.value.trim(), settings.value.defaultDomain)
    : null,
)
/** An app that only works on an https:// page (D57) needs HTTPS certificates on the tailnet. */
const httpsNeeded = computed(() => template.value?.privateHttps ?? null)
const httpsOff = computed(
  () =>
    httpsNeeded.value !== null &&
    settings.value !== null &&
    !settings.value.privateUrl?.startsWith('https://'),
)
/** Apps whose first visitor becomes admin stay private until their owner has set them up. */
const offerPublic = computed(() =>
  Boolean(publicAddress.value && isWeb.value && !template.value?.firstVisitorIsAdmin),
)

/** Env names that cannot be set here, and why (D60). */
const reservedEnv = computed(() => {
  const t = template.value
  const map = new Map<string, string>()
  if (!t) return map
  const secrets = new Set(t.secrets ?? [])
  const answers = new Set(questions.value.map((q) => q.env))
  for (const key of reservedInstallEnv(t)) {
    map.set(
      key,
      key === 'PORT'
        ? 'Hangar sets PORT itself, to the port the app listens on.'
        : secrets.has(key)
          ? `${key} is a password Hangar generates for ${t.name} and keeps encrypted.`
          : answers.has(key)
            ? `${key} is set by your answer under "Before installing".`
            : `Hangar sets ${key} to ${t.name}'s private https:// address.`,
    )
  }
  return map
})
const envCheck = computed(() => checkEnvRows(envRows.value, reservedEnv.value, MAX_INSTALL_ENV))
const envProblem = computed(
  () =>
    envCheck.value.list ??
    (envCheck.value.rows.some(Boolean) ? 'Fix the variables marked below.' : null),
)

/** A stack's parts (D44) and the memory they may use together. */
const parts = computed(() => template.value?.services ?? [])
const totalMemoryMb = computed(() =>
  template.value
    ? stackMemoryMb(template.value, memoryValue.value ?? template.value.memoryLimitMb)
    : null,
)
/** Everything the app keeps, its parts' included, for "What it keeps". */
const kept = computed(() => {
  const t = template.value
  if (!t) return []
  return [
    ...t.volumes.map((v) => ({ ...v, part: null as string | null })),
    ...parts.value.flatMap((p) => p.volumes.map((v) => ({ ...v, bulk: undefined, part: p.name }))),
  ]
})
/** Whether the admin changed the template's image, port, or kept folders. */
const asWritten = computed(() => {
  const t = template.value
  if (!t) return false
  return (
    image.value.trim() === catalogImage(t, version.value ?? undefined) &&
    portValue.value === t.port &&
    JSON.stringify(volumes.value.map((v) => [v.name.trim(), v.mountPath.trim()])) ===
      JSON.stringify(t.volumes.map((v) => [v.name, v.mountPath]))
  )
})
/** A stack's parts need the template's own install: an admin cannot run it differently. */
const canRunDifferently = computed(
  () =>
    session.isAdmin && Boolean(template.value) && !parts.value.length && !template.value?.secrets,
)
/** How many choices under More options differ from the recommended install. */
const changedCount = computed(() => {
  const t = template.value
  let n = 0
  if (t && memoryValue.value !== t.memoryLimitMb) n++
  if (chosenDrive.value) n++
  if (t?.gpu && gpuAvailable.value && !gpu.value) n++
  if (hostNetwork.value) n++
  if (Object.keys(envOf(envRows.value)).length) n++
  if (t && !asWritten.value && canRunDifferently.value) n++
  return n
})

// Problems that stop an install, in the order of the form, each tied to its field.

const ADVANCED = new Set<FormField>(['memory', 'env', 'storage', 'ports', 'image'])
const FIELD_ID: Record<FormField, string> = {
  name: 'ai-name',
  version: 'ai-version',
  image: 'ai-image',
  memory: 'ai-memory',
  env: 'ai-env',
  publish: 'ai-address',
  library: 'ai-library-group',
  storage: 'ai-drive',
  device: 'ai-device-group',
  questions: 'ai-questions',
  ports: 'ai-ports',
  https: 'ai-https',
}
const attempted = ref(false)
const serverErrors = reactive<Partial<Record<FormField, string>>>({})
const generalError = ref<string | null>(null)
const problems = computed(() => {
  const list: { field: FormField; message: string }[] = []
  if (custom.value && imageProblem.value) list.push({ field: 'image', message: imageProblem.value })
  if (nameProblem.value) list.push({ field: 'name', message: nameProblem.value })
  if (!custom.value && template.value && !asWritten.value && imageProblem.value)
    list.push({ field: 'image', message: imageProblem.value })
  if (httpsOff.value)
    list.push({ field: 'https', message: 'Turn on HTTPS for your Tailscale network first.' })
  if (template.value?.device && session.isAdmin && devices.value && !device.value)
    list.push({
      field: 'device',
      message: `Plug in the ${template.value.device.label.toLowerCase()} first.`,
    })
  for (const q of questions.value)
    if (!accepted.value[q.env]) list.push({ field: 'questions', message: `${q.label} first.` })
  if (port.value.trim() && portValue.value === null)
    list.push({ field: 'ports', message: 'A web port is a whole number from 1 to 65535.' })
  if (portsProblem.value) list.push({ field: 'ports', message: portsProblem.value })
  if (memoryValue.value === null)
    list.push({
      field: 'memory',
      message: `Memory is a whole number of MB, from ${MEMORY_LIMIT_MIN_MB} to ${MEMORY_LIMIT_MAX_MB}.`,
    })
  if (envProblem.value) list.push({ field: 'env', message: envProblem.value })
  return list
})
const errorOf = (field: FormField): string | null =>
  serverErrors[field] ??
  (attempted.value ? (problems.value.find((p) => p.field === field)?.message ?? null) : null)

// A server error clears once its field changes.
const clearOn = (source: () => unknown, ...fields: FormField[]) =>
  watch(source, () => fields.forEach((f) => delete serverErrors[f]), { deep: true })
clearOn(() => name.value, 'name', 'publish')
clearOn(() => version.value, 'version', 'image')
clearOn(() => image.value, 'image', 'version')
clearOn(() => memory.value, 'memory')
clearOn(() => envRows.value, 'env')
clearOn(() => publish.value, 'publish')
clearOn(() => libraryId.value, 'library')
clearOn(() => storageLibraryId.value, 'storage')
clearOn(() => device.value, 'device')
clearOn(() => accepted.value, 'questions')
clearOn(() => [ownPorts.value, port.value], 'ports')

async function focusField(field: FormField) {
  // Any image keeps its image and ports in the main form; a template's are under More options.
  const advanced = custom.value ? field === 'memory' || field === 'env' : ADVANCED.has(field)
  if (advanced) moreOpen.value = true
  await nextTick()
  const elementId = field === 'image' && !custom.value ? 'ai-image-t' : FIELD_ID[field]
  const el = document.getElementById(elementId)
  const target = el?.matches('input, button, select, textarea')
    ? el
    : el?.querySelector<HTMLElement>('input, button, select, textarea')
  ;(target ?? el)?.focus()
}

const busy = ref(false)
async function install() {
  attempted.value = true
  generalError.value = null
  const first = problems.value[0]
  if (first) return focusField(first.field)
  const t = template.value
  busy.value = true
  const hostnames =
    offerPublic.value && publish.value && publicAddress.value ? [publicAddress.value] : []
  const libraryChoice = t?.library && libraryId.value ? libraryId.value : undefined
  const useGpu = Boolean(t?.gpu && gpuAvailable.value && gpu.value)
  const extraEnv = envOf(envRows.value)
  const hasExtraEnv = Object.keys(extraEnv).length > 0
  const answers = Object.fromEntries(
    questions.value.filter((q) => accepted.value[q.env]).map((q) => [q.env, q.value]),
  )
  try {
    const project =
      t && asWritten.value
        ? await api('installCatalogApp', {
            params: { id: t.id },
            body: {
              name: name.value.trim(),
              memoryLimitMb: memoryValue.value!,
              hostnames,
              ...(otherVersion.value && version.value ? { version: version.value } : {}),
              ...(hasExtraEnv ? { env: extraEnv } : {}),
              ...(libraryChoice ? { libraryId: libraryChoice } : {}),
              ...(chosenDrive.value && bulkVolumes.value.length
                ? { storageLibraryId: chosenDrive.value }
                : {}),
              gpu: useGpu,
              ...(t.hostNetwork && hostNetwork.value ? { hostNetwork: true } : {}),
              ...(t.device && device.value ? { device: device.value } : {}),
              accepted: Object.keys(answers),
              deploy: deploy.value,
            },
          })
        : await api('createImageApp', {
            body: {
              name: name.value.trim(),
              image: image.value.trim(),
              port: portValue.value,
              memoryLimitMb: memoryValue.value!,
              ...(t?.buildTimeoutMinutes ? { buildTimeoutMinutes: t.buildTimeoutMinutes } : {}),
              hostnames,
              volumes: volumes.value.map((v) => ({
                name: v.name.trim(),
                mountPath: v.mountPath.trim(),
                ...(chosenDrive.value && bulkVolumes.value.some((b) => b.name === v.name)
                  ? { libraryId: chosenDrive.value }
                  : {}),
              })),
              libraries:
                t?.library && libraryChoice
                  ? [{ libraryId: libraryChoice, mountPath: t.library.mountPath }]
                  : [],
              gpu: useGpu,
              ...(t?.hostNetwork && hostNetwork.value ? { hostNetwork: true } : {}),
              ...(t?.device && device.value ? { device: device.value } : {}),
              ...(t
                ? {}
                : {
                    web: isWeb.value,
                    ports: parsedPorts.value.map((p) => ({ port: p.port!, protocol: p.protocol })),
                  }),
              env: t ? { ...t.env, ...answers, ...extraEnv } : hasExtraEnv ? extraEnv : undefined,
              catalogId: t?.id,
              deploy: deploy.value,
            },
          })
    projects.upsert(project)
    notify.success(
      `Installed ${t?.name ?? project.name}`,
      deploy.value ? 'Starting it now.' : 'Start it from its page when you are ready.',
    )
    await router.push(
      deploy.value && project.latest
        ? { name: 'deployment', params: { id: project.latest.id } }
        : { name: 'project', params: { name: project.name } },
    )
  } catch (e) {
    const message = messageOf(e)
    let field = e instanceof ApiError ? fieldOfError(e.code, e.message) : null
    if (field === 'version' && (custom.value || !asWritten.value)) field = 'image'
    if (field === 'version' && !currentVersion.value) field = null
    if (field) {
      serverErrors[field] = message
      void focusField(field)
    } else {
      generalError.value = message
    }
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <EmptyState
    v-if="!template && !custom"
    title="That app is not in the catalog."
    body="It may have been renamed. Pick one from the catalog."
  >
    <RouterLink v-slot="{ navigate }" :to="{ name: 'apps' }" custom>
      <BaseButton variant="primary" label="Back to apps" @click="navigate" />
    </RouterLink>
  </EmptyState>

  <EmptyState
    v-else-if="custom && !session.isAdmin"
    title="Ask an admin"
    body="Only an admin can run any image. Pick an app from the catalog instead."
  >
    <RouterLink v-slot="{ navigate }" :to="{ name: 'apps' }" custom>
      <BaseButton variant="primary" label="Back to apps" @click="navigate" />
    </RouterLink>
  </EmptyState>

  <div v-else class="hg-app-page">
    <!-- The app: plate, name, what it does, and its readings. -->
    <header class="hg-app-hero">
      <RouterLink :to="{ name: 'apps' }" class="hg-app-back">
        <BaseIcon name="chevron" :size="14" class="hg-app-back-icon" /> {{ navCopy.apps }}
      </RouterLink>
      <div class="hg-app-id">
        <AppPlate v-if="template" :hue="hueOf(template)" :glyph="glyphOf(template)" size="lg" />
        <AppPlate v-else :hue="IMAGE_HUE" :glyph="IMAGE_SYMBOL" size="lg" />
        <div class="hg-app-titles">
          <h1 class="hg-app-name">{{ template?.name ?? 'Run any image' }}</h1>
          <p class="hg-app-summary">
            {{
              template?.summary ?? 'Any published Docker image, with storage that survives updates.'
            }}
          </p>
          <p v-if="template" class="hg-app-meta">
            <RouterLink :to="{ name: 'apps', query: { category: template.category } }">{{
              CATEGORIES[template.category].label
            }}</RouterLink>
            <a :href="template.website" target="_blank" rel="noopener"
              >{{ template.website.replace(/^https:\/\//, '') }}
              <BaseIcon name="external" :size="12" /><span class="hg-visually-hidden">
                (opens in a new tab)</span
              ></a
            >
            <span>{{
              template.tier === 'standard' ? 'Anyone can install it' : 'An admin installs it'
            }}</span>
          </p>
        </div>
      </div>
      <dl v-if="template" class="hg-app-readings">
        <div>
          <dt>Memory, at most</dt>
          <dd class="hg-reading">{{ memoryLabel(totalMemoryMb ?? template.memoryLimitMb) }}</dd>
        </div>
        <div>
          <dt>Parts</dt>
          <dd class="hg-reading">{{ parts.length + 1 }}</dd>
        </div>
        <div>
          <dt>Kept folders</dt>
          <dd class="hg-reading">{{ kept.length }}</dd>
        </div>
        <div v-if="currentVersion">
          <dt>Version</dt>
          <dd
            class="hg-reading hg-reading-version"
            :class="{ 'is-long': (version ?? currentVersion ?? '').length > 8 }"
          >
            {{ version ?? currentVersion }}
          </dd>
        </div>
      </dl>
    </header>

    <!-- The install form (first in reading order on phones, beside the details on wide screens). -->
    <section class="hg-app-form hg-glass" aria-labelledby="ai-form-title">
      <h2 id="ai-form-title" class="hg-form-title">
        {{ template ? `Install ${template.name}` : 'Run an image' }}
      </h2>

      <div v-if="lockedReason" class="hg-form-locked">
        <p>{{ lockedReason }}</p>
        <p class="hg-muted">
          Ask an admin to install it for you. Once it is installed, it shows on your Home like any
          other app.
        </p>
        <RouterLink v-slot="{ navigate }" :to="{ name: 'apps', query: { only: 'anyone' } }" custom>
          <BaseButton label="Apps anyone can install" @click="navigate" />
        </RouterLink>
      </div>

      <form v-else class="hg-form" novalidate @submit.prevent="install">
        <BaseField
          v-if="custom"
          label="Image"
          for="ai-image"
          :error="image ? (errorOf('image') ?? imageProblem) : errorOf('image')"
          :help="
            image && !imageProblem && !isPinnedImage(image.trim())
              ? 'No version given: each update takes whatever is newest. Pin one, like :1.2.'
              : 'From Docker Hub, GitHub (ghcr.io), or any registry, as you would pass it to docker pull.'
          "
        >
          <BaseInput
            id="ai-image"
            v-model="image"
            mono
            placeholder="ghcr.io/owner/app:1.2"
            :invalid="Boolean(errorOf('image'))"
            @update:model-value="onImage"
          />
        </BaseField>

        <div
          class="hg-form-pair"
          :class="{ 'is-single': !template || !currentVersion || currentVersion.length > 10 }"
        >
          <BaseField
            label="Name"
            for="ai-name"
            :error="serverErrors.name ?? (name || attempted ? nameProblem : null)"
            help="Used in its address."
          >
            <BaseInput
              id="ai-name"
              v-model="name"
              mono
              :invalid="Boolean(serverErrors.name ?? nameProblem)"
              @update:model-value="nameTouched = true"
            />
          </BaseField>
          <BaseField
            v-if="template && currentVersion"
            label="Version"
            for="ai-version"
            :error="errorOf('version')"
          >
            <BaseSelect
              id="ai-version"
              v-model="version"
              :options="versionOptions"
              :loading="!versions"
              mono
            />
          </BaseField>
        </div>
        <p v-if="template && currentVersion && !errorOf('version')" class="hg-form-note">
          {{ versionHelp }}
        </p>

        <!-- What the app needs from this computer -->
        <fieldset v-if="template?.library" id="ai-library-group" class="hg-form-group">
          <legend>{{ template.library.label }}</legend>
          <p class="hg-form-note">{{ template.library.hint }}</p>
          <BaseField
            v-if="libraries.length"
            label="Folder"
            for="ai-library"
            :error="errorOf('library')"
          >
            <BaseSelect id="ai-library" v-model="libraryId" :options="libraryOptions" />
          </BaseField>
          <p v-else-if="!addingLibrary" class="hg-form-note">
            No libraries yet. A library is a folder on this computer, like /srv/media/movies.
          </p>
          <BaseExpand swap>
            <div v-if="addingLibrary || !libraries.length" class="hg-form-library">
              <BaseField label="Name" for="ai-lib-name">
                <BaseInput id="ai-lib-name" v-model="newLibrary.name" placeholder="Movies" />
              </BaseField>
              <BaseField label="Folder on this computer" for="ai-lib-path" :error="newPathProblem">
                <BaseInput
                  id="ai-lib-path"
                  v-model="newLibrary.path"
                  mono
                  placeholder="/srv/media/movies"
                />
              </BaseField>
              <BaseMessage v-if="libraryError" tone="error">{{ libraryError }}</BaseMessage>
              <div class="hg-form-row-actions">
                <BaseButton
                  size="sm"
                  icon="folder"
                  label="Add library"
                  :loading="libraryBusy"
                  :disabled="!newLibrary.name.trim() || !newLibrary.path.trim() || !!newPathProblem"
                  @click="addLibrary"
                />
                <BaseButton
                  v-if="libraries.length"
                  size="sm"
                  variant="ghost"
                  label="Cancel"
                  @click="addingLibrary = false"
                />
              </div>
            </div>
            <div v-else>
              <BaseButton
                size="sm"
                variant="ghost"
                icon="plus"
                label="Add another library"
                @click="addingLibrary = true"
              />
            </div>
          </BaseExpand>
          <BaseMessage v-if="!libraries.length && serverErrors.library" tone="error">{{
            serverErrors.library
          }}</BaseMessage>
        </fieldset>

        <fieldset v-if="template?.device" id="ai-device-group" class="hg-form-group">
          <legend>{{ template.device.label }}</legend>
          <p class="hg-form-note">{{ template.device.hint }}</p>
          <BaseField
            v-if="devices?.length"
            label="Device"
            for="ai-device"
            :error="errorOf('device')"
            help="Its name stays the same when you plug it into another USB socket."
          >
            <BaseSelect id="ai-device" v-model="device" :options="deviceOptions" />
          </BaseField>
          <BaseMessage v-else-if="devices" tone="warn">
            No USB stick is plugged in. Plug it into the computer, then look again.
          </BaseMessage>
          <div>
            <BaseButton size="sm" icon="restart" label="Look again" @click="loadDevices" />
          </div>
        </fieldset>

        <div v-if="httpsNeeded" id="ai-https" class="hg-form-group" tabindex="-1">
          <p class="hg-form-legend">A private https:// address</p>
          <p class="hg-form-note">{{ httpsNeeded.why }}</p>
          <BaseMessage v-if="httpsOff || serverErrors.https" tone="warn">
            <template v-if="serverErrors.https">{{ serverErrors.https }}</template>
            <template v-else>
              HTTPS is not turned on for your Tailscale network yet. Turn on
              <strong>HTTPS Certificates</strong> at
              <a href="https://login.tailscale.com/admin/dns" target="_blank" rel="noopener"
                >login.tailscale.com/admin/dns</a
              >, run <code>sudo hangar-tailscale</code> on the computer, then reload this page.
            </template>
          </BaseMessage>
          <p v-else class="hg-form-note">Hangar turns it on when it installs the app.</p>
        </div>

        <fieldset v-if="questions.length" id="ai-questions" class="hg-form-group">
          <legend>Before installing</legend>
          <div v-for="q in questions" :key="q.env" class="hg-form-question">
            <div class="hg-form-switch">
              <BaseSwitch :id="`ai-q-${q.env}`" v-model="accepted[q.env]" />
              <label :for="`ai-q-${q.env}`">{{ q.label }}</label>
            </div>
            <p class="hg-form-note">
              {{ q.hint }}
              <a v-if="q.link" :href="q.link" target="_blank" rel="noopener"
                >Read it <BaseIcon name="external" :size="12" /><span class="hg-visually-hidden">
                  (opens in a new tab)</span
                ></a
              >
            </p>
          </div>
          <p v-if="errorOf('questions')" class="hg-form-error" role="alert">
            {{ errorOf('questions') }}
          </p>
        </fieldset>

        <!-- Any image: what kind of app it is -->
        <fieldset v-if="custom" class="hg-form-group">
          <legend>What it is</legend>
          <div class="hg-form-switch">
            <BaseSwitch id="ai-web" v-model="webPage" />
            <label for="ai-web">A web page you open in the browser</label>
          </div>
          <BaseField
            v-if="webPage"
            label="Web port"
            for="ai-port"
            help="Leave empty to read it from the image."
          >
            <BaseInput id="ai-port" v-model="port" mono inputmode="numeric" placeholder="auto" />
          </BaseField>
          <div id="ai-ports" class="hg-form-subgroup" tabindex="-1">
            <p class="hg-form-legend">Ports on this computer</p>
            <p class="hg-form-note">
              For something that is not a web page, like a game server. Published on this computer's
              Tailscale address only, at the same number.
            </p>
            <div v-for="(p, i) in ownPorts" :key="i" class="hg-form-row">
              <BaseInput
                :id="`ai-port-${i}`"
                v-model="p.port"
                mono
                inputmode="numeric"
                aria-label="Port"
              />
              <BaseSelect
                :id="`ai-port-proto-${i}`"
                v-model="p.protocol"
                :options="[
                  { label: 'TCP', value: 'tcp' },
                  { label: 'UDP', value: 'udp' },
                ]"
              />
              <BaseButton
                size="sm"
                variant="ghost"
                icon="trash"
                aria-label="Remove port"
                @click="ownPorts.splice(i, 1)"
              />
            </div>
            <p v-if="errorOf('ports')" class="hg-form-error" role="alert">{{ errorOf('ports') }}</p>
            <div>
              <BaseButton
                size="sm"
                icon="plus"
                label="Add a port"
                @click="ownPorts.push({ port: '', protocol: 'tcp' })"
              />
            </div>
          </div>
          <div class="hg-form-subgroup">
            <p class="hg-form-legend">Kept folders</p>
            <p class="hg-form-note">
              Folders inside the app that survive updates: the ones its documentation calls volumes,
              like /config or /data.
            </p>
            <div v-for="(v, i) in volumes" :key="i" class="hg-form-row">
              <BaseInput :id="`ai-vol-${i}`" v-model="v.name" mono aria-label="Name" />
              <BaseInput
                :id="`ai-vol-path-${i}`"
                v-model="v.mountPath"
                mono
                aria-label="Folder inside the app"
              />
              <BaseButton
                size="sm"
                variant="ghost"
                icon="trash"
                aria-label="Remove kept folder"
                @click="volumes.splice(i, 1)"
              />
            </div>
            <div>
              <BaseButton
                size="sm"
                icon="plus"
                label="Add a kept folder"
                @click="
                  volumes.push({
                    name: volumes.length ? `data-${volumes.length + 1}` : 'data',
                    mountPath: '/data',
                  })
                "
              />
            </div>
          </div>
        </fieldset>

        <!-- Where it answers -->
        <fieldset id="ai-address" class="hg-form-group" tabindex="-1">
          <legend>Address</legend>
          <template v-if="isWeb">
            <p class="hg-form-note">
              Private to your devices with Tailscale, at
              <code v-if="httpsNeeded">https://{{ portHost }}</code>
              <code v-else-if="privateAddress">{{ privateAddress }}</code>
              <span v-else>its own address</span>.
            </p>
            <div v-if="offerPublic" class="hg-form-switch">
              <BaseSwitch id="ai-public" v-model="publish" />
              <label for="ai-public"
                >Also put it on the internet at <code>{{ publicAddress }}</code></label
              >
            </div>
            <p v-else-if="publicAddress && template?.firstVisitorIsAdmin" class="hg-form-note">
              Whoever opens {{ template.name }} first becomes its admin, so it starts private. Once
              you have set it up, add a public address under its Settings.
            </p>
          </template>
          <p v-else class="hg-form-note">
            Not a web page.
            <template v-if="shownPorts.length">
              Your devices connect to
              <template v-for="(p, i) in shownPorts" :key="`${p.port}/${p.protocol}`"
                ><template v-if="i > 0">, </template
                ><code
                  >{{ portHost }}:{{ portLabel({ hostPort: p.port, protocol: p.protocol }) }}</code
                ></template
              >.
            </template>
            <template v-else>
              Your other apps reach it at
              <code>{{ name.trim() || template?.id }}:{{ template?.port }}</code
              >.
            </template>
          </p>
          <p v-if="errorOf('publish')" class="hg-form-error" role="alert">
            {{ errorOf('publish') }}
          </p>
        </fieldset>

        <!-- More options -->
        <details
          class="hg-more"
          :open="moreOpen"
          @toggle="moreOpen = ($event.target as HTMLDetailsElement).open"
        >
          <summary>
            <span>More options</span>
            <span v-if="changedCount" class="hg-more-count">{{ changedCount }} changed</span>
          </summary>
          <div class="hg-more-body">
            <BaseField
              label="Memory limit (MB)"
              for="ai-memory"
              :error="errorOf('memory')"
              :help="
                template
                  ? `Recommended: ${template.memoryLimitMb} MB.${parts.length ? ' Its other parts have their own limits.' : ''}`
                  : 'The most it may use before it is restarted.'
              "
            >
              <BaseInput
                id="ai-memory"
                v-model="memory"
                mono
                inputmode="numeric"
                :invalid="memoryValue === null"
              />
            </BaseField>

            <BaseField
              v-if="session.isAdmin && bulkVolumes.length"
              label="Keep big folders on"
              for="ai-drive"
              :error="errorOf('storage')"
              :help="
                drives.length
                  ? `${bulkVolumes.map((v) => v.purpose).join(' and ')} can grow large. Its database and settings stay on the main disk.`
                  : 'No drive is set aside for apps yet: add one in Settings, under Storage.'
              "
            >
              <BaseSelect id="ai-drive" v-model="storageLibraryId" :options="driveOptions" />
            </BaseField>

            <div v-if="template?.gpu && gpuAvailable && session.isAdmin" class="hg-form-switch">
              <BaseSwitch id="ai-gpu" v-model="gpu" />
              <label for="ai-gpu">Use the graphics chip. {{ template.gpu.hint }}</label>
            </div>

            <div v-if="template?.hostNetwork && session.isAdmin" class="hg-form-subgroup">
              <div class="hg-form-switch">
                <BaseSwitch id="ai-host-network" v-model="hostNetwork" />
                <label for="ai-host-network"
                  >Use the home network. {{ template.hostNetwork.hint }}</label
                >
              </div>
              <BaseMessage v-if="hostNetwork" tone="warn">
                Anyone on your home network can then reach {{ template.name }}'s sign-in page at
                this computer's address. Its private address over Tailscale stays the same.
              </BaseMessage>
            </div>

            <div id="ai-env" class="hg-form-subgroup" tabindex="-1">
              <p class="hg-form-legend">Environment variables</p>
              <p class="hg-form-note">
                Settings the app reads when it starts. You can change them later under its
                Environment.
              </p>
              <InstallEnvEditor
                v-model="envRows"
                id-prefix="ai-env"
                :reserved="reservedEnv"
                :preset="template?.env ?? {}"
                :max="MAX_INSTALL_ENV"
                :error="serverErrors.env"
              />
            </div>

            <div v-if="canRunDifferently && template" class="hg-form-subgroup">
              <p class="hg-form-legend">Run it differently (admins)</p>
              <p class="hg-form-note">
                Another image, port, or kept folders. Hangar then installs it as an image app, and
                it no longer counts as {{ template.name }} from the catalog for members.
              </p>
              <BaseField label="Image" for="ai-image-t" :error="errorOf('image')">
                <BaseInput
                  id="ai-image-t"
                  v-model="image"
                  mono
                  @update:model-value="imageTouched = true"
                />
              </BaseField>
              <BaseField
                v-if="isWeb"
                label="Web port"
                for="ai-port"
                help="Leave empty to read it from the image."
              >
                <BaseInput
                  id="ai-port"
                  v-model="port"
                  mono
                  inputmode="numeric"
                  placeholder="auto"
                />
              </BaseField>
              <p v-if="errorOf('ports')" class="hg-form-error" role="alert">
                {{ errorOf('ports') }}
              </p>
              <p class="hg-form-legend">Kept folders</p>
              <div v-for="(v, i) in volumes" :key="i" class="hg-form-row">
                <BaseInput :id="`ai-vol-${i}`" v-model="v.name" mono aria-label="Name" />
                <BaseInput
                  :id="`ai-vol-path-${i}`"
                  v-model="v.mountPath"
                  mono
                  aria-label="Folder inside the app"
                />
                <BaseButton
                  size="sm"
                  variant="ghost"
                  icon="trash"
                  aria-label="Remove kept folder"
                  @click="volumes.splice(i, 1)"
                />
              </div>
              <div>
                <BaseButton
                  size="sm"
                  icon="plus"
                  label="Add a kept folder"
                  @click="volumes.push({ name: `data-${volumes.length + 1}`, mountPath: '/data' })"
                />
              </div>
            </div>
          </div>
        </details>

        <div class="hg-form-switch hg-form-start">
          <BaseSwitch id="ai-deploy" v-model="deploy" />
          <label for="ai-deploy">
            Start it right away
            <span class="hg-form-note">{{
              deploy
                ? 'Hangar downloads it and starts it now.'
                : 'It is set up but not started. Press Start on its page when you are ready.'
            }}</span>
          </label>
        </div>

        <div class="hg-form-submit">
          <BaseButton
            type="submit"
            variant="primary"
            icon="download"
            fluid
            :label="template ? `Install ${template.name}` : 'Run it'"
            :loading="busy"
          />
          <div aria-live="polite">
            <ul v-if="attempted && problems.length" class="hg-form-blockers">
              <li v-for="p in problems" :key="p.field + p.message">
                <button type="button" class="hg-form-blocker" @click="focusField(p.field)">
                  {{ p.message }}
                </button>
              </li>
            </ul>
            <BaseMessage v-if="generalError" tone="error">{{ generalError }}</BaseMessage>
          </div>
        </div>
      </form>
    </section>

    <!-- What it is: for the catalog, the template; for any image, how it works. -->
    <div class="hg-app-about">
      <template v-if="template">
        <section class="hg-about-section" aria-labelledby="ab-what">
          <h2 id="ab-what" class="hg-about-title">What it does</h2>
          <p class="hg-about-prose">{{ template.description }}</p>
        </section>

        <section v-if="parts.length" class="hg-about-section" aria-labelledby="ab-parts">
          <h2 id="ab-parts" class="hg-about-title">How it runs</h2>
          <StackDiagram :app="template" :memory-mb="memoryValue ?? template.memoryLimitMb" />
        </section>

        <section class="hg-about-section" aria-labelledby="ab-kept">
          <h2 id="ab-kept" class="hg-about-title">What it keeps</h2>
          <ul class="hg-kept">
            <li v-for="v in kept" :key="`${v.part}-${v.name}`">
              <span class="hg-kept-purpose">{{ v.purpose }}</span>
              <span class="hg-kept-where">
                <code>{{ v.mountPath }}</code>
                <template v-if="v.part"> in {{ v.part }}</template>
              </span>
              <span class="hg-kept-flags">
                <span>{{ v.backup ? 'Worth backing up' : 'Rebuilt if lost' }}</span>
                <span v-if="v.bulk">Can live on a bigger drive</span>
              </span>
            </li>
            <li v-if="template.library">
              <span class="hg-kept-purpose">{{ template.library.label }}</span>
              <span class="hg-kept-where"
                >A folder you choose, at <code>{{ template.library.mountPath }}</code></span
              >
              <span class="hg-kept-flags">
                <span>{{
                  template.library.writable ? 'It can change files there' : 'Read only'
                }}</span>
              </span>
            </li>
          </ul>
          <p class="hg-about-small">
            Kept folders survive updates and reinstalls. Removing the app asks whether to keep them.
          </p>
        </section>

        <section class="hg-about-section" aria-labelledby="ab-privacy">
          <h2 id="ab-privacy" class="hg-about-title">Who can reach it</h2>
          <ul class="hg-about-list">
            <li>
              It runs on this computer. Its files and accounts stay here, with no account at
              {{ template.name }}'s makers needed.
            </li>
            <li v-if="template.web === false && template.ports?.length">
              Not a web page: your devices with Tailscale connect to
              <template v-for="(p, i) in template.ports" :key="p.port"
                ><template v-if="i > 0">, </template>port
                {{ portLabel({ hostPort: p.port, protocol: p.protocol }) }} ({{
                  p.purpose.toLowerCase()
                }})</template
              >. It is never put on the internet.
            </li>
            <li v-else-if="template.web === false">
              Not a web page, and not reachable from your devices: only your other apps connect to
              it, by its name.
            </li>
            <li v-else>
              Only your devices with Tailscale can open it, until you give it a public address.
            </li>
            <li v-if="template.web !== false && template.ports?.length">
              It also takes
              <template v-for="(p, i) in template.ports" :key="`${p.port}/${p.protocol}`"
                ><template v-if="i > 0">, </template>port
                {{ portLabel({ hostPort: p.port, protocol: p.protocol }) }} ({{
                  p.purpose.toLowerCase()
                }})</template
              >, on the Tailscale address only.
            </li>
            <li v-if="template.firstVisitorIsAdmin">
              Whoever opens it first becomes its admin, so set it up right after installing.
            </li>
            <li v-if="template.secrets?.length">
              Hangar makes its passwords ({{ template.secrets.join(', ') }}) and keeps them
              encrypted.
            </li>
            <li v-if="template.privateHttps">{{ template.privateHttps.why }}</li>
            <li v-if="template.hostNetwork">
              An admin can let it listen on the home network to find devices.
            </li>
            <li v-if="template.visitorTracker">
              It counts visits to your public sites without cookies, and one copy serves the whole
              computer.
            </li>
          </ul>
        </section>

        <section
          v-if="template.firstSteps.length"
          class="hg-about-section"
          aria-labelledby="ab-steps"
        >
          <h2 id="ab-steps" class="hg-about-title">After installing</h2>
          <ol class="hg-steps">
            <li v-for="step in template.firstSteps" :key="step">{{ step }}</li>
          </ol>
          <p class="hg-about-small">These stay on its page until you dismiss them.</p>
        </section>
      </template>

      <template v-else>
        <section class="hg-about-section" aria-labelledby="ab-image">
          <h2 id="ab-image" class="hg-about-title">How it works</h2>
          <p class="hg-about-prose">
            Hangar pulls the image as it is published, runs it with the memory limit you set, and
            gives it a private address. Each update pulls the image again and keeps the previous
            version for a rollback.
          </p>
        </section>
        <section class="hg-about-section" aria-labelledby="ab-tips">
          <h2 id="ab-tips" class="hg-about-title">Before you run it</h2>
          <ul class="hg-about-list">
            <li>Pin a version, like <code>:1.2</code>, so updates only happen when you choose.</li>
            <li>
              Add a kept folder for every volume the image's documentation lists, or its data is
              lost at the next update.
            </li>
            <li>
              Settings the image reads from environment variables go under More options; you can
              change them later too.
            </li>
            <li>Ports and the home network are for admins, and only on the Tailscale address.</li>
          </ul>
        </section>
      </template>
    </div>
  </div>
</template>

<style scoped>
.hg-app-page {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(20rem, 26rem);
  grid-template-areas:
    'hero hero'
    'about form';
  gap: var(--hg-space-6) clamp(var(--hg-space-6), 4vw, 4.5rem);
  align-items: start;
}

/* Hero */
.hg-app-hero {
  grid-area: hero;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: end;
  gap: var(--hg-space-4) var(--hg-space-6);
  padding-top: var(--hg-space-2);
}
.hg-app-back {
  grid-column: 1 / -1;
  display: inline-flex;
  align-items: center;
  gap: var(--hg-space-1);
  justify-self: start;
  min-height: 2rem;
  color: var(--hg-ink-muted);
  font-size: var(--hg-size-base);
  text-decoration: none;
}
.hg-app-back:hover {
  color: var(--hg-ink);
}
.hg-app-back-icon {
  transform: rotate(90deg);
}
.hg-app-id {
  display: flex;
  align-items: center;
  gap: var(--hg-space-5);
  min-width: 0;
}
.hg-app-titles {
  display: grid;
  gap: var(--hg-space-2);
  min-width: 0;
}
.hg-app-name {
  margin: 0;
  font-family: var(--hg-display);
  font-weight: var(--hg-weight-semibold);
  font-size: clamp(var(--hg-size-xxl), 1.5rem + 2.4vw, var(--hg-size-hero));
  line-height: var(--hg-lh-display);
  letter-spacing: -0.015em;
  overflow-wrap: anywhere;
}
.hg-app-summary {
  margin: 0;
  max-width: 52ch;
  font-size: var(--hg-size-md);
  line-height: 1.45;
}
.hg-app-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--hg-space-1) var(--hg-space-4);
  margin: 0;
  font-size: var(--hg-size-base);
  color: var(--hg-ink-muted);
}
.hg-app-meta a {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
}

/* Readings: what installing it takes, in the display face. */
.hg-app-readings {
  display: flex;
  gap: 0;
  margin: 0;
}
.hg-app-readings > div {
  display: grid;
  gap: var(--hg-space-1);
  padding: 0 var(--hg-space-5);
  border-left: 1px solid var(--hg-line);
}
.hg-app-readings dt {
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
  white-space: nowrap;
}
.hg-app-readings dd {
  margin: 0;
  font-size: var(--hg-size-xxl);
  white-space: nowrap;
}
.hg-reading-version.is-long {
  max-width: 12ch;
  font-size: var(--hg-size-lg);
  line-height: 1.15;
  white-space: normal;
  overflow-wrap: anywhere;
}

/* The form */
.hg-app-form {
  grid-area: form;
  display: grid;
  gap: var(--hg-space-4);
  padding: var(--hg-space-5);
}
.hg-form-title {
  margin: 0;
  font-family: var(--hg-display);
  font-weight: var(--hg-weight-semibold);
  font-size: var(--hg-size-xl);
  line-height: var(--hg-lh-tight);
}
.hg-form,
.hg-form-locked {
  display: grid;
  gap: var(--hg-space-5);
}
.hg-form-locked p {
  margin: 0;
  line-height: 1.55;
}
.hg-form-locked > :last-child {
  justify-self: start;
}
.hg-form-pair {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: var(--hg-space-3);
}
.hg-form-pair > *,
.hg-form-pair :deep(.p-select) {
  min-width: 0;
  max-width: 100%;
}
.hg-form-pair.is-single {
  grid-template-columns: minmax(0, 1fr);
}
.hg-form-pair + .hg-form-note {
  margin-top: calc(var(--hg-space-2) * -1);
}
.hg-form-group {
  display: grid;
  gap: var(--hg-space-3);
  min-width: 0;
  margin: 0;
  padding: var(--hg-space-4) 0 0;
  border: 0;
  border-top: 1px solid var(--hg-glass-edge);
}
.hg-form-group:focus-visible,
.hg-form-subgroup:focus-visible {
  outline: 2px solid var(--hg-accent);
  outline-offset: 4px;
}
.hg-form-group > legend,
.hg-form-legend {
  float: left;
  width: 100%;
  margin: 0;
  padding: 0;
  font-size: var(--hg-size-base);
  font-weight: var(--hg-weight-bold);
}
.hg-form-subgroup {
  display: grid;
  gap: var(--hg-space-2);
}
.hg-form-note {
  margin: 0;
  font-size: var(--hg-size-base);
  line-height: 1.5;
  color: var(--hg-ink-muted);
}
.hg-form-note code,
.hg-form-switch code {
  overflow-wrap: anywhere;
}
.hg-form-error {
  margin: 0;
  font-size: var(--hg-size-base);
  color: var(--hg-danger);
}
.hg-form-library {
  display: grid;
  gap: var(--hg-space-3);
}
.hg-form-row-actions {
  display: flex;
  gap: var(--hg-space-2);
}
.hg-form-switch {
  display: flex;
  align-items: flex-start;
  gap: var(--hg-space-3);
  font-size: var(--hg-size-base);
  line-height: 1.5;
}
.hg-form-switch label {
  display: grid;
  gap: 0.15rem;
  padding-top: 0.1rem;
  cursor: pointer;
}
.hg-form-question {
  display: grid;
  gap: var(--hg-space-1);
}
.hg-form-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr) auto;
  gap: var(--hg-space-2);
  align-items: center;
}

.hg-more {
  border-top: 1px solid var(--hg-glass-edge);
  border-bottom: 1px solid var(--hg-glass-edge);
}
.hg-more summary {
  display: flex;
  align-items: center;
  gap: var(--hg-space-3);
  min-height: 2.75rem;
  cursor: pointer;
  font-size: var(--hg-size-base);
  font-weight: var(--hg-weight-bold);
  list-style: none;
}
.hg-more summary:hover {
  color: var(--hg-accent);
}
.hg-more summary::-webkit-details-marker {
  display: none;
}
.hg-more summary::before {
  content: '';
  width: 0.45rem;
  height: 0.45rem;
  border-right: 1.5px solid currentColor;
  border-bottom: 1.5px solid currentColor;
  transform: rotate(-45deg);
  transition: transform var(--hg-motion-fast) var(--hg-motion-easing);
}
.hg-more[open]:not([data-closing]) summary::before {
  transform: rotate(45deg);
}
.hg-more summary:focus-visible {
  outline: 2px solid var(--hg-accent);
  outline-offset: 2px;
}
.hg-more-count {
  padding: 0 var(--hg-space-2);
  border: 1px solid var(--hg-accent);
  border-radius: var(--hg-radius-sm);
  font-size: var(--hg-size-xs);
  font-weight: var(--hg-weight-regular);
}
.hg-more-body {
  display: grid;
  gap: var(--hg-space-5);
  padding: var(--hg-space-2) 0 var(--hg-space-5);
}

.hg-form-start .hg-form-note {
  display: block;
}
.hg-form-submit {
  display: grid;
  gap: var(--hg-space-3);
}
.hg-form-blockers {
  display: grid;
  gap: var(--hg-space-1);
  margin: 0;
  padding: 0;
  list-style: none;
}
.hg-form-blocker {
  padding: 0;
  border: 0;
  background: none;
  color: var(--hg-danger);
  font: inherit;
  font-size: var(--hg-size-base);
  text-align: left;
  text-decoration: underline;
  text-underline-offset: 0.2em;
  cursor: pointer;
}
.hg-form-blocker:focus-visible {
  outline: 2px solid var(--hg-accent);
  outline-offset: 2px;
}

/* About */
.hg-app-about {
  grid-area: about;
  display: grid;
  gap: var(--hg-space-6);
  min-width: 0;
}
.hg-about-section {
  display: grid;
  gap: var(--hg-space-3);
}
.hg-about-title {
  margin: 0;
  padding-bottom: var(--hg-space-2);
  border-bottom: 1px solid var(--hg-line);
  font-family: var(--hg-display);
  font-weight: var(--hg-weight-semibold);
  font-size: var(--hg-size-lg);
  line-height: var(--hg-lh-tight);
}
.hg-about-prose {
  margin: 0;
  max-width: 68ch;
  font-size: var(--hg-size-md);
  line-height: 1.65;
}
.hg-about-small {
  margin: 0;
  font-size: var(--hg-size-base);
  color: var(--hg-ink-muted);
}
.hg-about-list,
.hg-steps {
  display: grid;
  gap: var(--hg-space-2);
  max-width: 68ch;
  margin: 0;
  padding-left: 1.25rem;
  line-height: 1.6;
}
.hg-about-list li::marker {
  content: '◇  ';
  color: var(--hg-ink-muted);
  font-size: 0.8em;
}
.hg-steps li::marker {
  font-family: var(--hg-display);
  font-weight: var(--hg-weight-semibold);
  color: var(--hg-accent);
}
.hg-kept {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
  gap: var(--hg-space-3);
  margin: 0;
  padding: 0;
  list-style: none;
}
.hg-kept > li {
  display: grid;
  align-content: start;
  gap: var(--hg-space-1);
  padding: var(--hg-space-3) var(--hg-space-4);
  border-left: 2px solid var(--hg-line);
  background: color-mix(in srgb, var(--hg-panel) 55%, transparent);
}
.hg-kept-purpose {
  font-size: var(--hg-size-base);
}
.hg-kept-where,
.hg-kept-flags {
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
  overflow-wrap: anywhere;
}
.hg-kept-flags {
  display: flex;
  flex-wrap: wrap;
  gap: var(--hg-space-1) var(--hg-space-3);
}

@media (max-width: 68rem) {
  .hg-app-hero {
    grid-template-columns: minmax(0, 1fr);
  }
  .hg-app-readings > div:first-child {
    padding-left: 0;
    border-left: 0;
  }
}
@media (max-width: 60rem) {
  .hg-app-page {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas:
      'hero'
      'form'
      'about';
  }
}
@media (max-width: 36rem) {
  .hg-app-id {
    align-items: flex-start;
    gap: var(--hg-space-4);
  }
  .hg-app-id :deep([data-plate]) {
    --plate-size: 3.5rem;
  }
  .hg-app-readings {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--hg-space-4) 0;
  }
  .hg-app-readings > div {
    padding: 0 var(--hg-space-4);
  }
  .hg-app-readings > div:nth-child(odd) {
    padding-left: 0;
    border-left: 0;
  }
  .hg-app-readings dd {
    font-size: var(--hg-size-xl);
  }
  .hg-app-form {
    margin-inline: calc(var(--hg-space-2) * -1);
    padding: var(--hg-space-4);
  }
  .hg-form-pair {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
