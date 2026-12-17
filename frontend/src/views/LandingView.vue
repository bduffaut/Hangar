<script setup lang="ts">
import { CATALOG, type DeploymentStatus, landingCopy } from '@hangar/shared'
import BarSpark from '../components/BarSpark.vue'
import InstallCommand from '../components/InstallCommand.vue'
import DeployReplay from '../components/site/DeployReplay.vue'
import SiteBar from '../components/site/SiteBar.vue'
import SiteFooter from '../components/site/SiteFooter.vue'
import StatusBadge from '../components/StatusBadge.vue'
import { useDocumentTitle } from '../composables/useDocumentTitle.ts'
import { BaseButton, BaseIcon } from '../ui/index.ts'

// The public site's front door. The page reads as a route down the chart: the hero's deploy
// flying live, then one waypoint per thing Hangar does, then how to get it. Nothing here talks to
// a server; the tour runs in the browser with sample data.
useDocumentTitle('Hangar: deploy from GitHub to a computer you own')
const install = { name: 'docs', params: { slug: 'install' } }
const tour = { name: 'home' }
const f = landingCopy.features

/** A few of the catalog's apps, by name, in the catalog's own words. */
const SHOWN = [
  'jellyfin',
  'immich',
  'vaultwarden',
  'home-assistant',
  'paperless-ngx',
  'adguard-home',
  'mealie',
  'minecraft',
]
const apps = SHOWN.map((id) => CATALOG.find((app) => app.id === id)).filter(
  (app): app is (typeof CATALOG)[number] => Boolean(app),
)

const deploys: {
  n: number
  commit: string
  status: DeploymentStatus
  took: string
  when: string
}[] = [
  { n: 48, commit: 'Add the new case study', status: 'ready', took: '41 s', when: '2 min ago' },
  {
    n: 47,
    commit: 'Tighten spacing on small screens',
    status: 'ready',
    took: '38 s',
    when: 'yesterday',
  },
  { n: 46, commit: 'Swap the hero photo', status: 'failed', took: '12 s', when: '2 days ago' },
  { n: 45, commit: 'Fix the contact form link', status: 'ready', took: '44 s', when: '3 days ago' },
]
const visits = [96, 112, 88, 140, 131, 104, 97, 120, 410, 268, 151, 139, 127, 165]
</script>

