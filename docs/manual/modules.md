# Metrics, Security and Grafana

Modules are parts of Hangar not everyone needs. Turn each on or off under **Settings → System →
Modules**, or with `sudo hangar modules enable <id>` on the server. Turning one off stops its
services but keeps its data. Each is also `modules.<id>.enabled` in `hangar.yml`.

Two more modules have chapters of their own: [Computers](computers.md) and
[Claude Code](claude-code.md).

## Metrics

Metrics keeps a history of the computer and its apps: CPU, memory, disk and temperature, and
each app's own CPU and memory, over the last hour, day or week. It is off until you turn it on.

1. Turn on **Metrics** under **Settings → System → Modules**.
2. Open **Metrics** in the menu. Pick a **Time window**.
3. **This computer** shows the machine; **Apps** shows each app. Members see only their own apps.

It runs Prometheus and node-exporter in containers of their own, on a network only Hangar can reach,
using about 600 MB of memory between them at most. The live readings on the home screen do not need
it. Its settings (`retention`, how long readings are kept, and `scrapeInterval`, how often they are
taken) are in `hangar.yml`.

## Security

Security looks for weak spots and tells you what to do about each one. It is on unless you turn it off,
because it only reads and runs nothing of its own. Open **Security** in the menu to see what it found,
most serious first. Members see what it found in their own apps. Admins also get the watch over
everything that reaches this computer, in tabs.

It looks for:

- ports that answer on every network (the cluster's own ports are one finding, fixed by running
  `sudo hangar-cluster` again, never by blocking them), SSH that lets root or anyone sign in with a
  password, weak passwords in apps' variables, apps with a newer version out, and apps with data
  nothing backs up (every 30 minutes);
- CPU or memory far above what is usual, and memory that keeps climbing (every 5 minutes, once
  Metrics is on);
- someone guessing passwords, probing for weak spots, or being refused many times (every 5 minutes).

It also asks each app with a public address for `/.env` and `/.git`, and warns when one answers with
real secrets or code, when someone signs in from an address they never used before, and when an app
connects somewhere apps rarely do.

### The safety score

**Overview** starts with how things look right now and a safety score out of 100. Findings take
points off, and each protection that is still off is listed with the points it adds and a button or
link to turn it on.

The radar screen shows the addresses that attacked, nearer the middle the more dangerous. Hollow ones
are blocked. Click one to look closer; **Most wanted** has the same addresses in words.

### See who asked for what

- **Overview** counts requests, attack attempts, blocked and refused requests, data sent and the
  time to answer, for the last day, week or month. It also shows what attackers were after, which
  apps they tried and which countries they came from. The country is known only for visitors who
  come in through Cloudflare.
- **Live** shows requests a few seconds after they come in. Press **Pause** to read a line. Choose
  **Everything** to include your own devices.
- **Addresses** lists who did something out of the ordinary, with a danger score, or **Everyone**.
  Hangar makes up the names, and the same address always gets the same one. Click a name to see what
  it asked for.

Every site on the internet gets attack attempts. A script asking for WordPress pages on a site that
does not run WordPress is noise, not a break-in.

### Block an address

- Click an address anywhere on the page, choose how long, and press **Block**. Or open **Blocked**,
  type an address or a range such as `203.0.113.0/24`, and press **Block**.
- Turn on **Block attackers automatically** under **Blocked** to have Hangar do it: an address with
  at least three attack attempts and a danger score of 80 or more is blocked for a day, then a week,
  then a month if it comes back.
- Press **Unblock** to let one in again.

A blocked address gets an empty answer and never reaches an app. Addresses on your own network, your
Tailscale network and Cloudflare are never blocked. Turning Security off lifts every block.

### See what your apps connect to

**Connections** shows where each app connects on the internet and how much it sends and receives.
Hangar looks every five minutes; press **Look now** to look at once. A connection to a port used for
mining, chat bots or remote control is marked.

### See who did what

**Activity** shows sign-ins, failed sign-ins and changes made in the dashboard, with who made them
and from which address. **Signed in now** lists every browser that is signed in: press **Sign out**
next to one you do not know, then change that account's password.

### What to do with a finding

- Where Security can make the change itself, press its fix button (with the wrench). It says what
  will change and asks first. **Do it yourself** under the finding shows the same change by hand.
- Where the change is on a page of Hangar's, a button takes you there: **Open Backups** for data
  nothing backs up, **Open Environment** for a weak password in an app.
- Otherwise follow its steps. A step that needs the server, like `sudo hangar-cluster`, is run
  there, in a terminal.
- Press **Look closer** on a finding about an address to see what it did, and block it.
- Press **Ignore** for one that does not matter to you. **Watch again** brings it back.
- Press **Check now** to look again at once, after you fixed something.
- Press **Explain** to have a language model explain a finding in plain words. Only the finding's
  title, detail and steps are sent, never logs or variables. Choose the model in `hangar.yml` under
  `modules.radar.explainer` (Ollama on your own network, or Anthropic or OpenAI). For Anthropic or
  OpenAI, paste an **API key** on the Security page and press **Save key**; it is kept encrypted.

Security sends an alert for findings at or above the level set in `modules.radar.alerts` (high by
default). `sudo hangar radar sweep` looks from the command line, and exits with 1 while anything
serious is open.

## Grafana

Install Grafana from **Apps** while Metrics is on, as an admin, and it comes connected: a data
source called Hangar metrics, and a dashboard under **Dashboards → Hangar → This computer**. Build your
own dashboards on the same data. See [Your server in one file](../guides/config.md#metrics) for
more.
