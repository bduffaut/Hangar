<script setup lang="ts">
import { marked } from 'marked'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import SiteBar from '../components/site/SiteBar.vue'
import SiteFooter from '../components/site/SiteFooter.vue'
import { useClipboard } from '../composables/useClipboard.ts'
import { useDocumentTitle } from '../composables/useDocumentTitle.ts'
import { BaseIcon } from '../ui/index.ts'

// The guides, written once in docs/guides/*.md so they read the same on GitHub and here. Links
// between guides are written as `install.md` and become /docs/install. The reader: the guides in
// groups on the left, the guide on solid glass in the middle, its sections on the right.
const files = import.meta.glob('../../../docs/guides/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

/** Pictures in the guides, written as `../images/guides/x.png` so they show on GitHub too. */
const images = import.meta.glob('../../../docs/images/guides/*.png', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>
const imageUrl = (name: string) => images[`../../../docs/images/guides/${name}`]

/** A heading's anchor, as GitHub makes it, so `apps.md#new-versions` works in both places. */
const anchor = (text: string) =>
  text
    .replace(/<[^>]+>/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 -]/g, '')
    .trim()
    .replace(/ /g, '-')

const stripTags = (html: string) =>
  html
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, '’')
    .replace(/&quot;/g, '"')

/**
 * The side menu, in reading order. A guide not listed here (a new one) still shows, under
 * "More", so nothing written is ever unreachable.
 */
const GROUPS: { title: string; slugs: string[] }[] = [
  { title: 'Get started', slugs: ['getting-started', 'install', 'how-it-works', 'github'] },
  { title: 'Reach and share', slugs: ['tailscale', 'go-public', 'visitors', 'sharing'] },
  {
    title: 'Apps',
    slugs: [
      'apps',
      'apps-media',
      'apps-photos',
      'apps-passwords',
      'apps-documents',
      'apps-home',
      'apps-notes',
      'apps-adblock',
      'apps-smart-home',
      'apps-games',
      'apps-developer',
    ],
  },
  { title: 'Keep it running', slugs: ['updating', 'troubleshooting', 'security'] },
]

interface Guide {
  slug: string
  title: string
  html: string
  sections: { id: string; title: string }[]
}

function render(slug: string, text: string): Guide {
  const title = /^#\s+(.+)$/m.exec(text)?.[1] ?? slug
  const sections: Guide['sections'] = []
  const html = marked
    .parse(text, { async: false })
    // Links between guides stay inside the site.
    .replace(/href="(?:\.\/)?([a-z0-9-]+)\.md(#[^"]*)?"/g, 'href="/docs/$1$2"')
    .replace(/href="(https?:\/\/[^"]+)"/g, 'href="$1" rel="noopener" target="_blank"')
    .replace(/<img src="\.\.\/images\/guides\/([a-z0-9-]+\.png)"/g, (tag, name: string) => {
      const url = imageUrl(name)
      return url ? `<img loading="lazy" decoding="async" src="${url}"` : tag
    })
    .replace(/<h([23])>([\s\S]*?)<\/h\1>/g, (_, level: string, inner: string) => {
      const id = anchor(inner)
      if (level === '2') {
        sections.push({ id, title: stripTags(inner).replace(/^\d+\.\s+/, '') })
      }
      return `<h${level} id="${id}">${inner}</h${level}>`
    })
    // Numbered steps ("## 1. Run the installer") get the waypoint mark the front page uses.
    .replace(
      /<h2 (id="[^"]*")>(\d+)\.\s+([\s\S]*?)<\/h2>/g,
      '<h2 $1 class="hg-step"><span class="hg-step-mark" aria-hidden="true">$2</span><span><span class="hg-visually-hidden">Step $2: </span>$3</span></h2>',
    )
  return { slug, title, html, sections }
}

