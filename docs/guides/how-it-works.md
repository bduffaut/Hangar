# How Hangar works

Hangar is a small deploy platform that runs on one computer you own. It does for that computer
what services like Vercel or Render do in their cloud: you push code to GitHub, and it builds it,
runs it, and gives it an address. It also runs ready-made apps, like Jellyfin or Immich, from
their published images.

## The pieces

```
 Your phone / laptop ──Tailscale──▶ Control Tower (dashboard)  ┐
                                                               │  all on your
 GitHub ◀── checks for new commits ── Hangar ──▶ Docker ──▶ your apps  │  Hangar computer
                                                               │
 Visitors ──▶ Cloudflare ──▶ tunnel ──────────────▶ your apps  ┘
```

- **The Control Tower** is the dashboard. It runs on your Hangar computer and answers only on your
  Tailscale network, so only your own devices can open it.
- **Builds** happen on the same computer. Hangar uses your repository's Dockerfile, or detects the
  framework (Node.js, Vite, Next.js, Astro, Python, Go, static sites, and more) and builds it for
  you.
- **Apps** run as Docker containers. Each gets an address on your Tailscale network right away,
  and, if you want, a public address on your own domain.
- **Cloudflare Tunnel** (optional) carries visitors from the internet to the apps you publish. The
  tunnel connects out from your computer, so no router ports are opened and your home IP stays
  hidden.

## Addresses

Every app has a **private address**, made from its name and the computer's Tailscale address, like
`http://blog.100-101-102-103.sslip.io`. It works on your devices with Tailscale on, from anywhere,
and nowhere else. ([sslip.io](https://sslip.io) is a free service that turns that name back into
the address in it, so nothing needs configuring.)

An app can also have:

- **Public addresses** on your own domain, like `blog.example.com`, through the Cloudflare Tunnel.
  See [Put your apps on the internet](go-public.md).
- **A private `https://` address** on your Tailscale name, like
  `https://hangar.tail1234.ts.net:8401`, for apps that only work on `https://`. See
  [Install apps](apps.md#a-private-https-address).

## A deploy, step by step

1. You push to GitHub. Hangar notices within a minute (or instantly, with a webhook).
2. It downloads that commit and builds an image.
3. It starts the new version **next to** the old one and waits until it answers.
4. Only then does traffic move to the new version, and the old one stops. Visitors never see a
   broken half-deploy.
5. If the build or the start fails, the old version keeps running. You can also roll back to any
   earlier version in one click, without rebuilding.

A deployment's status reads like a flight:

| Status         | Means                                                  |
| -------------- | ------------------------------------------------------ |
| **Holding**    | Waiting for its turn to build                          |
| **Preflight**  | Building                                               |
| **Taking off** | Starting the new version and checking that it answers  |
| **Airborne**   | Live and serving                                       |
| **Grounded**   | The build or the check failed; the old version is kept |
| **Scrubbed**   | Cancelled before it finished                           |

Each deployment's **Flight Recorder** is its build log. An app's **Radio** tab shows what the
running app prints, live.

**Ready-made apps** work the same way, except that Hangar downloads the app's published image
instead of building your code, and only when you press **Update**. An app that keeps data stops its
old version just before starting the new one, so the two never write to the same files, and starts
it again if the new one fails. See [Install apps](apps.md).

## What hangar.benduffaut.com is

Just these guides and the tour. It has no accounts, serves no scripts (the install command
downloads from GitHub), and never talks to your computer. Your Hangar is entirely yours; this site
could disappear and your Hangar would keep running.

## Where your data lives

Everything is on your Hangar computer:

- **Hangar's own data** in `/opt/hangar` and Docker volumes: the database (accounts, projects,
  settings, encrypted environment variables and tokens), and database backups.
- **Your built images**, the five most recent successful ones per app, for rollbacks.
- **Each app's kept folders**: Docker volumes named `hangar-data-<app>-<folder>`, or folders on a
  drive an admin set aside for apps.
- **Libraries** stay where they are, in the folders you shared.

See [Updates, backups, and removing Hangar](updating.md) for backing it up and for what is kept
when you delete something.