<template>
  <div class="hg-site">
    <a class="hg-skip" href="#main">Skip to content</a>
    <SiteBar />

    <main id="main" class="hg-landing" tabindex="-1">
      <section class="hg-hero" aria-labelledby="hero-title">
        <div class="hg-hero-text">
          <h1 id="hero-title" class="hg-display is-hero">{{ landingCopy.title }}</h1>
          <p class="hg-hero-lede">{{ landingCopy.lede }}</p>
          <div class="hg-actions">
            <RouterLink v-slot="{ navigate }" :to="install" custom>
              <BaseButton
                variant="primary"
                icon="download"
                :label="landingCopy.install"
                @click="navigate"
              />
            </RouterLink>
            <RouterLink v-slot="{ navigate }" :to="tour" custom>
              <BaseButton icon="play" :label="landingCopy.tour" @click="navigate" />
            </RouterLink>
          </div>
          <p class="hg-hero-note">{{ landingCopy.tourNote }}</p>
        </div>
        <DeployReplay class="hg-hero-replay" />
      </section>

      <section class="hg-command" aria-label="Install command">
        <p class="hg-command-label">{{ landingCopy.commandLabel }}</p>
        <InstallCommand />
        <p class="hg-command-note">
          {{ landingCopy.commandNote }}
          <RouterLink :to="install">{{ landingCopy.commandGuide }}</RouterLink>
        </p>
      </section>

      <!-- The route: each thing Hangar does is a waypoint on one course line down the page. -->
      <div class="hg-route">
        <section class="hg-leg hg-leg-push" aria-labelledby="push-title">
          <div class="hg-leg-text">
            <h2 id="push-title">{{ f.push.title }}</h2>
            <p>{{ f.push.body }}</p>
            <ul class="hg-points">
              <li v-for="point in f.push.points" :key="point">{{ point }}</li>
            </ul>
          </div>
          <div class="hg-deploys hg-glass" role="group" :aria-label="f.push.history">
            <p class="hg-instrument-title">{{ f.push.history }}</p>
            <ol>
              <li v-for="d in deploys" :key="d.n">
                <span class="hg-deploys-n">#{{ d.n }}</span>
                <span class="hg-deploys-commit">{{ d.commit }}</span>
                <StatusBadge :status="d.status" size="sm" />
                <span class="hg-deploys-when">{{ d.took }}, {{ d.when }}</span>
              </li>
            </ol>
          </div>
        </section>

        <section class="hg-leg hg-leg-catalog" aria-labelledby="catalog-title">
          <div class="hg-leg-text">
            <h2 id="catalog-title">{{ f.catalog.title }}</h2>
            <p>{{ f.catalog.body }}</p>
            <p class="hg-leg-more">{{ f.catalog.more(CATALOG.length) }}</p>
          </div>
          <ul class="hg-catalog">
            <li v-for="app in apps" :key="app.id">
              <span class="hg-catalog-mark" aria-hidden="true">{{ app.name[0] }}</span>
              <span class="hg-catalog-name">{{ app.name }}</span>
              <span class="hg-catalog-summary">{{ app.summary }}</span>
            </li>
          </ul>
        </section>

        <section class="hg-leg hg-leg-storage" aria-labelledby="storage-title">
          <div class="hg-leg-text">
            <h2 id="storage-title">{{ f.storage.title }}</h2>
            <p>{{ f.storage.body }}</p>
          </div>
          <dl class="hg-folders">
            <div v-for="folder in f.storage.folders" :key="folder.name">
              <dt><BaseIcon name="folder" :size="16" />{{ folder.name }}</dt>
              <dd>
                <code>{{ folder.path }}</code>
                <span>{{ folder.note }}</span>
              </dd>
            </div>
          </dl>
        </section>

        <section class="hg-leg hg-leg-reach" aria-labelledby="reach-title">
          <div class="hg-leg-text">
            <h2 id="reach-title">{{ f.reach.title }}</h2>
            <p>{{ f.reach.body }}</p>
          </div>
          <!-- Two airspaces: the private one between your devices, the public one you open. -->
          <figure class="hg-reach" :aria-label="f.reach.title">
            <div class="hg-reach-station">
              <BaseIcon name="monitor" :size="22" />
              <span>{{ f.reach.you }}</span>
            </div>
            <div class="hg-reach-link is-private">
              <span class="hg-reach-line" aria-hidden="true" />
              <span class="hg-reach-name">{{ f.reach.tailscale }}</span>
              <span class="hg-reach-note">{{ f.reach.tailscaleNote }}</span>
              <code>{{ f.reach.privateAddress }}</code>
            </div>
            <div class="hg-reach-station is-home">
              <BaseIcon name="server" :size="22" />
              <span>{{ f.reach.computer }}</span>
            </div>
            <div class="hg-reach-link is-public">
              <span class="hg-reach-line" aria-hidden="true" />
              <span class="hg-reach-name">{{ f.reach.cloudflare }}</span>
              <span class="hg-reach-note">{{ f.reach.cloudflareNote }}</span>
              <code>{{ f.reach.publicAddress }}</code>
            </div>
            <div class="hg-reach-station">
              <BaseIcon name="globe" :size="22" />
              <span>{{ f.reach.world }}</span>
            </div>
          </figure>
        </section>

        <section class="hg-leg hg-leg-visitors" aria-labelledby="visitors-title">
          <div class="hg-leg-text">
            <h2 id="visitors-title">{{ f.visitors.title }}</h2>
            <p>{{ f.visitors.body }}</p>
          </div>
          <div class="hg-visits hg-glass" role="group" :aria-label="f.visitors.reading">
            <p class="hg-instrument-title">{{ f.visitors.reading }}</p>
            <div class="hg-visits-reading">
              <span class="hg-reading">{{ f.visitors.total }}</span>
              <BarSpark :values="visits" :bars="14" class="hg-visits-spark" />
            </div>
            <ol class="hg-visits-pages">
              <li v-for="page in f.visitors.pages" :key="page.path">
                <code>{{ page.path }}</code>
                <span>{{ page.count }}</span>
              </li>
            </ol>
            <p class="hg-visits-from">{{ f.visitors.from }}</p>
          </div>
        </section>
      </div>

      <section class="hg-start" aria-labelledby="start-title">
        <div class="hg-start-head">
          <h2 id="start-title" class="hg-display">{{ landingCopy.stepsTitle }}</h2>
          <p>{{ landingCopy.stepsIntro }}</p>
        </div>
        <ol class="hg-steps">
          <li v-for="(step, i) in landingCopy.steps" :key="step.title">
            <span class="hg-step-mark" aria-hidden="true">{{ i + 1 }}</span>
            <h3>{{ step.title }}</h3>
            <p>{{ step.body }}</p>
          </li>
        </ol>
        <div class="hg-start-foot">
          <div class="hg-start-command">
            <InstallCommand />
          </div>
          <div class="hg-start-go">
            <p>{{ landingCopy.closerNote }}</p>
            <div class="hg-actions">
              <RouterLink v-slot="{ navigate }" :to="install" custom>
                <BaseButton
                  variant="primary"
                  icon="download"
                  :label="landingCopy.install"
                  @click="navigate"
                />
              </RouterLink>
              <RouterLink v-slot="{ navigate }" :to="tour" custom>
                <BaseButton icon="play" :label="landingCopy.tour" @click="navigate" />
              </RouterLink>
            </div>
          </div>
          <div class="hg-needs">
            <h3>{{ landingCopy.needsTitle }}</h3>
            <dl class="hg-readout">
              <template v-for="need in landingCopy.needs" :key="need.label">
                <dt>{{ need.label }}</dt>
                <dd>{{ need.value }}</dd>
              </template>
            </dl>
          </div>
        </div>
      </section>

      <section class="hg-faq" aria-labelledby="faq-title">
        <div class="hg-faq-intro">
          <h2 id="faq-title" class="hg-display">{{ landingCopy.faqTitle }}</h2>
          <p>
            {{ landingCopy.faqMore }}
            <RouterLink :to="{ name: 'docs' }">{{ landingCopy.faqGuides }}</RouterLink>
          </p>
        </div>
        <div class="hg-faq-list">
          <details v-for="item in landingCopy.faq" :key="item.q" class="hg-faq-item">
            <summary>
              <span>{{ item.q }}</span>
              <span class="hg-faq-mark" aria-hidden="true" />
            </summary>
            <p class="hg-faq-answer">{{ item.a }}</p>
          </details>
        </div>
      </section>
    </main>

    <SiteFooter />
  </div>
