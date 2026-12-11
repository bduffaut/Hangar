<script setup lang="ts">
import { ref, watch } from 'vue'

// An app's plate: a tile in its category's hue with a glyph of what the app is for (glyphs.ts),
// drawn here so the catalog never fetches a logo from anyone's site. An installed app that runs
// can show its own icon instead (`icon`, D45); the glyph comes back if that image fails.
const props = withDefaults(
  defineProps<{
    hue: number
    glyph: string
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
    <img v-if="icon && !broken" class="hg-plate-icon" :src="icon" alt="" @error="broken = true" />
    <svg v-else class="hg-plate-glyph" viewBox="0 0 24 24" focusable="false">
      <path :d="glyph" />
    </svg>
  </span>
</template>

<style scoped>
.hg-plate {
  --plate-top: oklch(var(--plate-l-top) var(--plate-c) var(--plate-hue));
  --plate-bottom: oklch(var(--plate-l-bottom) var(--plate-c) var(--plate-hue));
  --plate-edge: oklch(var(--plate-l-edge) 0.08 var(--plate-hue) / var(--plate-a-edge));
  --plate-ink: oklch(var(--plate-l-ink) var(--plate-c-ink) var(--plate-hue));
  position: relative;
  display: inline-grid;
  place-items: center;
  flex: none;
  width: var(--plate-size);
  height: var(--plate-size);
  border-radius: calc(var(--plate-size) * 0.27);
  background: linear-gradient(180deg, var(--plate-top), var(--plate-bottom));
  box-shadow:
    inset 0 0 0 1px var(--plate-edge),
    inset 0 1px 0 oklch(1 0 0 / var(--plate-a-shine)),
    0 1px 2px oklch(0.2 0.03 var(--plate-hue) / 0.18);
}
/* Lightness per theme, as plain numbers: the hue is the plate's own, so colors are built on it. */
:global(:root) {
  --plate-l-top: 0.95;
  --plate-l-bottom: 0.9;
  --plate-c: 0.045;
  --plate-l-edge: 0.5;
  --plate-a-edge: 0.16;
  --plate-a-shine: 0.7;
  --plate-l-ink: 0.42;
  --plate-c-ink: 0.13;
}
:global(:root.hg-dark) {
  --plate-l-top: 0.42;
  --plate-l-bottom: 0.31;
  --plate-c: 0.085;
  --plate-l-edge: 0.78;
  --plate-a-edge: 0.22;
  --plate-a-shine: 0.14;
  --plate-l-ink: 0.97;
  --plate-c-ink: 0.03;
}
.is-sm {
  --plate-size: 2.25rem;
  --plate-stroke: 1.8;
}
.is-md {
  --plate-size: 3rem;
  --plate-stroke: 1.65;
}
.is-lg {
  --plate-size: 5rem;
  --plate-stroke: 1.45;
}
.hg-plate-glyph {
  width: 56%;
  height: 56%;
  fill: none;
  stroke: var(--plate-ink);
  stroke-width: var(--plate-stroke);
  stroke-linecap: round;
  stroke-linejoin: round;
}
.hg-plate-icon {
  width: 64%;
  height: 64%;
  object-fit: contain;
}
</style>
