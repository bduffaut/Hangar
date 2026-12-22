<script setup lang="ts">
import {
  type AddressCheckResult,
  brand,
  settingsCopy,
  navCopy,
  privateCopy,
  type SettingsView,
  type SystemInfo,
  toastCopy,
  TUNNEL_SERVICE_URL,
} from '@hangar/shared'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { api, messageOf } from '../api/client.ts'
import CopyField from '../components/CopyField.vue'
import HgPanel from '../components/HgPanel.vue'
import StorageOverview from '../components/system/StorageOverview.vue'
import BackupsPanel from '../components/system/BackupsPanel.vue'
import ClaudeCodePanel from '../components/system/ClaudeCodePanel.vue'
import ConfigEditor from '../components/system/ConfigEditor.vue'
import MailServerPanel from '../components/system/MailServerPanel.vue'
import ModulesPanel from '../components/system/ModulesPanel.vue'
import OtherContainers from '../components/system/OtherContainers.vue'
import LibrariesPanel from '../components/LibrariesPanel.vue'
import PortsPanel from '../components/PortsPanel.vue'
import VisitorsPanel from '../components/VisitorsPanel.vue'
import PageHeader from '../components/PageHeader.vue'
import { useCurrentInView } from '../composables/useCurrentInView.ts'
import { useDocumentTitle } from '../composables/useDocumentTitle.ts'
import { cleanCpuModel, formatBytes } from '../lib/format.ts'
import {
  BaseButton,
  BaseField,
  BaseInput,
  BaseMessage,
  BasePassword,
  BaseSkeleton,
  useNotify,
} from '../ui/index.ts'

useDocumentTitle(navCopy.settings)
const notify = useNotify()
const route = useRoute()

const settings = ref<SettingsView | null>(null)
const info = ref<SystemInfo | null>(null)
const lanIp = ref('')
const newDomain = ref('')
const tunnelToken = ref('')
const busy = ref<string | null>(null)
const errors = ref<Record<string, string | null>>({})

function apply(next: SettingsView) {
  settings.value = next
  lanIp.value = next.lanIp ?? ''
}

const loadError = ref('')
async function load() {
  loadError.value = ''
  try {
    apply(await api('getSettings'))
  } catch (e) {
    loadError.value = messageOf(e)
    return
  }
  info.value = await api('systemInfo').catch(() => null)
}
onMounted(load)
const sectionNav = ref<HTMLElement | null>(null)
const showSection = useCurrentInView(sectionNav)
watch(sectionNav, (nav) => nav && showSection())

// One section at a time, chosen in the side menu (and in the address, so links can open one).
type Section = keyof typeof settingsCopy.sections
const sectionKeys = Object.keys(settingsCopy.sections) as Section[]
const section = computed<Section>(() => {
  const wanted = route.params.section
  return sectionKeys.includes(wanted as Section) ? (wanted as Section) : 'network'
})
const serverName = computed(() => info.value?.hostname ?? navCopy.thisServer.toLowerCase())

async function act(key: string, action: () => Promise<void>, toast = true) {
  busy.value = key
  errors.value = { ...errors.value, [key]: null }
  try {
    await action()
    if (toast) notify.success(toastCopy.saved)
  } catch (e) {
    errors.value = { ...errors.value, [key]: messageOf(e) }
  } finally {
    busy.value = null
  }
}

const saveAddress = () =>
  act('address', async () =>
    apply(await api('updateSettings', { body: { lanIp: lanIp.value.trim() } })),
  )

// Domains save as a whole list; the first is the default.
const saveDomains = (publicDomains: string[], key = 'domains') =>
  act(key, async () => {
    apply(await api('updateSettings', { body: { publicDomains } }))
  })
async function addDomain() {
  const domain = newDomain.value
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^\*\./, '')
    .replace(/[/.]+$/, '')
  if (!domain || !settings.value) return
  await saveDomains([...settings.value.publicDomains, domain], 'add-domain')
  if (!errors.value['add-domain']) newDomain.value = ''
}
const removeDomain = (domain: string) =>
  saveDomains(
    settings.value!.publicDomains.filter((d) => d !== domain),
    `domain:${domain}`,
  )
