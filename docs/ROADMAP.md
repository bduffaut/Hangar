# Roadmap: from deploy tool to home server dashboard

Each phase ends with something you can use on your own server, and each one becomes Decisions
rows in [ARCHITECTURE.md](ARCHITECTURE.md) when it lands.

## Where things stand (updated 2026-12-16)

This file covers the app-platform phases 1 to 6. The platform work since (config as code, the
CLI, modules, Instruments, Radar, Grafana, copies, teams, the Kubernetes runtime, charter nodes)
is planned and tracked in [plan.md](../plan.md), which is now the place to start. Handoff notes
for continuing on Ben's own computers are in [docs/handoff/](handoff/).

| Phase                               | State                                                                                                                                           |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Apps with storage                | **Built and released in v0.4.0**, running on the maintainer's server.                                                                           |
| 2. The app catalog                  | **Built** (D43–D49, D56): 19 templates including the Immich and Paperless-ngx stacks, the launcher, update checks, a guide per category.        |
| 3. Smart home, games, private HTTPS | **Built** ([plan](#phase-3-plan)): steps 1–7 (D50–D55, D57) and every planned app but Valheim (waits until asked); left: real-server checks.    |
| 4. For students and projects        | **Built** ([summary](#what-phases-4-to-6-delivered)): add-ons, quotas, class mode, jobs, a command box, starters, previews (D63–D65, D72, D73). |
| 5. See everything                   | **Built**: alerts with quiet hours and email, storage overview, other containers, app widgets, uptime history (D66, D69, D74).                  |
| 6. Bring your own setup             | **Built**: compose import (also from GitHub), nightly backups to S3 or SFTP, moving an app, the template guide (D67, D68, D70, D71).            |

### What phases 4 to 6 delivered

None of this has run on the real server yet; each part was checked with unit tests, and the
backup commands were also run against real Docker.

- **Add-ons (D63):** PostgreSQL, MySQL, Redis, or MongoDB beside a project, on its private
  network, with `DATABASE_URL` and friends put into its env vars.
- **Quotas and class mode (D64):** limits per member on memory, apps, and storage, checked on the
  server; a class invited at once, one link per name; one page with everyone's apps.
- **Jobs (D65):** commands on a schedule or on demand, each in a fresh container of the live image,
  with output kept per run. The command box on an app's page runs one command the same way (not an
  interactive terminal).
- **Alerts (D66):** failed deploys and jobs, an app down, a filling disk, heat, and failed backups,
  in the dashboard and to ntfy, Discord, Slack, or a webhook, with quiet hours.
- **Storage overview and other containers:** where the disk goes, per app and volume, and a
  read-only list of the containers Hangar did not create.
- **Compose import (D67):** paste a `docker-compose.yml`, see what Hangar would create and what it
  refuses, then create the app and its stack.
- **Backups (D68):** every night, Hangar's database and every app's kept folders into an encrypted
  restic repository on the main disk, a drive, or S3; a monthly check; a restore per app.
- **The look:** each catalog app has its own drawn glyph, the filters on Apps are tidier, and pages
  settle faster.

Added after (2026-12-11):

- **Starter templates (D72):** "Start something new" on Publish makes a repository in your GitHub
  with a small Node.js, Python, Go, or static app, and deploys it.
- **Preview deploys (D73):** each pull request from a branch of the app's repository gets its own
  app and address, removed when the pull request closes; forks never get one.
- **Email alerts (D69):** an alert channel can be an email address, through a mail server an admin
  sets once.
- **App widgets (D74):** Jellyfin, Immich, Home Assistant, and Uptime Kuma readings on the home
  page, with the app's own token kept on the server.
- **Uptime history:** 90 days of checks per app, on its page.
- **Compose from GitHub:** pick a compose file from one of your repositories instead of pasting it.
- **SFTP backups (D70):** backups to another computer, with a key Hangar makes.
- **Moving an app (D71):** export an app's settings, env vars, jobs, and kept folders into one
  passphrase-locked file, and import it on another Hangar.
- **Community templates:** [docs/TEMPLATES.md](TEMPLATES.md) with a review checklist, and a
  workflow that boots every template a pull request changes, and all of them weekly.
- **The look, again:** buttons and fields share the body text size, and rows, grids, and action
  bars line up on every page.

None of these has run on the real server, and the integration tests for previews and moves have
not run outside CI.

### The audit (2026-12-11)

A pass over the whole codebase for security, speed, and design, on top of phases 4 to 6:

- **Security:** an imported app file is held to the same limits on folders and jobs as one made
  here; widget readings stop at 2 MB; alert webhooks cannot point at Hangar's own computer; mail
  sign-in needs TLS or STARTTLS; odd pull request branch names get no preview; an import's admin
  check comes before the upload is stored; testing an alert channel is rate limited.
- **Speed:** the first visit loads about a third less script (334 KB to 227 KB gzipped): the client
  gets endpoint paths at build time instead of the contract's schemas, `@hangar/shared` is marked
  free of side effects, and widget charts load when shown. The app list reads its details together.
- **Design:** callouts and notices are edged all round instead of striped on one side, launcher
  tiles show a light only when an app needs a look, plainer error messages, and no dark flash for
  the light theme. The magenta course line on focal panes and the glass over the chart stay: they
  are the chart theme.

### What phase 1 delivered (D42)

- `projects.kind` is `source` or `image`. Image apps are pulled, tagged
  `hangar/<app>:<n>-<digest>`, deployed by **Update** only, private by default.
- Kept folders (`app_volumes`, Docker volumes `hangar-data-<app>-<name>`) for any app or project,
  kept on delete unless asked, reused only by the same account.
- The `recreate` strategy (`projects.strategy`), set automatically when storage is added.
- Libraries (`libraries`, `app_libraries`): Settings → Storage, path rules in
  `packages/shared/src/apps.ts`, the probe in `apps/server/src/platform/host.ts`.
- The graphics chip (`projects.gpu`, `/dev/dri`), detected by the same probe.
- Admin-only: libraries, the chip, image apps (`POST /api/apps` is `admin`), re-checked in the
  pipeline and the reconciler.
- The catalog is `CATALOG` in `packages/shared/src/apps.ts`: one app, Jellyfin (`12.4`).
- Dashboard: **Apps** (`AppsView`), the install page (`AppInstallView`), each app's Storage panel
  (`StorageEditor`), Settings → Storage (`LibrariesPanel`), first steps on a catalog app's page.
- Guide: `docs/guides/apps.md`. Tour data includes a sample Jellyfin.

### Open items from phase 1

- **Jellyfin first ran on the real server on 2026-12-01** (library on the 1.8 TB drive at
  `/mnt/hdd/media/movies`, Intel graphics chip): it installs and plays. Still to try: update its
  version once to see the recreate path. Found on the way: Chrome on a Mac did not play the AC3
  audio of a test film until playback was forced through a conversion; Jellyfin's own transcoding
  settings (hardware acceleration) are an admin's to set in its dashboard, Hangar only passes the chip.
- **`v0.4.0` released 2026-12-01** (Paperless-ngx not yet run on the real server; it ships anyway).
- Since built: backups of kept folders (D68), update checks for images (D47), and alerts
  (D66). Still not built: private registries and a per-app Network tab.
- The deployment list shows an image app's pulls as "builds" (Build times chart, branch column
  empty); wording can be tuned when the app page gets its phase 2 tabs.

### To do: estimated time to take off

Some apps take much longer to deploy than others: a large image on a slow Wi-Fi link, a heavy
build on a small computer, a first build with an empty cache. Each app already has a build time
limit (Settings, 1 to 120 minutes, default 15). What is missing is telling people, before and
during a deploy, how long it will likely take and whether it fits the limit.

**On the app's Settings page, beside the build time limit (before anyone presses Deploy):**

- Show **Estimated time to take off**: how long the next deploy should take, end to end (wait in
  the queue, build or download, start, health check).
- If the estimate is longer than the limit, show a warning there, with the fix in one click:
  "This app usually takes about 22 minutes, longer than its 15-minute limit. Raise the limit to 30
  minutes?" The same warning appears next to **Deploy** / **Update** on the app's page.
- When there is nothing to go on yet (a new app), say so plainly and use a cautious default.

**On the deployment page, while it runs:**

- A live **estimated time remaining** countdown that updates every second, alongside the elapsed
  time, per step (queued, building or downloading, starting, checking).
- It re-estimates as it goes: during a pull, from the bytes downloaded so far and the current
  speed; during a build, from how far previous builds had got at this point.
- It warns before the limit is reached ("At this rate the download will need about 4 more minutes
  than the limit allows"), not only when the build is stopped.

**How to estimate (to design):**

- Builds: from the app's own recent deploys (the median of the last few successful ones, per
  step), falling back to similar apps on the same computer, then to a default.
- Image apps: the image's size from its registry manifest (compressed layers, minus layers
  already on the computer), divided by the computer's recent download speed, which Hangar can
  measure from its own pulls.
- First builds and builds after an env var change skip the cache, so they need a separate, longer
  estimate.
- Record per-step timings on each deployment (queued, building, deploying, health check) so the
  estimates have data; today only the start and end of the whole deployment are kept.

### To do: stress testing

A way to find out how much a Hangar computer can handle before it falls over, and where it
breaks first. It should run either system-wide or on the pieces you pick, with the limits set in
one place.

**What it can stress, each one on its own or all together:**

- **Deploys:** many builds and image downloads queued at once, back to back, including uncached
  builds and large images.
- **Running apps:** many containers started at once, then CPU, memory, and disk pressure from
  inside them (a set of small load apps Hangar deploys for the test).
- **Traffic:** requests per second through Traefik to apps, and through the Cloudflare tunnel to
  public addresses.
- **The dashboard and API:** many signed-in sessions, live streams (status, logs, metrics), and
  API calls.
- **Storage:** writes to kept folders and libraries, and how disk fills.
- **Network:** a download that fills the link, to see how the tunnels and other sites on the
  computer cope (the problem seen while shipping, now noted in CLAUDE.md).

**What can be configured:** which pieces, how hard (counts, rates, sizes), how long, how quickly
it ramps up, and stop conditions (CPU, memory, disk, or temperature above a threshold, an app
failing its health check, any other site on the computer slowing down).

**What it reports:** a timeline of the machine's readings, deploy times, request latency and
errors, the first thing that failed and at what load, and a plain summary ("This computer handled
6 builds at once and about 400 requests a second before memory ran out").

**Safety:** admins only; it runs in its own account and network, labels everything it creates,
cleans all of it up afterwards (also after a crash), never touches containers Hangar did not
create, and stops at once on a stop condition or when the admin presses Stop. Production apps
keep running; a warning before starting says what may slow down.

Where it lives (a dashboard page, `hangar-admin stress`, or both) is to be decided.

### Visitor tracking with Umami: built (D59), not yet run on the real server

What the plan above asked for, and how it was done:

- **Umami in the catalog** (3.5.1, elevated, one per computer): the app and Postgres, with
  `DATABASE_URL` built from a secret at install (template env may use `${SECRET}` now),
  telemetry, update checks, and outside calls off (`PRIVATE_MODE`). It installs privately; Hangar
  replaces the `admin` / `umami` starting password with the app's `UMAMI_PASSWORD` the first time
  it signs in, so there is no window where a guessable password matters beyond the private address.
- **Every public site, with no change to its code.** Rather than handing owners a script tag,
  Hangar's own Traefik middleware (a local plugin in `installer/plugins-local`) adds it to each
  tracked page as it passes. The script and the collect path are served on the site's own address
  under `/_hangar/visits/`, so nothing else of Umami is public and pages need no other origin.
  The plan's question of "publishing only two paths" is answered by those two exact-path routes.
- **On by default.** Installing Umami turns tracking on for every app with a public address;
  Settings → Visitors is the admin's switch, each app's Settings the owner's.
- **Live data in Hangar.** Each tracked app has a **Visitors** tab: people on it now, visitors,
  views, visits, bounce rate, typical visit length (each compared with the period before), a
  chart per hour or day, top pages, and referrers, refreshing every 30 seconds. Admins get a link
  to the site in Umami's console. The tour has sample numbers.

Open items:

- Not yet run against the real server: the plugin was checked by its Go tests and, in CI, by
  Traefik loading it; the whole path (a public page through the tunnel, the visit in Umami, the
  numbers on the tab) needs the maintainer's server.
- A home screen widget (visitors across your apps) was in the plan and is not built yet.
- Pages with a strict Content Security Policy (nonces, `strict-dynamic`) block the script;
  Hangar does not change a page's headers. Most sites allow `'self'`, which covers it.
- Deleting an app keeps its website (and history) in Umami; remove it there if wanted.

### Phase 2 so far (D43)

- **Server-side templates: done.** `POST /api/catalog/:id/install` (any account) builds the app
  from `CATALOG`; `POST /api/apps` stays admin-only for arbitrary images. `isMemberCatalogApp` in
  `packages/shared/src/apps.ts` is the rule `needsAdmin` applies at every deploy: a standard
  template still on its own image repository. Members can change such an app's version.
- **Templates: six now.** Jellyfin, Navidrome, Audiobookshelf (elevated: they read a library),
  Uptime Kuma, Mealie, File Browser (standard). Images pinned; ports, volumes, users, and first
  steps checked by running each under Hangar's container options. `firstVisitorIsAdmin` keeps
  apps that the first visitor claims (all but File Browser) off the internet at install.
- Members see **Apps** in the nav; elevated templates show "ask an admin"; **Any image** is
  hidden from them. The install page uses the catalog endpoint unless an admin changed the image,
  port, or kept folders under Customize (then `POST /api/apps`).
- Not yet run on the real server: none of the new templates has been installed there.
- Ideas noticed on the way: honour an image's own `HEALTHCHECK` (done, D46) (Kuma, Mealie, File Browser and
  Jellyfin all have one) instead of "any HTTP answer"; show the newest version of a template's
  image so updating is one click; a "set up now" reminder on apps whose first visitor is admin
  until their first steps are dismissed.

- **Stacks: done (D44).** A template's `services` run as `hangar-svc-<app>-<service>` on a private
  network per app (`hangar-stack-<appId>`) that only the app also joins; `apps/server/src/worker/
stack.ts`. No `services` table: the template is the source of truth (a stored spec can come with
  compose import). Secrets per install (`secrets`), `${NAME}` in service env, `{version}` in a
  service image to follow the app. Service storage is `app_volumes` rows with `service` set,
  shown read-only in the app's Storage panel. Integration test: `stack-test`, a dev-only template
  (`HANGAR_TEST_TEMPLATES=1`); real templates: `HANGAR_TEST_CATALOG=immich pnpm vitest run
--project integration catalog`.
- **Immich** is the first stack (server, Postgres with vector search, Valkey, machine learning;
  v3.4.2). Templates can set a longer download limit (`buildTimeoutMinutes`, Immich 45).
- **Paperless-ngx** is the second stack (app, Postgres 18, Valkey; 3.5.1), open to members. A
  public address reaches `PAPERLESS_CSRF_TRUSTED_ORIGINS` by itself (`addressEnv`, D48).
  Vaultwarden still waits for phase 3's private HTTPS.
- **The launcher: done (D45).** `LauncherWidget` on the home screen, icons from
  `GET /api/projects/:id/icon` (`modules/projects/icon.ts`), checked against real File Browser,
  Jellyfin, and Paperless containers. Saved layouts do not get it by themselves (add it under
  Customize). The icon route has no integration test: the test process cannot reach app
  containers by name on Docker Desktop.
- **Each part's status and logs: done.** `GET /api/projects/:id/services` (`stackStatus` in
  `worker/stack.ts`) and `?part=<service>` on the Radio stream, limited to the template's own
  parts; Radio lists the parts with a status dot and tunes into any of them. The tour has a
  sample Immich (`frontend/src/demo/data.ts`) so the public site shows a stack's parts.