const all = Object.entries(files).map(([path, text]) =>
  render(path.split('/').pop()!.replace(/\.md$/, ''), text),
)
const bySlug = new Map(all.map((g) => [g.slug, g]))
const listed = new Set(GROUPS.flatMap((g) => g.slugs))
const groups = [
  ...GROUPS.map((g) => ({
    title: g.title,
    guides: g.slugs.map((s) => bySlug.get(s)).filter((g): g is Guide => Boolean(g)),
  })),
  {
    title: 'More',
    guides: all.filter((g) => !listed.has(g.slug)).sort((a, b) => a.slug.localeCompare(b.slug)),
  },
].filter((g) => g.guides.length > 0)
/** Every guide in menu order, for previous and next. */
const guides = groups.flatMap((g) => g.guides)

const route = useRoute()
const router = useRouter()
const index = computed(() => {
  const i = guides.findIndex((g) => g.slug === route.params.slug)
  return i === -1 ? 0 : i
})
const current = computed(() => guides[index.value] ?? null)
const previous = computed(() => guides[index.value - 1] ?? null)
const next = computed(() => guides[index.value + 1] ?? null)
const groupOf = computed(
  () => groups.find((g) => g.guides.includes(current.value!))?.title ?? 'Guides',
)
const title = computed(() => current.value?.title ?? 'Guides')
useDocumentTitle(title)

const copy = useClipboard({ quiet: true })
/** BaseIcon's copy glyph, as markup: these buttons are made outside Vue, in rendered Markdown. */
const COPY_ICON =
  '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M9 9h11v11H9zM5 15H4V4h11v1"/></svg>'

const resizes =
  typeof ResizeObserver === 'undefined'
    ? { observe() {}, disconnect() {} }
    : new ResizeObserver((entries) => {
        for (const { target } of entries) target.dispatchEvent(new Event('scroll'))
      })

const body = ref<HTMLElement | null>(null)

/**
 * Each code block gets a copy button beside it, outside the scrolling area, so the button never
 * covers the end of a long command.
 */
function enhance() {
  const root = body.value
  if (!root) return
  for (const pre of root.querySelectorAll('pre')) {
    if (pre.parentElement?.classList.contains('hg-docs-code')) continue
    const frame = document.createElement('div')
    frame.className = 'hg-docs-code'
    pre.replaceWith(frame)
    frame.append(pre)
    pre.tabIndex = 0
    pre.setAttribute('aria-label', 'Command')
    // A fade at the right edge while there is more of the line to scroll to.
    const measure = () =>
      pre.classList.toggle('has-more', pre.scrollLeft + pre.clientWidth < pre.scrollWidth - 2)
    pre.addEventListener('scroll', measure, { passive: true })
    resizes.observe(pre)
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'hg-docs-copy'
    const label = document.createElement('span')
    const say = (text: string) => {
      label.textContent = text
      button.setAttribute('aria-label', text === 'Copy' ? 'Copy the command' : text)
    }
    button.innerHTML = COPY_ICON
    button.append(label)
    say('Copy')
    button.addEventListener('click', async () => {
      if (!(await copy(pre.querySelector('code')?.textContent?.trim() ?? ''))) return
      say('Copied')
      setTimeout(() => say('Copy'), 1800)
    })
    frame.append(button)
  }
}

/** The section being read: the last heading above the top third of the window. */
const active = ref<string | null>(null)
let headings: HTMLElement[] = []
let ticking = false
function spy() {
  if (ticking) return
  ticking = true
  requestAnimationFrame(() => {
    ticking = false
    const line = window.innerHeight * 0.3
    let id: string | null = headings[0]?.id ?? null
    for (const h of headings) {
      if (h.getBoundingClientRect().top <= line) id = h.id
      else break
    }
    // At the very bottom the last section is the one being read, however short it is.
    const bottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4
    if (window.scrollY > 0 && bottom) {
      id = headings.at(-1)?.id ?? id
    }
    active.value = id
  })
}

