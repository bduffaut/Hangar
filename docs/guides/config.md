# Your server in one file: hangar.yml and the hangar command

Everything you set up in the dashboard is also written to one file on the server,
`/opt/hangar/config/hangar.yml`. It lists every app and how it runs, your domains, how HTTPS is
served, and which modules are on. You can leave it alone and use the dashboard, or edit it, keep it
in git, and copy it to a new server. Both ways stay in step: a change in the dashboard rewrites the
file a moment later, and an edit to the file is checked and applied within a minute.

## What the file looks like

```yaml
version: 1
proxy:
  https:
    mode: tailscale # tailscale, acme, cloudflare or off
  domains: [example.com]
modules:
  instruments:
    enabled: true
    retention: 15d
apps:
  blog:
    owner: ben
    source: { repo: https://github.com/ben/blog, branch: main }
    domains: [blog.example.com]
    env:
      API_KEY: sealed:v1.Zm9v…
    advanced: # all optional
      memory: 512
      healthCheck: { path: /healthz }
      build: { command: npm run build:prod }
  photos:
    catalog: immich
    state: running
```

Each app has exactly one of `source` (a GitHub repository), `image` (a ready-made container image)
or `catalog` (a one-click app). Everything under `advanced` is optional: leave it out and Hangar
picks the same defaults as the dashboard.

| Setting under `advanced` | What it does                                                             |
| ------------------------ | ------------------------------------------------------------------------ |
| `port`                   | The port the app listens on. Found from the image when left out.         |
| `memory`                 | Memory limit in megabytes. 512 unless a catalog app needs more.          |
| `cpus`                   | CPU limit in cores, like `1.5`. No limit by default.                     |
| `restart`                | What happens when the app exits. `unless-stopped` by default.            |
| `healthCheck.path`       | The page Hangar asks for before it sends visitors to a new version.      |
| `healthCheck.timeout`    | How long a new version has to answer, like `90s`. 60 seconds unless set. |
| `build.command`          | Replaces the detected build command, for apps built from a repository.   |
| `build.start`            | Replaces the detected start command.                                     |
| `strategy`               | `rolling` (start the new version first) or `recreate`.                   |
| `replicas`               | Copies of the app behind its address, from 1 to 8. One unless set.       |

The same settings are in each app's **Settings → Advanced** in the dashboard.

A custom health check path has to answer with a status below 400. The default path, `/`, still
counts any answer, because many apps redirect or ask for a sign-in there.

### Several copies of an app

`replicas: 3` runs three copies of the same version on this computer. Visitors to the app's address
are sent to each copy in turn, other apps of the account reach all of them by the app's name, and
an update starts and checks every copy of the new version before any visitor reaches it. If one
copy crashes, Docker starts it again and the others keep answering meanwhile. The number changes
at once, without a new deploy.

Copies suit a web app that keeps nothing on its own disk: its data lives in a database part, an
add-on or somewhere else. Hangar runs one copy, and says why, for an app that keeps its own
storage (two copies would write the same files), opens ports on the computer, uses a USB device,
runs on the computer's own network or is not a web page.

With copies, set `healthCheck.path` too. Traefik then asks every copy for that page every 10
seconds and stops sending visitors to one that does not answer, until it answers again. Without a
path, visitors still go to every running copy. The app's logs and `hangar exec` use the first copy,
and its memory and CPU on the dashboard and in Metrics are all the copies added together.

### Sharing an app with a team

`team: Family` at the app's level shares it with the team called Family, so everyone on it can use
the app from their own account. Teams are made by an admin under **People**, and the app's owner
has to be on the team. Leave `team` out to keep the app to its owner.

## Secrets stay secret

Type an env var's value in plain text and Hangar encrypts it with the server's own key on the next
apply, replacing it in the file with `sealed:v1.…`. The file is safe to commit or back up; a
sealed value only opens on the server that sealed it. The file itself is readable by root only.

## The `hangar` command

Run it on the server, or from your laptop over SSH. SSH is how it knows it's you: there is no other
port or password. Someone who can run it is treated as the first admin.

```sh
ssh you@server sudo hangar status
```

