<script setup lang="ts">
import { DISK_ALERT_PERCENT, type StorageOverview, computerCopy } from '@hangar/shared'
import { computed, onMounted, ref } from 'vue'
import { api } from '../../api/client.ts'
import { formatBytes } from '../../lib/format.ts'
import { BaseSkeleton } from '../../ui/index.ts'
import HgPanel from '../HgPanel.vue'

// Where the disk goes (phase 5): one bar for the whole disk, split into what Hangar can name (app
// images, app data) and everything else, then the apps by size and each library's drive.
const view = ref<StorageOverview | null>(null)
onMounted(async () => {
  view.value = await api('storageOverview').catch(() => null)
})

const disk = computed(() => {
  const v = view.value
  if (!v || v.disk.totalBytes === 0) return null
  const appData = v.apps.reduce((sum, a) => sum + (a.bytes ?? 0), 0)
  const share = (bytes: number) => Math.max(0, Math.min(1, bytes / v.disk.totalBytes))
  const used = share(v.disk.usedBytes)
  const images = Math.min(share(v.imagesBytes), used)
  const data = Math.min(share(appData), used - images)
  return {
    used,
    images,
    data,
    other: Math.max(0, used - images - data),
    free: formatBytes(Math.max(0, v.disk.totalBytes - v.disk.usedBytes)),
    nearlyFull: used * 100 >= DISK_ALERT_PERCENT,
    label: `${formatBytes(v.disk.usedBytes)} of ${formatBytes(v.disk.totalBytes)}`,
  }
})
const largest = computed(() => Math.max(1, ...(view.value?.apps.map((a) => a.bytes ?? 0) ?? [])))
const pct = (n: number) => `${(n * 100).toFixed(2)}%`
</script>

<template>
  <HgPanel :title="computerCopy.storageTitle" :description="computerCopy.storageMeaning">
    <BaseSkeleton v-if="!view" height="9rem" />
    <div v-else class="hg-storage">
      <div v-if="disk" class="hg-disk" :class="{ 'is-full': disk.nearlyFull }">
        <div class="hg-disk-head">
          <strong>{{ computerCopy.disk }}</strong>
          <span>{{ disk.label }}, {{ computerCopy.free(disk.free) }}</span>
        </div>
        <div
          class="hg-disk-bar"
          role="img"
          :aria-label="`${computerCopy.disk}: ${disk.label}, ${computerCopy.free(disk.free)}`"
        >
          <span class="is-images" :style="{ width: pct(disk.images) }" />
          <span class="is-data" :style="{ width: pct(disk.data) }" />
          <span class="is-other" :style="{ width: pct(disk.other) }" />
        </div>
        <ul class="hg-disk-key">
          <li class="is-images">{{ computerCopy.images }}, {{ formatBytes(view.imagesBytes) }}</li>
          <li class="is-data">{{ computerCopy.apps }}</li>
          <li class="is-other">Everything else</li>
        </ul>
        <p v-if="disk.nearlyFull" class="hg-disk-warn" role="status">
          {{ computerCopy.nearlyFull }}
        </p>
      </div>

      <section class="hg-storage-apps">
        <h3>{{ computerCopy.apps }}</h3>
        <p v-if="view.apps.length === 0" class="hg-storage-none">{{ computerCopy.appsNone }}</p>
        <ul v-else>
          <li v-for="app in view.apps" :key="app.name">
            <RouterLink :to="{ name: 'project', params: { name: app.name, tab: 'settings' } }">{{
              app.name
            }}</RouterLink>
            <span class="hg-storage-size">{{
              app.bytes === null ? computerCopy.measuring : formatBytes(app.bytes)
            }}</span>
            <span
              class="hg-storage-meter"
              :style="{ '--fill': (app.bytes ?? 0) / largest }"
              aria-hidden="true"
            />
            <span class="hg-storage-note">{{ computerCopy.volumes(app.volumes) }}</span>
          </li>
        </ul>
      </section>

      <section v-if="view.libraries.length" class="hg-storage-apps">
        <h3>{{ computerCopy.libraries }}</h3>
        <ul>
          <li v-for="lib in view.libraries" :key="lib.id">
            <span>{{ lib.name }}</span>
            <span class="hg-storage-size">{{
              lib.usedBytes === null || lib.totalBytes === null
                ? computerCopy.unreadable
                : `${formatBytes(lib.usedBytes)} of ${formatBytes(lib.totalBytes)}`
            }}</span>
            <span
              class="hg-storage-meter"
              :class="{
                'is-full':
                  lib.totalBytes &&
                  (lib.usedBytes ?? 0) / lib.totalBytes >= DISK_ALERT_PERCENT / 100,
              }"
              :style="{ '--fill': lib.totalBytes ? (lib.usedBytes ?? 0) / lib.totalBytes : 0 }"
              aria-hidden="true"
            />
            <span class="hg-storage-note hg-storage-path">{{ lib.path }}</span>
          </li>
        </ul>
      </section>
    </div>
  </HgPanel>