watch(
  current,
  async () => {
    await nextTick()
    enhance()
    headings = [...(body.value?.querySelectorAll<HTMLElement>('h2[id]') ?? [])]
    spy()
  },
  { immediate: true },
)
onMounted(() => window.addEventListener('scroll', spy, { passive: true }))
onBeforeUnmount(() => {
  window.removeEventListener('scroll', spy)
  resizes.disconnect()
})

function follow(event: MouseEvent) {
  const link = (event.target as HTMLElement).closest('a')
  const href = link?.getAttribute('href')
  if (!link || !href?.startsWith('/') || event.metaKey || event.ctrlKey) return
  event.preventDefault()
  void router.push(href)
}

/** On narrow screens the guide list and the sections are menus that close once used. */
function closeMenu(event: Event) {
  ;(event.currentTarget as HTMLElement).closest('details')?.removeAttribute('open')
}
</script>

<template>
  <div class="hg-docs">
    <a class="hg-skip" href="#guide">Skip to the guide</a>
    <SiteBar />
    <div class="hg-docs-progress" aria-hidden="true" />
    <div class="hg-docs-layout">
      <nav class="hg-docs-nav" aria-label="Guides">
        <details class="hg-docs-menu">
          <summary>
            <span class="hg-docs-menu-group">{{ groupOf }}</span>
            <span class="hg-docs-menu-title">{{ current?.title }}</span>
            <BaseIcon name="chevron" :size="16" />
          </summary>
          <div class="hg-docs-groups" @click="closeMenu">
            <div v-for="group in groups" :key="group.title" class="hg-docs-group">
              <p class="hg-docs-group-title">{{ group.title }}</p>
              <RouterLink
                v-for="guide in group.guides"
                :key="guide.slug"
                :to="{ name: 'docs', params: { slug: guide.slug } }"
                :class="{ 'is-active': current?.slug === guide.slug }"
                :aria-current="current?.slug === guide.slug ? 'page' : undefined"
                >{{ guide.title }}</RouterLink
              >
            </div>
          </div>
        </details>
        <div class="hg-docs-groups hg-docs-groups-wide">
          <div v-for="group in groups" :key="group.title" class="hg-docs-group">
            <p class="hg-docs-group-title">{{ group.title }}</p>
            <RouterLink
              v-for="guide in group.guides"
              :key="guide.slug"
              :to="{ name: 'docs', params: { slug: guide.slug } }"
              :class="{ 'is-active': current?.slug === guide.slug }"
              :aria-current="current?.slug === guide.slug ? 'page' : undefined"
              >{{ guide.title }}</RouterLink
            >
          </div>
        </div>
      </nav>

      <main id="guide" class="hg-docs-main" tabindex="-1">
        <details v-if="current && current.sections.length > 1" class="hg-docs-menu hg-docs-onpage">
          <summary>
            <span class="hg-docs-menu-group">On this page</span>
            <span class="hg-docs-menu-title">{{
              current.sections.find((s) => s.id === active)?.title ?? current.sections[0]?.title
            }}</span>
            <BaseIcon name="chevron" :size="16" />
          </summary>
          <div class="hg-docs-sections" @click="closeMenu">
            <a v-for="section in current.sections" :key="section.id" :href="`#${section.id}`">{{
              section.title
            }}</a>
          </div>
        </details>

        <!-- The guides are this repository's own Markdown files, built into the site. -->
        <!-- eslint-disable vue/no-v-html -->
        <article
          v-if="current"
          :key="current.slug"
          ref="body"
          class="hg-docs-body hg-glass is-solid"
          @click="follow"
          v-html="current.html"
        />
        <!-- eslint-enable vue/no-v-html -->

        <nav class="hg-docs-pager" aria-label="Previous and next guide">
          <RouterLink
            v-if="previous"
            class="hg-docs-pager-link"
            :to="{ name: 'docs', params: { slug: previous.slug } }"
          >
            <span class="hg-docs-pager-dir">Previous</span>
            <span class="hg-docs-pager-title">{{ previous.title }}</span>
          </RouterLink>
          <RouterLink
            v-if="next"
            class="hg-docs-pager-link is-next"
            :to="{ name: 'docs', params: { slug: next.slug } }"
          >
            <span class="hg-docs-pager-dir">Next</span>
            <span class="hg-docs-pager-title">{{ next.title }}</span>
          </RouterLink>
        </nav>
      </main>

      <aside v-if="current && current.sections.length > 1" class="hg-docs-toc">
        <nav aria-label="On this page">
          <p class="hg-docs-group-title">On this page</p>
          <a
            v-for="section in current.sections"
            :key="section.id"
            :href="`#${section.id}`"
            :class="{ 'is-active': active === section.id }"
            :aria-current="active === section.id ? 'location' : undefined"
            >{{ section.title }}</a
          >
        </nav>
      </aside>
    </div>
    <SiteFooter />
  </div>
