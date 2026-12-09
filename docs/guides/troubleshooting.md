# Troubleshooting

Start with the doctor. On the Hangar computer:

```sh
sudo hangar-doctor
```

It checks Docker, Hangar's containers, Tailscale, HTTPS, the tunnel, and free disk. Each line
starts with ✓ (fine) or ✗ (a problem), and every problem comes with the command or step that fixes
it. "All clear." means everything passed. It changes nothing, so run it as often as you like.

## The Control Tower does not open

- **Is Tailscale on** on the device you are using, and signed in to the same account as the
  Hangar computer? Open the Tailscale app and check that the Hangar computer is listed as
  connected.
- **Is the computer on and online?** If it is off or asleep, so are your apps. A laptop may sleep
  when its lid closes: in `/etc/systemd/logind.conf`, set `HandleLidSwitch=ignore`, then run
  `sudo systemctl restart systemd-logind`.
- **Right address?** `sudo hangar-doctor` prints it.
- **Renamed the computer in Tailscale, or its Tailscale address changed?** The doctor says "Hangar
  listens on …, but this machine's Tailscale address is now …". Run `sudo hangar-tailscale` so
  Hangar learns its new address.
- **"Hangar is not responding"** in the dashboard: Hangar itself is down or restarting. Run the
  doctor, and see [Logs](#logs).

## Signing in

- **Lost the setup code** from the installer? `sudo hangar-admin issue-setup-code` makes a new one.
- **Forgot a password?** An admin creates a reset link under **People**. Or, on the computer:
  `sudo hangar-admin reset-password <username>`.

## The installer stopped

It names the problem and the fix. The common ones are in
[Install Hangar](install.md#if-something-goes-wrong). Running it again is always safe: it keeps
your data.

The Tailscale sign-in link is valid for a few minutes. If it expired, run
`sudo hangar-tailscale` for a new one. On a computer without a screen, open the link on your phone.

## HTTPS does not work

- **The Control Tower is still on `http://`.** Turn on **HTTPS Certificates** in Tailscale's
  [DNS settings](https://login.tailscale.com/admin/dns), then run `sudo hangar-tailscale`. The
  first `https://` visit can take a few seconds while Tailscale gets the certificate.
- **The doctor says "HTTPS for https://… is not set up in Tailscale".** Run
  `sudo hangar-tailscale`.
- **An app's private `https://…:8401` address does not open.** The doctor checks these too. If it
  says the helper is not running, start it with `sudo systemctl enable --now hangar-https.path`.
  These addresses need HTTPS Certificates on, like the Control Tower's.

## A deploy failed

A failed deploy is **Grounded**, and the version that was running keeps running. Open the
deployment: the **Flight Recorder** shows the build log, and the failure explains what went wrong
and how to fix it.

| What failed                                       | What to do                                                                                                                                                                                               |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **The build stopped with an error**               | Read the last lines of the log; they usually name the problem. The same build fails on your own computer too: fix it there first.                                                                        |
| **The build took longer than its limit**          | Large builds (and first builds, with nothing cached yet) take longer on a small computer. Raise **Build time limit** in the app's **Settings** (up to 120 minutes).                                      |
| **The app started but did not answer**            | Make it listen on `0.0.0.0` (not `localhost`) and on the port in the `PORT` variable, or set the **Port** in **Settings**. If the log says the image's own health check fails, its last output is there. |
| **Docker could not start the app**                | Often too little memory: raise **Memory limit (MB)** in **Settings**.                                                                                                                                    |
| **Hangar could not download the commit or image** | Check that the repository or image still exists. A private repository needs a GitHub connection in **Account** ([Connect GitHub](github.md)).                                                            |

## An app is live but does not work

- **See what it says.** The app's **Radio** tab shows what the running app prints, live. For apps
  made of several parts (Immich, Paperless-ngx, Nextcloud), pick a part to hear it.
- **It stopped after a restart or update.** If its data is on another drive and the drive is not
  mounted, the app stops and says so. Plug the drive in and press **Update**.
- **It shows its own setup page again, or its data is gone.** It has no kept folder where it writes.
  For an app you added with **Any image**, add a kept folder under **Settings → Storage** for each
  folder its documentation calls a volume, then press **Update**.
- **The computer restarted.** Apps start again by themselves; give them a minute.

## A public address does not work

On the app's page, each public address shows what a real request from the internet found, with a
fix. [Put your apps on the internet](go-public.md#4-give-an-app-an-address) explains each one. The
two most common:

- **Not reachable:** the tunnel has no `*` hostname for the domain pointing at
  `http://hangar-proxy:8081`, or the domain's DNS is not on Cloudflare.
- **No tunnel:** no tunnel token is saved under **Settings → Public access**, or the tunnel
  container stopped. The doctor checks it.

## New commits do not deploy

- Check the app's **Settings → New commits**. **Only by hand** never deploys by itself.
- **Check for new commits** looks every minute, on the app's branch only.
- With **GitHub webhook**, open the webhook's **Recent Deliveries** on GitHub: each push should be
  answered with 2xx. A wrong secret is refused.

## Visitor numbers do not appear

The app's **Visitors** tab says why. See
[Count your visitors](visitors.md#if-the-numbers-do-not-appear).

## The disk is filling up

The doctor warns below 2 GB free. To free room:

- Delete apps you no longer use, and their kept folders if you do not need the data.
- An admin can delete data left by deleted apps under **Settings → Storage → Kept data**.
- Put big app data on another drive: see
  [Keep big data on another drive](apps.md#keep-big-data-on-another-drive).
- `sudo docker image prune` removes images nothing uses any more.

## Logs

```sh
sudo docker logs hangar-core --tail 100   # Hangar itself
sudo docker logs hangar-proxy --tail 100  # routing
sudo docker logs hangar-tunnel --tail 100 # Cloudflare tunnel
sudo docker logs hangar-db --tail 100     # Hangar's database
```

An app's own output is in its **Radio** tab; a build's is in its **Flight Recorder**.

## Still stuck?

[Open an issue](https://github.com/bduffaut/Hangar/issues/new/choose) with what you did, what
happened, and the output of `sudo hangar-doctor`. Remove addresses or names you would rather keep
private first.
