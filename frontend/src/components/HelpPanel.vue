<script setup lang="ts">
// The help panel (D94, D108): it slides over the page from the right, and back out. On narrow
// screens the page behind it is dimmed; on wide ones it stays usable, so a tutorial can be followed
// step by step. It shows the current page's short help (docs/manual/help) with a link into the Guide, or the tutorials, which
// are short walkthroughs with a tick per step. Escape closes it and gives focus back.
import { helpCopy, tutorials as allTutorials } from '@hangar/shared'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useHelp } from '../composables/useHelp.ts'
import type { HelpTopic } from '../lib/help.ts'
import { useSessionStore } from '../stores/session.ts'
import { BaseButton, BaseIcon } from '../ui/index.ts'

const help = useHelp()
const route = useRoute()
const router = useRouter()
const session = useSessionStore()
const base = router.resolve({ name: 'guide' }).path.replace(/\/$/, '')
// AppShell mounts this the first time the panel opens, and the snippets and their Markdown reader
// load with it, so the first page of the dashboard doesn't carry them.
const topics = ref<Map<string, HelpTopic>>(new Map())
const ready = ref(false)
onMounted(async () => {
  const { helpTopics } = await import('../lib/help.ts')
  topics.value = helpTopics(base)
  ready.value = true
  if (help.takeFocus()) void focusHeading()
})

const topic = computed(() => (help.pageTopic.value ? topics.value.get(help.pageTopic.value) : null))
const tutorials = computed(() => allTutorials.filter((t) => !t.admin || session.isAdmin))
const tutorial = computed(() => tutorials.value.find((t) => t.id === help.view.value) ?? null)
const onPage = computed(() => help.view.value === 'page')

const heading = ref<HTMLElement | null>(null)
async function focusHeading() {
  await nextTick()
  // Without scrolling to it: the panel is still on its way in.
  heading.value?.focus({ preventScroll: true })
}
watch(help.view, () => void focusHeading())
// Opened again: the first time, the heading is there once the help is read.
watch(help.open, (open) => {
  if (open && ready.value && help.takeFocus()) void focusHeading()
})
/** Tutorials are to the right of the page's help, and one tutorial further right. */
const depth = (view: string) => (view === 'page' ? 0 : view === 'tutorials' ? 1 : 2)
const from = ref(0)
watch(help.view, (now, was) => (from.value = Math.sign(depth(now) - depth(was))))

// A new page shows its own help, unless a tutorial is being followed.
watch(
  () => route.name,
  () => {
    if (help.view.value === 'tutorials') help.view.value = 'page'
  },
)

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && help.open.value) {
    const target = e.target as HTMLElement | null
    // Dialogs and menus handle their own Escape.
    if (target?.closest('[role="dialog"]:not(.hg-help), [role="menu"]')) return
    help.close()
  }
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))

const doneCount = (id: string, total: number) => Math.min(help.done.value[id]?.length ?? 0, total)
const isHere = (to: { name: string } | undefined) => !!to && route.name === to.name
</script>