</template>

<style scoped>
.hg-docs {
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

.hg-docs-layout {
  flex: 1;
  display: grid;
  grid-template-columns: 14rem minmax(0, 46rem) 13rem;
  gap: clamp(1.5rem, 3vw, 3rem);
  width: 100%;
  max-width: var(--hg-width-max);
  margin: 0 auto;
  padding: var(--hg-space-6) var(--hg-site-gutter) 6rem;
}

/* The guide list: groups, sticky beside the guide, scrolling on its own when long. */
.hg-docs-nav,
.hg-docs-toc {
  position: sticky;
  top: calc(var(--hg-bar) + var(--hg-space-5));
  align-self: start;
  max-height: calc(100dvh - var(--hg-bar) - var(--hg-space-6));
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  padding-bottom: var(--hg-space-5);
}
.hg-docs-groups {
  display: grid;
  gap: var(--hg-space-5);
}
.hg-docs-group {
  display: grid;
  gap: 1px;
}
.hg-docs-group-title {
  margin-bottom: var(--hg-space-2);
  font-family: var(--hg-display);
  font-weight: var(--hg-weight-semibold);
  font-size: var(--hg-size-md);
  color: var(--hg-ink);
}
.hg-docs-group a,
.hg-docs-toc a,
.hg-docs-sections a {
  position: relative;
  display: block;
  padding: 0.4rem var(--hg-space-3);
  border-left: 1px solid var(--hg-glass-edge);
  color: var(--hg-ink-muted);
  text-decoration: none;
  font-size: var(--hg-size-sm);
  line-height: 1.4;
  transition: color var(--hg-motion-fast) var(--hg-motion-easing);
}
.hg-docs-group a:hover,
.hg-docs-toc a:hover,
.hg-docs-sections a:hover {
  color: var(--hg-ink);
}
/* Where you are sits on the course line. */
.hg-docs-group a.is-active,
.hg-docs-toc a.is-active {
  color: var(--hg-ink);
}
.hg-docs-group a.is-active::before,
.hg-docs-toc a.is-active::before {
  content: '';
  position: absolute;
  left: -1px;
  top: 0.3rem;
  bottom: 0.3rem;
  width: 2px;
  background: var(--hg-accent);
}
.hg-docs-group a.is-active {
  font-weight: var(--hg-weight-bold);
  background: color-mix(in srgb, var(--hg-accent) 9%, transparent);
}
.hg-docs-toc nav {
  display: grid;
  gap: 1px;
}
.hg-docs-menu {
  display: none;
}

/* The guide: solid glass, about 70 characters a line. */
.hg-docs-main {
  min-width: 0;
  outline: none;
}
.hg-docs-body {
  padding: clamp(1.5rem, 4vw, 3.5rem) clamp(1.25rem, 4.5vw, 4rem) clamp(2rem, 4vw, 3.5rem);
  font-size: 1rem;
  line-height: 1.75;
  color: color-mix(in srgb, var(--hg-ink) 90%, var(--hg-ink-muted));
}
.hg-docs-body > :deep(:first-child) {
  margin-top: 0;
}
.hg-docs-body > :deep(:last-child) {
  margin-bottom: 0;
}
.hg-docs-body :deep(h1) {
  font-family: var(--hg-display);
  font-weight: var(--hg-weight-bold);
  font-size: clamp(var(--hg-size-xxl), 1.4rem + 2vw, var(--hg-size-xxxl));
  line-height: var(--hg-lh-display);
  letter-spacing: -0.01em;
  color: var(--hg-ink);
  margin: 0 0 var(--hg-space-4);
}
/* The lede: the paragraph right under the title. */
.hg-docs-body :deep(h1 + p) {
  font-size: var(--hg-size-md);
  line-height: 1.65;
  color: var(--hg-ink-muted);
  margin-bottom: var(--hg-space-6);
}
.hg-docs-body :deep(h2) {
  font-family: var(--hg-display);
  font-weight: var(--hg-weight-semibold);
  font-size: var(--hg-size-xl);
  letter-spacing: -0.005em;
  line-height: 1.15;
  color: var(--hg-ink);
  margin: 3.25rem 0 var(--hg-space-4);
  padding-top: var(--hg-space-5);
  border-top: 1px solid var(--hg-line);
  scroll-margin-top: calc(var(--hg-bar) + var(--hg-space-4));
}
.hg-docs-body :deep(h2.hg-step) {
  display: flex;
  align-items: center;
  gap: var(--hg-space-4);
}
.hg-docs-body :deep(.hg-step-mark) {
  position: relative;
  isolation: isolate;
  flex: none;
  display: grid;
  place-items: center;
  width: 2.2rem;
  height: 2.2rem;
  font-size: var(--hg-size-md);
  font-weight: var(--hg-weight-bold);
  color: var(--hg-accent);
}
.hg-docs-body :deep(.hg-step-mark)::before {
  content: '';
  position: absolute;
  inset: 0.3rem;
  z-index: -1;
  border: 2px solid var(--hg-accent);
  transform: rotate(45deg);
}
.hg-docs-body :deep(h3) {
  font-size: var(--hg-size-md);
  color: var(--hg-ink);
  margin: var(--hg-space-6) 0 var(--hg-space-2);
  scroll-margin-top: calc(var(--hg-bar) + var(--hg-space-4));
}
.hg-docs-body :deep(p),
.hg-docs-body :deep(ul),
.hg-docs-body :deep(ol),
.hg-docs-body :deep(table),
.hg-docs-body :deep(blockquote),
.hg-docs-body :deep(.hg-docs-code) {
  margin: 0 0 var(--hg-space-5);
}
.hg-docs-body :deep(p) {
  max-width: 68ch;
}
.hg-docs-body :deep(ul),
.hg-docs-body :deep(ol) {
  padding-left: 1.4rem;
}
.hg-docs-body :deep(li) {
  margin-bottom: var(--hg-space-2);
  padding-left: var(--hg-space-1);
}
.hg-docs-body :deep(li::marker) {
  color: var(--hg-accent);
}
.hg-docs-body :deep(li > ul),
.hg-docs-body :deep(li > ol) {
  margin: var(--hg-space-2) 0 0;
}
.hg-docs-body :deep(strong) {
  color: var(--hg-ink);
}
.hg-docs-body :deep(a) {
  color: var(--hg-link);
  text-underline-offset: 3px;
  text-decoration-thickness: 1px;
}
.hg-docs-body :deep(a:hover) {
  text-decoration-thickness: 2px;
}
.hg-docs-body :deep(code) {
  font-family: var(--hg-mono);
  font-size: 0.86em;
  padding: 0.1em 0.4em;
  color: var(--hg-ink);
  background: var(--hg-raised);
  border-radius: var(--hg-radius-sm);
  overflow-wrap: anywhere;
}

/* Code blocks: the console, one line per command, scrolling sideways; Copy sits beside it. */
.hg-docs-body :deep(.hg-docs-code) {
  display: flex;
  align-items: stretch;
  min-width: 0;
  background: var(--hg-console);
  border: 1px solid var(--hg-line);
  border-left: 2px solid var(--hg-accent);
  border-radius: var(--hg-radius-sm);
}
.hg-docs-body :deep(pre) {
  flex: 1;
  min-width: 0;
  margin: 0;
  padding: var(--hg-space-4) var(--hg-space-5);
  overflow-x: auto;
  line-height: 1.6;
  color: var(--hg-console-ink);
}
.hg-docs-body :deep(pre.has-more) {
  mask-image: linear-gradient(90deg, black calc(100% - 3rem), transparent);
}
.hg-docs-body :deep(pre:focus-visible) {
  outline: 2px solid var(--hg-accent);
  outline-offset: -2px;
}
.hg-docs-body :deep(pre code) {
  padding: 0;
  font-size: 0.875rem;
  color: inherit;
  background: none;
  white-space: pre;
  overflow-wrap: normal;
}
.hg-docs-body :deep(.hg-docs-copy) {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--hg-space-2);
  min-width: 6rem;
  min-height: 2.75rem;
  padding: 0 var(--hg-space-4);
  font: inherit;
  font-size: var(--hg-size-sm);
  font-weight: var(--hg-weight-bold);
  color: var(--hg-console-ink);
  background: transparent;
  border: 0;
  border-left: 1px solid color-mix(in srgb, var(--hg-console-ink) 18%, transparent);
  cursor: pointer;
}
.hg-docs-body :deep(.hg-docs-copy:hover) {
  background: color-mix(in srgb, var(--hg-accent) 18%, transparent);
}
.hg-docs-body :deep(.hg-docs-copy:focus-visible) {
  outline: 2px solid var(--hg-accent);
  outline-offset: -2px;
}