- **An image's own `HEALTHCHECK` counts (D46)**, run by Hangar with `docker exec` at once and every
  2 s (`waitForOwnCheck` in `worker/pipeline.ts`).
- **Newer versions of image apps (D47)**, the first part of section 7: the app's page offers the
  newest tag in the same style, read from the registry when the page opens (`versions.ts`,
  `platform/registry.ts`). Still to do from section 7: a daily background check, release notes,
  and backing up storage before an update.
- **Deploys cut short by a restart are tried again (D49)**, found when shipping restarted core
  just after the poller queued the public site.
- Known limits of stacks: metrics show the app's own container only; a rollback keeps services at the current version (Immich's machine learning follows the app's
  configured version, not the rolled-back one); services' memory is not in the home screen's
  totals.

- **A guide per category: done.** `docs/guides/apps.md` is the overview; `apps-media.md`,
  `apps-photos.md`, `apps-documents.md`, and `apps-home.md` walk through each app. Their pictures
  are taken from the tour by `e2e/site/screenshots.spec.ts` into `docs/images/guides/`
  (`HANGAR_DOCS_SHOTS=1 pnpm test:site screenshots --project=desktop`); retake them after a
  visible change to the Apps page, an install page, or an app's page. The site gives headings
  GitHub's anchors, so `apps.md#new-versions` works in both places.
