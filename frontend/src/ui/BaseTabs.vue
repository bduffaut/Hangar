<script setup lang="ts" generic="T extends string">
import Tab from 'primevue/tab'
import TabList from 'primevue/tablist'
import TabPanel from 'primevue/tabpanel'
import TabPanels from 'primevue/tabpanels'
import Tabs from 'primevue/tabs'

// Each tab's content goes in a slot named after its value: <template #radio>…</template>.
const model = defineModel<T>({ required: true })
defineProps<{ tabs: { value: T; label: string; hint?: string }[] }>()
</script>

<template>
  <Tabs v-model:value="model" lazy>
    <TabList>
      <Tab v-for="tab in tabs" :key="tab.value" v-hint.top="tab.hint" :value="tab.value">
        {{ tab.label }}
      </Tab>
    </TabList>
    <TabPanels>
      <TabPanel v-for="tab in tabs" :key="tab.value" :value="tab.value">
        <slot :name="tab.value" />
      </TabPanel>
    </TabPanels>
  </Tabs>
</template>

<style scoped>
/* Tabs sit on the page itself; the panels inside them provide their own surfaces. */
.p-tabs,
:deep(.p-tablist),
:deep(.p-tablist-content),
:deep(.p-tablist-tab-list),
:deep(.p-tabpanels) {
  background: transparent;
}
:deep(.p-tabpanels) {
  padding: var(--hg-space-5) 0 0;
}
:deep(.p-tablist-tab-list) {
  border-color: var(--hg-line);
}
:deep(.p-tab) {
  min-height: var(--hg-control-control);
  font-size: var(--hg-size-base);
  font-weight: var(--hg-weight-medium);
  padding-inline: 0;
  margin-right: var(--hg-space-5);
  color: var(--hg-ink-muted);
  border-color: transparent;
}
:deep(.p-tab:not(.p-disabled):hover),
:deep(.p-tab.p-tab-active) {
  color: var(--hg-ink);
}
@media (pointer: coarse) {
  :deep(.p-tab) {
    min-height: 2.75rem;
  }
}
:deep(.p-tablist-active-bar) {
  height: 2px;
  background: var(--hg-accent);
}
</style>