const makeDefault = (domain: string) =>
  saveDomains(
    [domain, ...settings.value!.publicDomains.filter((d) => d !== domain)],
    `domain:${domain}`,
  )

const defaultDomain = computed(() => settings.value?.defaultDomain ?? null)

// Check that names under a domain reach this Hangar through the tunnel.
const checks = ref<Record<string, AddressCheckResult | 'checking'>>({})
async function checkDomain(domain: string) {
  checks.value = { ...checks.value, [domain]: 'checking' }
  try {
    checks.value = {
      ...checks.value,
      [domain]: await api('checkAddress', { body: { hostname: domain, wildcard: true } }),
    }
  } catch (e) {
    checks.value = { ...checks.value, [domain]: { status: 'unreachable', message: messageOf(e) } }
  }
}
const checkOf = (domain: string) => {
  const check = checks.value[domain]
  return check && check !== 'checking' ? check : null
}

const saveTunnel = (token: string | null) =>
  act('tunnel', async () => {
    apply(await api('setTunnelToken', { body: { token } }))
    tunnelToken.value = ''
  })
</script>

<template>
  <PageHeader
    help="settings"
    :title="settingsCopy.title"
    :subtitle="settingsCopy.subtitle(serverName)"
  />

  <div v-if="loadError" class="hg-settings-loading">
    <BaseMessage tone="error">{{ loadError }}</BaseMessage>
    <div><BaseButton icon="restart" label="Try again" @click="load" /></div>
  </div>

  <div v-else-if="!settings" class="hg-settings-loading">
    <BaseSkeleton height="10rem" />
    <BaseSkeleton height="10rem" />
  </div>

  <div v-else class="hg-settings-layout">
    <nav ref="sectionNav" class="hg-settings-nav" aria-label="Settings sections">
      <RouterLink
        v-for="key in sectionKeys"
        :key="key"
        :to="{ name: 'settings', params: { section: key } }"
        :class="{ 'is-active': section === key }"
        :aria-current="section === key ? 'page' : undefined"
      >
        <strong>{{ settingsCopy.sections[key].label }}</strong>
        <span>{{ settingsCopy.sections[key].description }}</span>
      </RouterLink>
    </nav>
    <div :key="section" class="hg-settings-page" :class="`is-${section}`">
      <header class="hg-settings-head">
        <h2>{{ settingsCopy.sections[section].label }}</h2>
        <p class="hg-muted">{{ settingsCopy.sections[section].description }}</p>
      </header>
      <HgPanel
        v-if="section === 'network'"
        class="hg-settings-private"
        :title="privateCopy.title"
        :description="privateCopy.description"
      >
        <template v-if="settings.privateUrl">
          <CopyField :value="settings.privateUrl" :label="privateCopy.label" />
          <p class="hg-muted hg-note">{{ privateCopy.devices }}</p>
        </template>
        <BaseMessage v-else tone="info">{{ privateCopy.missing }}</BaseMessage>
      </HgPanel>
      <HgPanel
        v-if="section === 'network'"
        title="Address"
        description="Devices on your network reach Hangar and its apps through this address."
      >
        <form class="hg-form" @submit.prevent="saveAddress">
          <BaseField
            label="Server address"
            for="set-ip"
            help="Change this if the server's IP address changes. Every app address updates with it."
          >
            <BaseInput id="set-ip" v-model="lanIp" mono inputmode="numeric" />
          </BaseField>
          <p v-if="settings.towerUrl" class="hg-muted hg-note">
            {{ brand.dashboardName }}: <a :href="settings.towerUrl">{{ settings.towerUrl }}</a>
          </p>
          <p class="hg-muted hg-note">
            Lost access after changing it? On the server, run
            <code class="hg-nowrap">sudo hangar-admin set-lan-ip &lt;address&gt;</code>.
          </p>
          <BaseMessage v-if="errors.address" tone="error">{{ errors.address }}</BaseMessage>
          <div>
            <BaseButton
              type="submit"
              variant="primary"
              label="Save address"
              :loading="busy === 'address'"
              :disabled="busy !== null"
            />
          </div>
        </form>
      </HgPanel>
      <PortsPanel v-if="section === 'network'" class="hg-settings-wide" />
      <ConfigEditor v-if="section === 'config'" />
      <ClaudeCodePanel v-if="section === 'claude'" />

      <HgPanel v-if="section === 'public'" id="public-access">
        <div class="hg-public">
          <p class="hg-muted hg-note">
            Optional. Put apps on your own domains through a Cloudflare Tunnel: no open ports, and
            your home address stays hidden.
          </p>
          <section
            class="hg-public-step"
            :class="{ 'is-done': settings.tunnelConfigured }"
            aria-labelledby="pa-tunnel"
          >
            <span class="hg-public-mark" aria-hidden="true">1</span>
            <h3 id="pa-tunnel">
              Connect a tunnel
              <span class="hg-pill" :class="settings.tunnelConfigured ? 'is-on' : 'is-off'">{{
                settings.tunnelConfigured ? 'Connected' : 'Not set up'
              }}</span>
            </h3>
            <ol v-if="!settings.tunnelConfigured" class="hg-steps">
              <li>
                In the Cloudflare dashboard, open Zero Trust, then Networks, then Tunnels, and
                create a tunnel of type Cloudflared. Name it something like <code>hangar</code>.
              </li>
              <li>
                Copy the token from the install command Cloudflare shows (the long text after
                <code>--token</code>). You do not need to install anything: Hangar runs the tunnel.
              </li>
            </ol>
            <p v-else class="hg-muted hg-note">
              Hangar runs the tunnel for you. It is separate from any other tunnel on this machine.
            </p>
            <BaseField
              :label="settings.tunnelConfigured ? 'Replace tunnel token' : 'Tunnel token'"
              for="set-tunnel"
            >
              <BasePassword id="set-tunnel" v-model="tunnelToken" autocomplete="off" />
            </BaseField>
            <BaseMessage v-if="errors.tunnel" tone="error">{{ errors.tunnel }}</BaseMessage>
            <div class="hg-actions">
              <BaseButton
                :variant="settings.tunnelConfigured ? 'secondary' : 'primary'"
                label="Save token"
                :disabled="!tunnelToken.trim() || busy !== null"
                :loading="busy === 'tunnel'"
                @click="saveTunnel(tunnelToken.trim())"
              />
              <BaseButton
                v-if="settings.tunnelConfigured"
                variant="ghost"
                label="Remove tunnel"
                :disabled="busy !== null"
                @click="saveTunnel(null)"
              />
            </div>
          </section>

          <section
            class="hg-public-step"
            :class="{ 'is-done': settings.publicDomains.length > 0 }"
            aria-labelledby="pa-domains"
          >
            <span class="hg-public-mark" aria-hidden="true">2</span>
            <h3 id="pa-domains">Add your domains</h3>
            <p class="hg-muted hg-note">
              Any domain on your Cloudflare account. The default is suggested for new apps; each app
              chooses its own addresses on any of them.
            </p>
            <ul v-if="settings.publicDomains.length" class="hg-domain-list">
              <li v-for="domain in settings.publicDomains" :key="domain" class="hg-domain">
                <div class="hg-domain-head">
                  <code class="hg-domain-name">{{ domain }}</code>
                  <span v-if="domain === settings.defaultDomain" class="hg-pill is-on"
                    >Default</span
                  >
                  <span class="hg-domain-actions">
                    <BaseButton
                      v-hint.top="'Check that names under this domain reach Hangar'"
                      size="sm"
                      variant="ghost"
                      icon="globe"
                      label="Check"
                      :loading="checks[domain] === 'checking'"
                      :disabled="busy !== null"
                      @click="checkDomain(domain)"
                    />
                    <BaseButton
                      v-if="domain !== settings.defaultDomain"
                      size="sm"
                      variant="ghost"
                      label="Make default"
                      :disabled="busy !== null"
                      @click="makeDefault(domain)"
                    />
                    <BaseButton
                      size="sm"
                      variant="ghost"
                      icon="x"
                      :aria-label="`Remove ${domain}`"
                      :disabled="busy !== null"
                      @click="removeDomain(domain)"
                    />
                  </span>
                </div>
                <div class="hg-domain-how">
                  <p>
                    In Hangar's tunnel, add a public hostname with subdomain <code>*</code>, domain
                    <code>{{ domain }}</code
                    >, and this service:
                  </p>
                  <CopyField :value="TUNNEL_SERVICE_URL" label="service" />
                </div>
                <p
                  v-if="checkOf(domain)"
                  class="hg-domain-check"
                  :class="`is-${checkOf(domain)!.status}`"
                  role="status"
                >
                  {{ checkOf(domain)!.message }}
                </p>
                <BaseMessage v-if="errors[`domain:${domain}`]" tone="error">{{
                  errors[`domain:${domain}`]
                }}</BaseMessage>
              </li>
            </ul>
            <form class="hg-domain-add" @submit.prevent="addDomain">
              <BaseField
                label="Add a domain"
                for="set-domain"
                help="Like example.com, without https:// or a name in front."
              >
                <BaseInput id="set-domain" v-model="newDomain" mono placeholder="example.com" />
              </BaseField>
              <div>
                <BaseButton
                  type="submit"
                  icon="plus"
                  label="Add domain"
                  :disabled="!newDomain.trim() || busy !== null"
                  :loading="busy === 'add-domain'"
                />
              </div>
            </form>
            <BaseMessage v-if="errors['add-domain']" tone="error">{{
              errors['add-domain']
            }}</BaseMessage>
          </section>

          <section class="hg-public-step" aria-labelledby="pa-options">
            <span class="hg-public-mark" aria-hidden="true">3</span>
            <h3 id="pa-options">Options</h3>
            <p v-if="defaultDomain" class="hg-muted hg-note">
              GitHub webhooks arrive at <code>hooks.{{ defaultDomain }}</code
              >, so pushes deploy instantly instead of within a minute.
            </p>
            <p class="hg-muted hg-note">
              The {{ brand.dashboardName }} itself is never on the internet: only the apps you give
              a public address.
            </p>
          </section>
        </div>
      </HgPanel>

      <StorageOverview v-if="section === 'storage'" />
      <LibrariesPanel v-if="section === 'storage'" />

      <BackupsPanel v-if="section === 'backups'" />

      <VisitorsPanel v-if="section === 'visitors'" />

      <template v-if="section === 'system'">
        <HgPanel title="This machine" :live="info ? 'on' : 'off'">
          <dl v-if="info" class="hg-readout">
            <dt>Hangar</dt>
            <dd>{{ info.version }}</dd>
            <dt>Processor</dt>
            <dd>{{ info.cpuModel ? cleanCpuModel(info.cpuModel) : 'Unknown' }}</dd>
            <dt>Threads</dt>
            <dd>{{ info.cpuThreads }}</dd>
            <dt>Kernel</dt>
            <dd>{{ info.kernel ?? 'Unknown' }}</dd>
            <dt>App images</dt>
            <dd>{{ formatBytes(info.imageDiskBytes) }} on disk</dd>
          </dl>
          <BaseSkeleton v-else height="8rem" />
        </HgPanel>
        <ModulesPanel />
        <MailServerPanel />
        <OtherContainers />
        <HgPanel
          title="On the command line"
          description="Run these on the server itself. Where the dashboard does the same, the link opens it."
        >
          <dl class="hg-readout">
            <dt>See your apps</dt>
            <dd>
              <code>sudo hangar status</code>
              <RouterLink class="hg-cli-alt" :to="{ name: 'projects' }">Open Your apps</RouterLink>
            </dd>
            <dt>Edit the whole setup</dt>
            <dd>
              <code>sudo hangar config edit</code>
              <RouterLink
                class="hg-cli-alt"
                :to="{ name: 'settings', params: { section: 'config' } }"
                >Open Configuration</RouterLink
              >
            </dd>
            <dt>Update Hangar</dt>
            <dd><code>sudo hangar-update</code></dd>
            <dt>Reset a password</dt>
            <dd>
              <code>sudo hangar-admin reset-password &lt;name&gt;</code>
              <RouterLink class="hg-cli-alt" :to="{ name: 'users' }">Open People</RouterLink>
            </dd>
            <dt>See what it is doing</dt>
            <dd><code>sudo docker logs hangar-core</code></dd>
            <dt>Remove Hangar</dt>
            <dd><code>sudo hangar-uninstall</code></dd>
          </dl>
        </HgPanel>
      </template>
    </div>
  </div>
