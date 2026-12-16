<script setup lang="ts">
import { onErrorCaptured, ref, shallowRef } from 'vue'
import WidgetError from './WidgetError.vue'

// Catches a widget's failure inside its own frame. The grid library has a catch of its own, but it
// swaps out the element the grid measures, so a widget sized to its content shrank to nothing and
// the widgets below slid up over it. Caught here, the measured element stays and so does the size.
const failed = ref(false)
const error = shallowRef<unknown>()
const attempt = ref(0)

onErrorCaptured((caught) => {
  error.value = caught
  failed.value = true
  return false
})

function retry() {
  failed.value = false
  error.value = undefined
  attempt.value++
}
</script>

<template>
  <WidgetError v-if="failed" :error="error" :retry="retry" />
  <div v-else :key="attempt" class="hg-widget-guard"><slot /></div>
</template>

<style scoped>
.hg-widget-guard {
  display: contents;
}
</style>
