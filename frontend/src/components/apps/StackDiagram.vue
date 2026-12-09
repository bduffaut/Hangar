<script setup lang="ts">
import { type CatalogApp, imageRepository } from '@hangar/shared'
import AppPlate from './AppPlate.vue'
import { CATEGORIES, hueOf, memoryLabel, monogram } from './catalog.ts'

// A stack (D44) as a small chart: the app, which gets the address, joined to the parts only it can
// reach on its own private network.
defineProps<{ app: CatalogApp; memoryMb: number }>()
const shortImage = (image: string) => imageRepository(image).split('/').slice(-1)[0]
</script>

<template>
  <figure class="hg-stack">
    <div class="hg-stack-chart">
      <div class="hg-stack-app">
        <AppPlate
          :mark="monogram(app.name)"
          :hue="hueOf(app)"
          :symbol="CATEGORIES[app.category].symbol"
          size="sm"
        />
        <span class="hg-stack-text">
          <strong>{{ app.name }}</strong>
          <span>Has the address, up to {{ memoryLabel(memoryMb) }}</span>
        </span>
      </div>
      <ul class="hg-stack-parts" :aria-label="`Parts only ${app.name} reaches`">
        <li v-for="part in app.services" :key="part.name">
          <span class="hg-stack-text">
            <strong>{{ part.name }}</strong>
            <span>{{ shortImage(part.image) }}, up to {{ memoryLabel(part.memoryLimitMb) }}</span>
            <span v-if="part.volumes.length"
              >Keeps {{ part.volumes.map((v) => v.purpose.toLowerCase()).join(', ') }}</span
            >
          </span>
        </li>
      </ul>
    </div>
    <figcaption>
      Hangar starts, updates, and stops these {{ (app.services?.length ?? 0) + 1 }} parts together.
      Only {{ app.name }} can reach the others, by name, on a network of their own.
    </figcaption>
  </figure>
</template>

<style scoped>
.hg-stack {
  display: grid;
  gap: var(--hg-space-3);
  margin: 0;
}
.hg-stack-chart {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr);
  align-items: center;
  gap: 0 var(--hg-space-6);
}
.hg-stack-app {
  position: relative;
  display: flex;
  align-items: center;
  gap: var(--hg-space-3);
  padding: var(--hg-space-3);
  border: 1px solid var(--hg-accent);
  border-radius: var(--hg-radius-sm);
  background: color-mix(in srgb, var(--hg-panel) 88%, transparent);
}
/* The course from the app to its parts' network. */
.hg-stack-app::after {
  content: '';
  position: absolute;
  left: 100%;
  top: 50%;
  width: var(--hg-space-6);
  border-top: 1px solid var(--hg-ink-muted);
}
.hg-stack-parts {
  position: relative;
  display: grid;
  gap: var(--hg-space-2);
  margin: 0;
  padding: var(--hg-space-3);
  list-style: none;
  border: 1px dashed var(--hg-glass-edge);
  border-radius: var(--hg-radius-sm);
}
.hg-stack-parts > li {
  padding: var(--hg-space-2) var(--hg-space-3);
  border: 1px solid var(--hg-line);
  border-radius: var(--hg-radius-sm);
  background: color-mix(in srgb, var(--hg-panel) 80%, transparent);
}
.hg-stack-text {
  display: grid;
  gap: 0.1rem;
  min-width: 0;
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
  overflow-wrap: anywhere;
}
.hg-stack-text strong {
  font-size: var(--hg-size-sm);
  color: var(--hg-ink);
}
figcaption {
  max-width: 65ch;
  font-size: var(--hg-size-sm);
  color: var(--hg-ink-muted);
  line-height: 1.55;
}
@media (max-width: 36rem) {
  .hg-stack-chart {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--hg-space-5) 0;
  }
  .hg-stack-app::after {
    left: 50%;
    top: 100%;
    width: 0;
    height: var(--hg-space-5);
    border-top: 0;
    border-left: 1px solid var(--hg-ink-muted);
  }
}
</style>
