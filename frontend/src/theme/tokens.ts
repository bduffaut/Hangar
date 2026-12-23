// The single source of every color, font, and size in the dashboard. Change a value here and
// both our own styles (CSS variables) and the component library (its preset) follow.
import type { DeploymentStatus } from '@hangar/shared'

export type ColorScheme = 'dark' | 'light'

export interface Palette {
  /** Page background. */
  canvas: string
  /** Panels and strips sitting on the canvas. */
  panel: string
  /** Inputs, hovered rows, and anything raised above a panel. */
  raised: string
  /** Hairline borders and dividers. */
  line: string
  /** Primary text. */
  ink: string
  /** Secondary text: help, timestamps, labels. */
  inkMuted: string
  /** The magenta line: focus rings, active navigation, routes, selected things. */
  accent: string
  /** Fill of primary buttons: the magenta line, deep enough for white text. */
  accentFill: string
  /** Text placed on the accent fill. */
  onAccent: string
  /** Links: the blue of airports on an aeronautical chart. */
  link: string
  /** Gauge readings in their caution range. */
  caution: string
  /** Background of the build log and runtime output. */
  console: string
  consoleInk: string
  /** Destructive actions, failures, and errors. */
  danger: string
  /** Semantic colors (D94): one meaning each, used for status, messages, and findings. */
  success: string
  warning: string
  info: string
  neutral: string
  /** Dims the page behind dialogs and the guided tour. */
  scrim: string
  /** Card surface (`.hg-glass`): the panel color, solid since the chart left dashboard pages. */
  glass: string
  /** The hairline around a card. */
  glassEdge: string
}

/**
 * Night chart (dark) and day chart (light), after aeronautical charts: deep navy or white paper,
 * airport blue for links, and magenta, the color of the course line on a navigation display, as
 * the one accent. Magenta means "on the route": primary actions and deployments under way.
 */
export const palettes: Record<ColorScheme, Palette> = {
  dark: {
    canvas: '#08131F',
    panel: '#0F1E30',
    raised: '#172A42',
    line: '#22384F',
    ink: '#E8EEF5',
    inkMuted: '#8FA3BA',
    accent: '#F062C0',
    accentFill: '#C0338F',
    onAccent: '#FFFFFF',
    link: '#7DB8F7',
    caution: '#F5B841',
    console: '#07111C',
    consoleInk: '#D5DEE9',
    danger: '#FF6B6B',
    success: '#4FDB8E',
    warning: '#F5B841',
    info: '#4FD1EA',
    neutral: '#9AABC0',
    scrim: 'rgba(3, 8, 15, 0.72)',
    glass: '#0F1E30',
    glassEdge: '#22384F',
  },
  light: {
    canvas: '#EEF2F6',
    panel: '#FFFFFF',
    raised: '#E4EAF1',
    line: '#CBD5E1',
    ink: '#0E1A2B',
    inkMuted: '#4E6079',
    accent: '#A8247E',
    accentFill: '#A8247E',
    onAccent: '#FFFFFF',
    link: '#1859A8',
    caution: '#9A6200',
    console: '#0E1A2B',
    consoleInk: '#D5DEE9',
    danger: '#C42B2B',
    success: '#127A47',
    warning: '#9A6200',
    info: '#0A7894',
    neutral: '#55667D',
    scrim: 'rgba(14, 26, 43, 0.5)',
    glass: '#FFFFFF',
    glassEdge: '#CBD5E1',
  },
}

/**
 * Each deploy status takes the semantic color of what it means (D94): neutral while it waits or
 * after it was cancelled, info while it builds and starts, success when live, danger when it
 * failed. Each meets 3:1 against its panel as a mark and 4.5:1 as text (WCAG AA).
 */
export const statusColors: Record<ColorScheme, Record<DeploymentStatus, string>> = {
  dark: {
    queued: '#9AABC0',
    building: '#4FD1EA',
    deploying: '#4FD1EA',
    ready: '#4FDB8E',
    failed: '#FF6B6B',
    cancelled: '#7C8EA6',
  },
  light: {
    queued: '#55667D',
    building: '#0A7894',
    deploying: '#0A7894',
    ready: '#127A47',
    failed: '#C42B2B',
    cancelled: '#6E7F96',
  },
}

/** Chart series colors: the magenta line first, then distinct chart hues. */
export const chartSeries: Record<ColorScheme, string[]> = {
  dark: ['#F062C0', '#4FD1EA', '#7DB8F7', '#4FDB8E', '#F2B33D'],
  light: ['#A8247E', '#0A7894', '#1859A8', '#127A47', '#9A6200'],
}

/**
 * Terminal colors for build logs and runtime output. The console background is dark in both
 * themes, so one set works everywhere. `accent` marks Hangar's own lines in the log.
 */
export const terminal = {
  black: '#6F819B',
  red: '#FF7B7F',
  green: '#5FE3A1',
  yellow: '#F5C76B',
  blue: '#7DB8F7',
  magenta: '#F48AD0',
  cyan: '#5FE3DD',
  white: '#E9EFF6',
  accent: '#F062C0',
} as const

/**
 * The living chart behind the app (components/fx). Strengths are alphas over the canvas, kept low
 * so the chart reads as a texture and never competes with text.
 */