<template>
  <Transition name="hg-fade" appear>
    <div v-if="help.open.value" class="hg-help-scrim" aria-hidden="true" @click="help.close()" />
  </Transition>
  <Transition name="hg-side" appear>
    <aside v-if="help.open.value" id="hg-help" class="hg-help" :aria-label="helpCopy.open">
      <div class="hg-help-head">
        <div class="hg-help-switch" role="group" :aria-label="helpCopy.open">
          <button
            type="button"
            :aria-pressed="onPage"
            :class="{ 'is-on': onPage }"
            @click="help.view.value = 'page'"
          >
            {{ helpCopy.pageHelp }}
          </button>
          <button
            type="button"
            :aria-pressed="!onPage"
            :class="{ 'is-on': !onPage }"
            @click="help.view.value = 'tutorials'"
          >
            {{ helpCopy.tutorials }}
          </button>
        </div>
        <button
          type="button"
          class="hg-help-close"
          :aria-label="helpCopy.close"
          @click="help.close()"
        >
          <BaseIcon name="x" :size="20" />
        </button>
      </div>

      <div
        :key="help.view.value"
        class="hg-help-body"
        :class="{ 'hg-swap': from }"
        :style="{ '--hg-from': from }"
      >
        <!-- The page's own help. -->
        <template v-if="onPage">
          <template v-if="topic">
            <h2 ref="heading" tabindex="-1" class="hg-help-title">{{ topic.title }}</h2>
            <!-- eslint-disable-next-line vue/no-v-html -- our own markdown, from the repository -->
            <div class="hg-help-prose" v-html="topic.html" />
            <RouterLink
              v-if="topic.more"
              class="hg-help-more"
              :to="{ name: 'guide', params: { slug: topic.more.slug }, hash: topic.more.hash }"
            >
              <BaseIcon name="book" :size="18" />
              {{ helpCopy.readMore }}
            </RouterLink>
          </template>
          <template v-else-if="ready">
            <h2 ref="heading" tabindex="-1" class="hg-help-title">
              {{ help.pageTitle.value ?? helpCopy.open }}
            </h2>
            <p>{{ helpCopy.noTopic }}</p>
            <RouterLink class="hg-help-more" :to="{ name: 'guide' }">
              <BaseIcon name="book" :size="18" />
              {{ helpCopy.readMore }}
            </RouterLink>
          </template>
        </template>

        <!-- One tutorial, step by step. -->
        <template v-else-if="tutorial">
          <button type="button" class="hg-help-back" @click="help.view.value = 'tutorials'">
            <BaseIcon name="chevron" :size="16" class="hg-help-back-icon" />
            {{ helpCopy.allTutorials }}
          </button>
          <h2 ref="heading" tabindex="-1" class="hg-help-title">{{ tutorial.title }}</h2>
          <p class="hg-muted">{{ tutorial.body }}</p>
          <p class="hg-help-progress" role="status">
            {{
              doneCount(tutorial.id, tutorial.steps.length) === tutorial.steps.length
                ? helpCopy.finished
                : helpCopy.progress(
                    doneCount(tutorial.id, tutorial.steps.length),
                    tutorial.steps.length,
                  )
            }}
          </p>
          <ol class="hg-help-steps">
            <li
              v-for="(step, i) in tutorial.steps"
              :key="i"
              :class="{ 'is-done': help.isDone(tutorial.id, i), 'is-here': isHere(step.to) }"
            >
              <label class="hg-help-step">
                <input
                  type="checkbox"
                  :checked="help.isDone(tutorial.id, i)"
                  @change="help.mark(tutorial.id, i, ($event.target as HTMLInputElement).checked)"
                />
                <span>{{ step.text }}</span>
              </label>
              <RouterLink
                v-if="step.to && !isHere(step.to)"
                class="hg-help-go"
                :to="{ name: step.to.name, params: step.to.params }"
              >
                {{ helpCopy.go }}
                <span class="hg-visually-hidden">: {{ step.text }}</span>
              </RouterLink>
            </li>
          </ol>
          <BaseButton
            v-if="doneCount(tutorial.id, tutorial.steps.length) > 0"
            variant="ghost"
            size="sm"
            :label="helpCopy.startOver"
            @click="help.reset(tutorial.id)"
          />
        </template>

        <!-- The list of tutorials. -->
        <template v-else>
          <h2 ref="heading" tabindex="-1" class="hg-help-title">{{ helpCopy.tutorials }}</h2>
          <p class="hg-muted">{{ helpCopy.tutorialsIntro }}</p>
          <ul class="hg-help-list">
            <li v-for="t in tutorials" :key="t.id">
              <button type="button" class="hg-help-card" @click="help.view.value = t.id">
                <span class="hg-help-card-title">{{ t.title }}</span>
                <span class="hg-muted">{{ t.body }}</span>
                <span v-if="doneCount(t.id, t.steps.length)" class="hg-help-card-meta">
                  {{ helpCopy.progress(doneCount(t.id, t.steps.length), t.steps.length) }}
                </span>
              </button>
            </li>
          </ul>
        </template>
      </div>
    </aside>
  </Transition>
</template>

