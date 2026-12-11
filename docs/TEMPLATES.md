# Adding an app to the catalog

The Apps page installs **templates**: an app's image, the folders it keeps, the questions it asks,
and what to do once it is live. They are written in one file,
[`packages/shared/src/apps.ts`](../packages/shared/src/apps.ts) (the `CATALOG` list), which the
server installs from and the dashboard reads. A new app is one pull request that adds an entry
there, its drawing for the Apps page, and a few lines in a guide.

This page says how to write one, how to check it on your own machine, and what a reviewer looks
for.

## 1. Write the template

Copy the entry of an app most like yours: **IT-Tools** for a single web page with nothing to keep,
**Linkding** for a web app that keeps a folder, **Umami** for one with a database beside it,
**Mosquitto** for something that is not a web page. Every field is explained above `CatalogApp`
in the same file. The ones that matter most:

- **`id`**: lowercase letters, digits, and dashes. It becomes the app's name and address, so keep
  it short and the same as the project's own name.
- **`image`**: a version tag, never `latest`, and preferably with its digest
  (`name:1.2.3@sha256:…`), so everyone installs exactly what was checked. Updates (D47) offer newer
  tags in the same style, so prefer plain versions like `1.2.3` or `v1.2.3`.
- **`port`**: the port the app's web page listens on inside the container.
- **`memoryLimitMb`**: what it needs while busy, not at rest. Hangar stops it above this.
- **`volumes`**: every folder the app writes that must survive an update. Set `backup: true` for
  settings and databases, `false` for caches, and `bulk: true` for anything that grows with the
  owner's files (photos, documents) so an admin may put it on another drive.
- **`services`**: a database or cache beside the app. It is reached at its `name` and never gets
  an address. Use `${NAME}` in its env to share a generated secret with the app.
- **`secrets`**: env vars Hangar fills with a long random value at install, kept encrypted.
- **`firstVisitorIsAdmin`**: true when whoever opens it first becomes its admin, or it starts with
  a well-known password. Hangar then gives it no public address until its owner has set it up.
  Be honest here; it decides whether a stranger could claim the app.
- **`tier`**: `standard` when any account may install it, `elevated` when it reads the computer's
  folders, uses hardware (a USB stick, the graphics chip), or publishes ports. The server enforces
  this, and the catalog's tests check it. The computer's own network (`hostNetwork`) is offered
  to admins only, whatever the tier.
- **`firstSteps`**: two to four short steps shown on the app's page until dismissed: how to finish
  its setup and what to do first. Write them the way the guides are written: plain words, the
  name of each button in bold.

Hangar never runs a template's container privileged, with extra capabilities, or with the Docker
socket. An app that needs any of these cannot be in the catalog.

## 2. Give it a drawing and a guide

- **Drawing:** add a 24×24 stroke drawing for the app to `APP_GLYPHS` in
  [`frontend/src/components/apps/glyphs.ts`](../frontend/src/components/apps/glyphs.ts), in the
  style of the others: a few strokes that say what the app is for, not its logo. No logos or
  brand colors are copied into this repository.
- **Guide:** add a section for the app to the guide of its category in
  [`docs/guides`](guides) (`apps-media.md`, `apps-home.md`, …): how to install it, set it up, and
  reach it from a phone.

## 3. Check it

```sh
pnpm test                                     # the catalog's own rules (pinned images, folders, tiers)
node scripts/boot-templates.mjs <your-app-id>  # starts it in Docker and waits for it to answer
```

`boot-templates.mjs` does what Hangar does at install, in plain Docker: it writes the template's
starting files, starts its services and waits for them to be healthy, fills its secrets and
answers, starts the app, and waits until its port answers (an HTTP reply for a web app, an open
port for anything else). It removes everything it made afterwards, pass or fail, and prints the
containers' last log lines when something does not start. Hardware is left out, so an app must
still start without its USB stick or graphics chip.

Then install it for real with `pnpm dev`, open it, and follow your own `firstSteps` from start to
finish.

The **Templates** workflow runs the same script in CI for every template a pull request adds or
changes, and for the whole catalog every Monday, so an image that stops starting is noticed before
someone installs it.

## Review checklist

A reviewer checks each of these before merging. Copy the list into the pull request and tick what
you checked yourself.

- [ ] The project is maintained, open source or free to self-host, and useful on a home server.
- [ ] The image comes from the project itself (its Docker Hub or GitHub organization), not a
      third party's rebuild.
- [ ] The image is pinned to a version tag, ideally with its digest, and that version is a
      release, not a nightly or a release candidate.
- [ ] The **Templates** check passed: the app starts and answers with nothing but the template.
- [ ] Every folder the app writes is a kept folder, with `backup` set sensibly; nothing it needs
      lives only in the container.
- [ ] `memoryLimitMb` was measured with the app in use, not guessed.
- [ ] `firstVisitorIsAdmin` is right: the reviewer opened a fresh install and saw what a first
      visitor gets.
- [ ] `tier` is `elevated` if it reads the computer's folders, uses hardware, or publishes ports.
- [ ] No privileged mode, extra capabilities, Docker socket, or host folders other than the
      owner's chosen library.
- [ ] Secrets are generated (`secrets`), never written into the template.
- [ ] `firstSteps` were followed on the fresh install and lead to a working app.
- [ ] The drawing is in `glyphs.ts`, and the guide of its category has a section for it.
- [ ] The copy is plain and accurate: no claims the app does not keep, no jargon a newcomer would
      trip on.
