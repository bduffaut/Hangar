<script setup lang="ts">
// A password field with a button that shows what was typed. Our own, not PrimeVue's Password:
// that one marks the field as opening a pop-up even with its strength meter off, which screen
// readers announce and axe-core reports (UX overhaul, phase 7).
import InputText from 'primevue/inputtext'
import { ref } from 'vue'
import BaseIcon from './BaseIcon.vue'

const model = defineModel<string>({ default: '' })
defineProps<{ id: string; invalid?: boolean; autocomplete?: string; placeholder?: string }>()
const shown = ref(false)
</script>

<template>
  <div class="hg-password">
    <InputText
      :id="id"
      v-model="model"
      :type="shown ? 'text' : 'password'"
      :placeholder="placeholder"
      :invalid="invalid"
      :autocomplete="autocomplete ?? 'current-password'"
      :aria-describedby="`${id}-help ${id}-error`"
      :aria-invalid="invalid || undefined"
      spellcheck="false"
      fluid
    />
    <button
      type="button"
      class="hg-password-toggle"
      aria-label="Show"
      :aria-pressed="shown"
      :aria-controls="id"
      @click="shown = !shown"
    >
      <BaseIcon :name="shown ? 'eyeOff' : 'eye'" :size="18" />
    </button>
  </div>
</template>

<style scoped>
.hg-password {
  position: relative;
}
.hg-password :deep(.p-inputtext) {
  padding-right: 2.75rem;
}
.hg-password-toggle {
  position: absolute;
  top: 0;
  right: 0;
  display: grid;
  place-items: center;
  width: 2.75rem;
  height: 100%;
  min-height: 2.75rem;
  border: 0;
  background: transparent;
  color: var(--hg-ink-muted);
  cursor: pointer;
  border-radius: var(--hg-radius-md);
}
.hg-password-toggle:hover {
  color: var(--hg-ink);
}
.hg-password-toggle:focus-visible {
  outline: 2px solid var(--hg-accent);
  outline-offset: -2px;
}
</style>