/* Notes ("> ...") read as an aside on the margin of the chart. */
.hg-docs-body :deep(blockquote) {
  padding: var(--hg-space-4) var(--hg-space-5);
  border-left: 2px solid var(--hg-link);
  background: color-mix(in srgb, var(--hg-link) 8%, transparent);
  font-size: 0.9375rem;
}
.hg-docs-body :deep(blockquote > :last-child) {
  margin-bottom: 0;
}
.hg-docs-body :deep(img) {
  display: block;
  max-width: 100%;
  height: auto;
  margin: var(--hg-space-5) 0;
  border: 1px solid var(--hg-line);
  border-radius: var(--hg-radius-md);
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.25);
}
.hg-docs-body :deep(table) {
  display: block;
  width: 100%;
  overflow-x: auto;
  border-collapse: collapse;
  font-size: var(--hg-size-sm);
}
.hg-docs-body :deep(th),
.hg-docs-body :deep(td) {
  text-align: left;
  padding: var(--hg-space-3) var(--hg-space-4) var(--hg-space-3) 0;
  border-bottom: 1px solid var(--hg-line);
  vertical-align: top;
}
.hg-docs-body :deep(th) {
  color: var(--hg-ink-muted);
}
.hg-docs-body :deep(hr) {
  border: 0;
  border-top: 1px solid var(--hg-line);
  margin: var(--hg-space-6) 0;
}

