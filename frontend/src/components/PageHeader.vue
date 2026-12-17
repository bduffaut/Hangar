<script setup lang="ts">
// The top of every page: breadcrumbs on a detail page, the title, one line saying what the page is
// for, and the page's actions on the right (below the title on phones), with at most one primary
// (D94). Slots: `before` (above the title), `meta` (readings under the context line), `actions`.
// `as="p"` for a page whose content brings its own h1, like the Guide. `help` names the page's
// topic in docs/manual/help: an Info link beside the title opens it in the help panel.
import { crumbCopy, helpCopy } from '@hangar/shared'
import { onBeforeUnmount, watchEffect } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import { useHelp } from '../composables/useHelp.ts'

export interface Crumb {
  label: string
  to: RouteLocationRaw
}
const props = withDefaults(
  defineProps<{
    title: string
    subtitle?: string
    as?: 'h1' | 'p'
    crumbs?: Crumb[]
    help?: string
  }>(),
  { subtitle: undefined, as: 'h1', crumbs: undefined, help: undefined },
)

const helpPanel = useHelp()
watchEffect(() => helpPanel.setPage(props.help ?? null, props.title))
onBeforeUnmount(() => helpPanel.setPage(null, null))
function openHelp(event: MouseEvent) {
  helpPanel.show('page', event.currentTarget)
}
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
      <div class="hg-page-title-row">
        <component :is="as" class="hg-page-title">{{ title }}</component>
        <button
          v-if="help"
          type="button"
          class="hg-page-info"
          :aria-label="helpCopy.infoLabel(title)"
          aria-controls="hg-help"
          :aria-expanded="helpPanel.open.value && helpPanel.view.value === 'page'"
          @click="openHelp"
        >
          {{ helpCopy.info }}
        </button>
      </div>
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
.hg-page-title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--hg-space-1) var(--hg-space-3);
}
.hg-page-info {
  display: inline-flex;
  align-items: center;
  min-height: 2.75rem;
  padding: 0 var(--hg-space-1);
  border: 0;
  background: transparent;
  color: var(--hg-accent);
  font: inherit;
  font-size: var(--hg-size-sm);
  font-weight: var(--hg-weight-medium);
  text-decoration: underline;
  text-underline-offset: 0.2em;
  cursor: pointer;
}
.hg-page-info:hover {
  color: var(--hg-ink);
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
  color: var(--hg-ink-muted);
}
.hg-crumbs a {
  display: inline-flex;
  align-items: center;
  min-height: 1.5rem;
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
  overflow-wrap: break-word;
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
