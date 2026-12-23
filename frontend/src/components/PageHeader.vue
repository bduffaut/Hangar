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
import { BaseIcon } from '../ui/index.ts'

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
  <header class="hg-page-header" :class="{ 'has-actions': $slots.actions }">
    <div v-if="crumbs?.length || $slots.before" class="hg-page-before">
      <nav v-if="crumbs?.length" class="hg-crumbs" :aria-label="crumbCopy.label">
        <ol>
          <li v-for="crumb in crumbs" :key="crumb.label">
            <RouterLink :to="crumb.to">{{ crumb.label }}</RouterLink>
          </li>
          <li aria-current="page">{{ title }}</li>
        </ol>
      </nav>
      <slot name="before" />
    </div>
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
        <BaseIcon name="info" :size="16" />
        {{ helpCopy.info }}
      </button>
    </div>
    <div v-if="subtitle || $slots.meta" class="hg-page-under">
      <p v-if="subtitle" class="hg-page-context">{{ subtitle }}</p>
      <div v-if="$slots.meta" class="hg-page-meta"><slot name="meta" /></div>
    </div>
    <div v-if="$slots.actions" class="hg-page-actions"><slot name="actions" /></div>
  </header>
</template>

<style scoped>
/* The actions sit on the title's own line, whatever is above or below it. */
.hg-page-header {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-areas: 'before' 'title' 'under' 'actions';
  gap: var(--hg-space-2) var(--hg-space-5);
  margin-bottom: var(--hg-space-6);
}
.hg-page-header.has-actions {
  grid-template-columns: minmax(0, 1fr) auto;
  grid-template-areas: 'before before' 'title actions' 'under under';
}
.hg-page-before {
  grid-area: before;
  min-width: 0;
}
.hg-page-title-row {
  grid-area: title;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 var(--hg-space-2);
  min-width: 0;
  min-height: 2.5rem;
}
/* Quiet: help is there when wanted, and the accent is kept for what to do next. */
.hg-page-info {
  display: inline-flex;
  align-items: center;
  gap: var(--hg-space-1);
  min-height: 2rem;
  padding: 0 var(--hg-space-2);
  border: 0;
  border-radius: var(--hg-radius-md);
  background: transparent;
  color: var(--hg-ink-muted);
  font: inherit;
  font-size: var(--hg-size-sm);
  cursor: pointer;
  transition:
    color var(--hg-motion-fast) var(--hg-motion-easing),
    background-color var(--hg-motion-fast) var(--hg-motion-easing),
    scale var(--hg-motion-snap) var(--hg-motion-spring);
}
.hg-page-info:hover,
.hg-page-info[aria-expanded='true'] {
  color: var(--hg-ink);
  background: var(--hg-raised);
}
@media (any-pointer: coarse) {
  .hg-page-info {
    min-height: 2.75rem;
  }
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
.hg-page-title {
  font-family: var(--hg-display);
  font-weight: var(--hg-weight-semibold);
  font-size: clamp(var(--hg-size-xxl), 1.5rem + 2vw, var(--hg-size-xxxl));
  line-height: var(--hg-lh-display);
  letter-spacing: -0.01em;
  min-width: 0;
  overflow-wrap: anywhere;
}
.hg-page-context {
  max-width: 65ch;
  color: var(--hg-ink-muted);
  font-size: var(--hg-size-base);
}
.hg-page-under {
  grid-area: under;
  display: grid;
  gap: var(--hg-space-3);
  min-width: 0;
}
.hg-page-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--hg-space-2) var(--hg-space-4);
}
.hg-page-actions {
  grid-area: actions;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--hg-space-2);
}
@media (max-width: 52rem) {
  .hg-page-header.has-actions {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas: 'before' 'title' 'under' 'actions';
  }
  .hg-page-actions {
    margin-top: var(--hg-space-2);
  }
}
@media (max-width: 44rem) {
  .hg-page-header {
    margin-bottom: var(--hg-space-5);
  }
}
</style>
