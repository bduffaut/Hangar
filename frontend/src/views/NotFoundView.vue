<script setup lang="ts">
import { notFoundCopy } from '@hangar/shared'
import EmptyState from '../components/EmptyState.vue'
import { useDocumentTitle } from '../composables/useDocumentTitle.ts'
import { BaseButton } from '../ui/index.ts'

useDocumentTitle('Not found')
</script>

<template>
  <main class="hg-not-found">
    <p class="hg-not-found-code hg-display" aria-hidden="true">404</p>
    <EmptyState heading="h1" :title="notFoundCopy.title" :body="notFoundCopy.body">
      <RouterLink v-slot="{ navigate }" :to="{ name: 'home' }" custom>
        <BaseButton variant="primary" :label="notFoundCopy.action" @click="navigate" />
      </RouterLink>
    </EmptyState>
  </main>
</template>

<style scoped>
/* Off the chart: a big reading in hairline, the way a chart marks an unknown position. */
.hg-not-found {
  padding: 15vh var(--hg-space-5) var(--hg-space-7);
  max-width: var(--hg-width-narrow);
}
.hg-not-found-code {
  font-size: clamp(5rem, 18vw, 10rem);
  font-weight: var(--hg-weight-bold);
  line-height: 0.9;
  color: transparent;
  -webkit-text-stroke: 1px var(--hg-accent);
  margin-bottom: var(--hg-space-2);
}
.hg-not-found :deep(.hg-empty-title) {
  font-family: var(--hg-display);
  font-weight: var(--hg-weight-semibold);
  font-size: var(--hg-size-xl);
}
</style>