/* Previous and next: straight on the chart, under the guide. */
.hg-docs-pager {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--hg-space-4);
  margin-top: var(--hg-space-6);
}
.hg-docs-pager-link {
  display: grid;
  gap: var(--hg-space-1);
  padding: var(--hg-space-4) var(--hg-space-5);
  border-top: 2px solid var(--hg-glass-edge);
  color: var(--hg-ink);
  text-decoration: none;
  transition: border-color var(--hg-motion-fast) var(--hg-motion-easing);
}
.hg-docs-pager-link:hover {
  border-top-color: var(--hg-accent);
}
.hg-docs-pager-dir {
  font-size: var(--hg-size-sm);
  color: var(--hg-ink-muted);
}
.hg-docs-pager-title {
  font-family: var(--hg-display);
  font-weight: var(--hg-weight-semibold);
  font-size: var(--hg-size-lg);
  line-height: 1.2;
}
.hg-docs-pager-link.is-next {
  grid-column: 2;
  text-align: right;
}

/* Mid-size: the sections move into a menu above the guide. */
@media (max-width: 80rem) {
  .hg-docs-layout {
    grid-template-columns: 13rem minmax(0, 46rem);
  }
  .hg-docs-toc {
    display: none;
  }
  .hg-docs-onpage {
    display: block;
    margin-bottom: var(--hg-space-4);
  }
}

