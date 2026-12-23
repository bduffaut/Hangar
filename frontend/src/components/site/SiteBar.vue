<script setup lang="ts">
import { landingCopy } from '@hangar/shared'
import BrandMark from '../../brand/BrandMark.vue'
import { BaseIcon } from '../../ui/index.ts'

// The public site's top bar: home, the tour, the guides, and the source. It stays at the top as
// a strip of glass, so the guides keep their way home on long pages.
</script>

<template>
  <header class="hg-sitebar">
    <div class="hg-sitebar-inner">
      <RouterLink
        :to="{ name: 'welcome' }"
        class="hg-sitebar-home hg-press"
        aria-label="Hangar home"
      >
        <BrandMark />
      </RouterLink>
      <nav class="hg-sitebar-links" aria-label="Site">
        <RouterLink :to="{ name: 'home' }">{{ landingCopy.tour }}</RouterLink>
        <RouterLink :to="{ name: 'docs' }" :class="{ 'is-here': $route.name === 'docs' }">{{
          landingCopy.docs
        }}</RouterLink>
        <a
          href="https://github.com/bduffaut/Hangar"
          rel="noopener"
          class="hg-sitebar-github"
          aria-label="Hangar on GitHub"
          ><BaseIcon name="github" :size="18" /><span aria-hidden="true">GitHub</span></a
        >
      </nav>
    </div>
  </header>
</template>

<style scoped>
.hg-sitebar {
  position: sticky;
  top: 0;
  z-index: 20;
  background: color-mix(in srgb, var(--hg-canvas) 72%, transparent);
  border-bottom: 1px solid var(--hg-glass-edge);
  -webkit-backdrop-filter: blur(14px) saturate(1.2);
  backdrop-filter: blur(14px) saturate(1.2);
}
.hg-sitebar-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--hg-space-4);
  max-width: var(--hg-width-max);
  height: 3.75rem;
  margin: 0 auto;
  padding: 0 var(--hg-site-gutter, clamp(1rem, 4vw, 3.5rem));
}
.hg-sitebar-home {
  display: inline-flex;
  min-height: 2.75rem;
  align-items: center;
  color: var(--hg-ink);
  text-decoration: none;
}
.hg-sitebar-home:hover {
  opacity: 0.8;
}
.hg-sitebar-links {
  display: flex;
  align-items: center;
  gap: var(--hg-space-1);
}
.hg-sitebar-links a {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: var(--hg-space-2);
  min-height: 2.75rem;
  padding: 0 var(--hg-space-3);
  color: var(--hg-ink-muted);
  font-size: var(--hg-size-base);
  text-decoration: none;
}
.hg-sitebar-links a:hover,
.hg-sitebar-links a.is-here {
  color: var(--hg-ink);
}
/* The page you are on sits on the course line. */
.hg-sitebar-links a.is-here::after {
  content: '';
  position: absolute;
  left: var(--hg-space-3);
  right: var(--hg-space-3);
  bottom: -1px;
  height: 2px;
  background: var(--hg-accent);
}
@media (max-width: 30rem) {
  .hg-sitebar-github span {
    display: none;
  }
  .hg-sitebar-links a {
    padding: 0 var(--hg-space-2);
  }
}
</style>