</template>

<style scoped>
.hg-site {
  --hg-site-gutter: clamp(1rem, 4vw, 3.5rem);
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
.hg-landing {
  flex: 1;
  width: 100%;
  max-width: var(--hg-width-max);
  margin: 0 auto;
  padding: 0 var(--hg-site-gutter) 7rem;
  outline: none;
}
.hg-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--hg-space-3);
}
.hg-instrument-title {
  font-size: var(--hg-size-sm);
  color: var(--hg-ink-muted);
}

/* Hero: the line and what it means on the left, the deploy flying on the right. */
.hg-hero {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  align-items: center;
  gap: var(--hg-space-7) clamp(2rem, 5vw, 5rem);
  padding: clamp(3rem, 9vh, 6.5rem) 0 var(--hg-space-7);
}
.hg-hero-text {
  display: grid;
  gap: var(--hg-space-5);
  justify-items: start;
}
.hg-hero h1 {
  max-width: 14ch;
}
.hg-hero-lede {
  font-size: var(--hg-size-md);
  line-height: 1.65;
  color: color-mix(in srgb, var(--hg-ink) 82%, var(--hg-ink-muted));
  max-width: 34rem;
}
.hg-hero-note {
  font-size: var(--hg-size-base);
  color: var(--hg-ink-muted);
}
.hg-hero-replay {
  align-self: center;
}

/* The command: the whole width, so it fits on one line. */
.hg-command {
  display: grid;
  gap: var(--hg-space-3);
  min-width: 0;
  padding-bottom: clamp(4rem, 10vh, 7rem);
}
.hg-command-label {
  font-weight: var(--hg-weight-bold);
}
.hg-command-note {
  font-size: var(--hg-size-base);
  color: var(--hg-ink-muted);
  max-width: none;
}

