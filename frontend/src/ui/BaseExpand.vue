<script setup lang="ts">
// Around a `v-if`: what appears pushes the rest down smoothly, and what goes lets it back up. With
// `swap`, around a `v-if` and its `v-else`: one takes the other's place and the box changes size.
import { grow, shrink, swapper } from '../lib/expand.ts'

const props = defineProps<{ swap?: boolean }>()
const { enter, leave } = props.swap ? swapper() : { enter: grow, leave: shrink }
</script>

<template>
  <Transition :css="false" @enter="enter" @leave="leave"><slot /></Transition>
</template>