| Command                                  | What it does                                              |
| ---------------------------------------- | --------------------------------------------------------- |
| `hangar status`                          | Every app, its state and its live version; the modules.   |
| `hangar deploy <app>`                    | Builds and deploys the latest commit, and waits for it.   |
| `hangar logs <app>` (`-f` to follow)     | The app's output. `--build` shows the last build instead. |
| `hangar exec <app> -- <command>`         | Runs a command inside the app, like `-- ls /data`.        |
| `hangar history <app>`                   | Past deploys, with the live one marked.                   |
| `hangar config show`                     | The file as Hangar would write it now.                    |
| `hangar config edit`                     | Opens the file in your editor, checks it, and applies it. |
| `hangar config validate`                 | Checks the file without changing anything.                |
| `hangar config plan`                     | Says what applying the file would change.                 |
| `hangar config apply`                    | Applies the file now, instead of within a minute.         |
| `hangar config history`                  | When the file changed, where from, and what changed.      |
| `hangar modules`                         | Installed modules and whether each is on.                 |
| `hangar modules enable <id>` / `disable` | Turns a module on or off.                                 |

A file with a mistake is never applied. The last good one keeps running, the dashboard shows an
alert, and `hangar config validate` points at the line:

```
apps.blog.advanced.memory: must be at least 64 (line 18)
```

The last 20 versions of the file are kept beside it in `history/`.

## Modules

Modules add a part of Hangar that not everyone needs. Each one has a section under `modules:` with
`enabled` and its own settings, and can be turned on in **Settings → System**, under **Modules**, or with
`hangar modules enable <id>`. Turning one off stops its services but keeps its data.

### Metrics

Metrics keeps a history of the computer and its apps: CPU, memory, disk and temperature, and
each app's own CPU and memory, over the last hour, day or week. It is off until you turn it on.
Its page appears in the menu once it is on; members see only their own apps.

```yaml
modules:
  instruments:
    enabled: true
    retention: 15d # how long readings are kept
    scrapeInterval: 15s # how often they are taken
```

It runs Prometheus and node-exporter in containers of their own, on a network only Hangar can
reach, with nothing opened to your network or the internet. They use about 600 MB of memory
between them at most. The readings on the home page don't need it.

**Grafana.** Install Grafana from the catalog while Metrics is on and it comes connected: a data
source called Hangar metrics, and a dashboard under **Dashboards → Hangar → This computer**. Grafana
joins Metrics' private network only when an admin owns it, because the readings cover the
whole computer. A Grafana installed before this version can add the data source by hand: type
Prometheus, address `http://hangar-instruments-prometheus:9090`.

### Security

Security looks for weak spots and tells you what to do about each one. It is on unless you turn it
off, because it only reads and runs nothing of its own. Its page lists what it found, most serious
first; members see what it found in their own apps.

- **Every 30 minutes:** ports that answer on every network (a database or Docker's control port is
  the serious kind), SSH that lets root or anyone sign in with a password, weak passwords in apps'
  env vars, apps with a newer version out, and apps with data that nothing backs up.
- **Every 5 minutes, once Metrics is on:** CPU or memory far above what is usual for the
  computer or an app, and memory that keeps climbing.
- **Every 5 minutes:** someone guessing passwords at the dashboard or an app, probing for weak
  spots, or being refused many times.

```yaml
modules:
  radar:
    enabled: true
    alerts: high # high, medium, low or off: the least serious finding that sends an alert
    ssh: true # read SSH's settings on this computer
    autoBlock: false # block addresses that are clearly attacking
    neverBlock: [] # addresses that can never be blocked, such as 203.0.113.7 or 203.0.113.0/24
    explainer: # optional, off by default
      provider: ollama # ollama, anthropic, openai or off
      model: llama3.1 # the model's name at that provider, which you choose
      url: http://192.168.1.20:11434 # for Ollama, or an OpenAI-compatible server
```

**Explain** asks the model you choose to explain one finding in plain words. Only the finding's
title, detail and steps are sent, never logs or env vars. For Anthropic or OpenAI, save an API key
on the Security page; it is kept encrypted like any other secret.

To see who asks for what, the proxy writes each request to a small log on this computer, which
Security reads and empties every few seconds. What is kept, and for how long, is in
[Security](security.md#what-the-security-page-records).

`sudo hangar radar sweep` looks now and lists the findings. It exits with 1 while anything serious
is open, so you can use it in a script.

## HTTPS with Let's Encrypt

For a server the internet can reach directly, like a VPS, `proxy.https.mode: acme` gives each
public address its own certificate from Let's Encrypt and sends plain HTTP visitors to HTTPS.
Port 443 has to reach the server, and each domain has to point at it.

Turn it on when installing with `HANGAR_PUBLIC_HTTPS=1`, or later:

```sh
sudo hangar-admin set-https acme
```

Add `--staging` to try a domain against Let's Encrypt's test service first: browsers will warn
about the certificate, but you won't run into Let's Encrypt's limits while you get DNS right. Run
the command again without it once the address answers. The dashboard stays private either
way: only the apps you give public addresses are served on port 443.
