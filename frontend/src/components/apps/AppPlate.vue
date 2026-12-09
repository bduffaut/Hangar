<script setup lang="ts">
import { ref, watch } from 'vue'

// An app's plate: its monogram over its category's chart symbol, tinted by category. Drawn here,
// so the catalog never fetches a logo from anyone's site. An installed app that runs can show its
// own icon instead (`icon`, D45); the plate comes back if that image fails.
const props = withDefaults(
  defineProps<{
    mark: string
    hue: number
    symbol: string
    size?: 'sm' | 'md' | 'lg'
    icon?: string | null
  }>(),
  { size: 'md', icon: null },
)
const broken = ref(false)
watch(
  () => props.icon,
  () => (broken.value = false),
)
</script>

<template>
  <span
    class="hg-plate"
    :class="`is-${size}`"
    :style="{ '--plate-hue': hue }"
    aria-hidden="true"
    data-plate
  >
    <svg class="hg-plate-symbol" viewBox="0 0 24 24" focusable="false">
      <path :d="symbol" />
    </svg>
    <img v-if="icon && !broken" class="hg-plate-icon" :src="icon" alt="" @error="broken = true" />
    <span v-else class="hg-plate-mark">{{ mark }}</span>
  </span>
</template>

<style scoped>
.hg-plate {
  --plate-bg: oklch(var(--plate-l-bg) var(--plate-c-bg) var(--plate-hue));
  --plate-line: oklch(var(--plate-l-line) 0.1 var(--plate-hue) / 0.35);
  --plate-symbol: oklch(var(--plate-l-symbol) 0.13 var(--plate-hue) / 0.5);
  --plate-ink: oklch(var(--plate-l-ink) 0.08 var(--plate-hue));
  position: relative;
  display: inline-grid;
  flex: none;
  overflow: hidden;
  width: var(--plate-size);
  height: var(--plate-size);
  border-radius: var(--hg-radius-lg);
  background: var(--plate-bg);
  box-shadow: inset 0 0 0 1px var(--plate-line);
}
/* Lightness per theme, as plain numbers: the hue is the plate's own, so colors are built on it. */
:global(:root) {
  --plate-l-bg: 0.93;
  --plate-c-bg: 0.035;
  --plate-l-line: 0.55;
  --plate-l-symbol: 0.5;
  --plate-l-ink: 0.3;
}
:global(:root.hg-dark) {
  --plate-l-bg: 0.31;
  --plate-c-bg: 0.06;
  --plate-l-line: 0.7;
  --plate-l-symbol: 0.78;
  --plate-l-ink: 0.96;
}
.is-sm {
  --plate-size: 2.5rem;
}
.is-md {
  --plate-size: 3.25rem;
}
.is-lg {
  --plate-size: 5.5rem;
  border-radius: var(--hg-radius-xl);
}
/* The symbol, large and cropped at the bottom right, like a chart symbol under a label. */
.hg-plate-symbol {
  position: absolute;
  right: -14%;
  bottom: -14%;
  width: 78%;
  height: 78%;
  fill: none;
  stroke: var(--plate-symbol);
  stroke-width: 1.4;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.hg-plate-mark {
  position: relative;
  align-self: start;
  justify-self: start;
  padding: 10% 0 0 14%;
  font-family: var(--hg-display);
  font-weight: var(--hg-weight-bold);
  font-size: calc(var(--plate-size) * 0.42);
  line-height: 1;
  letter-spacing: -0.02em;
  color: var(--plate-ink);
}
.hg-plate-icon {
  position: relative;
  place-self: center;
  width: 64%;
  height: 64%;
  object-fit: contain;
}
</style>
