# An app's settings

An app's **Settings** tab holds everything about how it is built, reached and kept. The list on
the left (a row of buttons on a phone) names the groups, and the tab shows one group at a time:
pick **Storage** to see the storage, **Delete** to delete the app. Each group saves on its own. Panels that change how the app runs say when the change applies: right away, or
on the next deploy.

## Build and run

For an app from a repository: the **Branch**, the **Root directory** (empty for the repository
root), the **Port** (empty to detect it, falling back to 3000), the **Memory limit (MB)**, the
**Build time limit (minutes)** and **New commits**. For an image app, the panel is called
**Image and resources** and has the **Image** and a **Download time limit** instead. Press **Save
changes**; they apply on the next deploy.

## Ports on this computer

For apps that are not web pages, like a game server or MQTT. Each port is published on this
computer's Tailscale address only: your devices, and people you share the computer with in
Tailscale, can connect. Nothing is opened to your home network or the internet.

## Public addresses

Where the app answers on the internet.

1. Press **Add an address**.
2. Type the name, like `blog`, and pick one of your domains.
3. Save. It works within seconds, without a deploy.

You need public access set up first: see [Server settings](server-settings.md#public-access). Each
address then shows whether it works on the app's **Overview**.

## Private https:// address

Turns on an `https://` address on the computer's Tailscale name, with a certificate Tailscale makes
and renews. Only your own devices can open it. It can take a few seconds to start answering. If
HTTPS is not turned on for your Tailscale network yet, turn it on in Tailscale's admin page under
DNS, then run `sudo hangar-tailscale` on the computer.

## Databases

Run a database next to the app: Postgres, MySQL, Redis or MongoDB. Only this app can reach it, its
data is kept across deploys, and the app gets the variables it needs to connect, with a password
made for you.

1. Press the database you want to add it. If the app is running, it redeploys with it now; otherwise
   it starts on the next deploy.
2. Read the variables it was given on the **Environment** tab. Variables you had already set keep
   their values.

To remove one, press **Remove** and choose **Keep the data** (add it again later and it starts with
everything it had) or **Delete the data** (every table and record is gone for good).

## Storage

**Kept folders** are what the app keeps across deploys, updates and restarts. Everything else in
the app starts fresh each time.

1. Press **Add a kept folder**.
2. Give it a name, like `data`, and the folder inside the app, like `/data`.
3. Save. It applies on the next deploy.

Admins can choose **Kept on** to put a folder on another drive. On the next update Hangar copies
what the app kept, checks the copy, and leaves the old copy on the main disk for a rollback. Delete
the old copy under **Settings → Storage** once the update is live. Removing a kept folder here
keeps its data; an admin can delete it for good under **Settings → Storage**.

**Libraries** are folders on this computer, like your films or photos, that the app may read. Admins
add libraries under **Settings → Storage**, then choose here which ones the app sees and where. A
library is read-only unless it allows writing.

**Graphics chip** (admins only, shown when the computer has one) lets the app use it: the chip's
render nodes for video conversion, and every NVIDIA card through Docker's NVIDIA runtime for
machine learning (CUDA). It applies on the next deploy. For NVIDIA, the computer needs the NVIDIA
driver and the NVIDIA Container Toolkit; Hangar shows the switch once Docker lists the `nvidia`
runtime.

## Backups

The nights this app's storage was copied, and a button to go back to one of them. Going back
replaces what the app keeps now. See [Backups and moving apps](backups-and-moves.md).

## Device

For an app that needs a USB device, like a Zigbee stick for Home Assistant. Admins pick the device
and press **Save**. Hangar knows the stick by its own name, so it keeps working in another USB
socket. Press **Look again** after plugging one in.

## Visitor tracking

Counts the people who open the app's public addresses with Umami, which sets no cookies. Needs
Umami installed and a public address. See [Server settings](server-settings.md#visitors).

## Home screen widget

For catalog apps that offer one: what the widget on your home screen shows, and the key or address
it needs.

## GitHub webhook and pull request previews

The **Payload URL** and **Secret** for instant deploys, and the switch for
[pull request previews](previews.md).

## Advanced

Overrides for what Hangar works out by itself. Leave a field empty to keep the default. They apply
from the next deploy, except **Copies**, which changes right away.

| Field                 | What it does                                                                                  |
| --------------------- | --------------------------------------------------------------------------------------------- |
| **CPU limit**         | Cores it may use, like 1.5. No limit when empty.                                              |
| **Restart**           | What happens when the app's process exits.                                                    |
| **Health check path** | The page that has to answer before Hangar switches visitors to a new version.                 |
| **Health check time** | Seconds a new version has to answer before the deploy fails.                                  |
| **Copies**            | Copies of the app that share its address. See [Copies](people-and-teams.md#copies-of-an-app). |
| **Build command**     | Replaces the detected build step. Not used with a Dockerfile.                                 |
| **Start command**     | Replaces the detected start command.                                                          |

Press **Save advanced settings**.

## Team

Share the app with a team you are on. See
[Copies, teams and people](people-and-teams.md#sharing-an-app-with-a-team).

## Move to another Hangar

Packs the app into one file to bring into another Hangar. See
[Backups and moving apps](backups-and-moves.md#moving-an-app-to-another-hangar).

## Delete app

Stops the app and deletes its containers, images, deploys, logs and environment variables.
Type its name to confirm. It cannot be undone.
