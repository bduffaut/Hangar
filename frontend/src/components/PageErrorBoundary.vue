<script setup lang="ts">
// Catches an error that would otherwise leave a page blank or half drawn, and shows a calm panel
// with a way out instead. The rest of the app (the rail, the toasts) keeps working. Moving to
// another page clears it.
import { errorCopy } from '@hangar/shared'
import { onErrorCaptured, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { breaksPage, isApiError } from '../lib/faults.ts'
import { BaseButton, BaseIcon } from '../ui/index.ts'

const route = useRoute()
const router = useRouter()
const failed = ref<Error | null>(null)

onErrorCaptured((error, _instance, info) => {
  // Only a page that could not be drawn is replaced; anything else goes on to the app's error
  // handler (main.ts), which says what went wrong and leaves the page as it is.
  if (isApiError(error) || !breaksPage(info)) return true
  console.error(error)
  failed.value = error instanceof Error ? error : new Error(String(error))
  return false
})

watch(
  () => route.fullPath,
  () => (failed.value = null),
)

const reload = () => window.location.reload()
const home = () => router.push({ name: 'home' })
</script>

<template>
  <section v-if="failed" class="hg-broke" role="alert">
    <span class="hg-broke-icon" aria-hidden="true"><BaseIcon name="alert" :size="22" /></span>
    <h1>{{ errorCopy.pageBroke }}</h1>
    <p class="hg-muted">{{ errorCopy.pageBrokeHint }}</p>
    <div class="hg-broke-actions">
      <BaseButton variant="primary" icon="restart" :label="errorCopy.reload" @click="reload" />
      <BaseButton variant="ghost" :label="errorCopy.goHome" @click="home" />
    </div>
  </section>
  <slot v-else />
</template>

<style scoped>
.hg-broke {
  max-width: var(--hg-width-narrow);
  margin: 10vh 0 0;
  display: grid;
  gap: var(--hg-space-3);
  justify-items: start;
  animation: hg-broke-in var(--hg-motion-base) var(--hg-motion-easing);
}
.hg-broke h1 {
  margin: 0;
  font-size: var(--hg-size-xl);
}
.hg-broke p {
  margin: 0;
}
.hg-broke-icon {
  display: grid;
  place-items: center;
  width: 2.75rem;
  height: 2.75rem;
  border-radius: 50%;
  color: var(--hg-status-failed);
  background: color-mix(in srgb, var(--hg-status-failed) 12%, transparent);
}
.hg-broke-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--hg-space-2);
  margin-top: var(--hg-space-2);
}
@keyframes hg-broke-in {
  from {
    opacity: 0;
    transform: translateY(6px);
  }
}
@media (prefers-reduced-motion: reduce) {
  .hg-broke {
    animation: none;
  }
}
</style>