</template>

<style scoped>
.hg-settings-layout {
  display: grid;
  grid-template-columns: 15rem minmax(0, 1fr);
  align-items: start;
  gap: var(--hg-space-6) clamp(var(--hg-space-5), 3vw, var(--hg-space-7));
}
.hg-settings-nav {
  position: sticky;
  top: 5rem;
  display: grid;
  gap: var(--hg-space-1);
}
.hg-settings-nav a {
  display: grid;
  gap: 0.1rem;
  padding: var(--hg-space-3) var(--hg-space-4);
  color: var(--hg-ink-muted);
  text-decoration: none;
  border-left: 2px solid var(--hg-glass-edge);
  border-radius: 0 var(--hg-radius-sm) var(--hg-radius-sm) 0;
  transition:
    background-color var(--hg-motion-fast) var(--hg-motion-easing),
    border-color var(--hg-motion-fast) var(--hg-motion-easing);
}
.hg-settings-nav a strong {
  font-size: var(--hg-size-base);
  color: var(--hg-ink);
}
.hg-settings-nav a span {
  font-size: var(--hg-size-xs);
}
.hg-settings-nav a:hover {
  background: color-mix(in srgb, var(--hg-panel) 55%, transparent);
  border-left-color: var(--hg-ink-muted);
}
.hg-settings-nav a.is-active {
  border-left-color: var(--hg-accent);
  background: var(--hg-glass);
  -webkit-backdrop-filter: blur(10px);
  backdrop-filter: blur(10px);
}
.hg-settings-loading {
  display: grid;
  gap: var(--hg-space-5);
  max-width: 50rem;
}
/*
 * Each section is its own page, composed for what it holds: Network puts the two addresses side
 * by side over the ports; System pairs the machine with its commands; the step-by-step ones read
 * down a single column.
 */
