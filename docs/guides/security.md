# Security

Hangar is built for people who trust each other: a household, friends, a small team. This page
says what it protects, and what it does not.

## What is reachable, and by whom

| What                                | Who can reach it                                                              |
| ----------------------------------- | ----------------------------------------------------------------------------- |
| The dashboard (dashboard)           | Devices on your Tailscale network. Never the internet.                        |
| An app's private address            | Devices on your Tailscale network.                                            |
| An app's private `https://` address | Devices on your Tailscale network.                                            |
| An app's public address             | Anyone on the internet, through the Cloudflare Tunnel. Only when you add one. |
| Game servers and other ports        | Devices on your Tailscale network, at the computer's Tailscale address.       |
| Your home IP and router             | Nobody: Tailscale and the tunnel connect out, and no ports are opened.        |

One exception: an app an admin puts on **the computer's own network** (Home Assistant and ESPHome
can ask for it, to find devices at home) also answers on your home network, at its port.

## Who can do what

- **Members** deploy their own code and install the apps that need nothing from the computer
  (Immich, Vaultwarden, Mealie, and most others).
- **Admins** also invite people, change server settings, and install what reaches outside an app:
  libraries (folders of the computer), the graphics chip, USB devices, ports of the computer, and
  any published image.
- **Nobody sees anyone else's apps**, logs, or environment variables, admins included, unless
  the app's owner shares it with a team they are on. Teammates can then use that app as its owner
  does, secrets included; only the owner can delete it, move it or change its team.

## What protects your Hangar

- **The dashboard is never on the internet.** It answers only on your Tailscale network, and
  Hangar refuses dashboard requests that arrive through the public tunnel, whatever their
  address.
- **Accounts** use argon2id password hashes, sessions stored as hashes, CSRF tokens, and limits on
  failed sign-ins. New accounts need an invite.
- **Secrets** (environment variables, tokens, passwords Hangar makes for apps) are encrypted at
  rest, with a key kept in `/opt/hangar/.env`.
- **Separation between accounts:** each person's apps and builds run on their own Docker network,
  and kept data belongs to the account that made it.
- **Apps cannot reach** Hangar's database or the proxy's settings. The database of an app like
  Immich is reachable only by that app.
- **Folders and hardware need an admin.** Libraries are read-only unless you allow writing. System
  folders, hidden folders, and folders reached through a link are refused, and every deploy checks
  again.
- **GitHub access is read-only**, to the repositories each person chooses.

## What the Security page records

Everything stays in Hangar's own database on this computer, only admins can see it, and no address is
looked up at an outside service.

| What                                                                     | Kept for |
| ------------------------------------------------------------------------ | -------- |
| Counts of requests for each app, with no addresses                       | 90 days  |
| Each internet address, with its counts, country and what it calls itself | 30 days  |
| Refused and suspicious requests: time, address, page and answer          | 7 days   |
| Sign-ins and changes in the dashboard                                    | 90 days  |
| Failed sign-ins and refused changes                                      | 7 days   |

Hangar never keeps the part of a web address after the `?`, cookies, or anything typed into a page.
That part passes through the proxy's own log, which Hangar empties every few seconds.
Visitors' addresses are personal data in many countries: if you run a site for other people, say so
in its privacy notice.

A blocked address is turned away by the proxy before it reaches an app. Blocking is off until you
use it, and it stops scripts, not someone determined, who can come back from another address.

## What it does not protect against

- **Everyone with an account runs code on the computer.** Apps and builds share the computer's
  kernel; a Docker or Linux escape would reach everything. Invite only people you trust.
- **Apps are on your home network.** A published app with a security hole sits inside your house.
  If you can, put the Hangar computer on its own network (a guest network or VLAN).
- **Apps can reach each other's addresses**, like any device on your network can. An app that holds
  anything private needs its own login.
- **Anyone on your Tailscale network can reach the sign-in page.** Use strong passwords, and share
  the computer only with people you would give an account. There is no two-factor sign-in yet;
  Tailscale's own sign-in, with its two-factor options, is the first door.
- **A key for Claude Code opens your logs and settings.** It is off until an admin turns it on. A new
  key can only read. If you let it manage apps, it decides what code runs on your server, though it
  cannot delete apps or storage, or touch secrets, accounts and backups. If you let it use terminals, it
  can do everything your own account can on each computer whose terminal is on. Keys work only over
  Tailscale; revoke one under Settings → Claude Code if you lose that computer.
- **Many apps make their first visitor the admin.** Set up an app right after installing it,
  before you share the computer or give it a public address.
- **Published images are what their makers ship.** Install apps from makers you trust, pinned
  to a version. Hangar does not scan images.
- **Kept folders are not backed up yet.** See [Updates, backups, and removing Hangar](updating.md).
- **Visitor numbers are seen by Umami's admin.** When an admin installs Umami, every account's
  public sites are counted by default, and whoever signs in to Umami's console sees every site's
  numbers (names, public addresses, and visits; nothing private about the visitors). Each owner can
  turn counting off for their app under its Settings. See [Count your visitors](visitors.md).

The full model and its known limits are in
[SECURITY.md](https://github.com/bduffaut/Hangar/blob/main/SECURITY.md). Found a problem? Report it
privately through
[GitHub](https://github.com/bduffaut/Hangar/security/advisories/new).
