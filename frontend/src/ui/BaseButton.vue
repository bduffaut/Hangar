<script setup lang="ts">
import Button from 'primevue/button'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import BaseIcon, { type IconName } from './BaseIcon.vue'
import { useNotify } from './useNotify.ts'

const props = withDefaults(
  defineProps<{
    label?: string
    variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
    size?: 'sm' | 'md'
    icon?: IconName
    loading?: boolean
    disabled?: boolean
    type?: 'button' | 'submit'
    /** Accessible name when the button shows only an icon. */
    ariaLabel?: string
    fluid?: boolean
    /** `console`: light text for dark terminal panels such as the log viewer. */
    tone?: 'default' | 'console'
    /**
     * Work the button does. While it runs the button shows it is busy; when it finishes it shows
     * a check, and if it throws it shakes and the error is shown, so no press goes unanswered.
     */
    action?: () => unknown
    /** What the button says for a moment after `action` worked, such as "Saved". */
    doneLabel?: string
  }>(),
  { variant: 'secondary', size: 'md', type: 'button' },
)
const emit = defineEmits<{ click: [event: MouseEvent] }>()
const notify = useNotify()

const library = computed(() => ({
  severity:
    props.variant === 'danger' ? 'danger' : props.variant === 'primary' ? undefined : 'secondary',
  variant: props.variant === 'ghost' ? ('text' as const) : undefined,
  size: props.size === 'sm' ? ('small' as const) : undefined,
}))

/** `landed`: busy work just finished; `done` and `failed`: how an `action` ended. */
const state = ref<'idle' | 'running' | 'landed' | 'done' | 'failed'>('idle')
let timer: ReturnType<typeof setTimeout> | undefined
function settle(next: typeof state.value, ms: number) {
  clearTimeout(timer)
  state.value = next
  timer = setTimeout(() => (state.value = 'idle'), ms)
}
onBeforeUnmount(() => clearTimeout(timer))

// Any button whose page marks it busy gives a small pulse when the work is over.
watch(
  () => props.loading,
  (now, was) => {
    if (was && !now && state.value === 'idle') settle('landed', 500)
  },
)

const busy = computed(() => props.loading || state.value === 'running')
const shownIcon = computed<IconName | undefined>(() =>
  state.value === 'done' ? 'check' : props.icon,
)
const shownLabel = computed(() =>
  state.value === 'done' && props.doneLabel ? props.doneLabel : props.label,
)

async function onClick(event: MouseEvent) {
  emit('click', event)
  if (!props.action || busy.value) return
  state.value = 'running'
  try {
    await props.action()
    settle('done', 1600)
  } catch (error) {
    settle('failed', 500)
    const { message, hint } = error as { message?: string; hint?: string }
    notify.error(message || 'That did not work.', hint)
  }
}
</script>

<template>
  <Button
    :type="type"
    :label="shownLabel"
    :severity="library.severity"
    :variant="library.variant"
    :size="library.size"
    :loading="busy"
    :disabled="disabled || busy"
    :aria-label="ariaLabel"
    :aria-busy="busy || undefined"
    :fluid="fluid"
    class="hg-button"
    :class="{
      'is-console': tone === 'console',
      'is-unavailable': variant === 'primary' && disabled && !busy,
      [`is-${state}`]: state !== 'idle' && state !== 'running',
    }"
    @click="onClick"
  >
    <template v-if="shownIcon" #icon>
      <BaseIcon :name="shownIcon" :size="size === 'sm' ? 16 : 18" />
    </template>
    <slot />
  </Button>
</template>

<style scoped>
/*
 * Hover is felt more than seen: the icon lifts a pixel on primary buttons, like a nose rotating
 * on takeoff; other buttons draw a short magenta course line under the label.
 */
.hg-button {
  position: relative;
  font-weight: var(--hg-weight-regular);
  gap: var(--hg-space-2);
  transition:
    background-color var(--hg-motion-fast) var(--hg-motion-easing),
    border-color var(--hg-motion-fast) var(--hg-motion-easing),
    color var(--hg-motion-fast) var(--hg-motion-easing),
    scale var(--hg-motion-snap) var(--hg-motion-spring);
}
/* Down at once, back with a spring (theme/base.css); a small icon button moves a little more. */
.hg-button:active {
  transition-duration: var(--hg-motion-press);
}
.hg-button.p-button-icon-only {
  --hg-press: 0.92;
}
/* Busy work finished: a ring spreads from the button and fades. */
.hg-button.is-landed,
.hg-button.is-done {
  animation: hg-button-landed 500ms var(--hg-motion-easing);
}
.hg-button.is-done .hg-icon {
  animation: hg-button-check 360ms var(--hg-motion-easing);
}
.hg-button.is-failed {
  animation: hg-button-shake 400ms var(--hg-motion-easing);
}
@keyframes hg-button-landed {
  from {
    box-shadow: 0 0 0 0 color-mix(in srgb, var(--hg-accent) 45%, transparent);
  }
  to {
    box-shadow: 0 0 0 8px color-mix(in srgb, var(--hg-accent) 0%, transparent);
  }
}
@keyframes hg-button-check {
  from {
    transform: scale(0.3) rotate(-20deg);
    opacity: 0;
  }
  60% {
    transform: scale(1.2);
  }
}
@keyframes hg-button-shake {
  20%,
  60% {
    transform: translateX(-3px);
  }
  40%,
  80% {
    transform: translateX(3px);
  }
}
@media (prefers-reduced-motion: reduce) {
  .hg-button.is-landed,
  .hg-button.is-done,
  .hg-button.is-done .hg-icon,
  .hg-button.is-failed {
    animation: none;
  }
}
.hg-button .hg-icon {
  transition: transform var(--hg-motion-base) var(--hg-motion-easing);
}
.hg-button:not(.p-button-secondary, .p-button-text, .p-button-danger, :disabled):hover .hg-icon {
  transform: translate(1px, -1px);
}
.hg-button::after {
  content: '';
  position: absolute;
  left: 0.75rem;
  right: 0.75rem;
  bottom: 3px;
  height: 1px;
  background: var(--hg-accent);
  transform: scaleX(0);
  transform-origin: left;
  transition: transform var(--hg-motion-base) var(--hg-motion-easing);
  pointer-events: none;
}
.hg-button.p-button-secondary:not(:disabled):hover::after,
.hg-button.p-button-text:not(:disabled):hover::after {
  transform: scaleX(1);
}
.hg-button.p-button-icon-only::after {
  left: 0.6rem;
  right: 0.6rem;
}
/* A faded primary reads as broken; an unavailable primary action goes plain instead. */
.hg-button.is-unavailable {
  background: var(--hg-raised);
  border-color: var(--hg-line);
  color: var(--hg-ink-muted);
  opacity: 1;
}
.hg-button.is-console {
  color: var(--hg-console-ink);
}
</style>