/*
 * The route down the page: a dashed course line in the gutter, a waypoint at each section's
 * heading, flown (solid magenta) above the section you are reading.
 */
.hg-route {
  position: relative;
  display: grid;
  gap: clamp(5rem, 12vh, 8rem);
  padding-left: 3.5rem;
  padding-bottom: clamp(5rem, 12vh, 8rem);
}
.hg-route::before {
  content: '';
  position: absolute;
  left: 0.65rem;
  top: 0.9rem;
  bottom: 0;
  border-left: 1.5px dashed color-mix(in srgb, var(--hg-accent) 50%, transparent);
}
.hg-leg {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 5fr) minmax(0, 6fr);
  gap: var(--hg-space-6) clamp(2rem, 5vw, 5rem);
  align-items: start;
}
/* The waypoint: a reporting point's diamond, on the course line, level with the heading. */
.hg-leg::before {
  content: '';
  position: absolute;
  left: calc(-3.5rem + 0.65rem - 6px);
  top: 0.75rem;
  width: 12px;
  height: 12px;
  background: var(--hg-canvas);
  border: 2px solid var(--hg-accent);
  transform: rotate(45deg);
}
.hg-leg-text {
  display: grid;
  gap: var(--hg-space-4);
  align-content: start;
}
.hg-leg h2 {
  font-family: var(--hg-display);
  font-weight: var(--hg-weight-semibold);
  font-size: clamp(var(--hg-size-xl), 1rem + 1.6vw, var(--hg-size-xxl));
  line-height: 1.08;
  letter-spacing: -0.01em;
  max-width: 20ch;
}
.hg-leg p {
  line-height: 1.7;
  color: color-mix(in srgb, var(--hg-ink) 82%, var(--hg-ink-muted));
  max-width: 34rem;
}
.hg-leg .hg-leg-more {
  font-size: var(--hg-size-sm);
  color: var(--hg-ink-muted);
}
.hg-points {
  display: grid;
  gap: var(--hg-space-3);
  margin: var(--hg-space-2) 0 0;
  padding: 0;
  list-style: none;
  font-size: var(--hg-size-base);
  line-height: 1.55;
}
.hg-points li {
  position: relative;
  padding-left: 1.4rem;
  max-width: 32rem;
}
.hg-points li::before {
  content: '';
  position: absolute;
  left: 0.1rem;
  top: 0.55em;
  width: 0.55rem;
  height: 2px;
  background: var(--hg-accent);
}