/* Narrow: the guide list is a menu too. */
@media (max-width: 52rem) {
  .hg-docs-layout {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--hg-space-4);
    padding-top: var(--hg-space-4);
  }
  .hg-docs-nav {
    position: static;
    max-height: none;
    overflow: visible;
    padding: 0;
  }
  .hg-docs-groups-wide {
    display: none;
  }
  .hg-docs-menu {
    display: block;
  }
}
.hg-docs-menu {
  background: var(--hg-glass);
  border: 1px solid var(--hg-glass-edge);
  border-radius: var(--hg-radius-sm);
  -webkit-backdrop-filter: blur(14px) saturate(1.2);
  backdrop-filter: blur(14px) saturate(1.2);
}
.hg-docs-menu summary {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 0 var(--hg-space-3);
  min-height: 3rem;
  padding: var(--hg-space-3) var(--hg-space-4);
  cursor: pointer;
  list-style: none;
}
.hg-docs-menu summary::-webkit-details-marker {
  display: none;
}
.hg-docs-menu-group {
  grid-column: 1;
  font-size: var(--hg-size-xs);
  color: var(--hg-ink-muted);
}
.hg-docs-menu-title {
  grid-column: 1;
  font-weight: var(--hg-weight-bold);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hg-docs-menu summary :deep(svg) {
  grid-column: 2;
  grid-row: 1 / span 2;
  transition: transform var(--hg-motion-base) var(--hg-motion-easing);
}
.hg-docs-menu[open] summary :deep(svg) {
  transform: rotate(180deg);
}
.hg-docs-menu .hg-docs-groups,
.hg-docs-menu .hg-docs-sections {
  max-height: min(60vh, 32rem);
  overflow-y: auto;
  padding: var(--hg-space-4);
  border-top: 1px solid var(--hg-glass-edge);
}
.hg-docs-sections {
  display: grid;
  gap: 1px;
}
.hg-docs-menu .hg-docs-group a,
.hg-docs-sections a {
  padding-block: 0.6rem;
}

@media (max-width: 36rem) {
  .hg-docs-body {
    font-size: 0.9375rem;
    border-left: 0;
    border-right: 0;
    border-radius: 0;
    margin: 0 calc(-1 * var(--hg-site-gutter));
  }
  .hg-docs-body :deep(pre) {
    padding: var(--hg-space-3) var(--hg-space-4);
  }
  .hg-docs-body :deep(pre code) {
    font-size: 0.8125rem;
  }
  .hg-docs-body :deep(.hg-docs-copy) {
    min-width: 2.75rem;
    padding: 0 var(--hg-space-3);
  }
  .hg-docs-body :deep(.hg-docs-copy span) {
    display: none;
  }
  .hg-docs-pager {
    grid-template-columns: minmax(0, 1fr);
  }
  .hg-docs-pager-link.is-next {
    grid-column: 1;
  }
}
</style>
