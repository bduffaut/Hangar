# Server settings

**Settings** is for admins. It covers the server itself, one part at a time, picked from the menu
on its left.

## Network

How devices reach this server.

- **Your private address** is the dashboard's address on your Tailscale network. Open it from
  any of your devices with Tailscale: install Tailscale, sign in with the same account, open the
  address, and bookmark it. Nobody else can reach it. See [Tailscale](../guides/tailscale.md).
- **Address** is the address devices on your home network use. If the server's IP changes, type
  the new one under **Server address** and press **Save address**. If you cannot reach the Control
  Tower to do that, run `sudo hangar-admin set-lan-ip <address>` on the server.
- **Ports on this computer** lists the ports apps that are not web pages publish, on the Tailscale
  address only.

## Public access

Puts apps on the internet through a free Cloudflare Tunnel. The dashboard itself is never on
the internet, only the apps you give a public address.

1. **Connect a tunnel.** In the Cloudflare dashboard, open Zero Trust, then Networks, then Tunnels,
   and create a tunnel of type Cloudflared, named something like `hangar`. Copy the token from the
   install command it shows (the long text after `--token`), paste it under **Tunnel token** and
   press **Save token**. You install nothing: Hangar runs the tunnel.
2. **Add your domains.** Add any domain on your Cloudflare account with **Add domain**, and
   **Check** it. The default is suggested for new apps; **Make default** changes it.
3. **Options.** With a domain set, GitHub webhooks arrive at `hooks.<your domain>`, so pushes deploy
   at once.

Then give apps addresses from their **Settings → Public addresses**. The full walk-through is in
[Put apps on the internet](../guides/go-public.md). For a server the internet reaches directly,
like a VPS, see [HTTPS with Let's Encrypt](../guides/config.md#https-with-lets-encrypt).

## Storage

- **Where the disk goes**: the disk Hangar runs on and what fills it (app images and app data).
- **Libraries**: folders on this computer that apps may use, like films or photos, and drives where
  apps keep their own data. Add one with a **Name** and its **Folder on this computer**, then
  **Add library**. Apps get it read-only unless you set it to **Apps can write**.
- **Kept data**: the folders apps keep across updates. A deleted app's data stays here until you
  **Delete** it, so reinstalling the app picks it up.

## Backups

Where nightly backups go, when, and how many are kept. See
[Backups and moving apps](backups-and-moves.md).

## Visitors

Counts who opens your public sites with Umami: how many people, which pages, and which sites sent
them. It sets no cookies. Press **Install Umami** to set it up, then turn on **Visitor tracking** in
each app's settings. See [Count your visitors](../guides/visitors.md).

## System

- **This machine**: the Hangar version, processor, threads, kernel and the space app images take.
- **Modules**: turn Metrics and Security on or off. See [Metrics, Security and Grafana](modules.md).
- **Email**: the mail server alert emails go through. See [Alerts](alerts.md#how-to-set-up-email).
- **Other containers**: containers on this computer that Hangar did not start. Hangar only shows
  them; manage them where they came from.
- **On the command line**: the commands for the server itself. Where the dashboard does the same,
  a link beside the command opens that page instead. See
  [The command line and hangar.yml](command-line.md).

## Configuration

The whole server as one file, `hangar.yml`, that you can read, change and apply from the browser.
Everything you set up elsewhere in the dashboard is written here too: every app and how it runs,
your domains, how HTTPS is served, and which modules are on. See
[The command line and hangar.yml](command-line.md#hangaryml) for what each part means.

### How to change the server from its file

1. Open **Settings**, then **Configuration**. The file is shown with line numbers.
2. Make your change. **Tab** indents by two spaces.
3. Read the panel under the file. Half a second after you stop typing, Hangar checks the file and
   lists what applying it would change. A mistake is listed with its line: press **Line N** to jump
   to it. The line number turns red.
4. Press **Save and apply**. The button turns into a tick and the changes are applied at once.
   Changes that could not be applied are listed, and the last good setup keeps running.

**Undo** puts back the file as it was when you opened it. **Download** saves a copy to your device,
for example to keep in git.

If the file changed while you were editing, from the server's own command line or another
browser, saving is refused so nothing is overwritten. Press **Load the latest** and make your change
again.

Type a variable's value in plain text and Hangar encrypts it when it applies, replacing it with
`sealed:v1.…`. Leaving the page with unsaved changes asks first.

### History

The last 20 times the file changed, newest first: when, where from (this page, the dashboard, the
file on the server, the command line), and what it changed.

## Updating Hangar

Run `sudo hangar-update` on the server. Apps keep running while Hangar updates. See
[Updates, backups, and removing Hangar](../guides/updating.md#update-hangar).
