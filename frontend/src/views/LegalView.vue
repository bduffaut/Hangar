<script setup lang="ts">
import { legalCopy } from '@hangar/shared'
import SiteBar from '../components/site/SiteBar.vue'
import SiteFooter from '../components/site/SiteFooter.vue'
import { useDocumentTitle } from '../composables/useDocumentTitle.ts'

// The site's privacy page: public, plain, and the same for every visitor.
const doc = legalCopy.privacy
useDocumentTitle(doc.title)
</script>

<template>
  <div class="hg-legal">
    <SiteBar />
    <main class="hg-legal-main">
      <header class="hg-legal-head">
        <h1 class="hg-display">{{ doc.title }}</h1>
        <p>{{ legalCopy.updated }}</p>
      </header>
      <div class="hg-legal-body hg-glass is-solid">
        <section v-for="section in doc.sections" :key="section.heading">
          <h2>{{ section.heading }}</h2>
          <p>{{ section.body }}</p>
        </section>
      </div>
      <RouterLink :to="{ name: 'welcome' }" class="hg-legal-back">{{ legalCopy.back }}</RouterLink>
    </main>
    <SiteFooter />
  </div>
</template>

<style scoped>
.hg-legal {
  --hg-site-gutter: clamp(1rem, 4vw, 3.5rem);
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
}
.hg-legal-main {
  flex: 1;
  display: grid;
  align-content: start;
  gap: var(--hg-space-6);
  width: 100%;
  max-width: calc(46rem + 2 * var(--hg-site-gutter));
  margin: 0 auto;
  padding: clamp(2.5rem, 8vh, 5rem) var(--hg-site-gutter) 5rem;
}
.hg-legal-head {
  display: grid;
  gap: var(--hg-space-3);
}
.hg-legal-head p {
  color: var(--hg-ink-muted);
  font-size: var(--hg-size-base);
}
.hg-legal-body {
  display: grid;
  gap: var(--hg-space-6);
  padding: clamp(1.5rem, 4vw, 3rem);
  line-height: 1.75;
}
.hg-legal-body h2 {
  font-family: var(--hg-display);
  font-weight: var(--hg-weight-semibold);
  font-size: var(--hg-size-lg);
  margin-bottom: var(--hg-space-2);
}
.hg-legal-back {
  justify-self: start;
  display: inline-flex;
  align-items: center;
  min-height: 2.75rem;
}
</style>
