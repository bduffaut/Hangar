<script setup lang="ts">
import { landingCopy } from '@hangar/shared'
import BrandMark from '../../brand/BrandMark.vue'

// The public site's footer: what this is, and where everything else lives.
</script>

<template>
  <footer class="hg-sitefoot">
    <div class="hg-sitefoot-inner">
      <div class="hg-sitefoot-brand">
        <BrandMark />
        <p class="hg-muted">{{ landingCopy.closer }}</p>
      </div>
      <nav class="hg-sitefoot-links" aria-label="More about Hangar">
        <RouterLink :to="{ name: 'home' }">{{ landingCopy.tour }}</RouterLink>
        <RouterLink :to="{ name: 'docs' }">{{ landingCopy.docs }}</RouterLink>
        <a href="https://github.com/bduffaut/Hangar" rel="noopener">{{ landingCopy.source }}</a>
        <a href="https://github.com/bduffaut/Hangar/blob/main/LICENSE" rel="noopener">{{
          landingCopy.license
        }}</a>
        <RouterLink :to="{ name: 'privacy' }">{{ landingCopy.privacy }}</RouterLink>
      </nav>
    </div>
  </footer>
</template>

<style scoped>
.hg-sitefoot {
  border-top: 1px solid var(--hg-glass-edge);
  background: color-mix(in srgb, var(--hg-canvas) 70%, transparent);
}
.hg-sitefoot-inner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--hg-space-4) var(--hg-space-6);
  max-width: var(--hg-width-max);
  margin: 0 auto;
  padding: var(--hg-space-6) var(--hg-site-gutter, clamp(1rem, 4vw, 3.5rem));
}
.hg-sitefoot-brand {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--hg-space-2) var(--hg-space-5);
}
.hg-sitefoot-brand p {
  font-size: var(--hg-size-sm);
}
.hg-sitefoot-links {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--hg-space-2);
  margin-right: calc(-1 * var(--hg-space-2));
}
.hg-sitefoot-links a {
  display: inline-flex;
  align-items: center;
  min-height: 2.75rem;
  padding: 0 var(--hg-space-2);
  color: var(--hg-ink-muted);
  font-size: var(--hg-size-base);
  text-decoration: none;
}
.hg-sitefoot-links a:hover {
  color: var(--hg-ink);
}
@media (max-width: 36rem) {
  .hg-sitefoot-links {
    margin-left: calc(-1 * var(--hg-space-2));
  }
}
</style>
