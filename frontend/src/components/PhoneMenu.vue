<script setup lang="ts">
// Phones: every place in Hangar, in its groups, in a sheet over the page. Drag it down, flick it,
// tap beside it or press Escape to put it away (lib/sheet.ts moves it). Your account, help and
// signing out are at the end, away from the places used every day.
import { helpCopy, menuCopy, navCopy } from '@hangar/shared'
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import { createSheet, type Sheet } from '../lib/sheet.ts'
import { BaseIcon, type IconName } from '../ui/index.ts'

export interface PhonePlace {
  key: string
  label: string
  icon: IconName
  to: RouteLocationRaw
  current: boolean
}
defineProps<{
  groups: { id: string; label?: string; items: PhonePlace[] }[]
  username: string
}>()
const emit = defineEmits<{ closed: []; help: []; signOut: [] }>()

const root = ref<HTMLElement | null>(null)
const scrim = ref<HTMLElement | null>(null)
const panel = ref<HTMLElement | null>(null)
const handle = ref<HTMLElement | null>(null)
const scroller = ref<HTMLElement | null>(null)
let sheet: Sheet | null = null
let opener: Element | null = null
/** What to do once the sheet is away, so nothing opens on top of it. */
let after: (() => void) | null = null

const close = () => sheet?.close()
function then(action: () => void) {
  after = action
  close()
}

onMounted(async () => {
  opener = document.activeElement
  document.documentElement.style.overflow = 'hidden'
  sheet = createSheet(panel.value!, {
    scrim: scrim.value!,
    scroller: scroller.value!,
    handle: handle.value!,
    onClosed: () => {
      emit('closed')
      after?.()
    },
  })
  sheet.open()
  await nextTick()
  panel.value?.focus({ preventScroll: true })
})
onBeforeUnmount(() => {
  document.documentElement.style.overflow = ''
  sheet?.destroy()
  if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true })
})

/** Keeps the keyboard inside while the sheet is open. */
function onKey(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.stopPropagation()
    return close()
  }
  if (event.key !== 'Tab' || !panel.value) return
  const stops = [...panel.value.querySelectorAll<HTMLElement>('a[href], button')]
  const first = stops[0]
  const last = stops.at(-1)
  const at = document.activeElement
  if (event.shiftKey && (at === first || at === panel.value)) {
    event.preventDefault()
    last?.focus()
  } else if (!event.shiftKey && at === last) {
    event.preventDefault()
    first?.focus()
  }
}
defineExpose({ close })
</script>

