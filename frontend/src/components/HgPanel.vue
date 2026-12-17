<script setup lang="ts">
// An instrument: a pane of glass over the chart with an optional title bar. `live` puts a status
// dot before the title, for panels that show something reporting right now. `surface="solid"`
// drops the blur (long scrolling content); `surface="bare"` sits straight on the chart, for
// secondary readings that need a title but no surface.
withDefaults(
  defineProps<{
    title?: string
    description?: string
    padded?: boolean
    live?: 'on' | 'off' | 'warn' | null
    surface?: 'glass' | 'solid' | 'bare'
  }>(),
  { padded: true, live: null, surface: 'glass' },
)
</script>

<template>
  <section
    class="hg-panel"
    :class="{
      'hg-glass': surface !== 'bare',
      'is-solid': surface === 'solid',
      'is-bare': surface === 'bare',
      'is-flush': padded === false,
    }"
  >
    <header v-if="title || $slots.actions" class="hg-panel-header">
      <div class="hg-panel-heading">
        <h2 v-if="title" class="hg-panel-title">
          <span
            v-if="live"
            class="hg-live-dot"
            :class="{ 'is-off': live === 'off', 'is-warn': live === 'warn' }"
            aria-hidden="true"
          />
          {{ title }}
        </h2>
        <p v-if="description" class="hg-muted hg-panel-description">{{ description }}</p>
      </div>
      <div v-if="$slots.actions" class="hg-panel-actions"><slot name="actions" /></div>
    </header>
    <div class="hg-panel-body"><slot /></div>
  </section>
</template>

<style scoped>
.hg-panel {
  min-width: 0;
}
.hg-panel-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--hg-space-3);
  padding: var(--hg-space-4) var(--hg-space-5) var(--hg-space-3);
  border-bottom: 1px solid var(--hg-glass-edge);
}
.hg-panel-heading {
  display: grid;
  gap: 0.2rem;
  min-width: 0;
}
.hg-panel-title {
  display: flex;
  align-items: center;
  gap: var(--hg-space-2);
  font-size: var(--hg-size-base);
  letter-spacing: 0;
}
.hg-panel-description {
  font-size: var(--hg-size-base);
}
.hg-panel-actions {
  display: flex;
  flex-wrap: wrap;
  white-space: nowrap;
  gap: var(--hg-space-2);
}
.hg-panel-body {
  padding: var(--hg-space-5);
}
.is-flush .hg-panel-body {
  padding: 0;
}
/* On the chart itself: no surface, the title rule is the only structure. */
.is-bare .hg-panel-header {
  padding-inline: 0;
}
.is-bare .hg-panel-body {
  padding-inline: 0;
}
@media (max-width: 44rem) {
  .hg-panel:not(.is-bare) .hg-panel-header,
  .hg-panel:not(.is-bare) .hg-panel-body {
    padding-left: var(--hg-space-4);
    padding-right: var(--hg-space-4);
  }
  .is-flush .hg-panel-body {
    padding: 0;
  }
}
</style>
