# The Hangar manual

Everything Hangar does, and how to do each thing, step by step. Search it from the box at the top
of the Guide, or read it chapter by chapter. The setup guides (installing, Tailscale, Cloudflare,
the app guides) come after the manual in the same list.

## Where things are

The dashboard has a menu down the left side, in groups. On a phone, the four places used most are
in a bar along the bottom, and **Menu** opens the rest in a sheet: drag it down, or tap beside it, to
put it away.

| Menu item       | What you do there                                                               |
| --------------- | ------------------------------------------------------------------------------- |
| **Overview**    | The home screen: the server at a glance, deploys in progress, and your apps.    |
| **Get started** | First steps, in order. Shows until you have an app.                             |
| **Apps**        |                                                                                 |
| Your apps       | Every app in one table: its status, address and last deploy.                    |
| Add an app      | Deploy from GitHub, install a ready-made app, or the advanced ways in.          |
| **Server**      |                                                                                 |
| Metrics         | History of the server and each app. Shows once the module is on.                |
| Security        | Weak spots Hangar found, most serious first.                                    |
| Computers       | Other computers that run jobs or join the cluster. Shows once the module is on. |
| Backups         | Nightly copies of your apps and putting one back. Admins only.                  |
| Settings        | The server: network, public access, storage, visitors, system, configuration.   |
| **Team**        |                                                                                 |
| People          | Accounts, invites, teams and limits. Admins only.                               |
| **Help**        |                                                                                 |
| Guide           | This manual.                                                                    |

Search is at the top of the menu, with a small dot beside the name Hangar: green while what you see
is live, amber while it is reconnecting. At the bottom are the bell for **Alerts**, **Help**, your
account (password, GitHub, sessions, alerts, how the dashboard looks) and, beside your name, the
button to **Sign out**.

On a phone, search, alerts and your account are along the top. **Help** and **Sign out** are at the
end of **Menu**.

Pages inside another page show where they are above their title, like **Your apps / blog**. Each
part of that line is a link back.

### Add an app

**Add an app** is the one way to add anything. It offers two common choices:

- **Deploy from GitHub**: pick one of your repositories. See [Deploy your own code](publish-code.md).
- **Install a ready-made app**: the catalog. See [Install ready-made apps](catalog-apps.md).

Under **Advanced** are the other ways in: **Run any image**, **Import a compose file**, **Bring in
an app** from another Hangar server (admins), and **Set up by hand**, which shows every setting.

### Your apps

**Your apps** lists every app in a table with a heading on each column: **Name**, **Status**,
**Address** and **Last deploy**. Type in **Find an app** to narrow the list. Click a name to open
the app's page, or an address to open the app itself. **Add an app** is at the top right.

## Help beside each page

Most pages have an **Info** button beside their title. It slides the help panel over the page from
the right, with a few lines on what the page is for and a link to the chapter here that says more.
**Help** in the menu opens and closes the panel, and **Escape** closes it. It stays open
from page to page until you close it. On a wide screen you can keep using the page beside it.

The panel's **Tutorials** are short walkthroughs of common tasks: deploying your first app,
installing a ready-made app, finding out why a deploy failed, and, for admins, backups, inviting
someone and adding a computer. Tick each step as you go, or press **Go there** to open the page a
step happens on. Ticks are kept in this browser.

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

| Status        | Meaning                                           |
| ------------- | ------------------------------------------------- |
| **Queued**    | Waiting for its turn to build                     |
| **Building**  | Building your app                                 |
| **Starting**  | Starting the new version and checking it responds |
| **Live**      | Built and serving visitors                        |
| **Failed**    | The build or the health check failed              |
| **Cancelled** | Stopped before it finished                        |
| **Stopped**   | Stopped by hand. Start it again from its page.    |

Each status has its own icon and color everywhere it appears, so it reads the same without color.

## The chapters

- [The home screen](home-screen.md): the server at a glance, widgets, and your layout.
- [Install ready-made apps](catalog-apps.md): the catalog, any image, compose files.
- [Deploy your own code](publish-code.md): repositories, templates, deploys, rollback.
- [An app's page](app-page.md): overview, deploys, logs, environment, schedule, visitors.
- [An app's settings](app-settings.md): addresses, HTTPS, databases, storage, devices, advanced.
- [Schedule](jobs.md): commands that run on a schedule, or once.
- [Pull request previews](previews.md): a test copy of each pull request.
- [Copies, teams and people](people-and-teams.md): replicas, sharing, invites, limits.
- [Alerts](alerts.md): the bell, your phone, email, quiet hours.
- [Backups and moving apps](backups-and-moves.md): nightly copies, going back, moving servers.
- [Metrics, Security and Grafana](modules.md): the modules and what they show.
- [Server settings](server-settings.md): each part of Settings.
- [The command line and hangar.yml](command-line.md): running Hangar from a terminal.
- [Your account](account.md): password, GitHub, sessions.
- [Under the hood](under-the-hood.md): what runs where, and what is coming next.
