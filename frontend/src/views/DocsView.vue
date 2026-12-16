<script setup lang="ts">
import SiteBar from '../components/site/SiteBar.vue'
import SiteFooter from '../components/site/SiteFooter.vue'
import GuideReader from '../components/GuideReader.vue'
import { publicGuides } from '../lib/guides.ts'

// The guides, written once in docs/guides/*.md so they read the same on GitHub and here. Links
// between guides are written as `install.md` and become /docs/install.
const groups = publicGuides('/docs')
</script>

<template>
  <div class="hg-docs-page">
    <a class="hg-skip" href="#guide">Skip to the guide</a>
    <SiteBar />
    <div class="hg-docs-progress" aria-hidden="true" />
    <GuideReader :groups="groups" route-name="docs" />
    <SiteFooter />
  </div>
</template>

<style scoped>
.hg-docs-page {
  --hg-site-gutter: clamp(1rem, 4vw, 3.5rem);
  --hg-bar: 3.75rem;
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
}
.hg-skip {
  position: absolute;
  left: var(--hg-space-3);
  top: -3rem;
  z-index: 50;
  padding: var(--hg-space-2) var(--hg-space-3);
  background: var(--hg-accent-fill);
  color: var(--hg-on-accent);
}
.hg-skip:focus {
  top: var(--hg-space-3);
}

/* How far down the guide you are: the course line under the bar, where browsers can draw it. */
.hg-docs-progress {
  display: none;
}
@supports (animation-timeline: scroll()) {
  .hg-docs-progress {
    display: block;
    position: fixed;
    top: calc(var(--hg-bar) - 1px);
    left: 0;
    right: 0;
    z-index: 21;
    height: 2px;
    background: var(--hg-accent);
    transform-origin: left;
    animation: hg-docs-read linear both;
    animation-timeline: scroll(root);
  }
  @keyframes hg-docs-read {
    from {
      transform: scaleX(0);
    }
    to {
      transform: scaleX(1);
    }
  }
}
</style>
