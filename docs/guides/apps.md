# Install apps

Besides your own code, Hangar runs ready-made apps: software someone else publishes as a Docker
image. Open **Apps** in the dashboard, pick one, and press **Install**. Every app works with the
choices already filled in.

![The Apps page: Jellyfin, Immich, Paperless-ngx, Navidrome, Audiobookshelf, Uptime Kuma, Mealie, and File Browser](../images/guides/catalog.png)

| App                     | What it does                                                | Guide                                     | Who can install it |
| ----------------------- | ----------------------------------------------------------- | ----------------------------------------- | ------------------ |
| **Jellyfin**            | Movies and shows on any device, like your own Netflix       | [Movies, music, and books](apps-media.md) | Admins             |
| **Navidrome**           | Your music collection, like your own Spotify                | [Movies, music, and books](apps-media.md) | Admins             |
| **Audiobookshelf**      | Audiobooks and podcasts, with progress kept                 | [Movies, music, and books](apps-media.md) | Admins             |
| **Kavita**              | Books, comics, and manga in any browser                     | [Movies, music, and books](apps-media.md) | Admins             |
| **Immich**              | Backs up your phone's photos, like your own Google Photos   | [Photos](apps-photos.md)                  | Everyone           |
| **Paperless-ngx**       | Your paper documents, scanned, read, and searchable         | [Documents and files](apps-documents.md)  | Everyone           |
| **File Browser**        | Upload, download, and share files from a browser            | [Documents and files](apps-documents.md)  | Everyone           |
| **Nextcloud**           | Files, calendar, and contacts, like your own Google Drive   | [Documents and files](apps-documents.md)  | Everyone           |
| **Stirling-PDF**        | Merge, split, sign, and convert PDFs                        | [Documents and files](apps-documents.md)  | Everyone           |
| **Syncthing**           | Keeps folders in sync between your devices, with no cloud   | [Documents and files](apps-documents.md)  | Admins             |
| **Vaultwarden**         | Your own password manager, for every device                 | [Passwords](apps-passwords.md)            | Everyone           |
| **Mealie**              | Recipes, meal plans, and shopping lists                     | [Around the house](apps-home.md)          | Everyone           |
| **Uptime Kuma**         | Watches your sites and tells you when one is down           | [Around the house](apps-home.md)          | Everyone           |
| **AdGuard Home**        | Blocks ads and trackers on every device in your tailnet     | [Ad blocking](apps-adblock.md)            | Admins             |
| **ntfy**                | Notifications to your phone from scripts and apps           | [Around the house](apps-home.md)          | Everyone           |
| **Actual Budget**       | A household budget, kept at home                            | [Around the house](apps-home.md)          | Everyone           |
| **Grafana**             | Charts and dashboards for the numbers you collect           | [Around the house](apps-home.md)          | Everyone           |
| **Memos**               | Quick notes on a timeline                                   | [Notes and reading](apps-notes.md)        | Everyone           |
| **Trilium Notes**       | Long notes in a tree, for courses or a personal wiki        | [Notes and reading](apps-notes.md)        | Everyone           |
| **linkding**            | Your bookmarks, tagged and searchable                       | [Notes and reading](apps-notes.md)        | Everyone           |
| **FreshRSS**            | The new articles of the sites you follow, in one list       | [Notes and reading](apps-notes.md)        | Everyone           |
| **Homebox**             | An inventory of your things, with receipts and warranties   | [Notes and reading](apps-notes.md)        | Everyone           |
| **Umami**               | Counts the visitors of every site you put on the internet   | [Count your visitors](visitors.md)        | Admins             |
| **Forgejo**             | Your own Git server, like a private GitHub                  | [Developer tools](apps-developer.md)      | Everyone           |
| **code-server**         | VS Code in your browser                                     | [Developer tools](apps-developer.md)      | Everyone           |
| **IT-Tools**            | Small developer tools in one page                           | [Developer tools](apps-developer.md)      | Everyone           |
| **n8n**                 | Automations between your services, like your own Zapier     | [Developer tools](apps-developer.md)      | Everyone           |
| **Open WebUI**          | A ChatGPT-style page for the AI models you choose           | [Developer tools](apps-developer.md)      | Everyone           |
| **Home Assistant**      | Your lights, sensors, and thermostat in one app             | [Smart home](apps-smart-home.md)          | Everyone           |
| **Mosquitto**           | The MQTT broker smart home apps talk through                | [Smart home](apps-smart-home.md)          | Everyone           |
| **Node-RED**            | Wire devices and services together with drag-and-drop flows | [Smart home](apps-smart-home.md)          | Everyone           |
| **ESPHome**             | Build and update your own sensors and switches              | [Smart home](apps-smart-home.md)          | Everyone           |
| **Zigbee2MQTT**         | Zigbee lights and sensors from any brand, with a USB stick  | [Smart home](apps-smart-home.md)          | Admins             |
| **Minecraft**           | Your own world, for friends to join over Tailscale          | [Game servers](apps-games.md)             | Admins             |
| **Minecraft (Bedrock)** | The same, for phones, consoles, and Windows                 | [Game servers](apps-games.md)             | Admins             |

