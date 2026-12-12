# Hangar design brief: "Night approach"

The dashboard (Control Tower), the public site, the tour, and the guides share one visual system.
This file is the source of truth for it; the values live in `frontend/src/theme/tokens.ts`.

## The idea

Hangar is a hangar: your apps are aircraft, deploys are take-offs, the dashboard is the tower.
The interface is an **approach chart at night**. A living chart sits behind everything (graticule,
terrain contours, the courses of your apps drawn as flight paths, slow blips moving along them),
and the interface floats over it as **instrument glass**. Moving between pages pans the chart to a
new position, so navigating feels like flying somewhere, not swapping boxes.

Spend the boldness in one place: the chart. Everything on top of it is quiet, precise, and legible.

## Color

Night (default) and day (light) charts. Magenta is the course line: the one accent, used for the
active route (primary actions, selection, a deploy under way). Never decorative.

| Token   | Night     | Day       | Use                                            |
| ------- | --------- | --------- | ---------------------------------------------- |
| canvas  | `#08131F` | `#EEF2F6` | Behind the chart                               |
| panel   | `#0F1E30` | `#FFFFFF` | Instrument glass (used translucent, blurred)   |
| raised  | `#172A42` | `#E4EAF1` | Inputs, hovered rows                           |
| line    | `#22384F` | `#CBD5E1` | Hairlines                                      |
| ink     | `#E8EEF5` | `#0E1A2B` | Text                                           |
| muted   | `#8FA3BA` | `#4E6079` | Secondary text                                 |
| accent  | `#F062C0` | `#A8247E` | Course line: focus, active nav, primary action |
| caution | `#F5B841` | `#9A6200` | Runway-light amber: warnings                   |

Status colors follow glass-cockpit convention (cyan setting up, magenta active leg, green
engaged, red warning) and are unchanged. An app stopped by hand reads **Parked**, in the same
quiet tone as Scrubbed. Bars that measure storage or use are data, not the course line, so they
take a chart series color, never the accent.

## Type

- **Display: Barlow Semi Condensed** (600/700), the airport wayfinding sign. Page titles, hero
  lines, big readings. Set large and tight (`letter-spacing: -0.01em`, line-height 1.05). The
  type itself is the headline treatment; no accent words, no italics, no ALL CAPS labels.
- **Interface: B612**, Airbus's cockpit face, for everything people read and operate.
- **Code: JetBrains Mono**, only for what people type or copy exactly.
- Scale (rem): 0.75, 0.8125, 0.9375 (body), 1.0625, 1.3125, 1.625, 2.125, 2.75, 3.75 (hero).
  Prose lines stay under 75 characters.

## Layout

```
+------+------------------------------------------------------------+
| rail |  Page title (display)                        [actions]     |
|      |  one line of context                                       |
| Home |------------------------------------------------------------|
| Apps |  page-specific grid using the full width (max 90rem)       |
| ...  |  primary instrument (glass)   | secondary readings         |
|      |                               | (directly on the chart)    |
| link |                                                            |
| user |                                                            |
+------+------------------------------------------------------------+
```

- A **left rail** (cockpit side panel) holds navigation; on phones it becomes a bottom bar.
- Content is left aligned and uses the whole width with page-specific grids, not a centred column
  of identical cards. Hierarchy comes from size and placement, not from boxing everything.
- **Glass** (`.hg-glass`): translucent panel, `backdrop-filter: blur`, a hairline, and small
  corner ticks. Reserved for instruments that need a surface. Secondary information sits straight
  on the chart.
- Radii stay small (2–6px): chart linework, not bubbles. Pills only for status.

## Motion

- The chart moves slowly and continuously (blips along courses). It pauses when the tab is
  hidden, caps its frame rate, and is static with `prefers-reduced-motion`.
- **One orchestrated moment per navigation:** the chart pans to the page's position (~900 ms) and
  a magenta course line draws across the top of the content as the new page fades in.
- Motion that answers an action (opening, expanding, a deploy taking off) is welcome. No
  fade-up-on-scroll on every section, no hover lift on every card.

## Rules

- Sentence case everywhere. Words say what happens ("Install Jellyfin", toast "Installed").
- Visible keyboard focus (magenta ring), WCAG AA contrast on glass over the busiest chart area,
  44px touch targets on phones, works at 360px wide.
- Empty states invite the next action; errors say what happened and what to do.
- No templated chrome: no eyebrow labels above every heading, no `A · B · C` meta strings, no
  arrows appended to links, no gradient washes.
