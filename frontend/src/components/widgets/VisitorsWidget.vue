<script setup lang="ts">
import { dashboardCopy, type ProjectVisitorsView } from '@hangar/shared'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { api } from '../../api/client.ts'
import type { DashboardWidgetProps } from '../../dashboard/index.ts'
import { useSessionStore } from '../../stores/session.ts'
import { BaseSkeleton } from '../../ui/index.ts'

// Visitors across your public sites over the last 7 days: the total, how it compares with the
// week before, a bar per day, and each site's share. Asked of each site whose visits Hangar counts
// (Umami, D59); refreshed every few minutes while the home screen is open.
const props = defineProps<DashboardWidgetProps>()
const copy = dashboardCopy.visitors
const session = useSessionStore()

const tracked = computed(() => props.data.projects.value.filter((p) => p.visitorsTracked))
const views = ref<{ id: string; name: string; view: ProjectVisitorsView }[] | null>(null)

async function load() {
  const sites = tracked.value
  const answers = await Promise.all(
    sites.map((p) =>
      api('projectVisitors', { params: { id: p.id }, query: { range: '7d' } })
        .then((view) => ({ id: p.id, name: p.name, view }))
        .catch(() => null),
    ),
  )
  views.value = answers.filter((a): a is NonNullable<typeof a> => !!a && a.view.tracked)
}

let timer: ReturnType<typeof setInterval> | null = null
onMounted(() => {
  void load()
  timer = setInterval(() => void load(), 5 * 60_000)
})
onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
})
watch(
  () => tracked.value.map((p) => p.id).join(),
  () => void load(),
)

const total = computed(() => (views.value ?? []).reduce((n, s) => n + s.view.totals.visitors, 0))
const before = computed(() => (views.value ?? []).reduce((n, s) => n + s.view.previous.visitors, 0))
const now = computed(() => (views.value ?? []).reduce((n, s) => n + s.view.now, 0))
const change = computed(() => {
  if (before.value === 0) return null
  return Math.round(((total.value - before.value) / before.value) * 100)
})

/** Visitors per day, summed over every site, oldest first. */
const days = computed(() => {
  const byDay = new Map<string, number>()
  for (const site of views.value ?? []) {
    for (const point of site.view.series) {
      const day = point.at.slice(0, 10)
      byDay.set(day, (byDay.get(day) ?? 0) + point.visitors)
    }
  }
  return [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b))
})
const dayMax = computed(() => Math.max(1, ...days.value.map(([, n]) => n)))
const weekday = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'short' })

const sites = computed(() =>
  [...(views.value ?? [])].sort((a, b) => b.view.totals.visitors - a.view.totals.visitors),
)
const siteMax = computed(() => Math.max(1, ...sites.value.map((s) => s.view.totals.visitors)))
const count = (n: number) => n.toLocaleString()
</script>

<template>
  <div class="hg-visitors">
    <div v-if="views === null && tracked.length > 0" class="hg-visitors-loading" aria-busy="true">
      <BaseSkeleton height="3rem" width="8rem" />
      <BaseSkeleton height="4rem" />
    </div>
    <div v-else-if="!views || views.length === 0" class="hg-visitors-empty">
      <p>{{ copy.empty }}</p>
      <RouterLink
        v-if="session.isAdmin"
        :to="{ name: 'settings', params: { section: 'visitors' } }"
        >{{ copy.setUp }}</RouterLink
      >
    </div>
    <template v-else>
      <div class="hg-visitors-head">
        <p class="hg-visitors-total">
          <span class="hg-display">{{ count(total) }}</span>
          <span class="hg-muted">{{ copy.week }}</span>
        </p>
        <dl class="hg-visitors-facts">
          <div v-if="change !== null">
            <dt>{{ copy.change }}</dt>
            <dd :class="change >= 0 ? 'is-up' : 'is-down'">
              {{ change >= 0 ? '+' : '' }}{{ change }}%
            </dd>
          </div>
          <div>
            <dt>{{ copy.now }}</dt>
            <dd>{{ count(now) }}</dd>
          </div>
        </dl>
      </div>
      <figure
        class="hg-visitors-days"
        role="img"
        :aria-label="days.map(([day, n]) => `${weekday(day)}: ${count(n)} visitors`).join(', ')"
      >
        <span v-for="[day, n] in days" :key="day" :title="`${weekday(day)}: ${count(n)}`">
          <i :style="{ height: `${Math.max(3, (n / dayMax) * 100)}%` }" />
          <small aria-hidden="true">{{ weekday(day).charAt(0) }}</small>
        </span>
      </figure>
      <ol class="hg-visitors-sites">
        <li v-for="site in sites" :key="site.id">
          <RouterLink :to="{ name: 'project', params: { name: site.name, tab: 'visitors' } }">
            <span class="hg-visitors-name">{{ site.name }}</span>
            <span class="hg-visitors-bar" aria-hidden="true"
              ><i :style="{ width: `${(site.view.totals.visitors / siteMax) * 100}%` }"
            /></span>
            <span class="hg-visitors-count">{{ count(site.view.totals.visitors) }}</span>
          </RouterLink>
        </li>
      </ol>
    </template>
  </div>