export const backdrop: Record<
  ColorScheme,
  {
    /** Graticule, terrain contours, and course lines are drawn in this ink. */
    ink: string
    /** Waypoint labels. */
    label: string
    grid: number
    gridMajor: number
    terrain: number
    terrainIndex: number
    course: number
    /** Opacity of the edge fade that settles the chart into the canvas color. */
    vignette: number
  }
> = {
  dark: {
    ink: '#7E9CC0',
    label: '#8FA3BA',
    grid: 0.07,
    gridMajor: 0.13,
    terrain: 0.09,
    terrainIndex: 0.17,
    course: 0.32,
    vignette: 0.85,
  },
  light: {
    ink: '#4E6E96',
    label: '#4E6079',
    grid: 0.08,
    gridMajor: 0.14,
    terrain: 0.08,
    terrainIndex: 0.15,
    course: 0.34,
    vignette: 0.7,
  },
}

export const typography = {
  /**
   * IBM Plex Sans for everything people read (D94): open letters at small sizes, figures that line
   * up in tables, and a monospace sibling's feel. 16 px body, never under 13 px.
   */
  family:
    '"IBM Plex Sans Variable", "IBM Plex Sans", system-ui, -apple-system, "Segoe UI", sans-serif',
  /**
   * Barlow Semi Condensed, the face of airport signs, for page titles and big readings only: the
   * one place the aviation theme shows in the type.
   */
  display: '"Barlow Semi Condensed", "IBM Plex Sans Variable", system-ui, sans-serif',
  /** Readings, addresses, statuses: the body face with figures of one width. */
  data: '"IBM Plex Sans Variable", "IBM Plex Sans", system-ui, -apple-system, "Segoe UI", sans-serif',
  /** For what people type or copy exactly: commit IDs, addresses in inputs, logs. */
  mono: '"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, "SF Mono", Menlo, monospace',
  /**
   * One type scale, in rem (16 px root): 13, 14, 16, 18, 20, 24, 30, 36, and 60 for the public
   * site's hero. `xs` is for metadata only (timestamps, counts, badges); text people read is
   * `base` or larger.
   */
  size: {
    xs: '0.8125rem',
    sm: '0.875rem',
    base: '1rem',
    md: '1.125rem',
    lg: '1.25rem',
    xl: '1.5rem',
    xxl: '1.875rem',
    /** Display titles. */
    xxxl: '2.25rem',
    /** Hero lines on the public site. */
    hero: '3.75rem',
  },
  lineHeight: { display: '1.1', tight: '1.25', body: '1.5', console: '1.6' },
  weight: { regular: '400', medium: '500', semibold: '600', bold: '700' },
} as const

/** Corners: small on controls, larger on cards and dialogs; pills are for status only. */
export const radius = { sm: '4px', md: '6px', lg: '8px', xl: '12px', pill: '999px' } as const

/** Elevation: cards sit just above the page, menus above that, dialogs on top. */
export const elevation = {
  1: '0 1px 2px rgb(0 0 0 / 0.12)',
  2: '0 8px 24px -12px rgb(0 0 0 / 0.35)',
  3: '0 24px 64px -24px rgb(0 0 0 / 0.55)',
} as const

/**
 * Control heights (D94): primary actions 40 px, everything else at least 32 px, 44 px on touch
 * screens. The compact density (Account) tightens spacing and these, never the text.
 */
export const controls = {
  comfortable: { primary: '2.5rem', control: '2.5rem', small: '2rem' },
  compact: { primary: '2.25rem', control: '2rem', small: '2rem' },
} as const

/** Brand colors of the add-on services, shown as their marks. */
export const addonInk = {
  postgres: '#4F8FD6',
  mysql: '#E0913A',
  redis: '#E0574F',
  mongodb: '#4FAE6A',
} as const

/** Spacing on a 4 px grid. */
export const space = {
  1: '0.25rem',
  2: '0.5rem',
  3: '0.75rem',
  4: '1rem',
  5: '1.5rem',
  6: '2rem',
  7: '3rem',
  8: '4rem',
} as const

/** The compact density's spacing: the larger steps shrink by one. */
export const compactSpace = { 4: '0.75rem', 5: '1rem', 6: '1.5rem', 7: '2rem', 8: '3rem' } as const

export const layout = {
  /** Comfortable reading width for forms and prose (about 70 characters). */
  narrow: '40rem',
  /** The help panel on wide screens. */
  help: '22rem',
  /** Content width of reading pages. */
  wide: '76rem',
  /** The widest content gets, inside the app frame. */
  max: '90rem',
  /** The navigation rail on wide screens. */
  rail: '14.5rem',
  /** Height of the log viewers. */
  console: 'min(65vh, 40rem)',
} as const

export const motion = {
  /** A finger going down: quick, so every tap is answered at once. */
  press: '100ms',
  fast: '140ms',
  /** Letting go: pairs with `spring`. */
  snap: '180ms',
  base: '220ms',
  /** A side panel coming in; it leaves in `base`. Both pair with `panel`. */
  slide: '320ms',
  /** The one orchestrated moment per navigation: chart pan and course line. */
  route: '900ms',
  easing: 'cubic-bezier(0.2, 0, 0, 1)',
  /** A control springing back into place, without a bounce. */
  spring: 'cubic-bezier(0.23, 1, 0.32, 1)',
  /** Something large moving in from its edge. */
  panel: 'cubic-bezier(0.32, 0.72, 0, 1)',
  /** Ease in and out, for the chart pan. */
  glide: 'cubic-bezier(0.65, 0, 0.35, 1)',
} as const