/* Recent deploys: the project page's list, in miniature. */
.hg-deploys {
  display: grid;
  gap: var(--hg-space-3);
  padding: var(--hg-space-5);
}
.hg-deploys ol {
  list-style: none;
  margin: 0;
  padding: 0;
}
.hg-deploys li {
  display: grid;
  grid-template-columns: 2.5rem minmax(0, 1fr) auto;
  grid-template-areas:
    'n commit status'
    'n when when';
  align-items: center;
  gap: 0.15rem var(--hg-space-3);
  padding: var(--hg-space-3) 0;
  border-top: 1px solid color-mix(in srgb, var(--hg-line) 70%, transparent);
}
.hg-deploys-n {
  grid-area: n;
  align-self: start;
  font-size: var(--hg-size-sm);
  color: var(--hg-ink-muted);
}
.hg-deploys-commit {
  grid-area: commit;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hg-deploys li :deep(.hg-status) {
  grid-area: status;
  justify-self: end;
}
.hg-deploys-when {
  grid-area: when;
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
}

/* The catalog: a legend of apps, as a chart lists its symbols. */
.hg-catalog {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 var(--hg-space-6);
  margin: 0;
  padding: 0;
  list-style: none;
}
.hg-catalog li {
  display: grid;
  grid-template-columns: 2.25rem minmax(0, 1fr);
  grid-template-areas:
    'mark name'
    'mark summary';
  gap: 0.1rem var(--hg-space-3);
  padding: var(--hg-space-4) 0;
  border-top: 1px solid var(--hg-glass-edge);
}
.hg-catalog-mark {
  grid-area: mark;
  display: grid;
  place-items: center;
  width: 2.25rem;
  height: 2.25rem;
  font-family: var(--hg-display);
  font-weight: var(--hg-weight-bold);
  font-size: var(--hg-size-md);
  color: var(--hg-ink);
  background: var(--hg-raised);
  border: 1px solid var(--hg-glass-edge);
  border-radius: var(--hg-radius-md);
}
.hg-catalog-name {
  grid-area: name;
  font-weight: var(--hg-weight-bold);
}
.hg-catalog-summary {
  grid-area: summary;
  font-size: var(--hg-size-base);
  line-height: 1.5;
  color: var(--hg-ink-muted);
}

/* Folders: straight on the chart, like the notes beside a route. */
.hg-folders {
  display: grid;
  margin: 0;
}
.hg-folders > div {
  display: grid;
  grid-template-columns: 9rem minmax(0, 1fr);
  gap: var(--hg-space-2) var(--hg-space-4);
  padding: var(--hg-space-4) 0;
  border-top: 1px solid var(--hg-glass-edge);
}
.hg-folders > div:last-child {
  border-bottom: 1px solid var(--hg-glass-edge);
}
.hg-folders dt {
  display: flex;
  align-items: center;
  gap: var(--hg-space-2);
  font-weight: var(--hg-weight-bold);
}
.hg-folders dt :deep(.hg-icon) {
  color: var(--hg-link);
}
.hg-folders dd {
  display: grid;
  gap: 0.2rem;
  margin: 0;
  min-width: 0;
}
.hg-folders code {
  font-size: var(--hg-size-sm);
  overflow-wrap: anywhere;
}
.hg-folders dd span {
  font-size: var(--hg-size-sm);
  color: var(--hg-ink-muted);
}

/* Reach: the whole width, three stations and the two ways between them. */
.hg-leg-reach {
  grid-template-columns: minmax(0, 1fr);
}
.hg-leg-reach .hg-leg-text p {
  max-width: 46rem;
}
.hg-reach {
  margin: var(--hg-space-4) 0 0;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto minmax(0, 1fr) auto;
  align-items: start;
}
.hg-reach-station {
  display: grid;
  justify-items: center;
  gap: var(--hg-space-2);
  width: 9.5rem;
  text-align: center;
  font-size: var(--hg-size-base);
  font-weight: var(--hg-weight-bold);
}
.hg-reach-station :deep(.hg-icon) {
  box-sizing: content-box;
  padding: 0.8rem;
  color: var(--hg-ink);
  background: var(--hg-glass);
  border: 1px solid var(--hg-glass-edge);
  border-radius: 50%;
  -webkit-backdrop-filter: blur(10px);
  backdrop-filter: blur(10px);
}
.hg-reach-station.is-home :deep(.hg-icon) {
  border-color: var(--hg-accent);
  color: var(--hg-accent);
  box-shadow: 0 0 0 5px color-mix(in srgb, var(--hg-accent) 14%, transparent);
}
.hg-reach-link {
  position: relative;
  display: grid;
  justify-items: center;
  gap: 0.2rem;
  padding: 3.6rem var(--hg-space-3) 0;
  text-align: center;
  min-width: 0;
}
.hg-reach-line {
  position: absolute;
  left: -1.5rem;
  right: -1.5rem;
  top: 1.45rem;
  z-index: -1;
  height: 0;
}
.hg-reach-link.is-private .hg-reach-line {
  border-top: 2px dashed var(--hg-link);
}
.hg-reach-link.is-public .hg-reach-line {
  border-top: 2px solid var(--hg-accent);
}
.hg-reach-name {
  font-weight: var(--hg-weight-bold);
}
.hg-reach-link.is-private .hg-reach-name {
  color: var(--hg-link);
}
.hg-reach-link.is-public .hg-reach-name {
  color: var(--hg-accent);
}
.hg-reach-note {
  font-size: var(--hg-size-base);
  color: var(--hg-ink-muted);
}
.hg-reach-link code {
  margin-top: var(--hg-space-2);
  padding: 0.2rem 0.5rem;
  font-size: var(--hg-size-xs);
  background: var(--hg-glass);
  border: 1px solid var(--hg-glass-edge);
  border-radius: var(--hg-radius-sm);
  overflow-wrap: anywhere;
}

/* Visitors */
.hg-visits {
  display: grid;
  gap: var(--hg-space-4);
  padding: var(--hg-space-5);
}
.hg-visits-reading {
  display: flex;
  align-items: flex-end;
  gap: var(--hg-space-5);
}
.hg-visits-reading .hg-reading {
  font-size: var(--hg-size-xxxl);
}
.hg-visits-spark {
  flex: 1;
  height: 3rem;
}
.hg-visits-pages {
  list-style: none;
  margin: 0;
  padding: 0;
}
.hg-visits-pages li {
  display: flex;
  justify-content: space-between;
  gap: var(--hg-space-4);
  padding: var(--hg-space-2) 0;
  border-top: 1px solid color-mix(in srgb, var(--hg-line) 70%, transparent);
  font-size: var(--hg-size-base);
}
.hg-visits-pages code {
  font-size: var(--hg-size-sm);
}
.hg-visits .hg-visits-from {
  font-size: var(--hg-size-base);
  color: var(--hg-ink-muted);
}

/* Getting started: four steps in order, then the command and what the computer needs. */
.hg-start {
  display: grid;
  gap: var(--hg-space-7);
  padding-bottom: clamp(5rem, 12vh, 8rem);
}
.hg-start-head {
  display: grid;
  gap: var(--hg-space-3);
}
.hg-start-head p {
  color: var(--hg-ink-muted);
}
.hg-steps {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--hg-space-6);
  position: relative;
}
.hg-steps::before {
  content: '';
  position: absolute;
  top: 1.1rem;
  left: 1.1rem;
  right: 12%;
  border-top: 1.5px dashed color-mix(in srgb, var(--hg-accent) 55%, transparent);
}
.hg-steps li {
  position: relative;
  display: grid;
  align-content: start;
  gap: var(--hg-space-2);
}
.hg-step-mark {
  position: relative;
  isolation: isolate;
  display: grid;
  place-items: center;
  width: 2.2rem;
  height: 2.2rem;
  margin-bottom: var(--hg-space-2);
  font-family: var(--hg-display);
  font-weight: var(--hg-weight-bold);
  font-size: var(--hg-size-md);
  color: var(--hg-accent);
}
.hg-step-mark::before {
  content: '';
  position: absolute;
  inset: 0.3rem;
  z-index: -1;
  background: var(--hg-canvas);
  border: 2px solid var(--hg-accent);
  transform: rotate(45deg);
}
.hg-steps h3 {
  font-size: var(--hg-size-md);
}
.hg-steps p {
  font-size: var(--hg-size-base);
  line-height: 1.6;
  color: var(--hg-ink-muted);
}
.hg-start-foot {
  display: grid;
  grid-template-columns: minmax(0, 7fr) minmax(0, 5fr);
  gap: var(--hg-space-6) clamp(2rem, 5vw, 5rem);
  align-items: start;
}
.hg-start-command {
  grid-column: 1 / -1;
  display: grid;
  gap: var(--hg-space-5);
  min-width: 0;
}
.hg-start-go {
  display: grid;
  gap: var(--hg-space-4);
  align-content: start;
}
.hg-start-go p {
  font-family: var(--hg-display);
  font-weight: var(--hg-weight-semibold);
  font-size: var(--hg-size-xl);
  line-height: 1.15;
  max-width: 20ch;
}
.hg-needs {
  display: grid;
  gap: var(--hg-space-3);
}
.hg-needs h3 {
  font-size: var(--hg-size-md);
}
.hg-needs .hg-readout {
  grid-template-columns: 6.5rem 1fr;
}

