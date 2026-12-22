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
most serious first. Members see what it found in their own apps.

It looks for:

- ports that answer on every network (the cluster's own ports are one finding, fixed by running
  `sudo hangar-cluster` again, never by blocking them), SSH that lets root or anyone sign in with a
  password, weak passwords in apps' variables, apps with a newer version out, and apps with data
  nothing backs up (every 30 minutes);
- CPU or memory far above what is usual, and memory that keeps climbing (every 5 minutes, once
  Metrics is on);
- someone guessing passwords, probing for weak spots, or being refused many times (every 5 minutes).

### What to do with a finding

- Where Security can make the change itself, press its fix button (with the wrench). It says what
  will change and asks first. **Do it yourself** under the finding shows the same change by hand.
- Where the change is on a page of Hangar's, a button takes you there: **Open Backups** for data
  nothing backs up, **Open Environment** for a weak password in an app.
- Otherwise follow its steps. A step that needs the server, like `sudo hangar-cluster`, is run
  there, in a terminal.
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