<template>
  <div ref="root" class="hg-phone-menu-layer" @keydown="onKey">
    <div ref="scrim" class="hg-phone-scrim" aria-hidden="true" @click="close" />
    <div
      id="hg-phone-menu"
      ref="panel"
      class="hg-phone-menu"
      role="dialog"
      aria-modal="true"
      tabindex="-1"
      :aria-label="menuCopy.title"
    >
      <div ref="handle" class="hg-phone-handle" aria-hidden="true" />
      <div ref="scroller" class="hg-phone-scroll">
        <nav :aria-label="menuCopy.title">
          <div v-for="group in groups" :key="group.id" class="hg-phone-group">
            <span v-if="group.label" class="hg-phone-heading">{{ group.label }}</span>
            <RouterLink
              v-for="item in group.items"
              :key="item.key"
              :to="item.to"
              class="hg-phone-item hg-press"
              :aria-current="item.current ? 'page' : undefined"
              @click="close"
            >
              <BaseIcon :name="item.icon" :size="20" />
              {{ item.label }}
            </RouterLink>
          </div>
        </nav>
        <div class="hg-phone-group">
          <span class="hg-phone-heading">{{ menuCopy.you }}</span>
          <RouterLink :to="{ name: 'account' }" class="hg-phone-item hg-press" @click="close">
            <BaseIcon name="user" :size="20" />
            <span class="hg-phone-name">{{ username }}</span>
          </RouterLink>
          <button type="button" class="hg-phone-item" @click="then(() => emit('help'))">
            <BaseIcon name="help" :size="20" />
            {{ helpCopy.open }}
          </button>
          <button type="button" class="hg-phone-item" @click="then(() => emit('signOut'))">
            <BaseIcon name="logout" :size="20" />
            {{ navCopy.signOut }}
          </button>
        </div>
        <button type="button" class="hg-phone-close" @click="close">{{ menuCopy.close }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* Movement comes from lib/sheet.ts, so nothing here has a transition of its own. */
.hg-phone-scrim {
  position: fixed;
  inset: 0;
  z-index: 30;
  background: var(--hg-scrim);
  opacity: 0;
}
.hg-phone-menu {
  position: fixed;
  inset: auto 0 0;
  z-index: 31;
  display: flex;
  flex-direction: column;
  max-height: calc(100dvh - env(safe-area-inset-top) - 2rem);
  border-top: 1px solid var(--hg-line);
  border-radius: var(--hg-radius-xl) var(--hg-radius-xl) 0 0;
  background: var(--hg-panel);
  transform: translate3d(0, 100%, 0);
  will-change: transform;
  outline: none;
}
/* Fills the gap when the sheet is pulled up past its top. */
.hg-phone-menu::after {
  content: '';
  position: absolute;
  inset: 100% 0 auto;
  height: 50vh;
  background: inherit;
  pointer-events: none;
}
.hg-phone-handle {
  flex: none;
  display: grid;
  place-items: center;
  height: 1.75rem;
  touch-action: none;
  cursor: grab;
}
.hg-phone-handle::before {
  content: '';
  width: 2.25rem;
  height: 5px;
  border-radius: var(--hg-radius-pill);
  background: color-mix(in srgb, var(--hg-ink-muted) 45%, transparent);
}
.hg-phone-scroll {
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 0 var(--hg-space-4) calc(var(--hg-space-4) + env(safe-area-inset-bottom));
}
/* Two places on a row, so the whole menu fits a phone without scrolling. */
.hg-phone-group {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 var(--hg-space-2);
  padding: var(--hg-space-2) 0;
}
.hg-phone-group:first-child {
  padding-top: 0;
}
nav + .hg-phone-group,
.hg-phone-group + .hg-phone-group {
  border-top: 1px solid var(--hg-line);
}
.hg-phone-heading {
  grid-column: 1 / -1;
  padding: var(--hg-space-1) var(--hg-space-3);
  color: var(--hg-ink-muted);
  font-size: var(--hg-size-sm);
  font-weight: var(--hg-weight-medium);
}
.hg-phone-item {
  display: flex;
  align-items: center;
  gap: var(--hg-space-3);
  min-height: 2.75rem;
  min-width: 0;
  padding: 0 var(--hg-space-3);
  border: 0;
  border-radius: var(--hg-radius-md);
  background: transparent;
  color: var(--hg-ink);
  font: inherit;
  text-align: left;
  text-decoration: none;
  cursor: pointer;
}
.hg-phone-item .hg-icon {
  flex: none;
  color: var(--hg-ink-muted);
}
.hg-phone-item:active {
  background: var(--hg-raised);
}
.hg-phone-item[aria-current='page'] {
  background: color-mix(in srgb, var(--hg-accent) 10%, transparent);
}
.hg-phone-item[aria-current='page'] .hg-icon {
  color: var(--hg-accent);
}
.hg-phone-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hg-phone-close {
  width: 100%;
  min-height: 2.75rem;
  margin-top: var(--hg-space-2);
  border: 1px solid var(--hg-line);
  border-radius: var(--hg-radius-md);
  background: var(--hg-raised);
  color: var(--hg-ink);
  font: inherit;
  font-weight: var(--hg-weight-medium);
  cursor: pointer;
}
</style>