/* Questions: the heading beside one column of answers. */
.hg-faq {
  display: grid;
  grid-template-columns: minmax(0, 4fr) minmax(0, 7fr);
  gap: var(--hg-space-6) clamp(2rem, 5vw, 5rem);
  align-items: start;
}
.hg-faq-intro {
  display: grid;
  gap: var(--hg-space-3);
  position: sticky;
  top: 6rem;
}
.hg-faq-intro p {
  font-size: var(--hg-size-base);
  line-height: 1.6;
  color: var(--hg-ink-muted);
  max-width: 22rem;
}
.hg-faq-list {
  border-bottom: 1px solid var(--hg-glass-edge);
}
.hg-faq-item {
  border-top: 1px solid var(--hg-glass-edge);
}
.hg-faq-item summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--hg-space-5);
  min-height: 2.75rem;
  padding: var(--hg-space-4) 0;
  cursor: pointer;
  list-style: none;
  font-size: var(--hg-size-md);
  font-weight: var(--hg-weight-bold);
}
.hg-faq-item summary::-webkit-details-marker {
  display: none;
}
.hg-faq-item summary:hover {
  color: var(--hg-accent);
}
/* A plus that turns into a minus: the vertical stroke folds away when open. */
.hg-faq-mark {
  position: relative;
  flex: none;
  width: 0.875rem;
  height: 0.875rem;
}
.hg-faq-mark::before,
.hg-faq-mark::after {
  content: '';
  position: absolute;
  background: var(--hg-accent);
  transition: transform var(--hg-motion-base) var(--hg-motion-easing);
}
.hg-faq-mark::before {
  left: 0;
  right: 0;
  top: calc(50% - 1px);
  height: 2px;
}
.hg-faq-mark::after {
  top: 0;
  bottom: 0;
  left: calc(50% - 1px);
  width: 2px;
}
.hg-faq-item[open] .hg-faq-mark::after {
  transform: scaleY(0);
}
.hg-faq-answer {
  padding: 0 var(--hg-space-6) var(--hg-space-5) 0;
  max-width: 42rem;
  color: color-mix(in srgb, var(--hg-ink) 82%, var(--hg-ink-muted));
  line-height: 1.7;
}

