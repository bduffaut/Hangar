# Hangar platform plan

The spec (Dec 12) turns Hangar from a deploy tool with a dashboard into a managed server: the whole
server described by one `hangar.yml`, a small core with modules around it, and a runtime layer
that Docker implements today and k3s can implement later. This file says what already exists, what
the MVP still needs, the decisions behind the shape, and the checklist. It is kept current as the
work lands.

## Where to pick up (Dec 16)

**Dec 22:** next up is the terminal, Hangar on the phone, a desktop app and Claude Code connected
to Hangar (MCP); see "Next up (Dec 22)" below.

**Dec 17: the UX overhaul is under way** (section below): seven pull requests, each merged once CI
passes.

Everything that can be built and checked without Ben's hardware is merged. What is left needs a
real machine, so it continues in Claude Code sessions on Ben's own computers:

- **On the Mac:** [docs/handoff/mac.md](docs/handoff/mac.md). Day-to-day development, the checks
  that need the real server (reached over Tailscale and SSH), k3s on the server, the `cluster`
  module, the last clean-up, and the v0.5.0 release.
- **On the Windows PC:** [docs/handoff/pc.md](docs/handoff/pc.md). Charter nodes (D90) and the
  terminal, Claude Code and self-recovery (D91) are built; the note lists what only the real PC
  can check: setup, the GPU, the terminal from the iPhone, a restart with nobody signed in, and a
  real week away.

The browser is the place to run Hangar (D92): every setting, `hangar.yml` included, can be read
and changed in the Control Tower, and search everywhere (Ctrl/⌘K) reaches every page, app, setting
and Guide section. Only recovering a lost admin password, the first setup code and switching
public HTTPS to Let's Encrypt still need the server's command line, because each changes the
server itself.

Each note says what is done, what is left for that machine, how to set it up, how to run the
checks, and the first tasks. Keep this file and both notes current as work lands.

**Every feature change updates the Guide in the same pull request.** The dashboard's Guide tab is
the manual in `docs/manual/` (decision 23 below). Whatever a pull request adds or changes for a
user, its chapter says how to do it, step by step, before the pull request merges.

## The feel of the dashboard (Dec 23): built (branch `ui-polish`, D107)

- [x] Press, hover and motion rules in one place; the phone Menu as a sheet you can drag.
- [x] Search first in the rail; page actions beside the title; Open as an app's main button.
- [x] Phone fixes on Computers, Settings, Metrics, People and an app's page.
- [x] The interaction pass (branch `interaction-pass`, D108): everything that opens or closes moves
      both ways, starting with Help, the FAQ, Search and "Health and terminal".
- [ ] On the iPhone: judge the press, the Menu's drag and the bottom bar with a real thumb.
- Later: Computers in the phone's bottom bar in place of Guide, if the terminal is used daily.

## Next up (Dec 22): the terminal, Hangar on the phone, a desktop app, and Claude Code (MCP)

Decided with Ben on Dec 22, while a Claude Code session ran on the PC through Hangar's terminal.

### 1. The terminal: built (branch `terminal-native`, D98 and D99), not yet on the server

- [x] Copy and paste, OSC 52, Select text on a phone (D98).
- [x] Pictures and files by paste, drop or **Add image**; scrolling back; Shift+Enter; the keys of
      Windows Terminal on Windows (D99).
- [x] Sessions as tabs with what runs in them; **New window** without the dashboard; ending asks.
- [x] Rehearsed on a local systemd machine: a program kept its process through the agent's update.
- [ ] `pnpm ship`: on Dec 22 the server still ran `f0cdf53`, from before D98, which is why none of
      it showed.
- [ ] On the PC, press **Update it** on the terminal page once. Then check a picture in Claude Code
      from the Mac and the iPhone.
- Later: tmux split panes from buttons; renaming a session.

### 2. Hangar as an installable web app on the iPhone (PWA) with push alerts

Chosen over a native iPhone app (Capacitor, App Store) because it is one codebase, needs no Apple
developer account, and iOS 16.4+ delivers Web Push to home-screen web apps.

- A web app manifest and icons, so Safari's "Add to Home Screen" (and Chrome/Edge's Install on the
  Mac and PC) opens Hangar in its own window.
- A small service worker that only receives pushes and opens the right page on a tap; no offline
  cache of the dashboard (it must always be live data, and the tower stays Tailscale-only).
- Web Push as a new alert channel kind next to ntfy, email and webhooks (D66): VAPID keys made at
  first start and sealed, a per-device subscription saved per user, "Turn on notifications on this
  device" in Alerts, quiet hours and the summary as for every channel.
- The server only sends outbound to Apple's and Google's push services, so nothing new listens on
  the internet. Needs the tower's HTTPS name (`*.ts.net`, D40): Web Push does not work over plain
  http.
- Until it lands: the existing **ntfy** channel plus the ntfy app already gives phone pushes.
- Needs: contract endpoints for subscribe/unsubscribe and a test push, demo answers, the Alerts
  chapter in the Guide, a decision row.

### 3. A desktop app for the Mac and the PC (Tauri)

Tauri, not Electron: it uses the system's web view, so it is about 10 MB instead of about 150 MB,
and its Rust side is where the PC-specific work goes.

- A window on the Control Tower (the same dashboard as the browser), a tray / menu-bar icon with
  status (deploys, alerts, the PC lent or in use), start at login, native notifications.
- Hangar keeps working in the browser; the app is an extra, never the only way in.
- On the PC, it takes over what `watcher.ps1` and `keeper.ps1` do (idle and full-screen detection,
  starting WSL, keeping the PC awake on AC), so there is one thing to install instead of scripts and
  a scheduled task. Ben does not want a tab left open to watch things: the app runs in the
  background from sign-in.
- Same rules as the charter agent (D90, D91): one outbound connection with the computer's key,
  nothing listening, admin only, Tailscale only. It reports and obeys; core still decides.
- Open questions: signing (Apple notarisation, Windows SmartScreen), auto-update channel (GitHub
  Releases), and whether the Mac app also pairs as a charter computer.

### 4. Claude Code connected to Hangar (MCP)

Asked for by Ben on Dec 22, and researched the same day: feasible now. Hangar serves MCP on its
Tailscale address, so Claude Code on the Mac or the PC can run apps, change settings and use the
PC's terminals. Seeing and clicking the Windows desktop needs a helper on the PC, so it comes last.
Phases 2 to 4 are built: Claude Code reads, and manages apps and settings or uses terminals if the key
is allowed to.

Set-up is a key made in Settings and one `claude mcp add --transport http` command with the key as a
Bearer header. The phone uses Remote Control into that session, which keeps the computer's MCP
servers. Claude's cloud sessions cannot reach a Tailscale-only address.

