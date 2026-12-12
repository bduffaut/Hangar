# Hangar platform plan

The spec (Dec 12) turns Hangar from a deploy tool with a dashboard into a managed server: the whole
server described by one `hangar.yml`, a small core with modules around it, and a runtime layer
that Docker implements today and k3s can implement later. This file says what already exists, what
the MVP still needs, the decisions behind the shape, and the checklist. It is kept current as the
work lands.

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
   back as `sealed:v1.…` (a plain string prefix, so any YAML tool can read the file), so the file is safe to keep in git or a backup. The dashboard and the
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

The repo is far past an MVP deploy tool (v0.4.0, 75 decisions in `docs/ARCHITECTURE.md`):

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

### Later phases (room is left for each)

- **Multi-node on k3s:** a `cluster` module that switches `ctx.runtime` to the Kubernetes runtime
  (D86) and moves images, volumes and helpers onto the cluster; `hangar.yml` gains `nodes:` and
  per-app placement. Blocked until there is a cluster to build against.
- **Charter nodes:** a small agent (`hangar-charter`) for a spare machine such as a gaming PC under
  WSL2. It joins as a worker tainted `hangar.dev/charter=preemptible:NoSchedule`, takes only
  workloads that tolerate it, starts accepting after a configurable idle time, evicts them within
  seconds of keyboard or mouse input, has `hangar charter hold|release|status`, and can be woken
  from the main server with Wake-on-LAN. Blocked: it needs the `cluster` module above and a
  Windows machine with WSL2 to run on, so none of it is built yet.

### Clean-ups

- [x] Move each dashboard route to edit the config document first: checked and dropped, the
      file already follows every write (decision 21)
- [ ] Shrink the Docker import allow-list to the runtime and the build, volume and helper adapters:
      waits for the `cluster` module's adapters (decision 20)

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
- The Kubernetes runtime against a real k3s, including exec over its WebSocket, followed logs,
  metrics-server and NetworkPolicies being enforced. There is no cluster here, so unit tests run
  the conformance suite against a fake API, and `HANGAR_K8S_TESTS=1` runs it against k3s once
  one is there.
