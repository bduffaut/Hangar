# Install ready-made apps

**Apps** lists ready-made software for this computer, by category, with a few good first installs
at the top. Each app stays private to your own devices unless you choose to publish it. The
[app guides](../guides/apps.md) say what each kind of app is for and how to set it up.

## How to install an app

1. Open **Apps** and pick one, like Jellyfin or Immich.
2. Read what it needs, and make any choices it offers (a folder of films, a password, a size).
3. Press **Install** (the button names the app, like **Install Jellyfin**).

Hangar downloads it, starts it, makes the passwords it needs and gives it an address on your
network. Its page opens, and its tile appears in the Launcher. Admin-only apps (ones that can see
the whole computer) only show to admins.

## How to update an app

When a newer version of an installed app is out, its page says so, like **Version 1.2 is out. This
app runs 1.1.** Press **Update to 1.2**. Hangar keeps the app's storage, and if the new version does
not start, the current one keeps running.

## How to run any other image

1. Open **Apps** and press **Run any image**.
2. Type the image's name under **Image**, like `ghcr.io/owner/app:latest`, and give it a **Name**.
3. Add the **Port** it listens on, any kept folders and variables it needs, then press **Run it**.

To update it later, press **Update** on its page: Hangar pulls the image again and swaps it in.

## How to import a compose file

1. Open **Apps** and choose **Import a compose file**.
2. Paste a `docker-compose.yml`, or pick one from a GitHub repository.
3. Read **What Hangar would create**. Nothing is made until you confirm.
4. Confirm. Each service becomes a part of one app, sharing its page, logs and backups.

## How to put an app on the internet

Apps from the catalog start private. To give one a public address, open its **Settings** and add
one under **Public addresses**. You need public access set up first: see
[Server settings](server-settings.md#public-access) and the [Cloudflare guide](../guides/go-public.md).

## Where its data lives

Everything an app keeps is in its **Storage**, which survives updates and restarts and is backed up
each night. Big libraries (films, photos) can live on another drive: see
[An app's settings](app-settings.md#storage).