- [ ] **Phase 1: try desktop control with no Hangar code.** On the PC, computer use in the Claude
      desktop app (it supports Windows; the CLI's is macOS only), or the open-source Windows-MCP with
      telemetry off and its PowerShell and Registry tools excluded. Shows whether phase 5 is worth it.
- [x] **Phase 2: the connection, and reading** (D100, branch `mcp-read`; not tried on the real
      server yet). An `mcp` module (D77), off by default, on the official
      TypeScript SDK v2. Tools: apps, status, logs, deployments, metrics, security findings,
      computers, and `hangar.yml`.
- [x] **Phase 3: apps and settings** (D102, branch `mcp-manage`; not tried on the real server yet).
      Deploy, start, stop, restart, roll back, install from the
      catalog, queue a PC job. Settings go through `hangar.yml`: show the plan, then apply, refused if
      the file changed meanwhile (D92).
- [x] **Phase 4: terminals on the PC** (D103, branch `mcp-terminal`; needs **Update it** on the PC's
      terminal page before it works there). List and open sessions, run a command, read the screen, send
      keys, over the agent's existing outbound link (D91) with a new command in `terminal.py`. The
      same tmux session can be watched in the browser.
- [ ] **Phase 5: the Windows desktop.** Launch apps, screenshot, click and type, inside the Tauri app:
      it must run in the signed-in Windows session, and the terminal agent lives in WSL.

Safety rules:

- **Keys are new work:** the API accepts only browser sign-ins today (cookie, Origin, CSRF). Admin
  only, HTTPS over Tailscale only, stored hashed, shown once, with an expiry and Revoke.
- **Four permissions per key:** read, manage apps and settings, terminal, desktop. A new key only
  reads. Terminal means everything the PC account can do, and the page says so.
- **Not in the first version:** deleting apps or storage, restoring backups, revealing secrets, users
  and passwords, making keys.
- **Logs and web pages can carry instructions aimed at Claude**, so the server enforces permissions
  and records every call on an activity page.
- About 20 hand-picked tools, not every endpoint, behind the same checks as the dashboard.

To check on the real PC:

- Whether Windows apps opened from WSL show on screen when `keeper.ps1` started WSL before sign-in
  (probably not).
- Desktop control needs someone signed in and the PC unlocked, so it may not suit a week away.
- Claude's clicks probably count as Ben being back and would pause queued jobs; the watcher would
  need to tell them apart.

Built Dec 22 (D104 to D106): the server's own terminal under Computers (`sudo hangar-terminal`), log
search, the timeline, backups, metrics over time and waiting for deploys in Claude Code, and terminal
scrolling done in the browser. Still to look at on real hardware: scrolling from the iPhone.

Each phase ships with its decision row, Guide chapter, demo answers and tests. Suggested order, for
Ben to confirm: phases 2 to 4 after the terminal work and before the iPhone web app, phase 5 with the
Tauri app. Decided on Dec 22: a key's terminal permission is enough; Hangar does not ask again each
session.

### 5. The PC's screen on the Mac (remote desktop): waits for the desktop app

Asked for by Ben on Dec 22, and researched the same day: feasible. **Parked until the desktop app
(item 3) is being built;** Hangar stays in the browser for now. Nothing here is built yet.

The goal: mirror the PC onto the Mac in a window that pops out and goes full screen, where every key
goes to the PC except one combination that leaves, Control+Option+Q.

**Why it waits for the app:** a browser on a Mac cannot take every key. Chrome's Keyboard Lock works
only in full screen and has no system-level capture on macOS (`keyboard_hook_mac.mm` in Chromium
returns nothing), so ⌘Tab, ⌘Space and Ctrl+arrows stay with the Mac; Safari has no Keyboard Lock. A
Mac app can catch them with an event tap, once Ben grants Accessibility and possibly Input Monitoring.

How it would work:

- **On the PC:** Sunshine captures the screen and encodes it on the RTX 4080. It runs as a Windows
  service that follows the console session, so the lock and sign-in screens should work too.
- **On the Mac:** a window of the desktop app. Control+Option+Q is handled on the Mac and never sent;
  a dropped connection gives the keyboard back and releases any held keys.
- **Through Hangar:** the Connect button, permissions and status. The video goes straight from the PC
  to the Mac over Tailscale, since a detour through the server would add lag.
- Not Windows' own Remote Desktop: it needs Windows Pro and takes over the session, not mirrors it.

Order of work, once the desktop app starts:

- [ ] **Phase 1: try it with no Hangar code.** Sunshine on the PC, Moonlight on the Mac: picture, lag,
      the sign-in screen, and whether Moonlight captures ⌘Tab (its exit is fixed at
      Control+Option+Shift+Q). Can be done any time.
- [ ] **Phase 2:** Hangar sets Sunshine up and shows its status on the Computers page.
- [ ] **Phase 3:** the viewer, with pop-out and full screen, perhaps on moonlight-web-stream. It also
      opens in a browser and on the iPhone, without the Mac's system shortcuts.
- [ ] **Phase 4:** full keyboard capture and the exit combination, in the Mac app.

To sort out:

- Tailscale runs only inside Ubuntu on the PC, so Windows needs it too; running both needs testing.
- Sunshine accepts incoming connections, which breaks "nothing listens on the PC" (D91). Limit it to
  the Tailscale address and Ben's own devices, admin only, and record the exception as a decision.
- A PC screen that is off or unplugged may need a virtual display.
- Ctrl+Alt+Delete needs a button. Trackpad swipes may still go to the Mac.
- Sunshine and moonlight-web-stream are GPL-3.0: run them as separate programs, or check the licence
  before copying any code in.
- Open: ⌘ as the Windows key by default, with a switch for Mac-style shortcuts where ⌘C is Ctrl+C
  (suggested).

### Not now: splitting traffic between the server and the PC

Considered and set aside on Dec 22. Running stateless apps on both machines with Traefik weights,
a second Cloudflare tunnel connector on the PC, or full k3s for apps (D86) each work in principle,
but stored data cannot live in two places, and the server and PC are on different networks.
Zero-downtime deploys on one machine are the smaller feature to look at first if downtime matters.

## UX overhaul (Dec 17)

Ben's brief (Dec 17): the dashboard is hard to read and harder to use. Two vocabularies, many ways
to add an app, long pages with explanations floating away from their controls, problems that only
say "run this in a terminal", small text, and a Guide that is blank on the real server. This
section is the audit, the decisions and the plan. It is built in seven pull requests, each merged
once CI passes (Ben asked for no wait for review). Decision D94 in `docs/ARCHITECTURE.md` records
the shape. Pictures of every page before the work are in [docs/ux/before](docs/ux/before), taken
at 1440 and 390 px wide (`docs/ux/README.md` says how to take them again).

### What the audit found

Each finding from the brief was checked against the code and the pictures.

1. **Two vocabularies.** Confirmed. A project's badge says **Airborne** while its own panel says
   **Live** ([project overview](docs/ux/before/project-overview-desktop.jpg)). Statuses are
   Holding, Preflight, Taking off, Airborne, Grounded, Scrubbed and Parked (`statusCopy`,
   `parkedCopy`). Pages and panels are Instruments, Radar, Radio (logs), Departures, Launcher,
   Traffic, Flight Recorder (build log), Tail number (commit), Flight plan and Control Tower.
2. **Too many ways to add an app, with different names.** Confirmed: Publish in the nav, the
   Publish button on each repository, "Set up a project by hand", the Apps catalog with four more
   entry points in its side column (compose file, bring in, any image, by hand), Get started, and
   search. The same thing is called a project on one page and an app on the next.
3. **Computers is one long card.** Confirmed: 766 words on one page, 96 of 101 text elements
   under 16 px, explanations in a column apart from the buttons they explain, Remove styled like
   Pause, and "Windows started" or "Linux started" with no word of what they mean
   ([computers](docs/ux/before/computers-desktop.jpg)).
4. **The overview is crowded.** Confirmed: the Projects table has no column headers and cuts
   names mid-word; CPU, memory and disk repeat what Instruments shows; Deployment results scrolls
   inside its card; the Battery and CPU temperature tiles leave an empty gap; a topographic map
   and moving flight paths sit behind the numbers ([overview](docs/ux/before/home-desktop.jpg)).
5. **Problems that say "go to a terminal".** Confirmed. Radar flags Hangar's own cluster ports
   (6443 and 10250, opened by `installer/cluster.sh`, which does not bind them to Tailscale) and
   tells you to run `sudo ufw deny`. The log line `[security] NUXT_TRUST_PROXY is off` is not
   counted as a problem, so the toolbar says "Problems 0" (`LogViewer.vue` only matches stderr and
   words like error). The code holds 41 places that send someone to a command line
   (baseline below).
6. **The Guide is blank on the production server.** Found: the production image builds the
   dashboard from a copy of the repo that leaves out `docs/` (`.dockerignore` drops `docs` and
   `docker/core.Dockerfile` never copies it), so the manual bundled into the Guide is empty. It
   works in development and on the demo site because both build from the full repo. Fixed in the
   first pull request, with a test that fails if the copy goes missing.
7. **Type and controls.** Confirmed: B612 at 15 px for body text, many 13 px labels, three
   families plus a monospace, small all-caps labels, many controls under 40 px tall (32 of them on
   an app's Settings tab), and on Publish every ready repository has its own magenta Publish
   button. Contrast and speed are fine and stay as they are.

### Principles the plan follows

- **Nielsen's heuristics:** #1 visibility of status (one status word and color everywhere), #2
  match with the real world (plain words, no theme jargon), #4 consistency (one noun, one Add),
  #5 error prevention (previews and confirmations that name what is lost), #6 recognition over
  recall (labels, column headers, breadcrumbs), #8 minimalist design (no repeated numbers, no
  backdrop behind data), #9 help with errors (Fix it), #10 help in context (help panel).
- **Norman's gulfs:** a problem shows what it means and the button that fixes it, so execution
  and evaluation both happen on the page.
- **Progressive disclosure:** the page shows the task; the long explanation goes in the help
  panel and the Guide.
- **Laws of UX:** Hick (fewer, grouped nav items and one Add chooser with three choices), Fitts
  (40 px primary controls, 32 px others, 44 px on touch), Jakob (the common console layout: side
  nav, breadcrumbs, page header, help on the right), Miller (groups of four to six), Tesler (the
  server carries the complexity, the person presses Fix it), Gestalt proximity and common region
  (an explanation sits under its control, inside its card), Von Restorff (one primary button per
  view).
- **Cloudscape patterns, rebuilt in our Vue components** (Cloudscape itself is not installed):
  app layout with side navigation, breadcrumbs, page header (title, one line, actions on the
  right), help panel with Info links, hands-on tutorials, details page with tabs, wizard, empty
  states, and two content densities on a 4 px scale.
- **Plain language** (GOV.UK and Cloudscape writing guides): sentence case, verbs on buttons, no
  exclamation marks, about grade 8, at most two sentences per paragraph in the dashboard.
- **WCAG 2.2 AA:** targets at least 24 px (we use 40 px primary and 32 px others), visible focus,
  nothing that only works by dragging, and zero axe-core violations.

### Words: the glossary

`packages/shared/src/copy.ts` gets a `glossary` export, and every label uses it. The code keeps its
names (`project`, `deployment`, the routes), so no data moves; only what people read changes.

| Before                                              | After                                                   |
| --------------------------------------------------- | ------------------------------------------------------- |
| Project, app (both used)                            | **App**                                                 |
| Deployment, publish, flight                         | **Deploy** (noun and verb)                              |
| Holding, Preflight, Taking off, Airborne            | **Queued, Building, Starting, Live**                    |
| Grounded, Scrubbed, Parked                          | **Failed, Cancelled, Stopped**                          |
| Control Tower                                       | **Dashboard**                                           |
| Instruments                                         | **Metrics**                                             |
| Radar                                               | **Security**                                            |
| Radio (app tab)                                     | **Logs**                                                |
| Deployments (app tab)                               | **Deploys**                                             |
| Jobs (app tab, scheduled commands)                  | **Schedule** (so it is not confused with computer jobs) |
| Departures, Traffic, Latest activity                | **Deploys in progress, Deploys, Recent deploys**        |
| Launcher                                            | **Quick open**                                          |
| Flight Recorder, Tail number, Flight plan           | **Build log, Commit, Summary**                          |
| Publish (as the way in), Get set up, Set up by hand | **Add an app**, with three choices                      |

Each status has one icon and one semantic color everywhere: Queued and Stopped neutral, Building
and Starting info, Live success, Failed danger, Cancelled neutral. The theme stays as garnish: the
name Hangar, the logo, the runway on the sign-in and empty pages, and a few loading lines. A test
scans `copy.ts` and every view for the old words standing alone and for synonyms of the glossary.

### Navigation and page structure

The side nav is grouped (Hick, Miller):

- **Overview**
- **Apps:** Your apps, Add an app
- **Server:** Metrics, Security, Computers, Backups, Settings
- **Team:** People
- **Help:** Guide (and Get started while there are no apps)

Paths stay as they are, so bookmarks keep working. New pages: **Your apps** (`/projects`, the list
with column headers, status, address and last deploy) and **Add an app** (`/add`, a chooser):
_Deploy from GitHub_ (the current Publish page, one primary per page), _Install a ready-made app_
(the catalog at `/apps`) and _Advanced_ (any image, a compose file, bring in from another Hangar,
set up by hand). Publish and the catalog leave the nav. Detail pages (an app, a deploy, a catalog
app, a computer's terminal) get breadcrumbs.

Every page header has a title, one line saying what the page is for, an **Info** link that opens
the help panel, and its actions on the right with exactly one primary.

### Help in context

- **Help panel:** a column on the right (a sheet on phones) that opens from any Info link, closes,
  and remembers its state. Its text comes from short markdown snippets in `docs/manual/help/`,
  one per page or panel, each ending with a link to its chapter in the Guide, so the manual and
  the help never drift (guides.test.ts checks that every page has a snippet).
- **Tutorials:** the free-floating tour is replaced by step-by-step tutorials in the same panel
  ("Step 2 of 4"), each restartable from its page: first deploy, a public address with a
  Cloudflare Tunnel, add a computer and queue a job, nightly backups, and invite someone.
- **Empty states:** every empty list says what goes there, why you would want it, and offers the
  one action that fills it.

### Fix it, don't tell me

A problem comes with a button that fixes it: preview what will change, a confirmation when it is
risky, then the result. The command stays under **Do it yourself** for those who want it.

- **Security:** Hangar's own cluster ports are known and named as Hangar's. The installer binds
  the k3s API and the kubelet to the Tailscale address, so new installs do not open them at all.
  Findings that Hangar can fix itself (an app's settings, a published port) get a Fix it button
  through the existing `fix` hook. Host firewall changes stay "Do it yourself" unless a narrow
  helper on the host can do them safely (decided in phase 6; nothing gets the Docker socket or a
  privileged container).
- **Logs:** a list of known warnings in `packages/shared` (pattern, what it means, the fix). A
  `[security]` or warning line counts as a problem, and a known one offers its fix, such as
  setting `NUXT_TRUST_PROXY=true` and redeploying, with a preview of the change.
- **Settings:** places that say "run this on the server" become buttons where the server can do
  it.

### Look and feel: tokens

- **Type:** IBM Plex Sans for everything people read, at 16 px with a line height of 1.5; Barlow
  Semi Condensed stays only for page titles and big numbers; JetBrains Mono for code and logs. B612
  goes. Small text (13 px) is for metadata only. Paragraphs stop at about 70 characters.
- **Scale:** one type scale (13, 14, 16, 18, 20, 24, 30, 36), spacing on a 4 px grid, three radii,
  three elevations, and semantic colors (success, warning, danger, info, neutral) on top of the
  existing palettes.
- **Density:** comfortable by default; compact (Account settings) tightens spacing and control
  heights, never the text size.
- **Components:** the Base components take the tokens, sentence-case section headings replace
  small capitals, icons and status dots get tooltips, tables get headers and truncate with an
  ellipsis and a tooltip instead of mid-word, and destructive buttons are danger-styled with a
  confirmation that names what is lost.
- **Backdrop:** the topographic map and moving flight paths leave every data page; they stay on
  the landing, sign-in, setup and empty pages. No card scrolls inside itself.
- A test fails on raw pixel font sizes and hex colors in components.

### Page by page

- **Overview:** status first (apps live, failed, deploys in progress), then Your apps as a table
  with headers, then Recent deploys. Server numbers become one small summary linking to Metrics.
- **App details:** breadcrumb Apps › name, header with status, address and the one primary
  (Deploy), tabs Overview, Deploys, Logs, Environment, Schedule, Visitors, Settings. The Settings
  tab is split into titled sections with their own Save.
- **Computers:** a list of computers with a details page per computer (tabs: Status, Jobs,
  Terminal, Settings). Add a computer is a wizard. Each control's explanation sits under it.
- **Add an app and Deploy from GitHub:** the chooser, then one primary per page (Deploy on the
  selected repository, not on every row).
- **Security, Metrics, Logs, Settings:** the page header pattern, Fix it where possible.

### Taste calls (picked, with the alternative kept)

Ben asked for the work to go ahead. Each call below took one option; the other is recorded here and
pictured in `docs/ux/` where it was built.

1. **Body face: IBM Plex Sans** (alternative: Inter). Plex has the slightly technical feel the
   theme had, wider letters at small sizes, and a monospace sibling.
2. **Backdrop off on data pages** (alternative: keep it, static and at 3% opacity).
3. **App details keeps tabs across the top** (alternative: a second column of sections). Tabs
   match the Cloudscape details page and phones.
4. **"Schedule" for an app's scheduled commands** (alternative: keep "Jobs" and rename the
   computer queue "Queue").
5. **Your apps as its own page** (alternative: the overview stays the only list).
6. **Tutorials replace the first-visit tour on a real server; the site's /tour keeps its guided
   tour** (alternative: tutorials on the site too). The site's visitors have no server and come
   to look around, so a walk through the sample pages suits them; an owner wants to get a task
   done, and a checklist beside the page does not cover what they are working on.
7. **The help panel sits beside the page on screens wider than 80rem, and over it below that**
   (alternative: always over the page). Beside the page it can stay open while you work.
8. **A fresh overview has three widgets: Deploys in progress, Your apps and Visitors**
   (alternative: keep all six and shorten each). The other three stay one press away in
   Customize. A board nobody rearranged moves to the new default; a changed one is kept.
9. **An app's Settings shows one group at a time, picked from the list beside it** (alternative:
   every group on one long page with the list jumping between them). One group fits the word
   budget and leaves one Save in view.
10. **Deploy or Update in an app's header is a plain button on tabs with a main action of their
    own** (Environment, Schedule, Settings), so each view has one primary button (alternative:
    keep it primary and make Save plain).
11. **Computers has three tabs: Computers, Jobs, Add a computer** (alternative: one page with the
    queue first). Remove moved under each computer's **Health and terminal** and is red.
12. **Security's cluster ports are fixed on the server, not from the dashboard (D96)**
    (alternative: a Fix it button). Moving k3s to the Tailscale address means editing
    `/etc/rancher/k3s/config.yaml` as root and restarting k3s, and the dashboard has no root and no
    Docker socket by design. So the finding is one item for all of the cluster's ports, says to run
    `sudo hangar-cluster` again (which now does it, checks the cluster comes back, and undoes it if
    not), and says not to block the ports, which the old advice (`sudo ufw deny 6443`) would have
    done to every joined computer.
13. **Fix it for a log line sets an environment variable and deploys** (alternative: only
    explain the line). Only lines Hangar knows get a fix (`packages/shared/src/log-advice.ts`), the
    variables come from that list and never from the request, and the same access rule as editing
    Environment decides who may press it. The first one is `NUXT_TRUST_PROXY is off`.
14. **A fix button is a plain button with a wrench**, and the steps sit under **Do it yourself**
    (alternative: primary fix buttons, steps always open). A page of findings would otherwise
    have one primary per finding.

### Measures

Each one is measured before (phase 1) and after (phase 7). The page metrics come from
`e2e/site/review-metrics.spec.ts`, run on the demo site at 1440 px (`docs/ux/before/metrics-*.json`
and `docs/ux/after-7-measures/metrics-*.json`). `e2e/site/measures.spec.ts` now checks the
accessibility, primary button, control size, sentence size and word budget rows on 20 pages in CI,
and `e2e/site/tasks.spec.ts` walks the eight tasks.

| Measure                                         | Before                      | After (phase 7)                                                          | Target                          |
| ----------------------------------------------- | --------------------------- | ------------------------------------------------------------------------ | ------------------------------- |
| Words on the overview                           | 420                         | 215 (142 on the first screen)                                            | under 250                       |
| Words on Computers                              | 766                         | 104 on the first tab                                                     | under 300 per tab               |
| Words on an app's Settings tab                  | 681                         | 169                                                                      | under 400                       |
| Text under 16 px, overview                      | 167 of 195 elements         | 55 of 109 (50%), sentences none                                          | metadata only (under 25%)       |
| Text under 16 px, Computers                     | 96 of 101                   | 17 of 54 (31%), sentences none                                           | under 25%                       |
| Text under 16 px, all pages                     | 1,321 of 1,567              | 469 of 1,432 (33%)                                                       | under 25%                       |
| Controls under 40 px tall, app Settings         | 32 of 55                    | 16 of 32, none of them primary                                           | primary none, others ≥ 32 px    |
| Controls under 24 px, all pages                 | 63                          | 35; in page content, only inline links and checkboxes inside their label | 0                               |
| Primary buttons per view                        | 0 to 5 (22 in all)          | 0 or 1 (9 in all)                                                        | exactly 1 where there is one    |
| Type families                                   | 3 (B612, Barlow, JetBrains) | 2 plus monospace (Plex, Barlow, JetBrains)                               | 2 plus monospace                |
| Places that send you to a terminal              | 41                          | none in the eight tasks; the rest need root (SSH)                        | 0 for the common tasks          |
| Glossary violations (theme words, synonyms)     | not measured (many)         | 0, `glossary.test.ts`                                                    | 0, enforced by a test           |
| axe-core violations (WCAG 2.2 AA)               | not measured                | 0 on 20 pages, `measures.spec.ts`                                        | 0 on every page                 |
| Lighthouse (phone): a11y, best practices, speed | not measured                | not measured (see Phase 7 notes)                                         | 100, ≥ 95, ≥ 90                 |
| JavaScript on the first page                    | 928 KB (255 KB gzip)        | 926 KB (254 KB gzip)                                                     | not larger, charts split out    |
| SUS score                                       | not measured                | not measured (needs people)                                              | ≥ 80 (script in docs/ux/sus.md) |

**The eight tasks** are Playwright tests on the demo site (`e2e/site/tasks.spec.ts`), each
counting its clicks from the overview. All eight pass. Before, the paths were:

| Task                                   | Today's path                                                                   | Steps | Terminal  |
| -------------------------------------- | ------------------------------------------------------------------------------ | ----- | --------- |
| Deploy a GitHub repository             | Publish › Publish on the row (named Publish, not Deploy)                       | 2     | no        |
| Install Jellyfin                       | Apps › Jellyfin › Install › confirm                                            | 4     | no        |
| Find why a deploy failed, see its logs | Overview › app › Deployments › the failed one › Flight Recorder › back › Radio | 6     | no        |
| Give an app a custom domain            | app › Settings › Address › type › Save, then DNS or tunnel steps elsewhere     | 5+    | sometimes |
| Add a PC and queue a job on it         | Computers › scroll › Add › copy two lines › PowerShell › back › Queue form     | 7+    | yes       |
| Turn on nightly backups                | Settings › Backups › switch › choose › Save                                    | 5     | no        |
| Invite someone                         | People › Invite › email and role › Create link › copy                          | 5     | no        |
| Fix a Security finding                 | Radar › finding › read › SSH to the server › `sudo ufw deny …`                 | 3+    | yes       |

**Five-second test:** after five seconds on a page, a person should be able to answer these.

| Page        | Questions and expected answers                                                    |
| ----------- | --------------------------------------------------------------------------------- |
| Overview    | Is anything broken? (the status line) How many apps are live? Where do I add one? |
| Your apps   | Which apps are live or failed? Where is each one reachable?                       |
| App details | Is it live? What is its address? How do I deploy it again?                        |
| Deploy      | Did it work? If not, why (the first error line)?                                  |
| Add an app  | What are my three ways in, and which fits me?                                     |
| Computers   | Which computers are ready, in use or offline? How do I add one?                   |
| Security    | How many things need attention, and which one first?                              |
| Metrics     | Is the server short of anything (CPU, memory, disk)?                              |
| Settings    | Which section holds what I want?                                                  |
| People      | Who has access, and how do I invite someone?                                      |

### Order of work

Each phase is one pull request with before and after pictures in `docs/ux/`, the manual updated,
the demo working, and `pnpm lint && pnpm typecheck && pnpm test` and `pnpm test:site` passing.

1. **Audit and plan** (this section), the Guide fix, the review pictures at 1440 and 390 px, page
   metrics, and the SUS script.
2. **Foundations:** tokens, IBM Plex Sans, 4 px spacing, semantic colors, density, the Base
   components, the backdrop off data pages, the tokens-only test.
3. **Words and navigation:** the glossary and copy pass, grouped nav, breadcrumbs, the page
   header with Info and one primary, Add an app, Your apps, the glossary test.
4. **Help:** the help panel, Info links, snippets, tutorials replacing the tour, empty states.
5. **Pages:** Overview, app details, Computers as a details page, Add and Deploy from GitHub.
6. **Fix it** on Security, Logs and Settings, and the guided flows.
7. **Measures:** the eight tasks as tests, axe-core, word budgets, bundle size, and this section's
   table filled in with the after numbers.

**Phase 3 notes.** The words in the table above are in `packages/shared/src/copy.ts` as
`glossary`, and `frontend/src/lib/glossary.test.ts` checks the dashboard, the manual and the guides
against its retired words and synonyms. Route paths (`/projects/…`, `/publish`) and API names keep
the old words, since links and scripts use them. The Info link and the one-primary rule in the page
header move to phase 4, with the help panel they open.

**Phase 4 notes.** Each page's short help is a file in `docs/manual/help/`, named by the `help`
topic its PageHeader passes; `frontend/src/lib/help.test.ts` checks that every topic has a file,
each stays under 120 words and its "Read more" link reaches a real heading, and each tutorial step
goes to a real page. Tutorials live in `copy.ts` as `tutorials`, with ticks kept in the browser.

**Phase 5 notes.** The overview's apps widget is a table with headers (Name, Status, Address, Last
deploy), failures first; the commit, recent deploys and memory moved to the app's own page.
`frontend/src/dashboard/layout.test.ts` covers the new default and the move from the old one. An
app's settings group is in the address (`#ps-storage`), so links from elsewhere still land on it.
Rows of identical actions (Deploy beside each repository, Save on side forms) are plain buttons.