</template>

<style scoped>
.hg-visitors {
  display: grid;
  gap: var(--hg-space-4);
  padding: var(--hg-space-1) var(--hg-widget-inset, var(--hg-space-4)) var(--hg-space-4);
  font-size: var(--hg-size-sm);
}
.hg-visitors-loading {
  display: grid;
  gap: var(--hg-space-3);
}
.hg-visitors-empty {
  display: grid;
  gap: var(--hg-space-2);
  justify-items: start;
  color: var(--hg-ink-muted);
}
.hg-visitors-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: var(--hg-space-3) var(--hg-space-5);
}
.hg-visitors-total {
  display: grid;
  gap: var(--hg-space-1);
  font-size: var(--hg-size-base);
}
.hg-visitors-total .hg-display {
  font-size: var(--hg-size-xxxl);
}
.hg-visitors-facts {
  margin: 0;
  display: flex;
  gap: var(--hg-space-5);
}
.hg-visitors-facts div {
  display: grid;
  gap: 0.1rem;
}
.hg-visitors-facts dt {
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
}
.hg-visitors-facts dd {
  margin: 0;
  font-family: var(--hg-display);
  font-weight: var(--hg-weight-semibold);
  font-size: var(--hg-size-lg);
}
.hg-visitors-facts .is-up {
  color: var(--hg-status-ready);
}
.hg-visitors-facts .is-down {
  color: var(--hg-caution);
}
.hg-visitors-days {
  margin: 0;
  display: flex;
  gap: var(--hg-space-1);
  height: 4.5rem;
}
.hg-visitors-days span {
  flex: 1;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  align-items: stretch;
  gap: var(--hg-space-1);
}
.hg-visitors-days i {
  display: block;
  background: color-mix(in srgb, var(--hg-link) 70%, transparent);
  border-radius: 1px 1px 0 0;
}
.hg-visitors-days span:last-child i {
  background: var(--hg-link);
}
.hg-visitors-days small {
  text-align: center;
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
  line-height: 1;
}
.hg-visitors-sites {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  border-top: 1px solid var(--hg-glass-edge);
}
.hg-visitors-sites a {
  display: grid;
  grid-template-columns: minmax(5rem, 9rem) 1fr auto;
  align-items: center;
  gap: var(--hg-space-3);
  padding: var(--hg-space-2) 0;
  color: var(--hg-ink);
  text-decoration: none;
  border-bottom: 1px solid color-mix(in srgb, var(--hg-glass-edge) 60%, transparent);
}
.hg-visitors-sites a:hover .hg-visitors-name {
  text-decoration-color: currentColor;
}
.hg-visitors-name {
  text-decoration: underline transparent;
  text-underline-offset: 0.2em;
  transition: text-decoration-color var(--hg-motion-fast) var(--hg-motion-easing);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hg-visitors-bar {
  height: 4px;
  background: color-mix(in srgb, var(--hg-line) 60%, transparent);
}
.hg-visitors-bar i {
  display: block;
  height: 100%;
  background: var(--hg-link);
}
.hg-visitors-count {
  min-width: 3ch;
  text-align: right;
  font-variant-numeric: tabular-nums;
}
</style>
