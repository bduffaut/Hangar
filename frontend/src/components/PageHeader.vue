<script setup lang="ts">
// The top of every page: breadcrumbs on a detail page, the title, one line saying what the page is
// for, and the page's actions on the right (below the title on phones), with at most one primary
// (D94). Slots: `before` (above the title), `meta` (readings under the context line), `actions`.
// `as="p"` for a page whose content brings its own h1, like the Guide.
import { crumbCopy } from '@hangar/shared'
import type { RouteLocationRaw } from 'vue-router'

export interface Crumb {
  label: string
  to: RouteLocationRaw
}
withDefaults(
  defineProps<{ title: string; subtitle?: string; as?: 'h1' | 'p'; crumbs?: Crumb[] }>(),
  { subtitle: undefined, as: 'h1', crumbs: undefined },
)
</script>

<template>
  <header class="hg-page-header">
    <div class="hg-page-heading">
      <nav v-if="crumbs?.length" class="hg-crumbs" :aria-label="crumbCopy.label">
        <ol>
          <li v-for="crumb in crumbs" :key="crumb.label">
            <RouterLink :to="crumb.to">{{ crumb.label }}</RouterLink>
          </li>
          <li aria-current="page">{{ title }}</li>
        </ol>
      </nav>
      <slot name="before" />
      <component :is="as" class="hg-page-title">{{ title }}</component>
      <p v-if="subtitle" class="hg-page-context">{{ subtitle }}</p>
      <div v-if="$slots.meta" class="hg-page-meta"><slot name="meta" /></div>
    </div>
    <div v-if="$slots.actions" class="hg-page-actions"><slot name="actions" /></div>
  </header>
</template>

<style scoped>
.hg-page-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: var(--hg-space-4) var(--hg-space-6);
  margin-bottom: var(--hg-space-6);
  padding-top: var(--hg-space-3);
}
.hg-crumbs ol {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--hg-space-1) var(--hg-space-2);
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: var(--hg-size-sm);
  color: var(--hg-ink-muted);
}
.hg-crumbs li {
  display: inline-flex;
  align-items: center;
  gap: var(--hg-space-2);
  min-width: 0;
}
.hg-crumbs li + li::before {
  content: '/';
  color: var(--hg-line-strong, var(--hg-ink-muted));
}
.hg-crumbs a {
  color: inherit;
  text-decoration: underline;
  text-underline-offset: 0.2em;
  text-decoration-color: color-mix(in srgb, currentColor 40%, transparent);
}
.hg-crumbs a:hover {
  color: var(--hg-ink);
}
.hg-crumbs [aria-current] {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 24ch;
}
.hg-page-heading {
  display: grid;
  gap: var(--hg-space-2);
  min-width: 0;
  flex: 1 1 24rem;
}
.hg-page-title {
  font-family: var(--hg-display);
  font-weight: var(--hg-weight-semibold);
  font-size: clamp(var(--hg-size-xxl), 1.5rem + 2vw, var(--hg-size-xxxl));
  line-height: var(--hg-lh-display);
  letter-spacing: -0.01em;
  overflow-wrap: anywhere;
}
.hg-page-context {
  max-width: 65ch;
  color: var(--hg-ink-muted);
  font-size: var(--hg-size-md);
}
.hg-page-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--hg-space-2) var(--hg-space-4);
  margin-top: var(--hg-space-1);
}
.hg-page-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--hg-space-2);
}
@media (max-width: 44rem) {
  .hg-page-header {
    margin-bottom: var(--hg-space-5);
    padding-top: var(--hg-space-2);
  }
}
</style>