**Phase 6 notes.** Fix it has three shapes. A **fix** Hangar makes itself (update an app, set the
variable a known log line asks for), with the change shown and a confirm first. A **guided link**
to the page where the change is made (Open Backups, Open Environment). And **Do it yourself**
steps where the change needs root on the server; those name the one command to run. Logs mark
`[security]`, `[warn]` and `[error]` lines as problems, so the problem count no longer says 0
beside a security warning.

**Phase 7 notes.** The eight tasks now take: deploy from GitHub 3 clicks, install Jellyfin 4, find
why a deploy failed 1 (the failed deploy is linked from the overview), give an app a domain 4, add
a computer and queue a job with no terminal on the server, nightly backups 3, invite someone 2, and
a Security finding fixed from its page with the change shown first. axe-core found label and name
mismatches, two unlabelled inputs, a definition list, log line numbers too faint, and PrimeVue's
password field adding attributes its role does not allow; all fixed, and `BasePassword` is now our
own field with a Show button. Search, Alerts, Help and the tour load the first time they open, which
keeps the first page at 926 KB against 928 KB before the overhaul, though the new help and Fix it
code add about 20 KB to chunks loaded later.

Not met, and why: small text is still a third of text elements, mostly table cells, timestamps,
badges and chart labels, which the brief allows as metadata; every sentence on the 20 pages is at
16 px or more (checked in CI). Of the 35 controls under 24 px, the ones in page content are links inside sentences and
checkboxes whose whole label is the target, which WCAG 2.5.8 allows. Lighthouse needs Chrome, which this
machine does not have, and CI runs it nowhere yet; the SUS score needs people, with the script in
`docs/ux/sus.md`. The five-second test also needs people.

