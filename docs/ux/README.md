# UX pictures and measures

The UX overhaul (plan.md, "UX overhaul", and decision D94) is measured with pictures and numbers
taken from the demo site, the same dashboard the public site shows under `/tour`.

- `before/`: every page before the overhaul, at 1440 px (`*-desktop.jpg`) and 390 px
  (`*-phone.jpg`), with the page metrics in `metrics-desktop.json` and `metrics-phone.json`.
- `after-N-<phase>/`: the same pages after phase N (`after-2-foundations`, `after-3-words`, …),
  with the same names, so any two folders can be compared side by side.
- `sus.md`: the System Usability Scale questionnaire and how to run it.

## Taking the pictures again

Pictures need Playwright's Chromium. When it can be installed locally:

```sh
pnpm exec playwright install chromium
HANGAR_REVIEW_SHOTS=1 pnpm test:site review
```

The pictures and `metrics.json` land in `.cache/review/desktop` and `.cache/review/phone`.

When the browser cannot be downloaded (as in a cloud session), push the branch to `shots/<name>`.
The **Review pictures** workflow runs the same command and prints the pictures into its log as a
base64 tar between `REVIEW SHOTS BEGIN` and `REVIEW SHOTS END`. Copy that part of the log, decode it
with `base64 -d | tar xz`, and you have the same folders.

Pictures kept here are shrunk to 960 px wide (390 on phones) and cut at 6000 px tall to keep the
repo small.

## What the metrics mean

`e2e/site/review-metrics.spec.ts` reads each page after it settles:

| Field                                | Meaning                                                           |
| ------------------------------------ | ----------------------------------------------------------------- |
| `words`, `wordsFirstScreen`          | Words on the page, and in the first screen                        |
| `textElements`                       | Elements that hold text of their own                              |
| `textUnder16`, `textUnder13`         | Of those, how many are drawn under 16 px and under 13 px          |
| `controls`                           | Buttons, links, inputs and other things to press                  |
| `controlsUnder24`, `controlsUnder40` | Of those, how many are under 24 px and 40 px tall                 |
| `primaryButtons`                     | Filled (primary) buttons on screen                                |
| `families`                           | Type families in use                                              |
| `commands`                           | Commands shown for a terminal (`sudo`, `ssh`, `docker` and so on) |
