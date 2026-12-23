<script setup lang="ts">
import type { CatalogApp } from '@hangar/shared'
import { computed } from 'vue'
import { BaseIcon } from '../../ui/index.ts'
import AppPlate from './AppPlate.vue'
import { CATEGORIES, hueOf, needsOf } from './catalog.ts'
import { glyphOf } from './glyphs.ts'

// One app in the catalog: its plate, name, what it does, what it needs, and whether it is already
// here. The whole tile opens the app's page, which explains it even to those who cannot install it.
const props = withDefaults(
  defineProps<{
    app: CatalogApp
    /** Names of this account's apps installed from it. */
    installed?: string[]
    /** Only an admin can install it, and this account is not one. */
    locked?: boolean
    icon?: string | null
    feature?: boolean
  }>(),
  { installed: () => [], locked: false, icon: null, feature: false },
)
const needs = computed(() => needsOf(props.app).slice(0, props.feature ? 4 : 3))
</script>

<template>
  <RouterLink
    :to="{ name: 'app-install', params: { id: app.id } }"
    class="hg-tile hg-press"
    :class="{ 'is-feature': feature }"
  >
    <span class="hg-tile-head">
      <AppPlate
        :hue="hueOf(app)"
        :glyph="glyphOf(app)"
        :size="feature ? 'lg' : 'md'"
        :icon="icon"
      />
      <span class="hg-tile-title">
        <span class="hg-tile-name">{{ app.name }}</span>
        <span v-if="feature" class="hg-tile-category">{{ CATEGORIES[app.category].label }}</span>
      </span>
    </span>
    <span class="hg-tile-summary">{{ app.summary }}</span>
    <span v-if="needs.length" class="hg-tile-needs">
      <span v-for="need in needs" :key="need.id" class="hg-tile-need">{{ need.short }}</span>
    </span>
    <span v-if="installed.length" class="hg-tile-state is-installed">
      <BaseIcon name="check" :size="14" />
      <span>Installed as {{ installed.join(', ') }}</span>
    </span>
    <span v-else-if="locked" class="hg-tile-state is-locked">An admin installs it</span>
  </RouterLink>
</template>

<style scoped>
.hg-tile {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: var(--hg-space-3);
  min-width: 0;
  padding: var(--hg-space-4);
  border: 1px solid var(--hg-glass-edge);
  border-radius: var(--hg-radius-sm);
  /* Translucent without blur: dozens of tiles blurring the chart would cost every frame. */
  background: color-mix(in srgb, var(--hg-panel) 86%, transparent);
  color: var(--hg-ink);
  text-decoration: none;
  transition:
    border-color var(--hg-motion-fast) var(--hg-motion-easing),
    background-color var(--hg-motion-fast) var(--hg-motion-easing),
    scale var(--hg-motion-snap) var(--hg-motion-spring);
}
.hg-tile:hover {
  border-color: color-mix(in srgb, var(--hg-accent) 70%, transparent);
  background: var(--hg-panel);
}
.hg-tile :deep([data-plate]) {
  transition: transform var(--hg-motion-base) var(--hg-motion-easing);
}
.hg-tile:hover :deep([data-plate]) {
  transform: translateY(-1px) scale(1.04);
}
.hg-tile {
  --hg-press: 0.985;
}
@media (prefers-reduced-motion: reduce) {
  .hg-tile :deep([data-plate]) {
    transition: none;
    transform: none;
  }
}
.hg-tile:focus-visible {
  outline: 2px solid var(--hg-accent);
  outline-offset: 2px;
}
.hg-tile-head {
  display: flex;
  align-items: center;
  gap: var(--hg-space-3);
  min-width: 0;
}
.hg-tile-title {
  display: grid;
  gap: 0.15rem;
  min-width: 0;
}
.hg-tile-name {
  font-family: var(--hg-display);
  font-weight: var(--hg-weight-semibold);
  font-size: var(--hg-size-lg);
  line-height: var(--hg-lh-tight);
  overflow-wrap: anywhere;
}
.hg-tile-category {
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
}
.hg-tile-summary {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  line-clamp: 3;
  overflow: hidden;
  font-size: var(--hg-size-base);
  line-height: 1.55;
  color: var(--hg-ink-muted);
}
.hg-tile-needs {
  display: flex;
  flex-wrap: wrap;
  gap: var(--hg-space-1) var(--hg-space-3);
  margin-top: auto;
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
}
/* Each need marked like a waypoint: a small open diamond. */
.hg-tile-need {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
}
.hg-tile-need::before {
  content: '';
  width: 0.4rem;
  height: 0.4rem;
  border: 1px solid currentColor;
  transform: rotate(45deg);
  flex: none;
}
.hg-tile-state {
  display: inline-flex;
  align-items: center;
  gap: var(--hg-space-1);
  font-size: var(--hg-size-xs);
}
.hg-tile-needs + .hg-tile-state {
  margin-top: 0;
}
.hg-tile-summary + .hg-tile-state {
  margin-top: auto;
}
.is-installed {
  color: var(--hg-status-ready);
  font-weight: var(--hg-weight-bold);
}
.is-locked {
  color: var(--hg-ink-muted);
}

/* A recommended app: more room, a bigger plate, and its summary in full ink. */
.is-feature {
  padding: var(--hg-space-5);
  gap: var(--hg-space-4);
}
.is-feature .hg-tile-head {
  align-items: flex-end;
}
.is-feature .hg-tile-name {
  font-size: var(--hg-size-xl);
}
.is-feature .hg-tile-summary {
  font-size: var(--hg-size-base);
  color: var(--hg-ink);
}

/* Phones: a compact row, plate beside the words, so a category fits on a screen or two. */
@media (max-width: 44rem) {
  .hg-tile:not(.is-feature) {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: var(--hg-space-1) var(--hg-space-3);
    padding: var(--hg-space-3);
  }
  .hg-tile:not(.is-feature) .hg-tile-head {
    display: contents;
  }
  .hg-tile:not(.is-feature) :deep([data-plate]) {
    grid-row: 1 / span 4;
    --plate-size: 2.75rem;
  }
  .hg-tile:not(.is-feature) > :not(.hg-tile-head) {
    grid-column: 2;
  }
  .hg-tile:not(.is-feature) .hg-tile-name {
    font-size: var(--hg-size-md);
  }
  .hg-tile:not(.is-feature) .hg-tile-summary {
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }
  .hg-tile:not(.is-feature) .hg-tile-needs {
    margin-top: var(--hg-space-1);
  }
  .is-feature {
    padding: var(--hg-space-4);
  }
  .is-feature :deep([data-plate]) {
    --plate-size: 4rem;
  }
}
</style>
