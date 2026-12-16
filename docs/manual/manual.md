# The Hangar manual

Everything Hangar does, and how to do each thing, step by step. Search it from the box at the top
of the Guide, or read it chapter by chapter. The setup guides (installing, Tailscale, Cloudflare,
the app guides) come after the manual in the same list.

## Where things are

The Control Tower has a menu down the left side (along the bottom on a phone).

| Menu item       | What you do there                                                               |
| --------------- | ------------------------------------------------------------------------------- |
| **Overview**    | The home screen: live readings, deploys under way, and your apps.               |
| **Get started** | First steps, in order. Shows until they are done.                               |
| **Apps**        | Install ready-made apps, run any image, import a compose file, bring an app in. |
| **Publish**     | Put your own code from GitHub on the server, or start from a template.          |
| **Instruments** | History of the computer and each app. Shows once the module is on.              |
| **Radar**       | Weak spots Hangar found, most serious first.                                    |
| **People**      | Accounts, invites, teams and limits. Admins only.                               |
| **Settings**    | The server: network, public access, storage, backups, visitors, system, config. |
| **Account**     | Your password, GitHub, sessions, and where your alerts go.                      |
| **Guide**       | This manual.                                                                    |

The bell at the top opens your alerts. Each app has its own page, opened from its row on the home
screen.

## How to find anything fast

Press **Ctrl K** (**⌘ K** on a Mac), or the search button at the top of the menu. Start typing and
pick a result with the arrow keys and **Enter**, or tap it.

- **Pages**: every page in the menu, and your account.
- **Actions**: add an app, install one from the catalog, open your alerts, switch light and dark,
  sign out.
- **Your apps**: jump straight to an app's page.
- **Settings**: each part of Settings, for admins.
- **Guide**: every chapter and section of this manual. With no match, **Enter** searches the manual
  for what you typed.

**Esc** closes it.

## When something goes wrong

Hangar tells you what happened and what you can do, in the place you are looking.

- **A button you press** shows that it is working, then turns into a tick when it is done. If it
  fails, it shakes and a message says what went wrong and what to try.
- **A part of a page that does not load** shows a message with **Try again** in its place. The rest
  of the page keeps working.
- **A page that breaks** shows **This page hit a problem**, with **Reload** and **Go to the
  overview**. The menu stays usable.
- **Losing your connection** shows a bar along the top: _You are offline_ when your device has no
  network, or _Reconnecting to the server_ when the server stops answering, for example while
  Hangar updates. It says _Back online_ when it comes back. You do not need to reload.
- **A request that takes too long** stops after 30 seconds (two minutes for a save) and says so,
  instead of spinning forever. Reading something is tried once more by itself.

## What happens when you deploy

1. **Download.** Fetch exactly the commit being deployed.
2. **Build.** Turn the code into an image, using your Dockerfile or by detecting the framework.
3. **Start.** Run the new version next to the old one. Nobody sees it yet.
4. **Check.** Wait up to a minute for the app to answer on its port.
5. **Switch.** Point the address at the new version, then stop the old one.

If any step fails, the previous version keeps serving and nothing changes for visitors.

## What each status means

| Status         | Meaning                                           |
| -------------- | ------------------------------------------------- |
| **Holding**    | Waiting for its turn to build                     |
| **Preflight**  | Building your app                                 |
| **Taking off** | Starting the new version and checking it responds |
| **Airborne**   | Built and serving traffic                         |
| **Grounded**   | The build or the health check failed              |
| **Scrubbed**   | Stopped before it finished                        |
| **Parked**     | Stopped by hand. Start it again from its page.    |

## The chapters

- [The home screen](home-screen.md): the flight deck, widgets, and your layout.
- [Install ready-made apps](catalog-apps.md): the catalog, any image, compose files.
- [Publish your own code](publish-code.md): repositories, templates, deploys, rollback.
- [An app's page](app-page.md): overview, deployments, Radio, environment, jobs, visitors.
- [An app's settings](app-settings.md): addresses, HTTPS, databases, storage, devices, advanced.
- [Jobs](jobs.md): commands that run on a schedule, or once.
- [Pull request previews](previews.md): a test copy of each pull request.
- [Copies, teams and people](people-and-teams.md): replicas, sharing, invites, limits.
- [Alerts](alerts.md): the bell, your phone, email, quiet hours.
- [Backups and moving apps](backups-and-moves.md): nightly copies, going back, moving servers.
- [Instruments, Radar and Grafana](modules.md): the modules and what they show.
- [Server settings](server-settings.md): each part of Settings.
- [The command line and hangar.yml](command-line.md): running Hangar from a terminal.
- [Your account](account.md): password, GitHub, sessions.
- [Under the hood](under-the-hood.md): what runs where, and what is coming next.