## Read this first: decisions to look at

Ben asked for the work to go ahead without waiting, so each fork below took the recommended option.
Each one is easy to find again here if you want it changed.

1. **The spec says the whole state lives in `hangar.yml`; the repo says Postgres is the single
   source of truth (Architecture, principle 1).** I split it. `hangar.yml` holds the **desired
   state**: every app and how it runs, its env vars, its addresses, the proxy, and which modules
   are on with their settings. Postgres keeps what a file should not: accounts and password
   hashes, sessions, deployment history and logs, measurements, alerts, and the sealed secrets
   Hangar generates. Postgres's project rows become an index of the file that the existing
   services read; the file wins whenever the two differ. Moving accounts and history into a YAML
   file would make it unreadable, leak-prone, and constantly rewritten by things nobody edits.
2. **Env vars in `hangar.yml` are sealed, never plain.** A value someone types into the file
   (`DATABASE_URL: postgres://…`) is encrypted with the instance key on the next apply and written
   back as `sealed:v1.…` (a plain string prefix, so any YAML tool can read the file), so the
   file is safe to keep in git or a backup. The dashboard and the
   CLI write sealed values directly.
3. **Every dashboard and CLI change goes through the file.** The dashboard's routes keep their
   services, but any change to desired state ends by re-writing `hangar.yml` from Postgres in the
   same lock, and any outside edit to the file (CLI, an editor, git) is validated and applied on
   the next tick. A file that fails validation is never applied: the last good one keeps running
   and an alert says what is wrong. So the file always knows everything the dashboard shows.
   Routes stay Postgres first; decision 21 says why moving them to edit the document first was
   dropped.
4. **Traefik stays, and stays on the file provider, not Docker labels.** You leaned toward Traefik
   for label discovery and load balancing. Traefik is the right proxy (I would not switch to
   Caddy: Traefik is already wired in, does ACME, has weighted and health-checked load balancing,
   and k3s ships with it as its ingress). But Hangar already chose the file provider on purpose
   (D1): labels cannot hold traffic back until a new container passes its health check, and they
   are frozen when the container is created, so a domain change would mean recreating every app.
   The file provider load-balances across several servers just as well, so replicas need no change
   of approach. Labels are still set on every container, for discovery by tools.
5. **Automatic HTTPS has three modes.** Hangar already serves HTTPS through Tailscale (the private
   default, D40) and through Cloudflare Tunnel (public sites). The spec's small team on a VPS
   needs neither, so `proxy.https.mode: acme` adds Let's Encrypt on port 443, with a certificate
   per public address. It uses the TLS-ALPN challenge rather than HTTP-01, because that needs
   port 443 alone: port 80 stays private, so the Control Tower is never on the internet. No
   contact email is asked for, because Let's Encrypt stopped sending expiry mail in 2025. (D80)
6. **Backups and team accounts already exist.** The spec lists them as later phases, but the repo
   already has nightly encrypted restic backups to disk, S3 or SFTP (D68, D70) and invite-only
   accounts with admin and member roles, quotas and class mode (D30, D64). They stay. Teams
   (several people sharing apps) remain a later phase.
7. **The catalog already has 35 apps**, as typed TypeScript in `packages/shared/src/apps.ts`. They
   move to one YAML manifest per app in `catalog/apps/`, checked against a zod schema in CI. The
   server reads the folder at start; the dashboard bundles it at build time and also asks the
   server, so an app dropped into `/opt/hangar/config/catalog.d/` shows up with no rebuild.
8. **Instruments runs Prometheus and node-exporter, not cAdvisor.** The spec asks for cAdvisor,
   but cAdvisor needs the Docker socket, and the spec also says the socket is never exposed. So
   core exports each app's CPU and memory itself, from the runtime's stats, on a scrape route
   guarded by a token derived from the instance key, and Prometheus scrapes that. Both containers
   run on their own internal network shared only with core, with no published port. node-exporter
   joins that network instead of the host's, so its network and process counts describe its own
   container; CPU, memory, disk and temperature are the host's. The module is off until an admin
   turns it on, because Prometheus uses up to 512 MB. The existing 5-second live readings stay for
   the "now" view. (D81)
9. **The `hangar` CLI runs over SSH by calling into the core container** (`ssh box hangar status`).
   SSH is the authentication, and a non-root user needs to be in the `docker` group or use sudo,
   the same as today's `hangar-admin`. No new port or token is opened for it.
10. **The runtime interface covers workloads, not the whole machine.** Deploy, scale, stop, start,
    remove, inspect, logs, exec, stats and list go through `ctx.runtime`. Builds (BuildKit), Docker
    volumes, image pulls and one-off helper containers (backups, probes) stay in the Docker
    adapter, because k3s does them differently (a registry, PersistentVolumes, Jobs) and each
    deserves its own interface when the k3s module arrives. A lint rule stops new code outside the
    runtime from importing the Docker adapter, with the existing callers on an allow-list that
    shrinks.
11. **Node is pinned at 24** by `.node-version`. Nothing in the spec conflicts with that.
12. **Choices made while building**, each easy to change:
    - A catalog app in `catalog.d/` cannot reuse a built-in app's id, so an update to Hangar's own
      manifest is never hidden by a local copy. Give a local variant its own id.
    - The `hangar` command acts as the first admin, since whoever can run it over SSH already
      controls the machine.
    - A custom health check path has to answer with a status below 400. The default path, `/`,
      keeps today's rule (any answer counts), because many apps redirect or ask for a sign-in
      there.
    - Build and start command overrides only apply to apps built from a repository; the file and
      the API refuse them on image and catalog apps.