@media (max-width: 64rem) {
  .hg-hero,
  .hg-leg,
  .hg-faq,
  .hg-start-foot {
    grid-template-columns: minmax(0, 1fr);
  }
  .hg-hero h1 {
    max-width: 16ch;
  }
  .hg-faq-intro {
    position: static;
  }
  .hg-steps {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .hg-steps::before {
    display: none;
  }
}
@media (max-width: 48rem) {
  .hg-route {
    padding-left: 2.25rem;
  }
  .hg-route::before {
    left: 0.4rem;
  }
  .hg-leg::before {
    left: calc(-2.25rem + 0.4rem - 6px);
    top: 0.55rem;
  }
  .hg-catalog {
    grid-template-columns: minmax(0, 1fr);
  }
  /* Five are enough to make the point on a phone. */
  .hg-catalog li:nth-child(n + 6) {
    display: none;
  }
  .hg-folders > div {
    grid-template-columns: minmax(0, 1fr);
  }
  /* Reach turns vertical: stations down the page, the ways between them beside a line. */
  .hg-reach {
    grid-template-columns: minmax(0, 1fr);
    justify-items: start;
  }
  .hg-reach-station {
    grid-template-columns: auto 1fr;
    justify-items: start;
    align-items: center;
    width: auto;
    text-align: left;
    gap: var(--hg-space-3);
  }
  .hg-reach-link {
    justify-items: start;
    text-align: left;
    padding: var(--hg-space-4) 0 var(--hg-space-4) 3.5rem;
  }
  .hg-reach-line {
    left: 1.45rem;
    right: auto;
    top: -0.25rem;
    bottom: -0.25rem;
    height: auto;
  }
  .hg-reach-link.is-private .hg-reach-line {
    border-top: 0;
    border-left: 2px dashed var(--hg-link);
  }
  .hg-reach-link.is-public .hg-reach-line {
    border-top: 0;
    border-left: 2px solid var(--hg-accent);
  }
}
@media (max-width: 36rem) {
  .hg-hero {
    padding-top: var(--hg-space-6);
  }
  .hg-steps {
    grid-template-columns: minmax(0, 1fr);
  }
  .hg-needs .hg-readout {
    grid-template-columns: minmax(0, 1fr);
  }
  .hg-needs .hg-readout > dt {
    padding-bottom: 0;
    border-bottom: 0;
  }
  .hg-visits-reading .hg-reading {
    font-size: var(--hg-size-xxl);
  }
  .hg-actions :deep(.p-button) {
    flex: 1 1 auto;
    min-height: 2.75rem;
  }
}
</style>
