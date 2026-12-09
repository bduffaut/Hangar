<script setup lang="ts">
import { BaseButton } from '../../ui/index.ts'

// The frame around every widget: its name at the top and, while customizing, a handle to drag it
// by and a button to take it off the board. Content fills the rest. On glass, the frame is a pane
// of instrument glass; bare, the widget sits on the chart under a hairline title rule.
withDefaults(
  defineProps<{ title: string; editable: boolean; fit?: boolean; surface?: 'glass' | 'bare' }>(),
  { surface: 'glass' },
)
defineEmits<{ remove: [] }>()
</script>

<template>
  <section
    class="hg-widget"
    :class="{
      'hg-glass': surface === 'glass',
      'is-bare': surface === 'bare',
      'is-editing': editable,
      'is-fit': fit,
    }"
  >
    <header class="hg-widget-head">
      <h2 class="hg-widget-title">{{ title }}</h2>
      <BaseButton
        v-if="editable"
        v-hint.top="`Remove ${title}`"
        variant="ghost"
        size="sm"
        icon="x"
        :aria-label="`Remove ${title}`"
        class="hg-widget-remove"
        @click="$emit('remove')"
      />
    </header>
    <div class="hg-widget-body"><slot /></div>
  </section>
</template>

<style scoped>
.hg-widget {
  height: 100%;
  display: flex;
  flex-direction: column;
  min-width: 0;
  transition: border-color var(--hg-motion-base) var(--hg-motion-easing);
}
.hg-widget.is-fit {
  height: auto;
}
.hg-widget-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--hg-space-2);
  min-height: 2.75rem;
  padding: var(--hg-space-2) var(--hg-space-4);
  margin-bottom: var(--hg-space-2);
  border-bottom: 1px solid var(--hg-glass-edge);
}
.hg-widget-title {
  font-size: var(--hg-size-base);
  font-weight: var(--hg-weight-bold);
  letter-spacing: 0;
  color: var(--hg-ink);
}
.hg-widget-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.hg-widget-remove {
  margin: -0.25rem -0.5rem -0.25rem 0;
}
/* On the chart: no surface, the title rule is the only structure. */
.is-bare {
  border: 1px solid transparent;
}
.is-bare .hg-widget-head {
  padding-inline: 0;
}
.is-bare .hg-widget-title {
  font-size: var(--hg-size-sm);
  color: var(--hg-ink-muted);
}
.is-bare .hg-widget-body {
  --hg-widget-inset: 0;
}
/* Customizing: the frame is drawn like a chart's planned (dashed) route and its header is a handle. */
.is-editing {
  border: 1px dashed color-mix(in srgb, var(--hg-accent) 55%, var(--hg-line));
}
.is-editing.is-bare .hg-widget-head {
  padding-inline: var(--hg-space-4);
}
.is-editing.is-bare .hg-widget-body {
  --hg-widget-inset: var(--hg-space-4);
}
.is-editing .hg-widget-head {
  cursor: grab;
}
.is-editing .hg-widget-head:active {
  cursor: grabbing;
}
:global(.dg-item--dragging) .hg-widget {
  border-style: solid;
  border-color: var(--hg-accent);
}
</style>
