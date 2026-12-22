<script setup lang="ts">
import { nicknameOf, type WatchAddress } from '@hangar/shared'
import { computed } from 'vue'
import { blipAt } from '../../lib/watch.ts'

// The scope: each recent attacker is a blip, nearer the middle the more dangerous it looks, and
// hollow once it is blocked. A picture of the list next to it, which has the same buttons in words.
const props = defineProps<{ addresses: WatchAddress[]; alarmed: boolean }>()
const emit = defineEmits<{ open: [address: string] }>()

const blips = computed(() =>
  props.addresses.map((a) => ({
    ...a,
    ...blipAt(a.address, a.score),
    name: nicknameOf(a.address),
  })),
)
const label = computed(() => {
  const n = props.addresses.length
  if (!n) return 'A radar screen with nobody on it'
  return `A radar screen with ${n} ${n === 1 ? 'attacker' : 'attackers'} on it`
})
</script>

<template>
  <svg
    class="hg-scope"
    :class="{ 'is-alarmed': alarmed }"
    viewBox="0 0 200 200"
    role="img"
    :aria-label="label"
  >
    <circle v-for="r in [96, 70, 44, 18]" :key="r" cx="100" cy="100" :r="r" class="ring" />
    <path d="M100 4V196M4 100H196" class="ring" />
    <g class="sweep">
      <path d="M100 100 L100 4 A96 96 0 0 0 32.1 32.1 Z" class="trail" />
      <path d="M100 100V4" class="hand" />
    </g>
    <circle cx="100" cy="100" r="3" class="home" />
    <g
      v-for="b in blips"
      :key="b.address"
      class="blip"
      :class="{ 'is-blocked': b.blocked }"
      @click="emit('open', b.address)"
    >
      <title>{{ b.name }}, {{ b.address }}{{ b.blocked ? ', blocked' : '' }}</title>
      <circle :cx="b.x" :cy="b.y" r="12" class="hit" />
      <circle v-if="!b.blocked" :cx="b.x" :cy="b.y" r="5" class="ping" />
      <circle :cx="b.x" :cy="b.y" r="5" class="dot" />
    </g>
  </svg>
</template>

<style scoped>
.hg-scope {
  --scope: var(--hg-status-ready);
  width: 100%;
  max-width: 17rem;
  aspect-ratio: 1;
  display: block;
}
.hg-scope.is-alarmed {
  --scope: var(--hg-status-failed);
}
.ring {
  fill: none;
  stroke: color-mix(in srgb, var(--scope) 28%, var(--hg-line));
  stroke-width: 0.75;
}
.sweep {
  transform-origin: 100px 100px;
  animation: hg-sweep 5s linear infinite;
}
.trail {
  fill: color-mix(in srgb, var(--scope) 16%, transparent);
}
.hand {
  stroke: var(--scope);
  stroke-width: 1.25;
}
.home {
  fill: var(--hg-ink);
}
.blip {
  cursor: pointer;
}
.hit {
  fill: transparent;
}
.dot {
  fill: var(--hg-status-failed);
  stroke: var(--hg-panel);
  stroke-width: 2;
}
.is-blocked .dot {
  fill: var(--hg-panel);
  stroke: var(--hg-status-building);
}
.ping {
  fill: none;
  stroke: var(--hg-status-failed);
  transform-box: fill-box;
  transform-origin: center;
  animation: hg-ping 2.4s ease-out infinite;
}
@keyframes hg-sweep {
  to {
    transform: rotate(360deg);
  }
}
@keyframes hg-ping {
  from {
    transform: scale(1);
    opacity: 0.8;
  }
  to {
    transform: scale(3);
    opacity: 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  .sweep,
  .ping {
    animation: none;
  }
}
</style>
