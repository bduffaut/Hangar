<script setup lang="ts">
// A thin bar across the top of the page when the browser is offline, or when the live link to
// Hangar has been down for a while (a restart, an update, the Wi-Fi dropping). It says so once,
// then says when things are back, so nobody is left wondering why the page stopped moving.
import { errorCopy } from '@hangar/shared'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useLiveStore } from '../stores/live.ts'
import { BaseIcon } from '../ui/index.ts'

/** A blip shorter than this is not worth a banner. */
const GRACE_MS = 6000
const BACK_MS = 2500

const live = useLiveStore()
const online = ref(navigator.onLine)
const lost = ref(false)
const back = ref(false)
let graceTimer: ReturnType<typeof setTimeout> | undefined
let backTimer: ReturnType<typeof setTimeout> | undefined

const setOnline = () => (online.value = true)
const setOffline = () => (online.value = false)
onMounted(() => {
  window.addEventListener('online', setOnline)
  window.addEventListener('offline', setOffline)
})
onBeforeUnmount(() => {
  window.removeEventListener('online', setOnline)
  window.removeEventListener('offline', setOffline)
  clearTimeout(graceTimer)
  clearTimeout(backTimer)
})

watch(
  () => live.connected,
  (connected, was) => {
    clearTimeout(graceTimer)
    if (connected) {
      if (lost.value) {
        back.value = true
        clearTimeout(backTimer)
        backTimer = setTimeout(() => (back.value = false), BACK_MS)
      }
      lost.value = false
      return
    }
    // Only a link that was up and then dropped; the first connection is the page loading.
    if (was) graceTimer = setTimeout(() => (lost.value = true), GRACE_MS)
  },
)

const state = computed(() => {
  if (!online.value) return { tone: 'warn', icon: 'alert' as const, text: errorCopy.offline }
  if (lost.value) return { tone: 'warn', icon: 'restart' as const, text: errorCopy.reconnecting }
  if (back.value) return { tone: 'ok', icon: 'check' as const, text: errorCopy.backOnline }
  return null
})
</script>

<template>
  <Transition name="hg-banner">
    <div v-if="state" class="hg-banner" :class="`is-${state.tone}`" role="status">
      <BaseIcon
        :name="state.icon"
        :size="16"
        :class="{ 'is-spinning': state.icon === 'restart' }"
      />
      <span>{{ state.text }}</span>
    </div>
  </Transition>
</template>

<style scoped>
.hg-banner {
  /* A floating pill at the bottom, so it never covers the page's own top bars or headings. */
  position: fixed;
  left: 50%;
  bottom: var(--hg-space-5);
  z-index: 40;
  translate: -50% 0;
  width: max-content;
  max-width: calc(100vw - 2 * var(--hg-space-4));
  display: flex;
  align-items: center;
  gap: var(--hg-space-2);
  padding: var(--hg-space-2) var(--hg-space-4);
  border-radius: 999px;
  font-size: var(--hg-size-sm);
  border: 1px solid var(--hg-line);
  box-shadow: 0 8px 24px rgb(0 0 0 / 0.3);
  -webkit-backdrop-filter: blur(10px);
  backdrop-filter: blur(10px);
}
/* Above the menu along the bottom of a phone. */
@media (max-width: 44rem) {
  .hg-banner {
    bottom: calc(4.75rem + env(safe-area-inset-bottom, 0px));
    left: var(--hg-space-3);
    right: var(--hg-space-3);
    translate: none;
    width: auto;
    max-width: none;
    justify-content: center;
    border-radius: var(--hg-radius-lg);
  }
}
.hg-banner.is-warn {
  background: color-mix(in srgb, var(--hg-status-building) 16%, var(--hg-canvas));
  color: var(--hg-ink);
}
.hg-banner.is-ok {
  background: color-mix(in srgb, var(--hg-status-ready) 16%, var(--hg-canvas));
  color: var(--hg-ink);
}
.is-spinning {
  animation: hg-spin 1.2s linear infinite;
}
@keyframes hg-spin {
  to {
    transform: rotate(360deg);
  }
}
.hg-banner-enter-active,
.hg-banner-leave-active {
  transition:
    transform var(--hg-motion-base) var(--hg-motion-easing),
    opacity var(--hg-motion-base) var(--hg-motion-easing);
}
.hg-banner-enter-from,
.hg-banner-leave-to {
  transform: translateY(1rem);
  opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
  .is-spinning {
    animation: none;
  }
  .hg-banner-enter-active,
  .hg-banner-leave-active {
    transition: none;
  }
}
</style>
