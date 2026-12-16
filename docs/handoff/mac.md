# Handoff: the Mac

For a Claude Code session on Ben's Mac. Read [CLAUDE.md](../../CLAUDE.md) and the top of
[plan.md](../../plan.md) first, then this file. The Windows PC has its own note,
[pc.md](pc.md).

## Where things stand (Dec 16)

Merged on `main`, all checked by unit tests and CI (lint, typecheck, unit, Docker integration, the
public site in a browser):

- Phases 0 to 10 of [plan.md](../../plan.md): `hangar.yml` and the `hangar` CLI (D76 to D79),
  modules, Let's Encrypt mode (D80), Instruments with Prometheus (D81), Radar (D82), Grafana in
  one click (D83), copies of an app (D84), teams (D85), a Kubernetes runtime that is built but not
  switched on (D86), and the design pass.
- Clean-up 1 is dropped (plan decision 21). Home widgets that fail to load on a stale tab now keep
  their frames and retry (plan decision 22).
- The last release is v0.4.0. Everything above is under `[Unreleased]` in
  [CHANGELOG.md](../../CHANGELOG.md) and has not run on the real server yet.

## What is left for this machine

The Mac is where day-to-day development happens, and where the real server (the laptop running
Hangar at home) is reached over Tailscale and SSH. In order:

1. **Put `main` on the real server and run the checks CI cannot do.** The list is "What could not
   be tested here" at the end of [plan.md](../../plan.md). Read the `pnpm ship` warning in
   CLAUDE.md's Shipping section first: another production site runs on that machine and must
   stay up. Check it answers before, during and after. Record each result in plan.md, and fix
   what fails.
2. **Release v0.5.0** once step 1 holds, following "Releasing" in
   [CONTRIBUTING.md](../../CONTRIBUTING.md).
3. **k3s on the home server**, then run the Kubernetes runtime's conformance suite against it:
   `HANGAR_K8S_TESTS=1 pnpm vitest run --project server kubernetes`. Ask Ben before installing
   anything on the server: it is his machine and the production site shares it.
4. **The `cluster` module** (plan phase 9, the unchecked line): a registry for built images,
   volume data on the cluster, Jobs for helper containers, `nodes:` and per-app placement in
   `hangar.yml`, and the module switching `ctx.runtime` to the Kubernetes runtime. Off by
   default; one-computer installs never notice it.
5. **Clean-up 2:** shrink the Docker import allow-list to the runtime and the build, volume and
   helper adapters, once step 4 decides where those adapters live (plan decision 20).
6. **The job queue and Queue page** (plan section "Charter nodes", C1, C4 and C9). These live on
   the server and can be built and tested here before the PC joins: jobs then simply run on the
   server (`where: server`). The PC note covers the rest of charter nodes.

## Set up the Mac

```sh
brew install --cask docker-desktop   # not the `docker` formula, which is only the client
brew install fnm pnpm gh
git clone https://github.com/bduffaut/Hangar.git ~/code/hangar && cd ~/code/hangar
fnm install                          # reads .node-version (Node 24)
pnpm install
pnpm dev                             # Postgres, Traefik and core in Docker; dashboard on :5173
pnpm hangar-admin issue-setup-code   # the one-time code for the first sign-in
```

Keep the clone out of `~/Downloads`, which macOS restricts. Don't run `scripts/setup-wsl.sh`
here; it is for the PC.

Reaching the server: the Mac is on Ben's tailnet, and `pnpm ship` uses `HANGAR_SHIP_HOST`
(default `bduffaut@homeserver`). `ssh bduffaut@homeserver` should work before anything else.

## Run the checks

```sh
pnpm lint && pnpm typecheck && pnpm test     # what CI runs first; about a minute
pnpm catalog --check                         # the app catalog's manifests
pnpm test:integration > /tmp/int.log 2>&1    # needs pnpm dev; minutes; read the log for the result
pnpm test:site                               # the public site and tour in a real browser
pnpm exec prettier --check .                 # formatting (CI does not check it, so do)
```

On Docker Desktop the two integration tests that need real library folders are skipped; CI runs
them on Linux. Unlike the cloud sessions that built most of this, the Mac can run Playwright
locally, so pictures of a page come from `pnpm test:site` (or
`HANGAR_REVIEW_SHOTS=1 pnpm test:site review` for every page of the tour) instead of the
`shots/*` branch trick.

## House rules that matter most

- `main` is protected by habit, not settings: work on a branch, open a pull request with the
  template in `.github/pull_request_template.md`, merge (merge commit) only when CI is green.
- No AI attribution in commits, pull requests or comments.
- Apps never run privileged and never get the Docker socket. Module services and charter jobs
  follow the same rule.
- No new npm dependencies without a reason written in the pull request.
- Every word users read lives in `packages/shared/src/copy.ts`. Every change in how something
  works gets a decision row in `docs/ARCHITECTURE.md` and a line in the CHANGELOG.
- New endpoints need a demo answer in `frontend/src/demo/` so the public tour keeps working.
- Keep the Guide current: a change to what a user can do updates its chapter in `docs/manual/` in
  the same pull request. `frontend/src/lib/guides.test.ts` fails when a new tab, panel, page,
  Settings section or module has no section in the manual (D88).