<style scoped>
.hg-help {
  position: fixed;
  inset: 0 0 0 auto;
  z-index: 40;
  width: min(var(--hg-width-help), 100vw);
  display: flex;
  flex-direction: column;
  background: var(--hg-panel);
  border-left: 1px solid var(--hg-line);
  box-shadow: var(--hg-shadow-3);
}
.hg-help-scrim {
  display: none;
}
.hg-help-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--hg-space-2);
  padding: var(--hg-space-3) var(--hg-space-4);
  border-bottom: 1px solid var(--hg-line);
}
.hg-help-switch {
  display: inline-flex;
  padding: 2px;
  gap: 2px;
  border: 1px solid var(--hg-line);
  border-radius: var(--hg-radius-md);
  background: var(--hg-canvas);
}
.hg-help-switch button {
  min-height: var(--hg-control-small);
  padding: 0 var(--hg-space-3);
  border: 0;
  border-radius: var(--hg-radius-sm);
  background: transparent;
  color: var(--hg-ink-muted);
  font: inherit;
  font-size: var(--hg-size-sm);
  cursor: pointer;
}
.hg-help-switch button.is-on {
  background: var(--hg-panel);
  color: var(--hg-ink);
  font-weight: var(--hg-weight-medium);
  box-shadow: var(--hg-shadow-1);
}
.hg-help-close {
  --hg-press: 0.92;
  display: grid;
  place-items: center;
  width: 2.75rem;
  height: 2.75rem;
  border: 0;
  border-radius: var(--hg-radius-sm);
  background: transparent;
  color: var(--hg-ink-muted);
  cursor: pointer;
}
.hg-help-close:hover,
.hg-help-switch button:hover {
  color: var(--hg-ink);
  background: var(--hg-raised);
}
.hg-help-body {
  flex: 1;
  overflow-y: auto;
  padding: var(--hg-space-5) var(--hg-space-4) var(--hg-space-6);
  display: grid;
  align-content: start;
  gap: var(--hg-space-3);
}
.hg-help-title {
  margin: 0;
  font-size: var(--hg-size-lg);
  font-weight: var(--hg-weight-semibold);
  outline: none;
}
.hg-help-prose :deep(p),
.hg-help-prose :deep(ul),
.hg-help-prose :deep(ol) {
  margin: 0 0 var(--hg-space-3);
}
.hg-help-prose :deep(ul),
.hg-help-prose :deep(ol) {
  padding-left: var(--hg-space-5);
}
.hg-help-prose :deep(li + li) {
  margin-top: var(--hg-space-2);
}
.hg-help-more,
.hg-help-go {
  display: inline-flex;
  align-items: center;
  gap: var(--hg-space-2);
  min-height: 2.75rem;
  color: var(--hg-accent);
  font-weight: var(--hg-weight-medium);
}
.hg-help-back {
  justify-self: start;
  display: inline-flex;
  align-items: center;
  gap: var(--hg-space-1);
  min-height: 2.75rem;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--hg-accent);
  font: inherit;
  cursor: pointer;
}
.hg-help-back-icon {
  transform: rotate(90deg);
}
.hg-help-progress {
  margin: 0;
  font-size: var(--hg-size-sm);
  color: var(--hg-ink-muted);
}
.hg-help-steps {
  display: grid;
  gap: var(--hg-space-2);
  margin: 0;
  padding: 0;
  list-style: none;
  counter-reset: step;
}
.hg-help-steps li {
  display: grid;
  gap: var(--hg-space-1);
  padding: var(--hg-space-3);
  border: 1px solid var(--hg-line);
  border-radius: var(--hg-radius-md);
}
.hg-help-steps li.is-here {
  border-color: var(--hg-accent);
}
.hg-help-steps li.is-done .hg-help-step span {
  color: var(--hg-ink-muted);
  text-decoration: line-through;
}
.hg-help-step {
  display: flex;
  align-items: flex-start;
  gap: var(--hg-space-3);
  cursor: pointer;
}
.hg-help-step input {
  flex: none;
  width: 1.25rem;
  height: 1.25rem;
  margin-top: 0.15rem;
  accent-color: var(--hg-accent);
}
.hg-help-go {
  min-height: 2.25rem;
  margin-left: calc(1.25rem + var(--hg-space-3));
}
.hg-help-list {
  display: grid;
  gap: var(--hg-space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}
.hg-help-card {
  --hg-press: 0.985;
  display: grid;
  gap: var(--hg-space-1);
  width: 100%;
  padding: var(--hg-space-3) var(--hg-space-4);
  border: 1px solid var(--hg-line);
  border-radius: var(--hg-radius-md);
  background: var(--hg-panel);
  color: var(--hg-ink);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.hg-help-card:hover {
  border-color: var(--hg-ink-muted);
}
.hg-help-card-title {
  font-weight: var(--hg-weight-semibold);
}
.hg-help-card-meta {
  font-size: var(--hg-size-sm);
  color: var(--hg-accent);
}

/* Narrower screens: it covers most of the page, which is dimmed behind it. */
@media (max-width: 80rem) {
  .hg-help-scrim {
    display: block;
    position: fixed;
    inset: 0;
    z-index: 39;
    background: var(--hg-scrim, color-mix(in srgb, var(--hg-canvas) 60%, transparent));
  }
}
</style>
