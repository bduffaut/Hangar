<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import PageHeader from '../components/PageHeader.vue'
import AddressDialog from '../components/radar/AddressDialog.vue'
import FindingsList from '../components/radar/FindingsList.vue'
import WatchActivity from '../components/radar/WatchActivity.vue'
import WatchAddresses from '../components/radar/WatchAddresses.vue'
import WatchBlocks from '../components/radar/WatchBlocks.vue'
import WatchConnections from '../components/radar/WatchConnections.vue'
import WatchLive from '../components/radar/WatchLive.vue'
import WatchOverview from '../components/radar/WatchOverview.vue'
import '../components/radar/watch.css'
import { useDocumentTitle } from '../composables/useDocumentTitle.ts'
import { useModulesStore } from '../stores/modules.ts'
import { useSessionStore } from '../stores/session.ts'
import { BaseButton, BaseMessage, BaseTabs } from '../ui/index.ts'

// Security: what the sweeps found (D82) and, for admins, the watch over everything that reaches
// this computer (D101). Members see the findings in their own apps.
useDocumentTitle('Security')
const session = useSessionStore()
const modules = useModulesStore()
const route = useRoute()
const router = useRouter()

const TABS = [
  { value: 'overview', label: 'Overview' },
  { value: 'live', label: 'Live' },
  { value: 'addresses', label: 'Addresses' },
  { value: 'blocked', label: 'Blocked' },
  { value: 'connections', label: 'Connections' },
  { value: 'activity', label: 'Activity' },
] as const
type Tab = (typeof TABS)[number]['value']
const tab = computed<Tab>({
  get: () => TABS.find((t) => t.value === route.query.tab)?.value ?? 'overview',
  set: (value) =>
    void router.replace({ query: value === 'overview' ? {} : { tab: value }, hash: '' }),
})

const off = computed(() => modules.loaded && !modules.isOn('radar'))
/** The address being looked at, in a dialog over any tab. */
const looking = ref<string | null>(null)
const findings = ref<InstanceType<typeof FindingsList> | null>(null)
const overview = ref<InstanceType<typeof WatchOverview> | null>(null)
const addresses = ref<InstanceType<typeof WatchAddresses> | null>(null)
function changed() {
  void overview.value?.refresh()
  void addresses.value?.refresh()
}
onMounted(() => void modules.load())
</script>

<template>
  <PageHeader
    help="security"
    title="Security"
    :subtitle="
      session.isAdmin
        ? 'Who is knocking on the door, what they want, and which doors need a better lock.'
        : 'Weak spots in your apps, and what to do about them.'
    "
  >
    <template v-if="session.isAdmin && !off && tab === 'overview'" #actions>
      <BaseButton icon="radar" label="Check now" :action="() => findings?.sweep()" />
    </template>
  </PageHeader>

  <BaseMessage v-if="off" tone="info">
    Security is turned off.
    {{
      session.isAdmin ? 'Turn it on under Settings, System, Modules.' : 'An admin can turn it on.'
    }}
  </BaseMessage>
  <FindingsList v-else-if="!session.isAdmin" />
  <template v-else>
    <BaseTabs v-model="tab" :tabs="[...TABS]">
      <template #overview>
        <WatchOverview ref="overview" @open="(a) => (looking = a)">
          <FindingsList ref="findings" @open="(a) => (looking = a)" @changed="changed" />
        </WatchOverview>
      </template>
      <template #live><WatchLive @open="(a) => (looking = a)" /></template>
      <template #addresses>
        <WatchAddresses ref="addresses" @open="(a) => (looking = a)" />
      </template>
      <template #blocked><WatchBlocks /></template>
      <template #connections><WatchConnections /></template>
      <template #activity><WatchActivity /></template>
    </BaseTabs>
    <AddressDialog v-model="looking" @changed="changed" />
  </template>
</template>