.hg-settings-page {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-items: start;
  gap: var(--hg-space-5);
  animation: hg-section-in 180ms var(--hg-motion-easing) both;
}
@keyframes hg-section-in {
  from {
    opacity: 0;
    transform: translateX(8px);
  }
}
.hg-settings-head {
  display: grid;
  gap: var(--hg-space-1);
  padding-bottom: var(--hg-space-2);
}
.hg-settings-head h2 {
  font-family: var(--hg-display);
  font-weight: var(--hg-weight-semibold);
  font-size: var(--hg-size-xxl);
  line-height: var(--hg-lh-display);
  letter-spacing: -0.01em;
}
.hg-settings-page.is-network,
.hg-settings-page.is-system {
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
}
.hg-settings-head,
.hg-settings-wide {
  grid-column: 1 / -1;
}
.hg-settings-page.is-public,
.hg-settings-page.is-backups,
.hg-settings-page.is-visitors {
  max-width: 60rem;
}
@media (max-width: 80rem) {
  .hg-settings-page.is-network,
  .hg-settings-page.is-system {
    grid-template-columns: minmax(0, 1fr);
  }
}
@media (max-width: 52rem) {
  .hg-settings-layout {
    grid-template-columns: 1fr;
    gap: var(--hg-space-4);
  }
  .hg-settings-nav {
    position: static;
    grid-auto-flow: column;
    grid-auto-columns: max-content;
    overflow-x: auto;
    scrollbar-width: none;
    margin-inline: calc(-1 * var(--hg-space-4));
    padding-inline: var(--hg-space-4);
    border-bottom: 1px solid var(--hg-glass-edge);
  }
  .hg-settings-nav a {
    border-left: 0;
    border-radius: 0;
    border-bottom: 2px solid transparent;
    min-height: 2.75rem;
    align-content: center;
  }
  .hg-settings-nav a.is-active {
    background: none;
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
  }
  .hg-settings-nav a span {
    display: none;
  }
  .hg-settings-nav a.is-active {
    border-bottom-color: var(--hg-accent);
  }
}
.hg-form {
  display: grid;
  gap: var(--hg-space-5);
}
.hg-note {
  font-size: var(--hg-size-base);
}
.hg-connected {
  color: var(--hg-status-ready);
}
.hg-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--hg-space-2);
}
.hg-steps {
  margin: 0;
  padding-left: 1.25rem;
  display: grid;
  gap: var(--hg-space-2);
  font-size: var(--hg-size-base);
}
.hg-switch-row {
  display: flex;
  gap: var(--hg-space-3);
  align-items: flex-start;
}
.hg-switch-row label {
  display: grid;
  gap: var(--hg-space-1);
}
.hg-switch-help {
  font-size: var(--hg-size-base);
}
/* The three steps read as a route: numbered waypoints joined by a line, flown ones in magenta. */
.hg-public {
  display: grid;
  gap: var(--hg-space-6);
}
.hg-public-step {
  --mark: var(--hg-glass-edge);
  position: relative;
  display: grid;
  gap: var(--hg-space-3);
  padding-left: 2.75rem;
}
.hg-public-step.is-done {
  --mark: var(--hg-accent);
}
.hg-public-step:not(:last-child)::before {
  content: '';
  position: absolute;
  left: 0.875rem;
  top: 2.1rem;
  bottom: calc(-1 * var(--hg-space-6) + 0.35rem);
  width: 2px;
  background: var(--mark);
  opacity: 0.8;
}
.hg-public-mark {
  position: absolute;
  left: 0;
  top: -0.2rem;
  display: grid;
  place-items: center;
  width: 1.85rem;
  height: 1.85rem;
  border: 2px solid var(--mark);
  border-radius: 50%;
  font-family: var(--hg-display);
  font-weight: var(--hg-weight-semibold);
  font-size: var(--hg-size-sm);
  color: var(--hg-ink);
  background: var(--hg-panel);
}
.is-done .hg-public-mark {
  background: var(--hg-accent-fill);
  border-color: var(--hg-accent-fill);
  color: var(--hg-on-accent);
}
.hg-public-step h3 {
  display: flex;
  align-items: center;
  gap: var(--hg-space-3);
  font-size: var(--hg-size-md);
}
.hg-pill {
  padding: 0.1rem 0.5rem;
  border-radius: var(--hg-radius-sm);
  font-size: var(--hg-size-xs);
  font-weight: var(--hg-weight-regular);
  letter-spacing: 0;
}
.hg-pill.is-on {
  background: color-mix(in srgb, var(--hg-status-ready) 16%, transparent);
  color: var(--hg-ink);
}
.hg-pill.is-off {
  background: var(--hg-raised);
  color: var(--hg-ink-muted);
}
.hg-domain-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: var(--hg-space-2);
}
.hg-domain {
  display: grid;
  gap: var(--hg-space-2);
  padding: var(--hg-space-3);
  border: 1px solid var(--hg-line);
  border-radius: var(--hg-radius-md);
}
.hg-domain-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--hg-space-2);
}
.hg-domain-name {
  font-size: var(--hg-size-md);
}
.hg-domain-actions {
  margin-left: auto;
  display: flex;
  flex-wrap: wrap;
  gap: var(--hg-space-1);
}
.hg-domain-how {
  display: grid;
  gap: var(--hg-space-2);
  font-size: var(--hg-size-base);
  color: var(--hg-ink-muted);
}
.hg-domain-check {
  font-size: var(--hg-size-sm);
  color: var(--hg-caution);
}
.hg-domain-check.is-ok {
  color: var(--hg-status-ready);
}
.hg-domain-add {
  display: grid;
  gap: var(--hg-space-3);
}
.hg-system {
  margin: 0;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--hg-space-4);
}
.hg-system dt {
  color: var(--hg-ink-muted);
  font-size: var(--hg-size-xs);
}
.hg-system dd {
  margin: var(--hg-space-1) 0 0;
}
.hg-cli-alt {
  margin-left: var(--hg-space-3);
  white-space: nowrap;
}
</style>