More are on the [roadmap](https://github.com/bduffaut/Hangar/blob/main/docs/ROADMAP.md).

> **Who can install what.** Apps that read a folder on the computer (your movies, music, or
> books), use its graphics chip, or take one of its ports (a game server) need an admin. The
> others are open to every account. Hangar installs them exactly as the catalog describes,
> whatever the form sends.

## Private until you say so

A new app answers only on your devices with Tailscale, at its own address. The app's page shows
that address once it is running, along with its first steps, and the home screen gets a tile
that opens it.

> **Set an app up right after installing it.** Most apps make whoever opens them first their
> admin. That is why Hangar does not offer a public address while installing those apps: finish
> the setup on your own devices first, then add an address under the app's **Settings**.

## What Hangar keeps for you

- **Kept folders.** Each app's settings, accounts, and content live in storage that survives
  restarts, updates, and Hangar's own updates. Each app's **Settings → Storage** lists them, with
  their size.
- **Libraries are read-only** unless you allow writing in **Settings → Storage**.
- **A bigger drive for big data.** By default an app's data is kept on the computer's main disk.
  An admin can set a drive aside for it: see [Keep big data on another drive](#keep-big-data-on-another-drive).
- **Deleting an app keeps its data** unless you tick the box to delete it too. Install it again
  with the same name and it picks the data back up, passwords included. Data left by deleted apps
  is listed for admins under **Settings → Storage → Kept data**. Hangar does not back kept folders
  up yet: see [Backups](updating.md#kept-folders).

## A private https:// address

Some apps only work on an `https://` page (a password manager, anything that uses your camera or
microphone in the browser). Under an app's **Settings → Private https:// address**, turn on **Give
this app an https:// address**: it appears on your Tailscale name at a port of its own, like
`https://your-computer.your-tailnet.ts.net:8401`, with a real certificate that Tailscale makes and
renews. Only your own devices can open it, and the app keeps its ordinary private address too.

It needs **HTTPS Certificates** turned on for your tailnet (the
[Tailscale guide](tailscale.md#https) shows how). Hangar can give twenty apps an address this way.
Vaultwarden gets one automatically, since it cannot work without.

## Keep big data on another drive

Photos and documents grow. If the computer has a bigger drive than its main disk, an admin can keep
an app's big folders there:

1. Mount the drive on the computer and make a folder on it just for Hangar, like
   `/mnt/hdd/hangar`. Do not use a folder that holds your own files: Hangar makes a folder per app
   inside it.
2. Open **Settings → Storage**, add that folder as a library, and tick **A drive for apps to keep
   their data on**.
3. Install the app (Immich, Paperless-ngx, File Browser). Under **Where to keep it**, pick the
   drive. The app's database and settings stay on the main disk, which is faster.

Already installed? Open the app's **Settings → Storage**, pick the drive under **Kept on**, and
press **Update**. Hangar copies what the app kept, checks the copy, and starts on the new place.
The old copy stays on the main disk so you can roll back; once the update is live, delete it under
**Settings → Storage** ("Left by …") to free the room. A folder cannot move off its drive again yet.

If the drive is unplugged, the app stops with a message saying so, and nothing is written to the
main disk in its place. Plug it in and press **Update**. Deleting an app together with its data
removes its folder on the drive; Hangar never deletes a folder it did not make.

## Choices while installing

Every app installs with its choices filled in. Under **Customize** you can also:

- **Pick another version** of the same app, from the versions its publisher lists (newest first).
  Hangar installs the catalog's tested version unless you pick another; you cannot switch to a
  different app this way.
- **Add environment variables**, such as `TZ` for your time zone or a setting the app's own
  documentation describes. Passwords and keys Hangar makes for the app cannot be replaced here;
  change them afterwards under its **Environment** if you need to.
- **Install without starting it**, to change its settings first. Press **Start** when ready.

## New versions

An app's version is pinned: it changes only when you say so. When a newer version is out, the
app's page says so:

![The app's page says "Version v3.5.0 is out. This app runs v3.4.2." with an Update to v3.5.0 button](../images/guides/immich-update.png)

Press **Update to v3.5.0** to switch. Hangar downloads it and stops the running version first, so
two copies never write to the same storage. If the new one does not start, it starts the previous
one again. Hangar checks at most twice a day, and only offers versions in the same style as the
one you run (so never `latest` or a test release). Some apps change their data when they update
and cannot go back to an older version afterwards; read the app's release notes before a big
jump.

You can also type a version under the app's **Settings**, then press **Update**. Anyone with an
account can change the version of an app they installed; only an admin can point an app at a
different image.

## Apps made of several parts

Immich and Paperless-ngx each run as several containers: the app plus its own database and
queue. Hangar starts, updates, and stops them together, makes their passwords for you, and keeps
the databases where only their app can reach them. The app's **Radio** tab lists the parts with
how each is doing; pick one to see its live output, for example when the database will not
start.

![Radio lists The app, database, redis, and immich-machine-learning, each with a green light, and plays the database's output](../images/guides/immich-parts.png)

## Any other app

**Apps → Any image** (admins only) runs any published Docker image, such as
`ghcr.io/owner/app:1.2`:

1. Enter the image, with a version.
2. Under **Customize**, add a **kept folder** for each folder the image's documentation calls a
   volume (often `/config` or `/data`). Without one, the app starts fresh after every update.
3. Set the **web port** if the image listens on more than one.
4. For something that is not a web page, like a game server, turn on **Not a web page** and add
   its **ports**. They are published on the computer's Tailscale address only, at the same
   number, and Hangar checks the app by connecting to its port.

## On the internet

An app can also get a public address, like any project: turn on **Also put it on the internet**
when installing, or add an address under the app's **Settings → Public addresses**. See
[Put your apps on the internet](go-public.md). For a media server or your photos, staying private
is usually best: Tailscale already reaches them from anywhere.
