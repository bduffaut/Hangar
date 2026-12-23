# Hangar design brief

The dashboard, the public site, the tour, and the guides share one visual system.
This file is the source of truth for it; the values live in `frontend/src/theme/tokens.ts`.

## The idea

The dashboard is a tool people use to run their server, so it reads like one: plain words, a
calm canvas, clear structure, and one accent (D94). The aviation theme is garnish, kept to the
name Hangar, the logo, the display face on titles, and the **living chart** (graticule, terrain
contours, your apps' courses as flight paths) behind the public site, sign-in and setup. Dashboard
pages sit on the plain canvas, so nothing moves behind data.

## Color

Night (default) and day (light) palettes. Magenta is the one accent: primary actions, focus,
selection and the current page. Never decorative.

| Token   | Night     | Day       | Use                                            |
| ------- | --------- | --------- | ---------------------------------------------- |
| canvas  | `#08131F` | `#EEF2F6` | Behind the chart                               |
| panel   | `#0F1E30` | `#FFFFFF` | Cards (`.hg-glass`), dialogs, menus            |
| raised  | `#172A42` | `#E4EAF1` | Inputs, hovered rows                           |
| line    | `#22384F` | `#CBD5E1` | Hairlines                                      |
| ink     | `#E8EEF5` | `#0E1A2B` | Text                                           |
| muted   | `#8FA3BA` | `#4E6079` | Secondary text                                 |
| accent  | `#F062C0` | `#A8247E` | Course line: focus, active nav, primary action |
| caution | `#F5B841` | `#9A6200` | Warnings (same as `warning`)                   |

Semantic colors carry one meaning each: **success** (green), **warning** (amber), **danger**
(red), **info** (cyan) and **neutral** (grey). Each deploy status takes one of them and one icon,
everywhere: Queued (neutral, clock), Building and Starting (info, turning circle), Live (success,
tick), Failed (danger, cross), Cancelled and Stopped (neutral). Bars that measure storage or use
are data, so they take a chart series color, never the accent.

## Type

- **Text: IBM Plex Sans** for everything people read and operate, at 16 px with a line height of
  1.5. Small text (13 and 14 px) is for metadata only: timestamps, counts, badges.
- **Display: Barlow Semi Condensed**, the airport sign, for page titles and big readings only.
- **Code: JetBrains Mono**, only for what people type or copy exactly, and logs.
- Scale (px): 13, 14, 16 (body), 18, 20, 24, 30, 36, and 60 for the public site's hero. Prose
  lines stay under 70 characters. Sentence case everywhere; no small capitals.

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

- A **left rail** (cockpit side panel) holds navigation, with search first and what is about you at
  its foot. On phones it becomes a bottom bar, and a slim top bar with search, alerts and your
  account; everything else is in the Menu sheet.
- **A page's actions sit on its title's line**, and under it on narrow screens. The primary is what
  people came to do: on a running web app that is **Open**.
- Content is left aligned and uses the whole width with page-specific grids, not a centred column
  of identical cards. Hierarchy comes from size and placement, not from boxing everything.
- **Cards** (`.hg-glass`, `HgPanel`): solid panel, a hairline, a slight shadow. A card never
  scrolls inside itself.
- Spacing on a 4 px grid; radii 4, 6, 8 and 12 px; three elevations. Pills only for status.
- Controls: primary actions 40 px tall, others at least 32 px, 44 px on touch screens. The
  compact density (Account) tightens spacing and controls, never the text.

## Motion

- Where the chart shows (public site, sign-in, setup), it moves slowly and continuously. It pauses
  when the tab is hidden, caps its frame rate, and is static with `prefers-reduced-motion`.
- Dashboard pages fade in on navigation; nothing else moves on its own.
- Motion that answers an action (opening, expanding, a deploy taking off) is welcome. No
  fade-up-on-scroll on every section, no hover lift on every card.
- **Everything you can press gives under the finger**, within 100 ms, and springs back (`--hg-press`
  in `theme/base.css`: 0.97, icons 0.92, large cards 0.985). A link that looks like a button or a
  tile gets the class `hg-press`.
- **Hover is for a mouse.** Write `:hover` as usual; the build puts it behind
  `@media (hover: hover)` (`lib/hover.ts`), so it never sticks after a tap.
- **What you can drag follows the finger**, keeps its speed when let go, and can be caught
  (`lib/sheet.ts`). With reduced motion it fades instead.

## Rules

- Sentence case everywhere. Words say what happens ("Install Jellyfin", toast "Installed").
- Visible keyboard focus (magenta ring), WCAG 2.2 AA contrast,
  44px touch targets on phones, works at 360px wide.
- Empty states invite the next action; errors say what happened and what to do.
- No templated chrome: no eyebrow labels above every heading, no `A · B · C` meta strings, no
  arrows appended to links, no gradient washes.
