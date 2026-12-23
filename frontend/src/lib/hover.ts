// Hover styles, only where something can hover. A tap on a phone leaves `:hover` stuck on whatever
// was tapped, so a button looks pressed until the next tap somewhere else. This runs over every
// stylesheet at build time (vite.config.ts) and puts each hover rule behind a media query, so no
// component has to remember to. A rule that mixes hover with something else, such as
// `a:hover, a:focus-visible`, is split: only the hover half moves.

import type { CSSOptions } from 'vite'

type PostcssPlugin = NonNullable<
  Exclude<CSSOptions['postcss'], string | undefined>['plugins']
>[number]

/** The part of PostCSS this needs, so the package itself is not a dependency. */
interface Rule {
  type: string
  selector: string
  selectors: string[]
  parent?: Rule & { name?: string; params?: string }
  clone(overrides?: object): Rule
  before(node: unknown): void
  replaceWith(node: unknown): void
  append(node: unknown): void
}
interface Helpers {
  AtRule: new (options: { name: string; params: string; nodes: unknown[] }) => unknown
}

const QUERY = '(hover: hover)'
const hovers = (selector: string) => selector.includes(':hover')

export function hoverOnlyWhereItExists(): PostcssPlugin {
  const plugin = {
    postcssPlugin: 'hangar-hover',
    Rule(rule: Rule, { AtRule }: Helpers) {
      if (!hovers(rule.selector)) return
      for (let up = rule.parent; up; up = up.parent) {
        if (up.type === 'atrule' && up.name === 'media' && up.params?.includes('hover')) return
      }
      const plain = rule.selectors.filter((selector) => !hovers(selector))
      if (plain.length) rule.before(rule.clone({ selectors: plain }))
      const own = rule.clone({ selectors: rule.selectors.filter(hovers) })
      rule.replaceWith(new AtRule({ name: 'media', params: QUERY, nodes: [own] }))
    },
  }
  return plugin as unknown as PostcssPlugin
}
