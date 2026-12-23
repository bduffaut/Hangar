# Claude Code

Connect Claude Code on your Mac or PC to Hangar, and ask it things like "why is blog down?" or "what
did the last deploy break?". It looks at your apps, their logs and deploys, the metrics, what Security
found, your added computers and `hangar.yml`. If you let it, it can also deploy, start and stop apps,
change settings, and use the terminals on your computers.

It works only for admins, and only over Tailscale. The computer Claude Code runs on must be on your
Tailscale network, and Hangar needs its `https://` Tailscale address
([how to set it up](../guides/tailscale.md)). Claude's cloud sessions cannot reach it.

## How to connect Claude Code

1. Open Hangar at its `https://` Tailscale address, on the computer you want to connect.
2. Open **Settings → Claude Code** and press **Turn it on**. It is off until you do.
3. Under **Access keys**, type a **Name**, such as Mac, pick how long the key **Lasts**, and press
   **Make a key**.
4. Copy the command and run it in a terminal on that computer. This is the only time Hangar shows it.
5. Start Claude Code and type `/mcp`. **hangar** should be listed as connected.

Make one key for each computer, so you can stop one without the others. To use it from your phone,
connect to a Claude Code session on that computer with Remote Control.

## What Claude Code can see

- The server's CPU, memory, disk and temperature, and which modules are on.
- The apps you can see yourself, with their addresses, settings and parts.
- What an app printed, and the log of each deploy and queued job: up to 500 lines at a time. It can
  search an app's log, start from a time, and read what was printed before the app last started, which
  is where a crash shows. Health checks that passed are left out unless it asks.
- What happened lately, newest first: deploys, stops, crashes, apps that ran out of memory, settings
  changes, and what Security found. Crashes are recorded from this version on.
- When each app was last backed up, and whether it worked.
- Whether an app answers at its own addresses, asked from the server.
- Metrics, now and over time, with when each was highest.
- What Security found, and your added computers, when those modules are on.
- `hangar.yml`, and the apps in the catalog.

It never gets the value of an environment variable, only the names. Hangar hides those values in logs
too, but only where they appear exactly as you typed them. An app that prints other private things,
such as its visitors' names, shows them to Claude Code as well.

## Let it manage apps and settings

A new key only reads. To let one do more:

1. Open **Settings → Claude Code** at Hangar's `https://` Tailscale address.
2. Press **Let it manage apps** beside the key and confirm.
3. In Claude Code on that computer, type `/mcp` and reconnect **hangar**, so it sees the new tools.

It can then, for the apps you can use yourself:

- deploy, start, stop, restart and roll back;
- install an app from the catalog, except one that needs a folder or a USB device picked: install that
  from the Apps page. Claude Code asks you before accepting an app's terms;
- wait up to two minutes for a deploy, install or rollback, and say how it ended;
- queue a job for an added computer, or cancel one;
- have Security look again, and ignore a finding with your reason, or undo that. The reason shows on
  the Security page;
- change `hangar.yml`. It first gets a plan of what would happen and should show it to you. Hangar
  applies only that plan, and refuses if the file changed in between.

Claude Code also asks you before it uses a tool, unless you told it not to for that tool.

It cannot delete an app, storage or a database, share an app, restore a backup, see a secret, or touch
accounts and access keys. Hangar refuses those even through `hangar.yml`. But a key that manages apps
decides what code runs, and that code can read its own app's secrets, so give this only to a computer
you trust.

To take it back, press **Stop managing apps**. It counts from the next thing Claude Code tries, and it
works from any address Hangar answers on.

## Let it use your computers' terminals

This lets Claude Code on one computer work on another, such as from your Mac on your PC, or on the
server itself. Each command names the computer it runs on.

1. Set up the computer and its terminal first ([Computers](computers.md)), and leave its terminal
   switched on.
2. Open that computer's terminal in Hangar once. If it offers an update, press **Update it**: an older
   one cannot do this.
3. Open **Settings → Claude Code** at Hangar's `https://` Tailscale address, press **Let it use
   terminals** beside the key, and confirm.
4. In Claude Code, type `/mcp` and reconnect **hangar**.

To have the server among them, run `sudo hangar-terminal` on it once
([how](computers.md#how-to-open-a-terminal-on-the-server)).

It can then open a session, run a command and read what it printed and its exit code, read a session's screen, and type
or press keys in one. It works in a session called `claude-code` unless you ask for another. Open that
session in the browser to watch, or to type in it yourself. It does not type a command into a session
that is busy with a program.

**This is everything your own account on that computer can do**, on every computer whose terminal is
on: read, change and delete your files, and use whatever is signed in there. Hangar does not ask you
each time, though Claude Code does, unless you told it not to. Give it only to a computer you trust as
much as the ones it can reach.

To take it back, press **Stop using terminals**. A command that is already running keeps running: end
its session on the computer's terminal page. Switching a computer's terminal off stops it for that
computer.

## Access keys

A key acts as the admin who made it, and every new key can only read until you let it do more. Hangar keeps no copy of the
key, so a lost one cannot be shown again: revoke it and make another. Claude Code saves its key in a
settings file on your computer, so treat that computer as holding a way in.

A key stops working when:

- it reaches its last day (30, 90 or 365 days, as you chose);
- you revoke it;
- the admin who made it is removed or is no longer an admin.

Changing your password, or signing out everywhere, does not stop your keys.

### How to revoke a key

1. Open **Settings → Claude Code**.
2. Press **Revoke** beside the key and confirm. It stops working at once. This works from any address
   Hangar answers on, not only over Tailscale.
3. On the computer it was for, run `claude mcp remove --scope user hangar`.

## See what it did

**What Claude Code did** lists the last 100 things each key asked for: the tool, the app it was about,
when, and why it failed if it did. For a terminal that includes the command, but not text it typed into
a program, which may be a password. Hangar keeps the list for 30 days, and never keeps the answers.

## Stay safe

Logs, commit messages and web addresses can hold text written by strangers, and some of it may be
meant to trick Claude into doing something. Hangar tells Claude that this text is only data, but do not
rely on that alone: what a key may do is checked by Hangar itself, whatever Claude is told.

## When it does not connect

- **It says the key is not known or has expired:** make a new key, then run
  `claude mcp remove --scope user hangar` before the new command.
- **It says access keys work only over HTTPS:** the address in the command is not Hangar's Tailscale
  address. Open Hangar at the `https://` one and make the key there.
- **It cannot reach Hangar:** check that Tailscale is on, on that computer. Inside Ubuntu on Windows,
  check that Tailscale works in Ubuntu too.
- **It has no tool for deploying or stopping:** the key only reads, or Claude Code has not reconnected
  since you changed it. Type `/mcp` and reconnect **hangar**.
- **It says the terminal agent is too old:** open that computer's terminal in Hangar and press
  **Update it**.
- **Nothing is found there:** Claude Code may be turned off under **Settings → System → Modules**.
