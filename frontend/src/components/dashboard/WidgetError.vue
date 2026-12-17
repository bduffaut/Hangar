<script setup lang="ts">
import { dashboardCopy } from '@hangar/shared'
import { computed, onBeforeUnmount, onMounted } from 'vue'
import { onReturn } from '../../lib/onReturn.ts'
import { isStaleBuildError, reloadOnce } from '../../lib/staleBuild.ts'
import { BaseButton } from '../../ui/index.ts'

// What a widget shows in its own spot on the board when it fails to load, most often after a
// tab sat in the background while Hangar was updated or the computer was offline. It keeps the
// widget's frame and size, so the board never shifts, and tries again on its own.
const props = defineProps<{ error: unknown; retry: () => void }>()
const copy = dashboardCopy.widgetError

const stale = computed(() => isStaleBuildError(props.error))
const here = () => `${window.location.pathname}${window.location.search}${window.location.hash}`

let stop: (() => void) | undefined
onMounted(() => {
  // Its code file is gone or was unreachable: only a fresh page can load it. Wait until the
  // tab is back online if it is not.
  if (stale.value) {
    if (navigator.onLine) reloadOnce(here())
    else stop = onReturn(() => navigator.onLine && reloadOnce(here()))
    return
  }
  stop = onReturn(props.retry)
})
onBeforeUnmount(() => stop?.())

function act() {
  if (stale.value) window.location.reload()
  else props.retry()
}
</script>

<template>
  <div class="hg-widget-error" role="status" data-widget-error>
    <p class="hg-widget-error-title">{{ stale ? copy.updatedTitle : copy.title }}</p>
    <p class="hg-widget-error-detail">{{ stale ? copy.updatedDetail : copy.detail }}</p>
    <BaseButton size="sm" variant="ghost" :label="stale ? copy.reload : copy.retry" @click="act" />
  </div>
</template>

<style scoped>
.hg-widget-error {
  height: 100%;
  /* Widgets sized to their content get enough room to read, not a sliver. */
  min-height: 6rem;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--hg-space-1);
  padding: var(--hg-space-3);
  text-align: center;
  overflow: hidden;
}
.hg-widget-error p {
  margin: 0;
}
.hg-widget-error-title {
  font-size: var(--hg-size-base);
  font-weight: 600;
  color: var(--hg-ink);
}
.hg-widget-error-detail {
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
  max-width: 28ch;
}
</style>
