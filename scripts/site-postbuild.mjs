// After `vite build` of the public site (VITE_HANGAR_SITE=1): the site is served as plain files
// (docker/site.nginx.conf), so every page gets its own index.html (a copy of the app's, with its
// own title, description, and social preview), and anything else gets the app through 404.html.
// The site serves no scripts: the install command downloads from the GitHub release (D41).
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const out = path.join(root, 'frontend/dist-site')
const template = readFileSync(path.join(out, 'index.html'), 'utf8')
const SITE = 'https://hangar.benduffaut.com'

const escape = (text) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** A guide's lede: the first paragraph after its title, as plain text. */
function lede(markdown) {
  const after = markdown.split(/^#\s.+$/m)[1] ?? ''
  const paragraph = after.trim().split(/\n\s*\n/)[0] ?? ''
  return paragraph
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

const front = {
  title: 'Hangar: deploy from GitHub to a computer you own',
  description:
    'Turn a spare laptop, mini PC, or Raspberry Pi into your own Vercel. Push to GitHub and your app goes live on your domain, with ready-made apps, private by default over Tailscale. Free and open source.',
}

/** Every page of the site, with what a search result or a shared link should say about it. */
const pages = [
  { path: '', ...front },
  {
    path: 'tour',
    title: 'Tour – Hangar',
    description:
      'The Hangar dashboard with a sample hangar, running in your browser. Nothing to install.',
  },
  {
    path: 'docs',
    title: 'Guides – Hangar',
    description:
      'Every step, from installing Hangar to putting apps on the internet and sharing with family.',
  },
  {
    path: 'install',
    canonical: 'docs/install',
    title: 'Install Hangar – Hangar',
    description: front.description,
  },
  {
    path: 'privacy',
    title: 'Privacy – Hangar',
    description:
      'This site has no accounts, no cookies, and no analytics. Your Hangar runs on your own computer.',
  },
]
for (const file of readdirSync(path.join(root, 'docs/guides')).filter((f) => f.endsWith('.md'))) {
  const text = readFileSync(path.join(root, 'docs/guides', file), 'utf8')
  const title = /^#\s+(.+)$/m.exec(text)?.[1] ?? file
  pages.push({
    path: `docs/${file.replace(/\.md$/, '')}`,
    title: `${title} – Hangar`,
    description: lede(text) || front.description,
  })
}

// The social preview: a picture of the front page, kept in the repository (frontend/src/site).
const image = path.join(root, 'frontend/src/site/og.png')
const hasImage = existsSync(image)
if (hasImage) copyFileSync(image, path.join(out, 'og.png'))

function page({ path: where, title, description, canonical }) {
  const url = `${SITE}/${canonical ?? where}`
  const meta = [
    `<meta name="description" content="${escape(description)}" />`,
    `<link rel="canonical" href="${url}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="Hangar" />`,
    `<meta property="og:title" content="${escape(title)}" />`,
    `<meta property="og:description" content="${escape(description)}" />`,
    `<meta property="og:url" content="${url}" />`,
    ...(hasImage
      ? [
          `<meta property="og:image" content="${SITE}/og.png" />`,
          `<meta property="og:image:width" content="1200" />`,
          `<meta property="og:image:height" content="630" />`,
          `<meta property="og:image:alt" content="The Hangar front page: a deploy flying from push to live." />`,
          `<meta name="twitter:card" content="summary_large_image" />`,
        ]
      : [`<meta name="twitter:card" content="summary" />`]),
  ].join('\n    ')
  return template
    .replace(/<title>[^<]*<\/title>/, `<title>${escape(title)}</title>`)
    .replace(/\s*<meta name="description"[^>]*>/, '')
    .replace('</head>', `    ${meta}\n  </head>`)
}

for (const p of pages) {
  const dir = path.join(out, p.path)
  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, 'index.html'), page(p))
}
writeFileSync(
  path.join(out, '404.html'),
  page({ path: '', ...front }).replace(/\s*<link rel="canonical"[^>]*>/, ''),
)
writeFileSync(
  path.join(out, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages
    .filter((p) => p.path !== 'install')
    .map((p) => `  <url><loc>${SITE}/${p.path}</loc></url>`)
    .join('\n')}\n</urlset>\n`,
)
writeFileSync(
  path.join(out, 'robots.txt'),
  `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`,
)
console.log(`Site ready in ${path.relative(root, out)}: ${pages.length} pages`)
