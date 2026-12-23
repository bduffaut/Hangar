# Changelog

All notable changes to Hangar. The format follows [Keep a Changelog](https://keepachangelog.com),
and versions follow [Semantic Versioning](https://semver.org). Each version is a git tag (`vX.Y.Z`)
with an installer and a `ghcr.io/bduffaut/hangar-core` image.

## [Unreleased]

### A calmer, quicker dashboard (2026-12-23)

- **Everything answers your finger (D107).** Buttons, tiles and menu items give when pressed and
  spring back, and hover colors no longer stick after a tap on a phone.
- **Nothing snaps open or shut any more (D108).** Help slides over the page from the right and back
  out, and questions, "Health and terminal", "More options", first steps, tabs and forms that open in
  place all move, both ways. Hover colors fade in everywhere, and links answer a press.
- **The phone Menu is a real sheet.** Drag or flick it down, or tap beside it. Your account, Help and
  Sign out are at its end, so the top bar holds only search, alerts and you.
- **Search is at the top of the menu**, and Sign out sits beside your name.
- **An app's page starts with what you came for:** **Open** is the main button while it runs, every
  button has its word on a phone, and update notices no longer push the tabs down the page.
- Page buttons sit beside the title. Settings has a shorter list, and memory charts count in 32, 64
  and 128 MB.
- Leaving with unsaved variables or `hangar.yml` edits asks in Hangar's own window.
- Fixed: Computers was cut off at the right on phones, the Address box ran over its edge, and cards on
  Metrics and People touched.
- The public site shows the apps' own symbols in the catalog.

### A terminal on the server, and more for Claude Code (2026-12-22)

- **The server is one of your Computers (D105).** Run `sudo hangar-terminal` on it once and it has a
  terminal in the dashboard, and for Claude Code keys that may use terminals. It never runs queued
  jobs. `sudo hangar-terminal off` takes it out.
- **Scrolling a terminal feels native (D106).** It moves as far as your hand does, glides after a
  flick, and no longer waits for the computer. Press **Update it** on each computer's terminal page.
- **Claude Code sees more (D104):** log search, a start time and the output from before a crash; a
  timeline of what happened; backups; metrics over time; and whether an app answers.
- **Claude Code does more (D104):** wait for a deploy to end, cancel a queued job, have Security look
  again, and ignore a finding with a reason. Commands in a terminal come back with their exit code.
- Hangar now records when an app crashes or runs out of memory.
- Fixed: **Connections** on the Security page said Hangar could not look at what apps connect to, even
  when it had.

### Claude Code connected to Hangar (2026-12-22)

- **Settings → Claude Code (D100).** Make an access key, run the command it gives you, and Claude Code
  on your Mac or PC can look at your apps, their logs and deploys, metrics, security findings, added
  computers and `hangar.yml`. Off until an admin turns it on.
- **Let it manage apps (D102).** A new key only reads. Press **Let it manage apps** and Claude Code can
  also deploy, start, stop, restart, roll back, install from the catalog, queue a job, and change
  `hangar.yml` after showing you the plan. It cannot delete anything, share apps, or touch secrets,
  accounts, backups and keys.
- **Let it use terminals (D103).** Press **Let it use terminals** and Claude Code can open sessions on
  your added computers, run commands, read the screen and type, in the same sessions you see in the
  browser. Press **Update it** on each computer's terminal page first.
- Keys are for admins, work only over Tailscale's HTTPS, are shown once, expire after 30, 90 or 365
  days, and can be revoked at any time. The page lists what each key was used for.
- Values of environment variables are never shown, and are hidden in logs.

### Security watches everything that comes in (2026-12-22)

- **The Security page is a watch room now (D101).** A radar screen of who is attacking, a safety score
  with what would raise it, and for the last day, week or month: requests, attack attempts, refused
  and blocked requests, data sent, countries, targets and apps.
- **Live requests** a few seconds after they come in, and a list of addresses with a danger score, a
  made-up name to tell them apart, and everything suspicious they asked for.
- **Blocking**, by hand for an address or range, or automatically for clear attackers (off until you
  turn it on). Your own network, Tailscale and Cloudflare can never be blocked.
- **Connections:** where each app connects on the internet, with odd ones marked.
- **Activity:** sign-ins and changes in the dashboard, and every signed-in browser with **Sign out**.
- **New checks:** a public app that gives out `.env` or `.git`, a sign-in from an address never used
  before, and an app connecting somewhere apps rarely do.
- The proxy's settings changed, so it restarts once during this update: apps are unreachable for a
  few seconds.

### A terminal that works like a native one (2026-12-22)

- **Pictures (D99).** Paste a picture with ⌘V or Ctrl+V, drop it on the terminal, or press **Add
  image**: it is sent to the computer, where Claude Code can attach it. Other files can be dropped
  too, up to 25 MB. **Paste** no longer does nothing when the clipboard holds a picture, and opens a
  box to paste into when the browser refuses.
- **Tabs and windows.** Sessions are tabs on the terminal itself, each saying what runs in it, with
  **New tab** always in sight. **New window** opens a new session with nothing of the dashboard
  around it. Closing a tab asks first and names the program it would stop; **Start again** is gone.
- **One click to the terminal:** a terminal button on each computer's card.
- **Scrolling back** with the wheel, trackpad or a finger, through what the session printed before.
- Ctrl+V pastes and Ctrl+C copies a selection on Windows; Shift+Enter is a new line in Claude Code.
  On a phone the terminal fills the screen.
- The terminal agent on each computer needs updating once: the terminal page offers it, in a new
  tab. Running sessions are not stopped.

### Copy, paste and more sessions in the terminal (2026-12-22)

- The terminal copies: drag and press **Copy**, ⌘C, or Ctrl+Shift+C on Windows; Option-drag (Shift on
  Windows) selects even while Claude Code has the mouse. Copies from tmux copy mode or Claude Code's
  `/copy` reach your clipboard. **Select text** makes the screen selectable on a phone (D98).
- **+ New** opens another session, **New window** pops the session out, and **Start again** ends a
  stuck session and opens a fresh shell.
- The PC's terminal agent turns on tmux's `set-clipboard`. To update it after Hangar is updated, in
  Ubuntu on the PC: `sudo curl -fsSL <hangar>/api/m/cluster/files/terminal.py -o
/opt/hangar-charter/terminal.py && sudo systemctl restart hangar-terminal`. Running sessions keep
  running (the service stops only its own process).

### NVIDIA cards for apps (2026-12-20)

- An app with the **Graphics chip** switch on now also gets the computer's NVIDIA cards (CUDA) when
  Docker has the NVIDIA runtime, for machine-learning apps. Before, it got only `/dev/dri` (D97).
- `hangar-admin library add <name> <path>` and `library list`, for set-up scripts.
- Build cache kept per account: 25 GB (was 10), so a machine-learning app's big layers survive
  between deploys.

### Checked in CI: the eight tasks, accessibility and sizes (2026-12-17)

- The eight everyday tasks (deploy from GitHub, install Jellyfin, find why a deploy failed, give an
  app a domain, add a computer and queue a job, nightly backups, invite someone, fix a Security
  finding) are walked on the sample hangar in CI, each counting its clicks.
- Every main page is checked with axe-core (WCAG 2.2 AA), for one primary button, controls big
  enough to press, sentences at 16 px or more, and word budgets. What it found is fixed: buttons
  whose names did not match their text, unlabelled backup fields, faint log line numbers, and the
  password field, which is now Hangar's own with a Show button.
- Search, Alerts, Help and the tour load when first opened, so the first page is no bigger than
  before the overhaul.
- Breadcrumb links and the alert checkboxes are bigger, and the menu's search button reads
  Search beside its shortcut instead of being cut off.

### Fix it (2026-12-17)

- **Logs** explain the lines Hangar knows. For `NUXT_TRUST_PROXY is off`, a note says what it
  means and offers a fix: it shows the change, asks, sets the variable and deploys. **Do it
  yourself** shows the same change by hand. `[security]` and `[error]` lines count as problems.
- **Security** no longer says to block the cluster's ports in the firewall, which would cut off
  joined computers. Their finding is one item that says to run `sudo hangar-cluster` again, and
  `hangar-cluster` now moves those ports to the Tailscale address, checks the cluster still
  answers, and puts the old settings back if it doesn't.
- Security's fix buttons show their steps under **Do it yourself**, and findings about backups or
  an app's weak password have a button that opens the right page.

### Calmer pages (2026-12-17)

- **Overview** starts with three things: deploys in progress, your apps and visitors. Your apps is
  a table with headers, and an app whose last deploy failed comes first. The other widgets are in
  **Customize**.
- **An app's Settings** shows one group at a time: pick it from the list beside it.
- **Computers** has three tabs: your computers, the job queue, and the steps to add one. Each
  computer's card is shorter, and **Remove** is a red button under **Health and terminal**.
- Each page has one main button; repeated actions in a list are plain buttons.

### Help beside each page (2026-12-17)

- **Info** beside a page's title opens a help panel with a few lines on what the page is for and a
  link to the right chapter of the Guide. **Help** in the menu opens and closes it.
- **Tutorials** in the same panel walk through common tasks, like deploying your first app or
  turning on backups, with a tick per step. They open once on your first visit, in place of the
  tour.
- An app with nothing scheduled, and a server with no public apps, now say what to do next, with a
  button for it.

### Plain words and a tidier menu (2026-12-17)

- **One set of words everywhere.** The flight names are gone from the dashboard and the Guide:
  Instruments is **Metrics**, Radar is **Security**, Radio is **Logs**, and a deploy is **Queued**,
  **Building**, **Starting**, **Live**, **Failed** or **Stopped**. A test fails if an old word or a
  second name for an app comes back.
- **Add an app** opens one page with the two common choices, deploying from GitHub or installing a
  ready-made app, and the rarer ones under **Advanced**.
- **Your apps** is its own page: a table with headers for status, address and last deploy, and a
  search box.
- The menu is grouped into Apps, Server, Team and Help. On a phone the bottom bar keeps four places
  and a **Menu** button opens the rest.
- Pages inside another show where you are, like **Your apps / blog / Deploy #3**, and each part links
  back.

### Easier to read (2026-12-17)

- **Bigger, clearer type.** Text is IBM Plex Sans at 16 px; nothing on a page is smaller than
  13 px. Text under 16 px went from 1,321 of 1,567 pieces of text to 519 (labels and small print).
- Cards, buttons and dialogs are solid instead of see-through, and the moving backdrop stays on the
  sign-in pages only, so it no longer sits behind data.
- Each status has its own icon as well as a color, so it reads without color.
- **Account › Appearance** has the theme and a new **Density** choice: Comfortable (the default)
  or Compact.

### The Guide on the server, and the plan for a clearer dashboard (2026-12-17)

- **The Guide tab works on the server again.** The server's image left the manual out of its
  build, so the Guide was blank there while it worked everywhere else.
- plan.md has the audit and the plan for a clearer dashboard: plain words, one way to add an app,
  help beside each page, problems you can fix with a button, and readable type.

### Computers: clearer page, and Docker Desktop on the PC (2026-12-17)

- The Computers page says how it works, what each state means and what happens next, what each
  button does, and what each part under **Is everything running?** is for.
- A PC whose Windows watcher is not running says so, with the line to run, instead of only "In
  use".
- The job form explains each field, and one button fills in a test job that checks a computer and
  its graphics card.
- A waiting job says why it waits, naming the computers that are in use; a failed job opens its log.
- After **Add**, the page waits for the computer to connect, then shows the two Windows lines with
  one Copy button.
- A computer that was never set up offers only **Remove**, so away mode cannot land on it.
- Instruments starts again on Docker 29, which refused its read-only view of the computer's disk.
- Setup on a PC with Docker Desktop's WSL integration on no longer leaves the jobs agent unable to
  start, including after a restart.

### Security and reliability audit (2026-12-16)

- **Apps with a private https address no longer receive your Hangar sign-in.** Browsers share cookies
  between ports of one address; the proxy now keeps Hangar's own from the app.
- Builds may use half the memory and wait when the disk is nearly full, so a runaway one cannot take
  the computer down.
- Alerts that could not be sent are tried again for six hours.
- Scheduled jobs run once on the nights the clocks change, and still run after a short restart.
- Changing `UMAMI_PASSWORD` in Hangar changes it in Umami too.
- Password reset links stop working once the password changes, and someone taken off a team stops
  seeing an app's live logs at once.
- A failed `hangar-update` keeps the way back, and uninstalling offers to remove the cluster.
- The proxy is Traefik 3.7.
- Another account's kept data can no longer be exported, backed up, restored over or deleted through
  a storage name that happens to match.
- Restoring a backup reads all of it first, and only then replaces the app's data.
- Computers join the cluster with a key of their own. **Run `sudo hangar-cluster` again before adding
  one.**
- Interrupted backups no longer leave an app frozen, `pnpm ship` keeps its speed cap after a pause,
  and edits the configuration editor refuses are shown.

### Fixed (computers)

- **Kept programs get the terminal's protections.** Changing them needs Tailscale, and switching the
  terminal off stops keeping them running.
- Where Hangar has HTTPS on its Tailscale name, only that address counts as Tailscale.
- `keeper.ps1` can update the Windows start time it reports.

### Added (computers)

- **Run jobs on another computer while it is idle (D90).** Run `sudo hangar-cluster` once, turn on
  Computers, and add a PC. Queued jobs, with its graphics card if you like, run while nobody is
  using it and stop when someone sits down. Away mode keeps it working.
- **A terminal on your PC, from anywhere (D91).** Open a shell on an added computer from the
  browser on your Mac or phone, over Tailscale. Sessions keep running in tmux when you close the
  page, and a row of extra keys helps on a phone.
- **Keep Claude Code running on your PC (D91).** One button keeps `claude remote-control` running
  there, so its sessions show up in the Claude app and run on the PC's hardware.
- **Your PC comes back by itself (D91).** Everything Hangar needs on it restarts when it stops, and
  `keeper.ps1` starts Linux with Windows before anyone signs in. Each computer shows its health:
  when it last started and whether each part is running.

### Added (finding and fixing things in the browser)

- **Search everything (D92).** Press Ctrl K (⌘ K on a Mac) or the search button in the menu to jump
  to any page, app, part of Settings or section of the Guide, or to add an app, open your alerts or
  switch light and dark.
- **Edit hangar.yml in Settings (D92).** Settings → Configuration shows the whole server as one
  file. It is checked as you type, lists what saving would change, points at the line of any
  mistake, applies on **Save and apply**, and keeps a history. No terminal needed.
- **Buttons answer every press (D92).** Buttons show they are working, then a tick when done; a
  failed press shakes and says what went wrong and what to try.

### Changed (errors)

- **Errors are shown where they happen (D92).** A page that breaks offers Reload and Go to the
  overview with the menu still working; a bar along the top says when you are offline or the server
  is restarting, and when it is back. Requests stop after 30 seconds instead of spinning forever,
  and reads are tried once more by themselves.
- **The server explains its failures (D92).** When the database or Docker cannot be reached, the
  dashboard says so in plain words instead of "Something went wrong". Hangar waits for the database
  after a reboot, logs a failed background step and keeps serving, and restarts cleanly after an
  unexpected error.

### Changed

- **Fewer heat alerts (D89).** Admins hear that the computer is running hot only after it has been
  at 90 °C or more for 10 minutes. Before, a single reading of 85 °C was enough.

### Added

- **The Guide is the whole manual (D88).** The Guide tab now explains everything Hangar does, step
  by step, in 15 chapters: installing and updating apps, publishing your own code, an app's page
  and settings, jobs, previews, copies and teams, people, alerts, backups and moving apps,
  Instruments, Radar and Grafana, server settings, the command line and `hangar.yml`, and your
  account. The setup and app guides follow in the same list, and a search box finds any section
  across all of it.
- **Your whole server in one file (D76).** `/opt/hangar/config/hangar.yml` lists every app and how
  it runs, your domains, the HTTPS mode, and which modules are on. The dashboard and the file stay
  in step: a change in one shows up in the other within a minute. Env vars typed into the file are
  encrypted on the next apply, so it is safe to keep in git. A file with a mistake is never
  applied, and the dashboard says which line is wrong. See
  [Your server in one file](docs/guides/config.md).
- **The `hangar` command (D76).** `ssh you@server sudo hangar status` shows every app; `deploy`,
  `logs`, `exec`, `history`, `config show|edit|validate|plan|apply|history` and `modules` do the
  rest, with SSH as the sign-in.
- **Modules (D77).** Optional parts of Hangar with their own settings, pages, services and
  commands, turned on in **Settings → System**, in `hangar.yml`, or with `hangar modules enable`.
- **Instruments (D81).** A module that keeps history: the computer's CPU, memory, disk and
  temperature, and each app's own CPU and memory, over an hour, a day or a week, on a new
  Instruments page. Off until you turn it on.
- **Radar (D82).** A security module, on by default, that looks for weak spots (ports answering on
  every network, SSH that accepts passwords, weak passwords in env vars, old versions, apps with
  nothing backed up), unusual CPU and memory use once Instruments is on, and someone guessing
  passwords or probing your apps. Each finding says what to do, and an old version can be updated
  in one click. Findings alert from `modules.radar.alerts` (high by default). An optional
  **Explain** button asks a model you choose (local Ollama, Anthropic or OpenAI) to explain a
  finding in plain words.
- **A Kubernetes runtime (D86), for later.** Hangar can now run apps on a Kubernetes cluster such
  as k3s, and is tested against one, but it keeps using Docker until the cluster module that
  turns it on is built. Nothing changes on your server yet.
- **Teams (D85).** An admin makes teams under **People**, and an app's owner shares the app with a
  team they are on, from its settings or with `team:` in `hangar.yml`. Teammates see it on their
  dashboard and use it as the owner does; only the owner deletes it, moves it or changes its team.
  Leaving a team, or deleting it, unshares the apps at once.
- **Copies of an app (D84).** An app's Advanced settings, or `advanced.replicas` in `hangar.yml`,
  can run up to 8 copies of it behind its address. Visitors are spread across them, a copy that
  crashes is left out while it starts again, and an update checks every copy before switching.
  For web apps that keep no storage of their own.
- **Grafana, connected (D83).** With Instruments on, installing Grafana from the catalog gives you a
  Grafana that already reads this computer's history, with a ready "This computer" dashboard. The
  Instruments page links to it.
- **Let's Encrypt (D80).** On a server the internet can reach, `proxy.https.mode: acme` (or
  `HANGAR_PUBLIC_HTTPS=1` at install, or `sudo hangar-admin set-https acme`) gives each public
  address its own certificate on port 443. The Control Tower stays private.
- **Advanced settings per app.** An app's **Settings → Advanced** (and `advanced:` in the file) sets
  a CPU limit, the restart policy, the health check page and time, and the build and start
  commands. Leaving them alone keeps today's defaults.
- **The catalog is a folder of files (D79).** Each one-click app is a YAML file in `catalog/apps/`.
  Your own go in `/opt/hangar/config/catalog.d/` and show up with no update.
- **Preview deploys (D73).** Turn on **Pull request previews** in an app's Settings and each pull
  request from a branch of its repository gets its own app and address, removed when the pull
  request closes. Pull requests from forks never get one. The GitHub webhook needs the **Pull
  requests** event as well as **Pushes**: edit an existing webhook in the repository's settings to
  add it.
- **Starter templates (D72).** Publish → Start something new makes a repository in your GitHub with
  a small Node.js, Python, Go, or static app, and deploys it.
- **App widgets (D74).** Jellyfin, Immich, Home Assistant, and Uptime Kuma can show what they are
  doing on the home page: add the app's token under its Settings → Widget, then add the widget
  with Customize.
- **Email alerts (D69).** An alert channel can be an email address. An admin sets the mail server
  once in Settings.
- **Uptime history.** Each app's page shows 90 days of checks, a bar per day.
- **Compose from GitHub.** Import a compose file straight from one of your repositories.
- **SFTP backups (D70).** Back up to another computer over SFTP, with a key Hangar makes.
- **Move an app to another Hangar (D71).** Export an app into one passphrase-locked file and bring
  it in on another Hangar. See
  [Move an app](docs/guides/updating.md#move-an-app-to-another-hangar).
- **Template guide.** [docs/TEMPLATES.md](docs/TEMPLATES.md) explains how to add an app to the
  catalog, with a review checklist; a workflow boots every changed template.
- **Nightly backups (D68).** Settings → Backups copies Hangar's database and every app's kept
  folders each night into one encrypted backup, on the main disk, a drive, or any S3-compatible
  service (S3, B2, R2, Wasabi, MinIO). Old copies thin out over six months, a monthly check makes
  sure the backup opens, and each app has a **Restore** under its Settings. See
  [Nightly backups](docs/guides/updating.md#nightly-backups).
- **Import a compose file (D67).** Apps → Import a compose file: paste a `docker-compose.yml`, see
  each service, its memory and folders, and what Hangar changed or refuses (build steps,
  privileged mode, the Docker socket, raw host folders), then create the app and its stack.
- **Alerts (D66).** A bell in the sidebar for failed deploys and jobs, an app that went down, a
  filling disk, heat, and failed backups. Send them to ntfy, Discord, Slack, or any webhook, pick
  which kinds each gets, and set quiet hours.
- **Where the disk goes, and the other containers.** Settings → Storage shows the space per app
  and folder, and a read-only list of the containers on this computer that Hangar did not create.
- **Jobs (D65).** A **Jobs** tab on each app: run a command once (like a database migration) or on
  a schedule (like a nightly cleanup), each in a fresh copy of the app, with what it printed kept
  per run.
- **Databases for your projects (D63).** Add PostgreSQL, MySQL, Redis, or MongoDB to a project in
  one click; its connection details go into the project's environment variables.
- **Limits and class mode (D64).** Admins set limits on memory, apps, and storage for members, as a
  default or per person, and teachers invite a whole class at once with one link per name.

- **Eleven more apps:** Nextcloud (files, calendar, and contacts, with its own database and
  cache), Stirling-PDF, IT-Tools, linkding, FreshRSS, Memos, Trilium Notes, Homebox, Grafana, n8n,
  and Open WebUI. Apps that can make their admin account while installing (Nextcloud, Stirling-PDF,
  linkding, Grafana) do, with a password only you can see. New guide:
  [Notes, bookmarks, and reading](docs/guides/apps-notes.md).
- **More choices when installing an app (D60):** pick another version of the same app, add your
  own environment variables, or install without starting it. Passwords Hangar makes for the app
  cannot be replaced while installing.
- **A private https:// address for any app (D57).** With HTTPS Certificates on for your tailnet, an
  app's **Settings → Private https:// address** gives it `https://your-computer.your-tailnet.ts.net:8401`
  (or the next port), with a certificate Tailscale makes and renews. Only your own devices can open
  it. For this, `hangar-update` and the installer set up a small helper (`hangar-https`) that runs
  `tailscale serve`, and `hangar-doctor` checks it.
- **Vaultwarden: your own password manager.** It needs HTTPS, so Hangar gives it a private
  https:// address when installing, and tells you what to turn on first if your tailnet has not.
  Open to every account. Guide: [Passwords with Vaultwarden](docs/guides/apps-passwords.md).
- **Node-RED:** drag-and-drop automations, next to Home Assistant and Mosquitto.
- **Count your visitors with Umami (D59).** Install Umami from Apps once, and every app with a
  public address is counted, with nothing to change in its code: Hangar adds Umami's script to its
  pages as they are served. Each app gets a **Visitors** tab (people on it now, visitors, views,
  top pages, where they came from), owners can turn it off per app, and admins for the whole
  computer under **Settings → Visitors**. No cookies, and everything stays on your computer.
  Guide: [Count your visitors](docs/guides/visitors.md).
- **Ad blocking for all your devices** is now a guide of its own
  ([apps-adblock.md](docs/guides/apps-adblock.md)), and the tour has a sample Home Assistant.

### Changed

- **An easier first day.** Get set up now leads to a first app from the catalog, like Jellyfin or
  Immich, and GitHub becomes optional. Home has one **Add an app** button, and the catalog lists
  **Publish your own code** for everyone.
- **Clearer pages.** An app stopped by hand says **Parked**. An app's page shows its tabs near the
  top, with the charts under Overview. Radar findings read as sentences with commands set as
  code, charts show every label, and times follow your own clock.
- **A drawn icon for every app.** Each app in the catalog has its own picture of what it does, on
  a plate in its category's color, on the Apps page, the install page, and the launcher.
- **Quicker and calmer pages.** Pages settle in a fifth of a second instead of two thirds, the
  chart behind list and form pages is fainter, and the Apps filters sit in two labeled rows.
- **A lighter first visit.** The dashboard loads about a third less script before it shows
  anything, and the home page's charts load only when a widget needs them.
- **Calmer surfaces.** Notes and notices are edged all round instead of with a stripe on one side,
  and launcher tiles show a light only when an app is not simply running.
- **Plainer errors.** Too many tries, a request that is too large, and an unexpected server error
  each say what happened and what to do.

### Fixed

- **Home widgets after a tab sits open (D87).** Coming back to an old tab could show red "This
  widget crashed" boxes piled on top of each other. A widget that fails to load now stays in its
  own frame and spot with a short note. After a Hangar update the page loads fresh once by itself,
  and other failures try again when you come back to the tab or the connection returns.
- **`hangar.yml` keeps up after a deploy by hand.** Deploying or rolling back a stopped app starts
  it, and now the file says so too. Before, it kept `state: stopped`, and running
  `hangar config apply` in full would stop the app again.
- **Safer handling of what comes from outside.** An app file from another Hangar is checked for
  limits on its folders and jobs, app widgets stop reading an answer past 2 MB, alert webhooks
  cannot point at Hangar's own computer, mail sign-in needs TLS or STARTTLS, and pull requests
  with unusual branch names get no preview.
- **A wrong passphrase on an app file says so,** instead of calling the file damaged.
- **Reinstalling an app over its kept data works.** Its generated passwords are kept with the data, so databases inside it (Immich, Paperless, Umami, Nextcloud) open again (D61).

- **Big video uploads no longer stop halfway (D58).** The proxy gave up on any upload that took
  more than a minute, so Immich's phone backup failed on large videos. It now waits up to an hour.

- **Cancelling a build stops it at once.** A build that reused steps from one a restart had cut
  short could not be cancelled until that earlier build finished, and other deploys waited
  behind it.

## [0.4.0] - 2026-12-01

Hangar is now also a home server dashboard: install ready-made apps from a catalog, keep their data
safely, and run things that are not web pages.

### Added

- **Apps from images (D42).** Install ready-made software in one click from **Apps**, starting
  with **Jellyfin**, or run any published image by name. Apps are private to your Tailscale
  devices by default and update when you press **Update**.
- **Storage that survives.** Any app or project can have kept folders: Docker volumes that last
  across deploys, updates, and restarts, with their size shown. Deleting an app keeps its data
  unless you choose otherwise; **Settings → Storage** lists and removes what deleted apps left.
- **Libraries.** Admins share folders from the computer (movies, photos) with apps, read-only by
  default. Hangar refuses system folders and links, and checks the folder on every deploy.
- **Graphics chip.** Apps like Jellyfin can use `/dev/dri` for faster video conversion.
- Apps with storage stop the old version before starting the new one, and start it again if the
  new one fails.
- Guides for the apps: [Install apps](docs/guides/apps.md), then one per kind of app
  ([movies, music, and books](docs/guides/apps-media.md), [photos](docs/guides/apps-photos.md),
  [documents and files](docs/guides/apps-documents.md), [around the house](docs/guides/apps-home.md)),
  with pictures of the dashboard.
- **A build time limit per app**, in its Settings: 15 minutes by default, from 1 to 120. For an
  app from an image it limits the download.
- **Five more apps in the catalog (D43):** Navidrome (music), Audiobookshelf (audiobooks and
  podcasts), Uptime Kuma (monitoring), Mealie (recipes), and File Browser (files).
- **Members can install apps.** Apps that need nothing from the computer (Uptime Kuma, Mealie,
  File Browser) are open to every account; the server installs them exactly as the catalog
  describes, and members can change their version. Apps that read a library or use the graphics
  chip stay with admins.
- **Immich: back up your phone's photos (D44).** The first app made of several parts: the app,
  its database, a cache, and machine learning for faces and search. Hangar starts, updates, and
  stops them together, makes the database password for each install, and keeps the parts on a
  private network only the app can reach.
- **The launcher.** A new home screen widget with a tile per app, each with the app's own icon and
  a status dot: one click opens it, like a folder of bookmarks. On existing dashboards, add it
  under **Customize**.
- **Paperless-ngx: your paper documents, searchable.** The second app made of several parts (the
  app, Postgres, and a Valkey queue). Upload or scan a document and it is read, filed, and found
  by a search later. Open to every account. When it gets a public address, Hangar tells it and
  restarts it, so sign-ins work there too (D48).
- **Each part of an app, on Radio.** For apps made of several parts, the app's **Radio** tab lists
  them (its database, cache, and so on) with how each is doing, and shows any one's live output.
- **Deploys respect an image's own health check (D46).** If an image (or your Dockerfile) declares a
  `HEALTHCHECK`, a deploy goes live only once it passes, not at the app's first answer. Hangar runs
  it straight away rather than waiting on Docker's schedule, so deploys stay quick.
- **New versions of apps (D47).** An app's page says when its image has a newer version (for
  example Immich v3.5.0 while it runs v3.4.2) and updates to it in one click. Hangar asks the
  image's registry at most twice a day.
- Apps can have a longer download time limit set by their template (Immich: 45 minutes).
- Apps whose first visitor becomes their admin are installed privately, so nobody on the internet
  can claim them before their owner finishes setup.
- **Minecraft: your own world, for friends to join over Tailscale (D51).** The first app that is not
  a web page: players connect to `<your computer>.ts.net:25565`, shown on the app's page and
  copied by its launcher tile. Ports like this are published on the Tailscale address only, never
  on your home network or the internet, and one app holds a port at a time. Installing it asks you
  to accept Minecraft's EULA (D52).
- **Home Assistant and Mosquitto: a smart home at home.** Home Assistant works behind Hangar right
  away: Hangar gives it a starting `configuration.yaml` that trusts its proxy (D53). Mosquitto,
  the MQTT broker, has no web page and no port on the computer; your other apps reach it at
  `mosquitto:1883`. Both are open to every account. Templates' starting files are written only
  when missing, so your own edits are never overwritten.
- **Any image as a game server or other non-web app.** Under **Customize**, an admin can mark an
  image as not a web page and give it TCP or UDP ports on the Tailscale address.
- **Home Assistant on your home network (D54).** An admin can turn on **Home network** when
  installing Home Assistant, so it finds Chromecast, HomeKit, and other devices that announce
  themselves there. Its private address stays the same.
- **USB sticks and Zigbee2MQTT (D55).** An admin can give an app a Zigbee or Z-Wave stick, picked
  from what is plugged in and remembered by its own name, so it keeps working in another socket. A
  new stick can be picked later under the app's Settings.
  **Zigbee2MQTT** is the first app to use one: Zigbee devices from any brand, passed to Home
  Assistant through Mosquitto.
- **AdGuard Home: ad blocking for your whole tailnet.** DNS on port 53 of the Tailscale address;
  point the tailnet's DNS at it and every device with Tailscale on is filtered. The guide covers
  the Tailscale side.
- **Six more apps:** **ntfy** (notifications to your phone), **Actual Budget** (a household
  budget), **Forgejo** (your own Git server), **Kavita** (books, comics, and manga), **Syncthing**
  (folders in sync between your devices, over Tailscale), and **code-server** (VS Code in the
  browser). Templates
  can now set the command an image runs, which ntfy needs.
- **Every port on the computer, in one list.** Settings → Network shows each port an app holds,
  with its app, owner, and the address to connect to.
- **Keep an app's big data on another drive (D56).** An admin sets a folder on a bigger drive aside
  under **Settings → Storage**, then picks it for Immich's photos or Paperless's documents while
  installing, or later under an app's **Settings → Storage**. Hangar copies what the app kept,
  checks the copy, and keeps the old one until you delete it. If the drive is unplugged, the app
  stops with a plain message and nothing is written to the main disk instead.
- **Apps reach each other by name (D50).** An app can talk to another app of the same account at
  its name, like `http://jellyfin:8096`, ready for smart home apps that work together.

### Fixed

- A deploy that Hangar's own restart cut short (an update, a reboot) is tried again when it starts,
  instead of waiting for the next commit (D49).
- Closing an app's live output could, rarely, stop Hangar when Docker dropped the connection.

## [0.3.1] - 2026-11-18

### Changed

- **The install command downloads from the GitHub release:**
  `curl -fsSL https://github.com/bduffaut/Hangar/releases/latest/download/install.sh | sudo bash`.
  Each release carries an `install.sh` pinned to it, so the site serves nothing you run.
- **hangar.benduffaut.com runs on Hangar**, deployed from this repository like any app (the root
  `Dockerfile`), instead of on GitHub Pages.
- An admin can give an app the address `hangar.<domain>`, which was reserved for the public Control
  Tower before 0.3.0.

## [0.3.0] - 2026-11-18

Hangar is now one private Hangar per person. The central Control Tower is gone: everything,
including the dashboard, runs on your own computer, and the dashboard is private to your Tailscale
network.

### Added

- **A private dashboard.** The installer installs Tailscale, signs the computer in, and makes
  Hangar listen on its Tailscale address only. With HTTPS certificates on for your tailnet, the
  Control Tower is at `https://<machine>.<tailnet>.ts.net`. The installer prints the address and a
  QR code for your phone.
- **One-line install** (see 0.3.1 for its address). It
  downloads the release from GitHub and checks its checksum.
- `hangar-doctor` checks Docker, Hangar, Tailscale, HTTPS, the tunnel and disk, and explains what
  to fix. `hangar-tailscale` runs the Tailscale step again.
- **The public site**, hangar.benduffaut.com: a front page, guides for every step (install,
  Tailscale, going public, GitHub, sharing, updating, troubleshooting, security), and **the tour**:
  the real dashboard with sample data, running in your browser.
- **Delete your own account** under Account.
- Ubuntu 26.04 and Debian 13 are supported.

### Changed

- The Control Tower can no longer be made public, and Hangar refuses any dashboard request that
  arrives through the Cloudflare tunnel.
- The first-steps checklist starts with opening Hangar on your other devices.
- Settings → Network shows your private address.

### Removed

- The central Control Tower, connected servers, the relay, and open sign-up (0.2.0). Accounts made
  through open sign-up are removed when you update; they could never use your machine.
- `hangar-admin set-public-tower`.

## [0.2.0] - 2026-11-11

The first public release.

### Added

- Push-to-deploy from GitHub, with Dockerfile or Railpack builds, zero-downtime switching, and
  one-click rollback.
- The Control Tower dashboard: a customizable home screen, live build and app logs, CPU and memory
  per app, deploy history, and environment variables.
- Public addresses on your own domains through a Cloudflare Tunnel, with live checks that each
  address answers from the internet.
- Accounts with per-account isolation (own GitHub token, Docker network, and builder), invite
  links, and sign in with GitHub through a GitHub App.
- People's own servers, run from one central Control Tower over an outbound relay connection
  (removed in 0.3.0).
- A guided **Get set up** checklist and a Publish page.
- An installer for Ubuntu 22.04/24.04 and Debian 12 (amd64 and arm64), with `hangar-update`,
  `hangar-uninstall`, and `hangar-admin`.

[0.4.0]: https://github.com/bduffaut/Hangar/compare/v0.3.1...v0.4.0
[0.3.1]: https://github.com/bduffaut/Hangar/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/bduffaut/Hangar/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/bduffaut/Hangar/releases/tag/v0.2.0