</template>

<style scoped>
.hg-storage {
  display: grid;
  gap: var(--hg-space-5);
}
.hg-disk {
  display: grid;
  gap: var(--hg-space-2);
}
.hg-disk-head {
  display: flex;
  justify-content: space-between;
  gap: var(--hg-space-3);
  font-size: var(--hg-size-sm);
}
.hg-disk-head span {
  color: var(--hg-ink-muted);
  font-variant-numeric: tabular-nums;
}
.hg-disk-bar {
  display: flex;
  height: 0.75rem;
  overflow: hidden;
  border-radius: 999px;
  background: color-mix(in srgb, var(--hg-ink) 8%, transparent);
}
.hg-disk-bar span {
  transition: width 600ms var(--hg-motion-easing);
}
.is-images {
  --swatch: var(--hg-series-2, var(--hg-data));
}
.is-data {
  --swatch: var(--hg-series-1);
}
.is-other {
  --swatch: color-mix(in srgb, var(--hg-ink) 30%, transparent);
}
.hg-disk-bar span {
  background: var(--swatch);
}
.hg-disk.is-full .hg-disk-bar .is-other {
  --swatch: var(--hg-caution);
}
.hg-disk-key {
  display: flex;
  flex-wrap: wrap;
  gap: var(--hg-space-1) var(--hg-space-4);
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
}
.hg-disk-key li::before {
  content: '';
  display: inline-block;
  width: 0.5rem;
  height: 0.5rem;
  margin-right: 0.4rem;
  border-radius: 2px;
  background: var(--swatch);
}
.hg-disk-warn {
  margin: var(--hg-space-1) 0 0;
  font-size: var(--hg-size-sm);
  color: var(--hg-caution);
}
.hg-storage-apps h3 {
  margin: 0 0 var(--hg-space-2);
  font-size: var(--hg-size-sm);
  font-weight: var(--hg-weight-semibold);
}
.hg-storage-apps ul {
  display: grid;
  gap: var(--hg-space-3);
  margin: 0;
  padding: 0;
  list-style: none;
}
.hg-storage-apps li {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 4px var(--hg-space-3);
  font-size: var(--hg-size-base);
}
.hg-storage-size {
  font-variant-numeric: tabular-nums;
  color: var(--hg-ink-muted);
}
.hg-storage-meter {
  grid-column: 1 / -1;
  height: 4px;
  border-radius: 999px;
  background:
    linear-gradient(
      to right,
      var(--hg-series-1) calc(var(--fill) * 100%),
      transparent calc(var(--fill) * 100%)
    ),
    color-mix(in srgb, var(--hg-ink) 8%, transparent);
}
.hg-storage-meter.is-full {
  background:
    linear-gradient(
      to right,
      var(--hg-caution) calc(var(--fill) * 100%),
      transparent calc(var(--fill) * 100%)
    ),
    color-mix(in srgb, var(--hg-ink) 8%, transparent);
}
.hg-storage-note,
.hg-storage-none {
  margin: 0;
  grid-column: 1 / -1;
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
}
.hg-storage-path {
  font-family: var(--hg-mono);
}
</style>
