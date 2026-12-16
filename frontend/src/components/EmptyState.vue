<script setup lang="ts">
// An empty place that invites the next step. Without art of its own it draws a short planned
// course ending in an open waypoint: the route is there, nothing has flown it yet.
withDefaults(defineProps<{ title: string; body?: string; heading?: 'h1' | 'h3' }>(), {
  body: undefined,
  heading: 'h3',
})
</script>

<template>
  <div class="hg-empty">
    <slot name="art">
      <svg class="hg-empty-art" viewBox="0 0 120 24" aria-hidden="true">
        <circle cx="6" cy="12" r="4" />
        <path d="M14 12 H98" />
        <path class="hg-empty-wp" d="M108 4 L116 12 L108 20 L100 12 Z" />
      </svg>
    </slot>
    <component :is="heading" class="hg-empty-title">{{ title }}</component>
    <p v-if="body" class="hg-muted">{{ body }}</p>
    <div v-if="$slots.default" class="hg-empty-actions"><slot /></div>
  </div>
</template>

<style scoped>
.hg-empty {
  display: grid;
  justify-items: start;
  gap: var(--hg-space-3);
  padding: var(--hg-space-6) 0;
}
.hg-empty-art {
  width: 7.5rem;
  height: 1.5rem;
  margin-bottom: var(--hg-space-1);
  overflow: visible;
}
.hg-empty-art circle {
  fill: var(--hg-accent);
}
.hg-empty-art path {
  fill: none;
  stroke: var(--hg-accent);
  stroke-width: 2;
  stroke-dasharray: 5 5;
}
.hg-empty-art .hg-empty-wp {
  stroke-dasharray: none;
  stroke: var(--hg-ink-muted);
  stroke-width: 1.5;
}
.hg-empty-title {
  font-family: var(--hg-display);
  font-weight: var(--hg-weight-semibold);
  font-size: var(--hg-size-xl);
  line-height: var(--hg-lh-display);
  letter-spacing: -0.01em;
  max-width: 30ch;
}
.hg-empty p {
  max-width: 55ch;
}
.hg-empty-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--hg-space-2);
  margin-top: var(--hg-space-2);
}
</style>
