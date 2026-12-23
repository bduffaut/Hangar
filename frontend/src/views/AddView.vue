<script setup lang="ts">
import { addCopy } from '@hangar/shared'
import { computed } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import PageHeader from '../components/PageHeader.vue'
import { COMPOSE_SYMBOL, IMAGE_SYMBOL, MOVE_SYMBOL } from '../components/apps/catalog.ts'
import { useDocumentTitle } from '../composables/useDocumentTitle.ts'
import { useSessionStore } from '../stores/session.ts'
import { BaseIcon, type IconName } from '../ui/index.ts'

// Add an app (D94): the one way in. Two common choices as large cards, and the rest under
// Advanced, so a first-time visitor sees two options instead of six.
useDocumentTitle(addCopy.title)
const session = useSessionStore()

interface Choice {
  title: string
  body: string
  action: string
  icon: IconName
  to: RouteLocationRaw
  tour: string
}
const choices: Choice[] = [
  {
    ...addCopy.choices.github,
    icon: 'github',
    to: { name: 'publish' },
    tour: 'add-github',
  },
  {
    ...addCopy.choices.catalog,
    icon: 'grid',
    to: { name: 'apps' },
    tour: 'add-catalog',
  },
]

interface More {
  title: string
  body: string
  symbol?: string
  icon?: IconName
  to: RouteLocationRaw
}
const more = computed<More[]>(() => {
  const list: More[] = []
  if (session.isAdmin) {
    list.push(
      {
        ...addCopy.more.image,
        symbol: IMAGE_SYMBOL,
        to: { name: 'app-install', params: { id: 'image' } },
      },
      { ...addCopy.more.compose, symbol: COMPOSE_SYMBOL, to: { name: 'compose-import' } },
      { ...addCopy.more.move, symbol: MOVE_SYMBOL, to: { name: 'move-import' } },
    )
  }
  list.push({ ...addCopy.more.manual, icon: 'settings', to: { name: 'new-project' } })
  return list
})
</script>

<template>
  <PageHeader help="add-an-app" :title="addCopy.title" :subtitle="addCopy.subtitle" />

  <ul class="hg-add-choices">
    <li v-for="choice in choices" :key="choice.title">
      <RouterLink :to="choice.to" class="hg-add-choice hg-press" :data-tour="choice.tour">
        <span class="hg-add-icon" aria-hidden="true"
          ><BaseIcon :name="choice.icon" :size="24"
        /></span>
        <span class="hg-add-title">{{ choice.title }}</span>
        <span class="hg-add-body">{{ choice.body }}</span>
        <span class="hg-add-action" aria-hidden="true"
          >{{ choice.action }} <BaseIcon name="forward" :size="16"
        /></span>
      </RouterLink>
    </li>
  </ul>

  <section class="hg-add-more" aria-labelledby="add-advanced">
    <h2 id="add-advanced" class="hg-add-more-title">{{ addCopy.advanced }}</h2>
    <p class="hg-muted">{{ addCopy.advancedBody }}</p>
    <ul class="hg-add-list">
      <li v-for="item in more" :key="item.title">
        <RouterLink :to="item.to" class="hg-add-row hg-press">
          <svg v-if="item.symbol" class="hg-add-symbol" viewBox="0 0 24 24" aria-hidden="true">
            <path :d="item.symbol" />
          </svg>
          <BaseIcon v-else-if="item.icon" :name="item.icon" :size="20" class="hg-add-symbol" />
          <span class="hg-add-row-text">
            <span class="hg-add-row-title">{{ item.title }}</span>
            <span class="hg-muted">{{ item.body }}</span>
          </span>
          <BaseIcon name="chevron" :size="16" class="hg-add-chevron" />
        </RouterLink>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.hg-add-choices {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(18rem, 1fr));
  gap: var(--hg-space-4);
  max-width: 56rem;
  margin: 0;
  padding: 0;
  list-style: none;
}
.hg-add-choice {
  --hg-press: 0.985;
  display: grid;
  gap: var(--hg-space-2);
  height: 100%;
  padding: var(--hg-space-5);
  border: 1px solid var(--hg-line);
  border-radius: var(--hg-radius-lg);
  background: var(--hg-panel);
  box-shadow: var(--hg-shadow-1);
  color: var(--hg-ink);
  text-decoration: none;
  transition:
    border-color var(--hg-motion-fast) var(--hg-motion-easing),
    box-shadow var(--hg-motion-fast) var(--hg-motion-easing),
    scale var(--hg-motion-snap) var(--hg-motion-spring);
}
.hg-add-choice:hover {
  border-color: var(--hg-accent);
  box-shadow: var(--hg-shadow-2);
}
.hg-add-icon {
  display: grid;
  place-items: center;
  width: 2.75rem;
  height: 2.75rem;
  margin-bottom: var(--hg-space-2);
  border-radius: var(--hg-radius-md);
  background: color-mix(in srgb, var(--hg-accent) 12%, transparent);
  color: var(--hg-accent);
}
.hg-add-title {
  font-size: var(--hg-size-lg);
  font-weight: var(--hg-weight-semibold);
  line-height: var(--hg-lh-tight);
}
.hg-add-body {
  color: var(--hg-ink-muted);
}
.hg-add-action {
  display: inline-flex;
  align-items: center;
  gap: var(--hg-space-1);
  margin-top: var(--hg-space-2);
  color: var(--hg-link);
  font-weight: var(--hg-weight-medium);
}

.hg-add-more {
  display: grid;
  gap: var(--hg-space-2);
  max-width: 56rem;
  margin-top: var(--hg-space-7);
}
.hg-add-more-title {
  font-size: var(--hg-size-lg);
}
.hg-add-list {
  display: grid;
  margin: var(--hg-space-2) 0 0;
  padding: 0;
  list-style: none;
  border: 1px solid var(--hg-line);
  border-radius: var(--hg-radius-lg);
  background: var(--hg-panel);
  overflow: hidden;
}
.hg-add-list li + li {
  border-top: 1px solid var(--hg-line);
}
.hg-add-row {
  --hg-press: 0.985;
  display: flex;
  align-items: center;
  gap: var(--hg-space-4);
  min-height: 3.5rem;
  padding: var(--hg-space-3) var(--hg-space-4);
  color: var(--hg-ink);
  text-decoration: none;
}
.hg-add-row:hover {
  background: var(--hg-raised);
}
.hg-add-symbol {
  flex: none;
  width: 1.25rem;
  height: 1.25rem;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
  color: var(--hg-ink-muted);
}
.hg-add-row-text {
  display: grid;
  min-width: 0;
}
.hg-add-row-title {
  font-weight: var(--hg-weight-medium);
}
.hg-add-chevron {
  transform: rotate(-90deg);
  margin-left: auto;
  flex: none;
  color: var(--hg-ink-muted);
}
</style>