- **Left for later from phase 2:** every planned template is in (ntfy, Actual, Forgejo, Kavita,
  Syncthing, code-server added 2026-11-25); the Storage, Network, and Updates tabs on an app's page;
  a "set up now" reminder on apps whose first visitor becomes admin; the rest of section 7 (a
  daily background check, release notes, a backup before each update, which waits for section 6).
- **Still to run on the real server** (the maintainer's to do): Immich is installed there as of
  2026-12-01 (phone backup not tried yet); Paperless-ngx is not. Then tag `v0.4.0`.
- **Storage on another drive: built (D56), not yet run on the real server.** Settings → Storage
  libraries can be marked as storage; templates mark big folders `bulk` (Immich's `library`,
  Paperless's `media`, File Browser's `files`); an admin picks the drive at install or later under
  the app's Storage, and the next update copies the data over (checked), leaving the old copy for a
  rollback. Prompted by Immich's photos filling the main disk when a 1.8 TB drive sits empty.
  Host helper scripts were run against real Docker on a Mac; the integration tests
  (`api.test.ts`, `apps.test.ts`, skipped on Docker Desktop) run in CI. Left for later: moving a
  folder off a drive or between drives, deleting the left-over old copy by itself once the
  update is live (today: Settings → Storage), `bulk` on more templates, a drive's free space on its
  line in Settings → Storage, and backups (section 6) of folders on a drive.

### Phase 3 plan

**At the end:** friends join a **Minecraft** server over Tailscale, **Home Assistant** runs with a
Zigbee stick, **Vaultwarden** opens on `https://` on your own devices, and **AdGuard Home** blocks
ads on every device in the tailnet.

Everything phase 3 needs from the computer itself (ports, USB sticks, HTTPS certificates, the
home network) reaches past an app's container, so all of it is admin-only and re-checked at
deploy, like libraries (section 4). Core gains no new powers over the computer: what it cannot
do through Docker, a small host-side helper installed by the installer does from a list core
writes.

Steps in build order. Each one ships on its own and gets its Decisions row.

1. **Apps reach each other by name (S).** Each app's container gets its name as an alias on its
   account's network (D32), so Zigbee2MQTT reaches `mqtt://mosquitto:1883` and Uptime Kuma can
   watch `http://jellyfin:8096`. Accounts stay apart: only apps of the same account share a
   network. Integration test: two apps of one account talk; one of another account cannot.
2. **Files a template writes before the first start (S).** A template may list `files`
   (`{ volume, path, content }`) that Hangar writes into a kept folder before the first start,
   only when the file does not exist yet, so the owner's own edits are never overwritten. Written
   by a throwaway container, as the host probe works. Needed by three templates: Mosquitto 2
   accepts only local connections without a config file; Home Assistant answers 400 behind a
   proxy until `configuration.yaml` trusts it (`use_x_forwarded_for`, `trusted_proxies`);
   Zigbee2MQTT needs to be told its broker and its stick.
3. **Install questions (S).** A template may ask something required before install, filled in
   nowhere else: Minecraft's EULA ("I accept Minecraft's EULA", sets `EULA=TRUE`), Home
   Assistant's time zone. Answers go to the app's env. The form shows them first (section
   "Catalog template format": required questions first).
4. **Ports that are not web pages (M).** An app's ports become a list:
   `{ port, protocol: http | tcp | udp }` (table `app_ports`). TCP and UDP ports are published
   by Docker on `HANGAR_BIND_IP`, the Tailscale address, and never on every interface. Admin
   only. The form refuses 22, 80, 443, Hangar's own ports, and a port another app already has;
   Docker's own "address already in use" becomes "Port 25565 is already in use on this computer,
   by something Hangar did not start". An app without an HTTP port is healthy once its TCP port
   accepts a connection (UDP only: once it runs, plus its image's own check, D46). The app's page
   shows `hangar.<tailnet>.ts.net:25565` with a copy button, and its launcher tile copies the
   address instead of opening it. Settings → Security lists every published port (Security
   notes). Public TCP stays out: a Cloudflare TCP route needs `cloudflared` on each player's
   computer, which defeats the point.
5. **USB devices (M).** An admin picks a device from what the computer has under
   `/dev/serial/by-id/` (read by the host probe; first check that the probe's read-only view of
   `/` includes `/dev`, and mount `/dev/serial` into it if not). Hangar stores the by-id path,
   which stays the same when the stick moves to another socket, and passes the device at start
   with read and write (Docker resolves the link then). A missing stick fails the deploy in plain
   words ("The Zigbee stick is not plugged in"), and the app's page says so while it is away.
   Elevated, re-checked at deploy. Integration test on Linux CI with a stand-in character device.
6. **Private HTTPS (M).** A Tailscale machine has one `ts.net` name, so each app gets a port on
   it: `https://hangar.<tailnet>.ts.net:8401`. Three ways were weighed:
   - **Recommended: a host-side helper.** Core writes the list it wants (app, port) to
     `/opt/hangar/state/https.json`; a systemd path unit installed by the installer runs
     `hangar-tailscale sync`, which points `tailscale serve --https=<port>` at a loopback port
     Docker publishes for the app (`127.0.0.1:<port>`). Tailscale makes and renews the
     certificates, and core never touches Tailscale. Existing installs get the unit through
     `hangar-update`.
   - Traefik's own Tailscale certificate resolver: no host helper, but Traefik would need the
     `tailscaled` socket and a fixed range of entrypoints declared in advance.
   - A Tailscale sidecar per app (its own `vault.<tailnet>.ts.net` name): the nicest addresses,
     but each needs an auth key and tags in the tailnet's policy, which is too much to ask.
     When the tailnet's HTTPS certificates are off, apps stay on http with a note on how to turn
     them on (as for the Control Tower, D40). A template can mark HTTPS as required (Vaultwarden)
     so the install page says so before installing. First, on the real server: check that
     `tailscale serve` on a port other than 443 works, keeps the `Host` header, and passes
     WebSockets (Vaultwarden's live sync).
7. **Home Assistant's home network (S–M).** By default Home Assistant runs like every app (bridge
   network, private address through Traefik). Zigbee, Z-Wave, MQTT, and most cloud devices work
   that way. An admin option, **Find devices on my home network**, switches it to host networking
   for discovery (Chromecast, HomeKit, DLNA), with a plain warning: it then answers on port 8123
   on every network the computer is on, including the home network. Traefik reaches it through
   the host gateway, so its private address stays the same. Only templates that declare it can
   ask for host networking.
8. **The catalog (M),** in this order, each run for real before it lands:
   - **Minecraft (Java)** after steps 3–4: the first app without a web page. Bedrock (UDP 19132)
     right after. Valheim waits until someone asks: several GB of memory and a UDP range.
   - **Vaultwarden** after step 6: standard tier; an admin token made at install (`secrets`);
     first steps close sign-ups after the household has its accounts.
   - **Mosquitto**, **Home Assistant**, **Zigbee2MQTT** (steps 1, 2, 5, 7), then **Node-RED**.
     **ESPHome** last: flashing a board from the browser needs HTTPS (step 6), and finding boards
     needs host networking.
   - **AdGuard Home:** DNS on TCP and UDP 53 on the Tailscale address (systemd-resolved listens
     on 127.0.0.53 only, so there is no clash), plus its web page.
9. **Guides (S):** "Smart home with Hangar", "Run a game server", "Ad blocking for all your
   devices" (pointing the tailnet's DNS at Hangar in Tailscale's admin), and "Passwords with
   Vaultwarden", with pictures from the tour as in phase 2. The tour gets a sample Minecraft
   server and Home Assistant.

**Checks before calling it done:** a phone joins Minecraft over Tailscale; Home Assistant sees a
Zigbee sensor through the stick and survives the stick being moved to another socket;
Vaultwarden's phone app signs in over `https://`; a device using AdGuard as its DNS server has
ads blocked; and the other production site on the maintainer's server answers throughout, since
new published ports and `tailscale serve` changes happen on that machine.

**Progress (2026-11-25):**

- **Step 1 done (D50):** `appAlias` in `platform/names.ts`; integration test "answers to its own
  name" in `apps.test.ts`.
- **Step 3 done (D52):** `questions` on a template (`accept` only), `accepted` in the install
  request.
- **Step 4 done (D51):** `projects.web`, table `app_ports`, `modules/ports/`, the TCP and
  keeps-running checks in `worker/pipeline.ts`. Settings → Network lists every port apps hold
  (`GET /api/ports`, admins). **Any image** takes ports and "not a web page" under Customize.
  Still missing: changing an installed app's ports under its Settings.
- **Step 2 done (D53):** `files` on a template, written by `writeFileIfMissing`
  (`platform/host.ts`); test template `files-test`. Along the way, `containerImage` falls back to
  the image's name when Docker Desktop reports an ID it cannot look up, which also lets the host
  probe run in development.
- **Home Assistant** (2026.11.3, standard) and **Mosquitto** (2.0.23, standard, no port: reached
  by name) are in the catalog and install for real; guide `docs/guides/apps-smart-home.md`. Home
  Assistant runs on the bridge network for now (step 7 adds host networking for discovery). Not
  yet run on the real server.
- **Step 7 done (D54):** `hostNetwork` on a template and a project; `upstreamHost` in
  `worker/app-container.ts` sends Traefik and core to the account network's gateway. Tested with
  the `host-test` template and the real Home Assistant (`HANGAR_TEST_HOST_NETWORK=1`). Open: on
  the host network, Home Assistant cannot reach Mosquitto by name (Mosquitto would need a port on
  the computer's loopback, or Home Assistant a way into the account network); a firewall such as
  ufw may block Docker's networks from reaching the computer, which the doctor could check.
- **Step 5 done (D55):** `device` on a template, table `app_devices`, `modules/devices/`,
  `listSerialDevices` in `platform/host.ts`. Tested with a stand-in link under
  `/dev/serial/by-id` (Docker follows it to the device). **Zigbee2MQTT** (2.14.3) is in the
  catalog but has not run with a real stick: that needs the maintainer's server and a stick. An admin swaps an installed app's stick under its Settings (`DeviceEditor`).
- **AdGuard Home** (v1.0.0, elevated: DNS on port 53 TCP and UDP) is in the catalog and installs
  for real; its setup wizard must keep the web page on port 3000. Guide: the "Around the house"
  guide (`apps-home.md`).
- **Minecraft (Java)** is in the catalog and installs for real (`HANGAR_TEST_CATALOG=minecraft`).
  Guide: `docs/guides/apps-games.md`. Not yet run on the real server. Its image tag
  (`2026.11.1-java25`) is not in a numeric style, so the update notice (D47) does not offer newer
  ones.

**Progress (2026-12-01):**

- **Step 6 built (D57), not yet run on the real server.** Any app can have a private `https://`
  address on the Tailscale name at a port from 8401–8420 (`projects.https_port`,
  `modules/https/`, `HttpsEditor.vue`). The design is the third of the three weighed above
  with a twist: Traefik entrypoints declared in advance (`installer/traefik.yml`) instead of a
  loopback port Docker publishes per app, so rolling deploys and WebSockets need nothing special,
  and `tailscale serve` only ever points at a port of the proxy. The host helper is a systemd path
  unit (`installer/hangar-https.path`) that runs `hangar-tailscale sync`; `hangar-update` installs
  it, `hangar-doctor` checks it, `hangar-uninstall` removes it. Tested against real Traefik in
  development (`apps.test.ts`: the port, the file the helper reads, `X-Forwarded-Proto: https`,
  and 404 once it is turned off). **To check on the real server** (needs HTTPS certificates on for
  the tailnet): that `tailscale serve --https=8401` is accepted and `--https=8401 off` removes only
  that port (the Tailscale docs do not say which ports are allowed, or whether the Host header
  and WebSockets pass through), that the systemd path unit wakes on core's in-place write, and
  that the other `tailscale serve` entries on the machine stay as they are.
- **Vaultwarden** (1.37.5, standard) and **Node-RED** (5.0.10, standard) are in the catalog and
  install for real (`HANGAR_TEST_CATALOG=vaultwarden,node-red`); Vaultwarden requires private
  HTTPS (`privateHttps` on a template: the install page and the server refuse without it, the
  port is given at install, `DOMAIN` is set to the address, the launcher opens that address).
  Guide: `docs/guides/apps-passwords.md`. Not yet run on the real server.
- **ESPHome** (2026.11.1, standard) and **Minecraft (Bedrock)** (2026.12.0, elevated, UDP 19132 with
  `TRANSPORT=raknet`) install for real (`HANGAR_TEST_CATALOG=minecraft-bedrock,esphome`); the test
  sends Bedrock's own RakNet ping to its UDP port and gets the pong. ESPHome's browser flashing
  needs the app's `https://` address (documented, not required); its board discovery needs the home
  network option. Neither has run on the real server, and ESPHome has not built firmware for a
  real board.
- **Done (2026-12-08):** "Ad blocking for all your devices" is a guide of its own
  (`apps-adblock.md`), and the tour has a sample Home Assistant on the computer's own network.
- **Left in phase 3:** only the real-server checks above (private HTTPS needs the tailnet's HTTPS
  certificates; Zigbee2MQTT needs a stick).

**Needs from the maintainer:** a Zigbee (or Z-Wave) USB stick on the server for step 5, and the
tailnet's HTTPS certificates turned on for step 6 (Tailscale admin → DNS → HTTPS Certificates,
then `sudo hangar-tailscale`).

## The goal

Hangar becomes the one dashboard for a computer at home. It should be easy enough for a student
deploying a first project, and deep enough that someone running a media server, photo backup, and
smart home on it never needs another tool.

- **Projects:** your own code from GitHub, built and deployed on every push (what Hangar does
  today).
- **Apps:** ready-made software (Jellyfin, Immich, Home Assistant, Vaultwarden, a Minecraft
  server, ...) installed from a catalog in one click.
- **One place to watch it all:** the machine, every app, storage, backups, updates, and alerts on
  your phone.

### Principles

1. **Defaults first, options one click away.** Every install works with no choices made. Each
   form opens with the recommended values filled in. "Customize" reveals everything else, and
   nothing advanced is hidden behind a config file you can't see.
2. **Private by default.** A new app answers only on your Tailscale network. Making it public is
   a deliberate, visible step, as it is for projects today.
3. **Data is sacred.** Anything an app writes to its storage survives updates, restarts,
   redeploys, and Hangar upgrades. It is included in backups. Deleting an app asks separately
   before deleting its data, as `hangar-uninstall` does.
4. **Powerful options belong to admins.** Folders on the computer, hardware, and the host network
   can reach past an app's container. Only an admin can grant them, and the app's page always
   shows what it was granted.
5. **No new moving parts for the owner.** Still one installer, one dashboard, plain Docker
   underneath, with no Kubernetes and no second orchestrator. Anything Hangar runs can be
   inspected with `docker ps`.
6. **The catalog is code.** App templates live in this repository as reviewed, versioned files,
   released with Hangar. Nothing is fetched and run from an unreviewed source.

### Names

| Term    | Means                                                                      |
| ------- | -------------------------------------------------------------------------- |
| Project | Built from a GitHub repository (today's only kind).                        |
| App     | Runs a published image: from the catalog, or any image an admin names.     |
| Stack   | An app made of several containers that work together (Immich).             |
| Storage | A Docker volume Hangar creates for an app, kept across deploys, backed up. |
| Library | A folder on the computer an admin shares with apps (movies, photos).       |
| Add-on  | A managed database or cache attached to a project (Postgres, Redis).       |

The dashboard lists projects and apps together. The **Add** button offers three paths:
**Deploy my code**, **Install an app**, and **Run an image** (advanced).

---

## What has to change underneath

These pieces are shared by every phase. Building them first, and building them once, keeps the
catalog as data rather than code.

### 1. One model for everything that runs

Today a project is one container built from a repo. It becomes an **app** with one or more
**services** (containers):

```
apps            (today's projects table, renamed in code; the table keeps its name)
  kind          source | image | stack
  image         e.g. jellyfin/jellyfin:10.11 (kind image)
  catalogId     e.g. jellyfin, with catalogVersion, when installed from the catalog
  strategy      rolling | recreate
services        one row per container of a stack; source and image apps have exactly one
  appId, name, image | build, command, env, healthCheck, dependsOn
volumes         appId, service, name, mountPath, kind managed|library, libraryId, readOnly, backup
ports           appId, service, containerPort, protocol http|tcp|udp, exposure private|public|none
devices         appId, service, kind gpu|usb, path
libraries       admin-defined host folders: name, path, readOnly default
```

The pipeline learns two new start-ups beside "clone and build": **pull an image** and **bring up
a stack** (start the services in `dependsOn` order, health-check each).

### 2. Deploy strategies

- **Rolling** (today, and the default for projects): start the new container, switch traffic,
  then stop the old one. No downtime.
- **Recreate** (the default for anything with storage): stop the old container, then start the
  new one. Two copies of Jellyfin or a database must never write to the same files at once. The
  dashboard shows the few seconds of downtime as "Restarting". A failed start brings the old
  image back on the same storage.

### 3. Storage that survives

- Managed volumes are named `hangar-<app>-<volume>` and labelled with the app, so they outlive
  containers. The current `remove({ v: true })` on replace must stop touching them, and only an
  explicit "Delete app and data" removes them.
- Each app's page shows each volume, its size (measured every few minutes), and what it is for.
- **Libraries** are host folders an admin registers once in **Settings → Libraries** (for
  example `Movies → /srv/media/movies`). Apps mount libraries by name, read-only by default, and
  never by a raw path. Hangar refuses system paths (`/`, `/etc`, `/var/run/docker.sock`, `/opt/hangar`,
  `/home`, ...) and anything that resolves into them through symlinks.

### 4. Permissions

Every app option is in one of two tiers, enforced on the server, never just in the form:

| Tier     | Who      | Options                                                                                                        |
| -------- | -------- | -------------------------------------------------------------------------------------------------------------- |
| Standard | everyone | managed storage, env vars, memory, private and public HTTP addresses, catalog apps marked standard             |
| Elevated | admins   | libraries, devices (GPU, USB), TCP/UDP ports, host networking, any image by name, catalog apps marked elevated |

The option to run a container privileged, or to mount the Docker socket, does not exist at all.
Catalog templates declare their tier, so a member can install Jellyfin only after an admin has
shared a library with them.

### 5. Networking

- **HTTP ports** become a list. Each one gets the private address it has today
  (`<app>.<tailnet address>.sslip.io`, or `<app>-<port>...` for extra ports), plus optional
  public addresses.
- **Private HTTPS** for apps that need a secure page (Vaultwarden, and any app with a camera or a
  passkey) uses `tailscale serve` on a port per app:
  `https://<machine>.<tailnet>.ts.net:<port>`. It needs the tailnet's HTTPS certificates on, and
  `hangar-tailscale` manages the list.
- **TCP/UDP ports** (Minecraft 25565, MQTT 1883) are published on the Tailscale address only,
  never on every interface. They can be public only through a Cloudflare Tunnel TCP route, which
  is a separate, explicit, admin step.
- **Host networking** (admins, Home Assistant only in the catalog) is shown with a plain warning.
  Such an app gets no Traefik route; its address is the machine's own on its port.

### 6. Backups

- **What:** Hangar's database (as today), every managed volume with `backup: true` (the
  default), and optionally libraries (off by default, since they are usually large).
- **How:** one backup job per night by default. Each volume is copied from a short-lived helper
  container into `restic` repositories, which deduplicate and encrypt. Recreate apps are paused
  for a consistent copy, and databases are dumped first.
- **Where:** a folder or external drive (the default suggestion is `/opt/hangar/backups`), plus
  any S3-compatible or SFTP destination as an option.
- **Restore** is one button per app (pick a date), and a restore drill test runs it in CI.

### 7. Updates for apps

- Hangar checks each app's image tag for a newer digest daily, and for catalog apps it shows the
  template's own release notes.
- Default policy: **notify**, with a one-click update that backs up the app's storage first and
  rolls back on a failed health check. Options are automatic updates (patch versions only, at
  night) or pinned.

### 8. Alerts

One notification system used by everything: deploy failed, app down, disk nearly full, backup
failed, update available, temperature high. It sends to the dashboard and, optionally, to
**ntfy** (push to your phone; it can run on Hangar itself), email, or a Discord/Slack webhook.
Each alert type can be turned off or on per channel.

---

## Phases

Each phase lists what you can do at the end, what gets built, and how it is checked. Sizes are
rough: S is a few days, M is one to two weeks, L is more.

### Phase 1: Apps with storage (M) — built

**At the end:** you can install **Jellyfin**, point it at your movies, watch on your phone over
Tailscale, update it, and lose nothing.

- `kind: image` apps: **Run an image** with an image name, port, env vars, and memory.
- Managed volumes and the recreate strategy, with data kept across deploys and Hangar updates.
- Libraries: Settings → Storage, admin-only, path checks, read-only by default.
- GPU passthrough (`/dev/dri`) as an elevated option, auto-detected and offered when present.
- **Delete app** asks separately about its data.
- Catalog v0: one template (Jellyfin), to prove the format before the catalog grows.
- Tests: redeploy keeps data (integration); a member cannot add a library or a device (API); path
  checks refuse system folders and symlinks (unit); recreate rolls back on a failed start.

### Phase 2: The app catalog (M)

**At the end:** **Install an app** shows a catalog. Picking Immich, Vaultwarden, or Uptime Kuma
installs it in one click with the recommended settings. **Customize** shows every option.

- Template format (see below), schema-checked in CI, with screenshots, a plain description, and
  a "what it needs" list.
- Stacks: multi-container templates with `dependsOn`, an internal network per stack, generated
  secrets (database passwords made at install, stored encrypted like env vars).
- An app launcher on the home screen: a tile per app with its icon and a status dot, opening its
  address. It can replace the browser bookmarks folder.
- App pages gain Storage, Network, and Updates tabs.
- First catalog (all private by default):

| Category     | Apps                                                         | Tier                                                  |
| ------------ | ------------------------------------------------------------ | ----------------------------------------------------- |
| Media        | Jellyfin, Navidrome (music), Audiobookshelf, Kavita (books)  | elevated (library)                                    |
| Photos       | Immich (phone backup, the stack template)                    | standard (own storage) or elevated (existing library) |
| Files        | File Browser, Syncthing                                      | elevated                                              |
| Passwords    | Vaultwarden (needs private HTTPS, so phase 3)                | standard                                              |
| Monitoring   | Uptime Kuma, ntfy                                            | standard                                              |
| Productivity | Mealie (recipes), Paperless-ngx (documents), Actual (budget) | standard                                              |
| Developer    | Forgejo (Git), code-server (VS Code in the browser)          | standard                                              |

Plex is left out of the defaults: it signs in through Plex's servers. It can still be run as an
image by an admin.

### Phase 3: Smart home, games, and private HTTPS (M)

**At the end:** **Home Assistant** finds your devices, a Zigbee dongle works, friends join your
**Minecraft** server over Tailscale, and Vaultwarden works on `https://`. The detailed plan, in
build order, is [Phase 3 plan](#phase-3-plan) above.

- TCP/UDP ports on the Tailscale address; USB devices (`/dev/ttyUSB*`, `/dev/serial/by-id/*`)
  as elevated options, with a device picker.
- Host networking for the Home Assistant template only.
- Private HTTPS per app through `tailscale serve`, falling back to plain http with a note when
  the tailnet's certificates are off.
- Catalog: Home Assistant, Mosquitto (MQTT), Zigbee2MQTT, Node-RED, ESPHome; Minecraft (Java and
  Bedrock), Valheim; AdGuard Home, as the DNS server for your tailnet, with a guide on pointing
  Tailscale's DNS at it.
- Guides: "Smart home with Hangar", "Run a game server", "Ad blocking for all your devices".

### Phase 4: For students and projects (M)

**At the end:** a classmate gets an invite, deploys a Flask app with a Postgres database in five
minutes, and every pull request gets its own preview address.

- **Add-ons:** "Add a database" on a project creates Postgres, MySQL, Redis, or MongoDB with
  storage and backups, and puts `DATABASE_URL` (and friends) into the project's env.
- **Starters:** "Start from a template" for Next.js, Vite + React, Flask, FastAPI, Express,
  Spring Boot, and a static site. Each starter is a public template repo you copy to your GitHub
  account in one click, then deploy.
- **Preview deploys:** an optional per-project setting that deploys each pull request to
  `pr-<n>.<project>...` and removes it when the PR closes. The project's link is posted to the
  PR as a check.
- **Workers and scheduled jobs:** services with no port, and cron schedules ("run `npm run
cleanup` every night") with logs per run.
- **Quotas per account** (memory, storage, number of apps), set by an admin, with sensible
  defaults for invited members.
- **A web terminal** into a project's own container (owner and admins), for `rails console` or
  `python manage.py migrate`.
- A class mode for teachers: invite a list of students, give each an account and quota, and see
  everyone's apps on one page.

### Phase 5: See everything (S–M)

**At the end:** the home screen tells you at a glance whether everything is fine. If something
is wrong, your phone already knows.

- Alerts (section 8) with ntfy, email, and webhooks; quiet hours.
- Per-app health: uptime history, restarts, and response time for HTTP apps.
- Storage overview: disk per app, per volume, per library, and a warning before the disk fills.
- **Other containers on this computer:** a read-only list of containers Hangar did not create
  (like benduffaut.com), with status, CPU and memory, so the dashboard covers the whole machine.
- App widgets on the dashboard: Jellyfin's "now playing", Immich's photo count, Home Assistant
  entities, Uptime Kuma status. They use each app's own API with a token stored encrypted, as
  plugins on the existing widget registry.

### Phase 6: Bring your own setup (S–M)

**At the end:** someone with an existing `docker-compose.yml` moves it into Hangar, and backups go
off-site.

- **Import a compose file:** paste or point at a file in a repo. Hangar converts it to a stack,
  shows exactly what it will create, and refuses or flags anything outside the tiers (privileged,
  the Docker socket, raw host paths, which must become libraries).
- Off-site backups (S3, Backblaze B2, SFTP), with a monthly restore check.
- Export an app (template plus data) and move it to another Hangar.
- Community templates: a contributors' guide, a `catalog/` review checklist, and CI that boots
  every template.

---

## Catalog template format

Phase 1 keeps the catalog as typed code in `packages/shared/src/apps.ts` (`CATALOG`), checked by
tests, which needs no parser and cannot drift from the API. Once stacks arrive (phase 2) it may
move to one file per app in `catalog/<id>.yaml`, released with Hangar. Example of that shape:

```yaml
id: jellyfin
name: Jellyfin
version: 1 # the template's own version
category: media
summary: Watch your movies and shows on any device.
tier: elevated # it reads a library
needs: [library]
services:
  jellyfin:
    image: jellyfin/jellyfin:10.11 # pinned to an exact release in the real file
    ports:
      - { port: 8096, protocol: http, exposure: private, primary: true }
    volumes:
      - { name: config, mount: /config, backup: true }
      - { name: cache, mount: /cache, backup: false }
    libraries:
      - { ask: Movies and shows, mount: /media, readOnly: true }
    devices:
      - { kind: gpu, optional: true, why: Faster playback on phones and TVs }
    env:
      JELLYFIN_PublishedServerUrl: '{{ app.url }}'
    memory: 2048
    health: { http: /health }
strategy: recreate
updates: notify
```

The form for an install is generated from the template: required questions first (which
library), with everything else under **Customize** and filled in with the template's values.

## Security notes

- Templates pin images by version. CI checks they resolve and records their digests, so an
  install gets what was reviewed.
- Elevated options are checked on every save and every deploy, not only at install. Demoting an
  admin stops their elevated apps from redeploying until another admin approves them.
- Libraries are mounted by Hangar from a list an admin keeps. The API never accepts a host path
  from a member.
- Apps get their own networks, as accounts do today (D32), so an app cannot reach another app's
  database unless they are in the same stack.
- Host-network apps and TCP ports are listed in Settings → Security, so the owner can see
  everything that listens outside Traefik.
- Backups are encrypted with a key generated at install and kept in `.env`, with a
  printable recovery sheet.

## Still out of scope

- Running anything across more than one computer (D20 stays: one Hangar per Docker host).
- Virtual machines.
- Piracy-oriented download stacks in the catalog (they can still be run as images).
- A hosted Hangar (D40 stays: every Hangar is its owner's own).

## Order

Phase 1 came first because everything else stands on storage and the app model (done). Phases 2
and 3 can swap places. Phase 4 can start in parallel, since add-ons are apps with storage. Phase
1 deliberately left out a `services` table: one container per app until stacks need more (phase
2).
