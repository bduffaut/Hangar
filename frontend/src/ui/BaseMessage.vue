<script setup lang="ts">
import Message from 'primevue/message'

defineProps<{ tone?: 'info' | 'success' | 'warn' | 'error' }>()
</script>

<template>
  <Message
    :severity="tone ?? 'info'"
    :closable="false"
    class="hg-message"
    :class="`is-${tone ?? 'info'}`"
  >
    <span v-if="$slots.action" class="hg-message-row">
      <span class="hg-message-body"><slot /></span>
      <span class="hg-message-action"><slot name="action" /></span>
    </span>
    <slot v-else />
  </Message>
</template>

<style scoped>
/* A way out beside the words (Try again, Load the latest), on the right, or under them on phones. */
.hg-message-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--hg-space-2) var(--hg-space-3);
}
.hg-message-body {
  flex: 1 1 16rem;
}
.hg-message-action {
  flex: none;
}
/* A note in the margin: body-size ink text on a faint wash of its tone, edged in the same tone. */
.hg-message {
  --tone: var(--hg-info);
  background: color-mix(in srgb, var(--tone) 9%, transparent);
  border: 1px solid color-mix(in srgb, var(--tone) 35%, transparent);
  border-left: 4px solid var(--tone);
  border-radius: var(--hg-radius-md);
  outline: 0;
  box-shadow: none;
}
.hg-message :deep(.p-message-text) {
  font-size: var(--hg-size-base);
  font-weight: var(--hg-weight-regular);
  color: var(--hg-ink);
}
.hg-message :deep(.p-message-content) {
  padding: var(--hg-space-3) var(--hg-space-4);
}
.is-success {
  --tone: var(--hg-success);
}
.is-warn {
  --tone: var(--hg-warning);
}
.is-error {
  --tone: var(--hg-danger);
}
</style>