13. **Radar is on by default, and only reads (D82).** It starts no container of its own, so it
    costs almost nothing. Three sweeps run in the worker: posture every 30 minutes (ports answering
    on every network, SSH settings, weak passwords in env vars, newer versions, nothing backed up),
    anomalies every 5 minutes on Instruments' readings (CPU or memory far from its own usual, memory
    that keeps climbing), and threats every 5 minutes (Control Tower sign-in failures, and the
    proxy's refused requests: password guessing, probing, bursts). Each sweep closes only the
    findings of the checks it could actually run, so a probe that fails never makes a problem look
    fixed, and what it could not check is shown to admins in plain words.
    - The proxy keeps a local log of refused requests only (status 400 and up), with the time, the
      address, the host, the path and the status, and nothing else (no headers but Cloudflare's
      visitor address, no query strings, no cookies). Radar reads it every 5 minutes and empties it
      past 5 MB, so it never fills the disk and never leaves the machine.
    - A finding alerts its app's owner, or the admins for the computer, once a day while it stays
      open. `modules.radar.alerts` sets the lowest severity that alerts (default `high`); the page
      lists everything. Ignore keeps a finding listed but quiet.
    - Fixes Hangar can make itself, for now only "update to the newest version", are owner-only and
      go through the usual deployment, so they show in history and can be rolled back. Everything
      else comes with steps.
    - Members see findings about their own apps only; findings about the computer are for admins.
    - **Explain is off until an admin picks a provider and a model** under
      `modules.radar.explainer`: `ollama` (local, with `url`), `anthropic` or `openai` (with a key
      set from the page or `PUT /api/m/radar/explainer-key`, sealed like any secret). There is no
      default model on purpose: a model name written into Hangar would be out of date within months,
      and choosing what may read your findings is the owner's call. It talks plain HTTP rather than
      a provider's SDK, so it adds no dependency and works with any OpenAI-compatible server too.
      Only the finding's title, detail and steps are sent, never logs or env vars.
14. **Grafana reads Prometheus directly, on Instruments' network, rather than through core
    (D83).** A proxy in core could filter what Grafana asks, but PromQL can't be cut down per
    person, so the real line is who may connect at all: only an app an admin owns joins, since the
    readings cover the whole computer. Prometheus runs without its admin and lifecycle APIs, so a
    joined app can only read. Grafana installed before this change keeps working; it gets the
    network but not the provisioned files (they live in a new volume), and the guide says how to
    add the data source by hand.
15. **An app's copies are workloads of their own, not `runtime.scale` (D84).** The plan said
    `runtime.scale`, but each copy needs its own name for Traefik and its own health check during
    a deploy, which the Docker runtime can give only as separate containers. So the worker starts
    copies by name and `scale` stays at one per workload in Docker. A Kubernetes runtime will map
    the same setting onto a Deployment's replicas behind a Service. Copies are refused for apps
    with storage of their own rather than allowed with a warning, because two copies writing one
    database file corrupt it quietly.

16. **Teams are made in the dashboard, and only apps name them in `hangar.yml` (D85).** The file
    describes the server and its apps, and accounts already live outside it, so teams do too: an
    app can say `team: Family`, and applying it fails plainly if there is no such team or the
    owner is not on it. Teammates get everything but delete, move and the team choice, including
    env vars, because anyone who can deploy or run a command in an app can read its env anyway.
    Quotas stay on the owner, so sharing an app never gives anyone more room.

17. **The Kubernetes runtime is built and tested, but not switched on (D86).** The runtime
    interface covers running workloads, and the Kubernetes runtime meets it in full, against a
    fake API in unit tests and against k3s with `HANGAR_K8S_TESTS=1`. Switching `ctx.runtime` to
    it would still leave builds, volume data, backups and helper containers on Docker, which a
    cluster does with a registry, PersistentVolumes and Jobs. Those need a real cluster to build
    against, so they come with the `cluster` module once there is one. It talks to the cluster's
    REST API with Node alone rather than `@kubernetes/client-node`, so Hangar gains no dependency
    for a runtime most installs never turn on.

18. **A beginner's first app comes from the catalog, and GitHub is optional (design pass).** Most
    people setting up a first home server want Jellyfin or Immich, not to publish their own code.
    So Get set up now runs: open Hangar on your other devices, install your first app (Browse
    apps, with "Or publish your own code" beside it), then the optional steps for the internet and
    GitHub. Home has one **Add an app** button that opens the catalog, and the catalog lists
    "Publish your own code" for everyone, so both roads start from one place.
19. **A stopped app says Parked, and its cockpit sits under Overview (design pass).** An app
    stopped by hand showed its last deploy's Airborne, which read as running. It now shows Parked,
    in the quiet Scrubbed tone, on Home and on its page. On the app's page the charts moved inside
    the Overview tab, so the tabs sit near the top instead of below a screen of charts.
20. **Shrinking the Docker import allow-list waits for the `cluster` module (design pass).** It
    depends on where that module draws its adapters, so it waits rather than being redrawn twice.
21. **Routes stay Postgres first; the document-first move is dropped.** Checked after the design
    pass: every successful API write already ends in `hangar.yml` through the response hook, under
    the file lock, with an unapplied file edit applied first. The one change to desired state made
    outside a request was a deploy or rollback by hand marking a stopped app as running when it
    went live in the worker; the file kept `state: stopped`, so a full `hangar config apply` would
    have stopped the app again. The worker now writes the file at that moment too, with a test.
    So decision 3's promise holds. Moving each route to build and apply a document would rewrite
    every write path for no visible difference. Any new write outside the API should call
    `scheduleExport` the same way.

22. **A widget that fails to load keeps its frame and its spot (D87, Dec 16).** A tab left open
    across an update asks for widget code files that no longer exist, and the grid library's own
    error box (red, dashed, unframed) took the widget's place and broke the board. Each widget now
    fails inside its own frame, at its own size, with a calm line and a button. The library's catch
    replaced the element it measures, so widgets sized to their content shrank to nothing; the catch
    now happens inside the frame instead. A missing code file loads the page fresh once (the same
    guard the router already had for pages); any other failure tries again by itself when the tab is
    visible again, gets focus, or comes back online. A browser test aborts every widget file and
    checks the frames and that nothing overlaps.

23. **The Guide tab is the whole manual, kept with the code (D88, Dec 16).** Ben asked for the Guide
    after sign-in to be an extensive operations guide for everything Hangar does, and kept up to
    date. It reads `docs/manual/` (15 chapters: the home screen, catalog apps, publishing code, an
    app's page and settings, jobs, previews, people and teams, alerts, backups and moves, the
    modules, server settings, the command line and `hangar.yml`, your account, and under the hood),
    then the setup and app guides, with a search across all of it. The old Guide (the deploy steps,
    the statuses and six short notes) is now the manual's first chapter. A test maps every tab,
    panel, page, Settings section and module to its section, so a feature with no instructions
    fails CI; the rule is in CLAUDE.md, CONTRIBUTING.md, the pull request template and both
    handoff notes.

## Where the spec and the repo disagreed

- **Single source of truth:** the spec puts all state in `hangar.yml`, the repo's principle 1 puts
  it in Postgres. Split as decision 1 says.
- **Traefik labels:** the spec leans toward label discovery; the repo chose the file provider on
  purpose (D1). Kept, as decision 4 says.
- **cAdvisor:** the spec lists it and also forbids exposing the Docker socket, which cAdvisor
  needs. Replaced as decision 8 says.
- **Backups and accounts:** listed as later phases in the spec, already built in the repo (D68,
  D70, D30, D64). Kept.
- **The repo's own rule** (CLAUDE.md) that apps never run privileged or with the Docker socket
  holds for module services too: node-exporter gets read-only folders, no socket, and no
  privileges.

## What already exists

The repo is far past an MVP deploy tool (v0.4.0, 86 decisions in `docs/ARCHITECTURE.md`):

- **Install:** `curl … | sudo bash` (`installer/install.sh`) installs Docker and Tailscale, starts
  Postgres, Traefik and core, and prints a one-time setup code. `hangar-update`, `hangar-doctor`,
  `hangar-uninstall`, `hangar-admin`.
- **Auth:** invite-only accounts, argon2 passwords, server-side sessions, CSRF tokens, rate limits,
  GitHub sign-in through the owner's own GitHub App. Nothing answers without a session except the
  health check and sign-in pages.
- **Deploys:** from a GitHub repository by push, webhook or poll; Railpack detects the framework,
  a Dockerfile wins when present; zero-downtime switchover, rollback, previews per pull request,
  build logs and app logs live, env vars sealed at rest and passed to builds as BuildKit secrets.
- **Apps:** a catalog of 35 templates (stacks with databases, kept folders, libraries, the
  graphics chip, USB sticks, host network for Home Assistant), compose import, add-ons, jobs,
  update checks, widgets, moving an app between Hangars.
- **Routing:** Traefik with a generated file, LAN names on sslip.io, private HTTPS over Tailscale,
  public addresses through Cloudflare Tunnel, measured address checks.
- **Monitoring:** host readings from `/proc` and `/sys` (CPU, memory, disk, temperatures,
  battery), per-app CPU and memory every 5 seconds while someone watches, uptime history, alerts
  to ntfy, Discord, Slack, a webhook or email.
- **Backups:** nightly restic to disk, S3 or SFTP, restore per app.
- **Security:** no privileged apps, no Docker socket for apps, per-account networks and builders,
  Traefik's API behind a key, the Control Tower only on the owner's Tailscale network.

## What the MVP still needs

| Spec item                             | State before this plan                                           | Work                                                                |
| ------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------- |
| Config as code (`hangar.yml`, zod)    | Missing: everything is in Postgres                               | Schema, store, sealed values, reconciler both ways, CLI, file watch |
| Core plus modules                     | Feature folders, all wired by hand in `app.ts`                   | Module interface and registry; enable and disable from the file     |
| Runtime abstraction                   | Services call the Docker adapter directly (about 120 call sites) | `Runtime` interface, Docker implementation, workload paths moved    |
| One-command install                   | Exists                                                           | Config folder, `hangar` CLI on the host, ACME choice                |
| Real authentication                   | Exists                                                           | Nothing new; module routes go through the same access check         |
| Deploy from git, detection, env, logs | Exists                                                           | Advanced overrides: build and start commands, health check path     |
| Catalog as data, one file per app     | 35 apps as TypeScript                                            | One YAML manifest per app, schema, loader, local additions          |
| Reverse proxy, HTTPS, subdomains      | Traefik; HTTPS by Tailscale and Cloudflare                       | `acme` mode with Let's Encrypt                                      |
| `hangar` CLI over SSH                 | `pnpm hangar` for development, `hangar-admin` for setup          | `hangar deploy`, `status`, `logs`, `exec`, `config`, `modules`      |
| Progressive disclosure                | Partly (install and new project pages)                           | One Advanced section per app with every override optional           |
| Instruments module                    | Live readings only, no history                                   | Prometheus, node-exporter, cAdvisor; charts; a reusable query API   |
| Security from the start               | Mostly exists                                                    | Sealed file values, module services unpublished, an audit of apps   |

## Architecture

### `hangar.yml`

On the server: `/opt/hangar/config/hangar.yml` (inside core: `/var/lib/hangar/config/hangar.yml`),
mode 0600. The folder, not the file, is mounted so writes can be atomic (write, fsync, rename).
The last 20 versions are kept beside it in `history/`, and Postgres records each revision's hash,
who made it and when (`config_revisions`).

```yaml
version: 1
proxy:
  https:
    mode: tailscale # tailscale | acme | cloudflare | off
    staging: false # acme only: Let's Encrypt's test service
  domains: [example.com]
modules:
  instruments:
    enabled: true
    retention: 15d
apps:
  blog:
    owner: ben
    source: { repo: https://github.com/ben/blog, branch: main }
    domains: [blog.example.com]
    env:
      API_KEY: sealed:v1.Zm9v…
    advanced: # all optional; leaving them out gives the defaults
      memory: 512
      healthCheck: { path: /healthz }
      build: { command: npm run build:prod }
  photos:
    owner: ben
    catalog: immich
    state: running
```

- The schema lives in `packages/shared/src/config/` (zod), so the CLI, the server and the
  dashboard validate the same way. Each module adds its own section under `modules.<id>` with its
  own schema; the full schema is put together from the modules that are installed.
- Validation errors point at the line: `apps.blog.advanced.memory: must be at least 64 (line 18)`.
- Comments and key order are kept when Hangar writes the file (the `yaml` document model), so a
  hand-edited file stays recognisable.

### The config reconciler

Two halves, so the logic is testable without a database:

1. `planConfig(current, next)`: a pure function from the desired state Postgres knows to the one
   the file says, returning a list of changes (create app, update fields, change env, delete app,
   enable module, …) with a plain description of each. `hangar config plan` prints it.
2. `applyConfig(ctx, plan)`: carries out the changes with the existing services (so every check on
   quotas, admin-only options and names still runs), then the existing reconciler converges Docker
   and Traefik. Changing an app's source, image, env or advanced settings queues a deploy.

It runs on start, when the file changes (a watch plus a 10-second check of its hash, since watches
miss edits on some filesystems), and from `hangar config apply`. Deleting an app from the file
stops and removes it but keeps its kept folders, the same as Delete in the dashboard; data is only
ever removed by an explicit command.

### Modules

```ts
interface HangarModule<C> {
  id: string // 'instruments'
  name: string // 'Instruments'
  configSchema: ZodType<C> // its section under modules.<id>, with defaults
  defaultEnabled: boolean
  routes?(http: ModuleHttp, config: C): void // under /api/m/<id>/…, same access rules
  services?: ModuleService<C>[] // started when enabled, stopped when disabled
  cli?: ModuleCommand[] // hangar <id> <command>
  dashboard?: { pages: { path; title; icon }[] } // the dashboard side registers components
}
```

- The core (`apps/server/src/core/`) holds the registry, the config store and the runtime. It
  never imports a module; `apps/server/src/modules.ts` lists the installed ones.
- Enabling or disabling a module is a change to `modules.<id>.enabled` in the file. The core starts
  or stops its services and its routes answer 404 while it is off, so no restart is needed.
- The dashboard asks `GET /api/modules` and shows each enabled module's pages in the navigation;
  their components live in `frontend/src/modules/<id>/` and register with
  `frontend/src/modules/index.ts`.
- Instruments is the first module. Radar (security), Grafana and the k3s cluster come after, as
  modules on the same interface.

### The runtime

```ts
interface Runtime {
  readonly kind: 'docker' | 'kubernetes'
  deploy(spec: WorkloadSpec): Promise<WorkloadRef> // create or replace, start
  scale(ref: WorkloadRef, replicas: number): Promise<void>
  start(ref): Promise<void>
  stop(ref): Promise<void>
  remove(ref): Promise<void>
  inspect(ref): Promise<WorkloadStatus | null> // running, health, restarts, out of memory
  logs(ref, options): AsyncIterable<LogLine>
  exec(ref, command, options): Promise<ExecResult>
  stats(ref): Promise<WorkloadStats | null>
  list(selector): Promise<WorkloadSummary[]>
}
```

`WorkloadSpec` says what to run in runtime-neutral words (image, command, env, ports, mounts,
memory and CPU, health check, restart policy, networks, labels, privileges asked for). The Docker
implementation maps it onto the existing adapter; a Kubernetes one would map it onto a Deployment
and a Service. A shared conformance suite runs against the Docker runtime with a fake Docker
client and against an in-memory runtime, so a future k3s runtime has the same test to pass.

### Instruments

- Two module services: `prom/prometheus` and `prom/node-exporter`, pinned by digest, on the
  `hangar-instruments` network shared only with core. No ports published. Per-app numbers come
  from core's own scrape route (decision 8).
- Core writes Prometheus's scrape config, and asks it through `MetricsSource`: `ready()` and
  `range(promql, from, to, step)`. Named readings (host CPU, memory,
  disk, temperature, per-app CPU and memory) are defined once in
  `apps/server/src/modules/instruments/readings.ts`, so Radar reuses the same queries for
  anomaly detection instead of writing its own.
- Dashboard: an Instruments page with the computer's CPU, memory, disk and temperature over 1 h,
  24 h or 7 d, and a table of apps with their own CPU and memory, using the existing native charts.
  Members see only their own apps, as today.
- With the module off, the existing live readings still work; nothing on the home page breaks.

### Security from the start

- No admin API or Docker socket on any network: Traefik's API stays behind a key on an internal
  entrypoint, Prometheus and the exporters publish nothing, core answers only through Traefik.
- Secrets: env vars sealed in Postgres and in `hangar.yml`; generated app secrets sealed; the
  file is 0600 and its history folder 0700.
- One-click apps never start with a default password: catalog manifests may only use generated
  `secrets`, and an app whose first visitor becomes its admin gets no public address until its
  owner finishes setup (existing rule, now checked by the manifest schema).

## Checklist

Progress is marked `[x]` when it is on the `mvp-platform` branch with its tests passing; the branch
is merged to `main` once CI is green.

### Phase 0: plan

- [x] Read the repo and write this plan

### Phase 1: foundations

- [x] `hangar.yml` schema in `packages/shared/src/config/`, with tests (valid, invalid, defaults,
      line numbers in errors)
- [x] Config store: read, validate, sealed values, atomic write, history, revisions table, tests
- [x] Config reconciler: `planConfig` (pure, tested), `applyConfig`, export from Postgres, file
      watch, alert on an invalid file
- [x] Module interface, registry, enable and disable from the file, `GET /api/modules`, tests
- [x] Runtime interface, Docker runtime, in-memory runtime, conformance tests; app workloads,
      logs, exec and stats moved to `ctx.runtime`; lint rule on Docker imports

### Phase 2: the MVP core

- [x] Catalog as data: 35 manifests in `catalog/apps/`, schema, loaders for server and dashboard,
      `catalog.d` for local additions, CI check
- [x] `hangar` CLI on the host over SSH: `deploy`, `status`, `logs`, `exec`, `config
validate|plan|apply|show|edit`, `modules list|enable|disable`, module commands
- [x] Advanced overrides per app (build and start commands, health check path, restart policy,
      CPU limit), in the file and in an Advanced section of the app's settings
- [x] HTTPS: `proxy.https.mode: acme` with Let's Encrypt in Traefik, installer option
- [x] Installer: config folder, `hangar` command, first `hangar.yml` written at install

### Phase 3: Instruments

- [x] Module with config (retention, scrape interval), Prometheus and node-exporter as module
      services, per-app numbers from core (decision 8)
- [x] `MetricsSource` and named readings, tests
- [x] Instruments page with CPU, memory, disk, temperature and per-app charts; tour data

### Phase 4: docs and checks

- [x] Architecture decisions D76 onward, GUIDE, guides for `hangar.yml` and the CLI, CHANGELOG
- [x] Integration tests in CI for config apply and the CLI

### Phase 5: Radar (D82)

- [x] Module tasks: `tasks` on a module, run by the worker on their own schedule
- [x] Posture checks: ports on every network (from the host's socket tables and Docker), SSH
      settings, weak passwords in env vars, newer versions, no backups; tests
- [x] Anomaly detection on Instruments' readings (robust z-score against the last day, and a
      steady climb for memory); tests
- [x] Threat detection on sign-in failures and the proxy's refused requests; tests
- [x] Optional explainer (Ollama, Anthropic, OpenAI-compatible), off by default; tests
- [x] Radar page with fix, ignore and explain; alerts; `hangar radar sweep`; tour data
- [x] The watch (D101): every request counted, attacks recognised and scored, live requests, blocking
      in the proxy, connections of each app, sign-ins and changes, a safety score
- [x] Integration test for sweeping, ignoring and Explain

### Phase 6: Grafana in one click (D83)

- [x] `moduleNetworks` in catalog manifests: the app joins a module's network while it is on, for
      admin-owned apps only; at container start, and every 2 minutes for apps already running
- [x] Grafana's manifest: a provisioned Instruments data source and a "This computer" dashboard
- [x] Fix: Prometheus can reach core's scrape route (core turned away everything not from Traefik)
- [x] Instruments page links to Grafana; tests for the network rule and the provisioned files

### Phase 7: copies of an app on one computer (D84)

- [x] `advanced.replicas` (1 to 8) in `hangar.yml`, the API and the dashboard's Advanced settings
- [x] Each copy is a workload of its own (`-r2`, `-r3`), started and health-checked by the deploy
      before any visitor reaches the new version; a failed copy fails the deploy
- [x] Traefik service with a server per running copy, health-checked when the app has a path
- [x] The reconciler starts, recreates and removes copies, so a new number applies at once
- [x] One copy (with the reason in the deploy log) for apps with kept storage, ports, USB devices
      or the host network; the dashboard refuses those up front
- [x] Memory and CPU add the copies up (also fixes duplicate series in Instruments during a
      rolling deploy); logs and exec use the first copy
- [x] Unit tests for names, routing, readings and the file; a Docker test with whoami

### Phase 8: teams that share apps (D85)

- [x] `teams` and `team_members` tables; `projects.team_id`, set to null when a team goes
- [x] Admins make, rename, fill and delete teams (API and **People → Teams**)
- [x] An owner shares an app with a team they are on (app **Settings → Team**, `team:` in the file)
- [x] Teammates use the app like its owner; delete, move and the team choice stay the owner's
- [x] The dashboard list, live events, metrics and Radar include team apps; previews follow
      their app's team
- [x] Leaving a team unshares the leaver's apps that were shared with it
- [x] Unit test for the file; an API test for sharing, refusals and leaving; the tour has a team

### Phase 9: a Kubernetes runtime (D86)

- [x] A client for the cluster's API with no new dependency: requests, followed logs and exec
- [x] Workloads as Deployments, Services, NetworkPolicies and claims, never privileged
- [x] The runtime passes the conformance suite against a fake API; k3s with `HANGAR_K8S_TESTS=1`
- [ ] Registry, volume data, Jobs for helpers, `nodes:` and placement: blocked until there is a
      cluster to build against (Ben's hardware), then the `cluster` module switches it on

### Phase 10: design pass

- [x] Look at every page on a desktop and a phone, and fix what reads badly (decisions 18, 19)
- [x] A first app from the catalog in Get set up; one Add an app button on Home
- [x] Parked for stopped apps; the app's cockpit under Overview; Radar findings as sentences
- [x] Charts show every label, clock times follow the reader's locale, no dotted meta strings
- [x] Widgets that fail to load on a stale tab keep their frames and retry (decision 22)

### Later phases (room is left for each)

- **Multi-node on k3s:** a `cluster` module that switches `ctx.runtime` to the Kubernetes runtime
  (D86) and moves images, volumes and helpers onto the cluster; `hangar.yml` gains `nodes:` and
  per-app placement. Blocked until there is a cluster to build against.
- **Charter nodes:** the Windows PC as a part-time worker, including a week away. Designed in
  [Charter nodes](#charter-nodes-the-pc-as-a-part-time-worker) below; nothing is built yet,
  because it needs the `cluster` module and the PC.

### Clean-ups

- [x] Move each dashboard route to edit the config document first: checked and dropped, the
      file already follows every write (decision 21)
- [ ] Shrink the Docker import allow-list to the runtime and the build, volume and helper adapters:
      waits for the `cluster` module's adapters (decision 20)

## Charter nodes: the PC as a part-time worker

**Built on 2026-12-16 (D90), in a smaller shape than designed below.** The `cluster` module keeps
the queue and runs jobs as Kubernetes Jobs on added computers only; apps stay on Docker, so there
is no registry, volume or placement work. Still open from the design: Wake-on-LAN (the server and
the PC are on different networks), saved recipes, `hangar queue`, computers in `hangar.yml`, the
guided setup screens, live logs of a running job, and a real week away.

Ben's goal, in his words: when the PC is idle it picks up jobs from the queue, and when he gets
back on it those stop so he can use it as normal. He also wants to leave the PC for a week and
keep queueing jobs to it the whole time from his Mac or iPhone, and jobs should be able to use all
of its hardware: the GPU, every CPU core and all the RAM. All of it is set up and changed in the
Control Tower, with a guided setup and full guides, simple enough for someone new to home
servers. Nothing here is built yet. It needs the `cluster` module (k3s on the home server, see
the Mac note) and the PC itself.

On "t3": this plan reads it as **k3s**, the small Kubernetes that Hangar's Kubernetes runtime
(D86) targets. The home server runs the k3s server; the PC joins it as a k3s agent inside WSL2.
k3s is what makes "run this job somewhere, and move it if that machine goes away" possible, so
everything below is built on it. If "t3" meant something else, this is the place to change it.

### How it fits together

- **Home server:** k3s server, Hangar core, Postgres, the queue. Always on. It is the only
  machine anyone talks to.
- **PC:** Windows with WSL2 (Ubuntu). Inside WSL2: the k3s agent, the NVIDIA container runtime,
  and `hangar-charter`, a small agent that tells the server whether the PC may take work. On the
  Windows side: a tiny watcher that reads keyboard and mouse idle time and sign-ins, which WSL2
  cannot see.
- **Mac and iPhone:** Tailscale, and the Control Tower in a browser (or `hangar` over SSH from the
  Mac). They never connect to the PC directly.
- **Network:** everything rides Tailscale. The PC's agent dials out to the server, so the PC needs
  no open port and is never on the internet. WSL2 uses mirrored networking so it shares Windows's
  Tailscale address.

### Recommended decisions

- **C1. The queue lives on the server, in Postgres, and becomes Kubernetes Jobs.** A queued job is
  a row (image, command, resources, kept folder, priority). Hangar creates a Kubernetes Job only
  when a node can take it, so the queue survives the PC being off, asleep or rebooting. Jobs are
  started with `hangar queue add` (CLI), the dashboard's Queue page, or `hangar.yml`. This
  extends app jobs (D65) rather than replacing them: an app's scheduled jobs stay on the server.

- **C2. The PC is tainted, and only jobs marked preemptible go there.** The node carries
  `hangar.dev/charter=preemptible:NoSchedule`; only queue jobs tolerate it, so apps never land
  on the PC. A job can say `where: charter` (wait for the PC), `where: any` (the server takes
  it if the PC is busy), or `where: server`. GPU jobs are `charter` by nature.

- **C3. "Idle" is decided on Windows, "go" is decided on the server.** The Windows watcher reads
  `GetLastInputInfo` and the session lock state, and also checks that no game or other full
  screen app holds the GPU. After 10 minutes idle (configurable), `hangar-charter` uncordons
  the node and the server starts placing jobs. Coming back is the reverse: within a second of
  real input the node is cordoned and its jobs are evicted.

- **C4. Coming back stops jobs cleanly and puts them back in the queue.** Eviction sends SIGTERM
  with a 10 second grace period (configurable per job), so a job can save a checkpoint to its
  kept folder. The Job uses a `podFailurePolicy` that ignores disruptions, so being preempted
  never counts against its retries. The job goes back to the front of the queue and resumes on
  the next idle stretch, or on the server if it allowed `where: any`. The dashboard says
  "paused: Ben is using the PC", not "failed".

- **C5. Away mode keeps the PC working while nobody is home.** Set from the phone or
  `hangar charter away --until <date>`. While away: the PC counts as idle whatever the mouse
  says (a cat on the keyboard does not stop a week of work); only a real sign-in at the PC ends
  away mode, which drains the node and returns it to normal. Away mode also keeps Windows from
  sleeping while jobs run or wait (`SetThreadExecutionState` from the watcher), and lets it sleep
  when the queue has been empty for 30 minutes, so the server can wake it again (C7).

- **C6. The PC comes back by itself after a reboot, without signing anyone in.** Windows Update or
  a power cut must not end the week. So:
  - a Task Scheduler task "at startup, whether the user is signed in or not" starts the WSL2
    distro; `systemd=true` in `/etc/wsl.conf` starts the k3s agent and `hangar-charter`;
  - `.wslconfig` sets `vmIdleTimeout=-1` so the WSL2 VM never shuts itself down;
  - Tailscale on Windows runs as a service in unattended mode, so it is up before anyone signs in;
  - the BIOS restores power after an outage and keeps Wake-on-LAN on, and Windows Fast Startup
    is off (it breaks Wake-on-LAN and boot tasks);
  - no automatic sign-in: nobody signed in simply means nobody is at the PC, which is idle.
    Before the first week away, `hangar charter check` restarts the PC once and confirms the node
    rejoins and a test job runs (the PC note has the steps).

- **C7. The server wakes the PC when there is work.** When a `charter` job is queued and the node is
  asleep, the server sends a Wake-on-LAN packet on the home network (it is on the same LAN) and
  waits up to 3 minutes for the node to rejoin. This needs the PC on Ethernet: Wake-on-LAN over
  Wi-Fi rarely works. If the node does not come back in 15 minutes, Ben gets an alert on his
  phone (ntfy, already built) saying so.

- **C8. Remote access is Tailscale, the way the Control Tower already works (D40).** The Mac and the
  iPhone join the same tailnet and open the Control Tower's private address from anywhere. No
  port is opened, and the PC is never reachable from outside. The Mac can also use
  `hangar queue …` over SSH to the server. Finished, failed and paused jobs can send a phone
  alert through the alert channels that exist.

- **C9. The Queue page is built for a phone first.** One list: waiting, running (and where), paused,
  done. Each row has its name, how long it has run, CPU, memory and GPU use, and Cancel, Retry
  and Logs. Above it, the PC's state in one line: "Asleep", "In use by Ben", "Taking work",
  "Away until Dec 23". Add to Home Screen gives it an icon on the iPhone. A job can be started
  from the page by picking a saved recipe (image, command, resources), so the phone never needs
  a terminal.

- **C10. Jobs can use all of the PC's hardware.**
  - **RAM and CPU:** WSL2 caps itself at half the RAM by default. `.wslconfig` sets `memory` to
    the PC's RAM minus 4 GB for Windows, `processors` to every core, and
    `autoMemoryReclaim=gradual` so WSL2 hands memory back to Windows when jobs stop. The k3s
    agent reserves a little for itself (`--system-reserved`), and the rest is allocatable.
  - **GPU:** the NVIDIA driver is installed on Windows only (CUDA on WSL uses it; no Linux
    driver goes inside WSL2). Inside WSL2: the NVIDIA Container Toolkit, so k3s's containerd
    gets the `nvidia` runtime (k3s detects it and adds a `nvidia` RuntimeClass), then the NVIDIA
    device plugin as a DaemonSet limited to charter nodes, which advertises `nvidia.com/gpu`.
    Check that the plugin version supports WSL2; if it does not, `hangar-charter` advertises the
    GPU as a plain extended resource instead.
  - **How a job asks:** `resources: { gpu: 1, cpu: 12, memory: 48Gi }` in the queue entry.
    Hangar turns `gpu: 1` into `runtimeClassName: nvidia` and a `nvidia.com/gpu: 1` limit. A job
    that asks for more than the PC has is refused when queued, with the PC's real numbers.
  - **Fair to Ben:** at the desk (not away), jobs only run while idle, so they get everything.
    When he comes back, eviction frees the GPU before a game can notice.

- **C11. Charter jobs keep the same safety rules as apps.** Never privileged, no Docker or
  containerd socket, no host folders beyond the job's kept folder, a NetworkPolicy that only
  lets the job reach the internet and its own services. The GPU is the one device a job can
  get, and only through the device plugin.

- **C12. All of it lives in the Control Tower, set up and changed there.** Nothing about charter
  nodes needs a config file or a terminal for an ordinary user. Every setting below is a control
  on a page, stored in `hangar.yml` like the rest (so the CLI and the file can change it too),
  and pushed to the PC: `hangar-charter` fetches its settings from the server, so a change in the
  dashboard reaches the PC within a minute, with no visit to the PC. Settings that only apply when
  WSL2 restarts (its memory and core caps) say so next to the control and offer "Apply now".

### Screens and the setup flow

**Settings → Computers** (new). The home server, plus one card per extra computer: its name, a
state line in plain words ("Taking work", "In use by Ben", "Asleep", "Away until Dec 23",
"Offline since 2:10 PM"), what it has (GPU model and memory, cores, RAM), and what it is running.
An **Add a computer** button starts the guided setup. Each card opens the computer's page.

**Add a computer** (a guided setup, one step per screen, with a progress line, and every step
linked to its guide):

1. **What is it?** "A Windows PC I also use" (the charter flow) or "A spare Linux machine" (a
   plain worker, later). Says in one sentence what will happen: the PC helps when you're away,
   and stops the moment you sit down.
2. **Check the PC.** A short checklist with a picture for each: Windows 11 or 10 22H2, an NVIDIA
   card (optional), plugged in with a network cable (for waking it up). Each item says why it
   matters and what happens without it.
3. **Run one command on the PC.** A copy button for a single PowerShell command, run as
   administrator, that downloads Hangar's charter setup from this Hangar (not from the
   internet), shows what it will change, and asks before each part: WSL2 and Ubuntu if missing,
   the `.wslconfig` built from the limits chosen in step 5 (with defaults until then), Tailscale
   if missing, the NVIDIA container pieces inside WSL2 if there is a GPU, the small Windows
   watcher, and the startup task. It ends by joining with a one-time code shown on this screen,
   good for 30 minutes. The screen watches for the PC and moves on by itself when it appears.
4. **Wake-up check.** "Put the PC to sleep now." Hangar then tries to wake it and says whether it
   worked. If not, the guide for the PC's BIOS and network card opens, with what to look for by
   brand, and a **Try again** button. Skippable: without it, the PC simply takes work only while
   it is on.
5. **How much can jobs use?** Sliders for RAM and CPU cores (defaults: all but 4 GB and all
   cores), a GPU switch, and how long the PC must be idle before taking work (default 10 minutes).
   A one-line preview: "Jobs can use 28 GB, 16 cores and the RTX 4080 after 10 minutes away."
6. **Test job.** Runs a two-minute sample job (with the GPU if there is one) and shows it live,
   then asks Ben to move the mouse, and shows the job stopping and going back to the queue. Done.

**The computer's page** (every setting editable at any time):

- **When it works:** idle time before taking work; "Only between" hours (optional); what counts
  as being at the PC (mouse and keyboard, a game running, signed in); how long a job gets to save
  its work when stopped (default 10 seconds).
- **Away mode:** on or off, "until" a date, keep awake while jobs wait, let it sleep when the
  queue is empty, wake it when work arrives. The same switch sits on the Queue page, so it is one
  tap from the phone.
- **Limits:** RAM, cores, GPU on or off, and whether one GPU job or several may share the card.
  Changing RAM or cores says that WSL2 restarts to apply it, and does that only when no job is
  running.
- **Health:** last seen, last wake, last restart, the agent's version with an update button,
  and its log. **Check this computer** runs `hangar charter check`: a restart test, a wake test
  and a sample job, with each result in a sentence.
- **Remove this computer:** drains it, takes it out of the cluster, and shows the one command
  that removes the charter pieces from Windows.

**Queue** (in the sidebar once a second computer or the queue exists): C9's list, the away
switch, and **Queue a job**: pick a saved recipe or fill in image, command, resources and where
it may run, with every field explained and optional except the image.

**Remote access** is the same Tailscale the Control Tower already uses, so the Mac and iPhone
need no new setup. Settings → Computers links the existing "Open Hangar on your other devices"
guide, and checks that at least one phone or laptop besides the PC is on the tailnet.

**Guides** (on the public site's /docs and in the Guide page, with pictures from the tour):
"Use your PC as a helper" (the whole flow above), "Wake your PC from far away" (BIOS and network
card, by brand), "Leave it running for a week" (away mode, Windows Update, power cuts), "Run a
GPU job", and "Queue jobs from your phone". The tour gets a sample charter PC, so the screens can
be tried on the public site before installing anything.

### Order of work (on the PC, after the `cluster` module)

1. WSL2 set-up from the PC note: mirrored networking, systemd, `.wslconfig`, Tailscale.
2. k3s agent joining the home server over Tailscale, tainted; a hello-world Job placed there.
3. GPU: toolkit, RuntimeClass, device plugin, a CUDA job that prints `nvidia-smi`.
4. The Windows watcher and `hangar-charter`: idle, return, cordon and evict, with tests.
5. The queue (C1, C4) and the Queue page (C9), with a demo answer for the tour.
6. Away mode, the boot task, Wake-on-LAN, `hangar charter check` (C5 to C7).
7. Settings → Computers, the computer's page and the Add a computer setup (C12), with the
   charter setup command served by Hangar, and the sample charter PC in the tour.
8. The five guides, with pictures from the tour.
9. A real week: away mode on, jobs queued from the iPhone, a forced Windows Update restart.

### Terminal, Claude Code and coming back by itself (D91, built Dec 16)

Ben wants to use the PC's power from his Mac or iPhone for a week away, including Claude Code
sessions and plain terminals, and the PC must come back by itself after a crash, update, restart
or power cut.

- **Terminal:** the agent (`installer/charter/terminal.py`, a `hangar-terminal` service running as
  the person who ran setup) dials out to Hangar over one WebSocket; Hangar relays browser
  terminals over it. Nothing listens on the PC. Admin only, opened only over Tailscale, sessions
  in tmux. The browser end is xterm.js, loaded only on the terminal page.
- **Kept programs:** Hangar sends the list (such as `claude remote-control`); the agent starts each
  in its own tmux session and again when it stops, backing off after three quick stops.
- **Coming back:** every Linux service restarts forever (`Restart=always`,
  `StartLimitIntervalSec=0`), Tailscale included; `keeper.ps1` starts WSL at Windows start with no
  password stored and keeps it from idling out; the PC does not sleep on AC power. BIOS power-on
  after a power cut is Ben's to set (Guide).
- **Health:** each report carries when Windows and Linux started and each service's state and
  restart count, shown on the Computers page.

## What could not be tested here

Kept current as phases land. This session has no fresh Linux machine, no public DNS name for
Let's Encrypt, and no access to Ben's server, so the following are checked by unit tests and CI's
Docker integration run only:

- The installer on a fresh Ubuntu or Debian machine.
- Real Let's Encrypt certificates (`acme` mode), and port 443 on a server where `tailscale serve`
  already uses it (the installer checks the port is free and stops if not).
- Prometheus and node-exporter on real hardware: temperatures, a real disk, and the retention
  flag over days. Unit tests cover the queries, the exporter and the page; CI does not start the
  module, because it is off by default.
- The `hangar` CLI over a real SSH session (CI runs it with `docker exec`, which is what the SSH
  wrapper does).
- Health check overrides against a real app run locally, because the development core runs
  outside Docker; CI's integration job covers them.
- Security's watch (D101): the proxy restart during the update, a block seen through the real
  Cloudflare tunnel and over `https`, and the connections of real apps.
- Radar's host probes on real hardware: reading `/proc/net/tcp` and `/etc/ssh` through a
  read-only helper container, and Traefik's access log field names on a live proxy. Unit tests
  cover the parsers with real samples; CI runs the sweeps but its machine has no SSH server.
- The explainer against real Ollama, Anthropic and OpenAI servers (unit tests check the requests
  it sends and the answers it reads).
- Grafana reading Prometheus on a real install with Instruments on, and Prometheus scraping core
  through the new internal allowance. CI's template boot starts Grafana with its files; CI does
  not turn Instruments on.
- Traefik's health check leaving out a copy that stopped answering, on a live proxy. CI checks
  that visits reach both copies of a two-copy app and that the number of copies changes at once;
  unit tests check the routing file it writes.
- The terminal, kept programs and `keeper.ps1` on the real PC (D91): unit tests run the relay, a
  fake agent and the Python agent against a fake Hangar with `cat` in place of tmux. Not checked:
  real tmux, `claude remote-control` under the keeper, the S4U task starting WSL before sign-in,
  and a restart or power cut with nobody there. The PC note's "First tasks" lists them.
- The Kubernetes runtime against a real k3s, including exec over its WebSocket, followed logs,
  metrics-server and NetworkPolicies being enforced. There is no cluster here, so unit tests run
  the conformance suite against a fake API, and `HANGAR_K8S_TESTS=1` runs it against k3s once
  one is there.

### Checked on the real PC (2026-12-17, `05dc088`)

- WSL2 on Windows 11: 32 cores, 27 GB of memory, systemd on, the `.wslconfig` from the PC note.
  The GPU is an NVIDIA GeForce RTX 4080 SUPER on Windows driver 616.56; `nvidia-smi` works inside
  Ubuntu.
- The setup command joined the PC to the server's k3s (v1.37.3+k3s1) as a tainted worker, with
  Tailscale, `hangar-charter` and `hangar-terminal` running. The first run failed: Docker
  Desktop's WSL integration mounts `/Docker/host` with an unescaped space in its options
  (`C:\Program Files\…`), and the kubelet refuses to start ("system validation failed - wrong
  number of fields (expected 6, got 7)"). The setup now adds a k3s-agent drop-in that unmounts it
  before each start, since Docker Desktop mounts it again after every WSL restart.
- Running the command in PowerShell instead of Ubuntu was the one confusing step; the page and the
  Guide now say "in Ubuntu, not PowerShell".
- Not yet checked: the watcher and keeper on Windows, a GPU job, the terminal from the iPhone,
  Claude Code kept running, and a restart with nobody signed in.

### Checked on the real server (2026-12-16, `db39361`)

- `hangar status` and `hangar modules` over a real SSH session work.
- `hangar radar sweep` runs on real hardware and reads the SSH settings (it found password
  sign-in on). The port readings and the proxy's log fields were not checked separately.
- `hangar-doctor` is all clear.
- Visitor tracking: public pages get the script. Umami had refused Hangar's stored password
  (cause not found); resetting its admin to the starting password let Hangar replace it again.
