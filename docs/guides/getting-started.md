# Getting started

This is the whole path, from a spare computer to a site anyone can visit. Each step links to the
guide with the details. Plan on an hour the first time, most of it waiting for downloads.

New to running a server at home? That is fine. You type a few commands on the Hangar computer
once; everything after that happens in the dashboard, from your phone or laptop.

## What you need

- **A computer that can stay on**: an old laptop, a mini PC, or a Raspberry Pi 4 or 5, with Ubuntu
  or Debian, 2 GB of memory, and 10 GB of free disk. It runs your apps, so when it is off, they
  are off.
- **A free Tailscale account**, to reach your dashboard privately from your own devices.
- **For your own code:** a GitHub account with the repository you want to run.
- **For a public site (later, optional):** a domain on a free Cloudflare account.

## 1. Install Hangar

Install Tailscale on your phone or laptop, then run one command on the Hangar computer. It sets up
everything and prints your dashboard's private address and a one-time setup code.

[Install Hangar](install.md) has every step.

**Done when** the installer ends with "Wheels up! Your hangar is ready." and shows an address like
`https://hangar.tail1234.ts.net`.

## 2. Open the dashboard

On your phone or laptop, with Tailscale on, open that address. Enter the setup code and create
your account. **Set up Hangar** then asks you to confirm the computer's address, connect GitHub
(you can skip this), and try a first deploy: a small sample site that builds and goes live.

**Done when** the first deploy shows **Live** and its address opens a page. That proves building,
starting, and routing all work on this computer.

## 3. Run your first app

Pick one, or both:

- **Your own code.** Connect GitHub ([Connect GitHub](github.md)), open **Add an app → Deploy
  from GitHub**, pick a repository, and press **Deploy**. Hangar detects the framework (or uses your Dockerfile), builds
  it, and starts it. Every new commit on the branch deploys by itself.
- **A ready-made app.** Open **Add an app → Install a ready-made app**, pick one (Jellyfin, Immich, Vaultwarden, and more than 30
  others), and press **Install**. See [Install apps](apps.md).

**Done when** the app's page shows its address and the status is **Live**. The address works on
every device signed in to your Tailscale network, and on no other.

If the deploy ends **Failed**, open it: the build log and a plain explanation of what failed are
there. [Troubleshooting](troubleshooting.md#a-deploy-failed) lists the usual causes.

## 4. Put a site on the internet (optional)

Connect a free Cloudflare Tunnel once, add your domain, and give any app a public address, such as
`blog.example.com`. No router changes, and your home IP stays private. The dashboard itself
never goes public.

[Put your apps on the internet](go-public.md) has every step.

**Done when** the address on the app's page shows **Live**: Hangar asked for it from the internet
and your app answered.

## Then

- [Count your visitors](visitors.md) on your public sites, with Umami.
- [Share Hangar](sharing.md) with family or a team.
- [Keep it updated and backed up](updating.md).
- Read [How Hangar works](how-it-works.md) and [Security](security.md) to know what runs where.
