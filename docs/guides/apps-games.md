# Game servers

**Minecraft** runs on the Hangar computer all the time, so your world keeps going when you log off,
and everyone you invite joins from their own computer. Like every app, it is private: players
reach it over Tailscale, and nothing is opened on your home network or the internet.

Minecraft uses a port on the computer (25565), so an admin installs it.

## 1. Install Minecraft

1. In the dashboard, open **Apps** and pick **Minecraft**.
2. Read Minecraft's EULA and turn on **Accept the Minecraft EULA**. Mojang asks everyone who runs
   a server to accept it, so Hangar does not do it for you.
3. Press **Install Minecraft**.

![Installing Minecraft: accept the EULA, and players connect to the computer's Tailscale name on port 25565](../images/guides/install-minecraft.png)

The first start downloads the server and makes a new world, which takes a minute or two. The
app's page then shows the address to join, like `hangar.tail1234.ts.net:25565`, with a button to
copy it. The launcher tile on the home screen copies it too.

![The Minecraft app's page: its address, hangar.tail1234.ts.net:25565, and the first steps](../images/guides/minecraft.png)

## 2. Join

In **Minecraft: Java Edition**, open **Multiplayer**, then **Add Server**, and paste the address.
Your computer needs Tailscale on, like any device that reaches Hangar.

This is the Java Edition. Bedrock players (phones, consoles, Windows' Bedrock edition) cannot join a
Java server: install **Minecraft (Bedrock)** instead, below.

## 3. Invite friends

Friends join through your Tailscale network, without an account on Hangar:

1. In the [Tailscale admin console](https://login.tailscale.com/admin/machines), open the Hangar
   computer's menu and choose **Share**. Send the invite link to your friend.
2. Your friend installs Tailscale, signs in with their own account, and accepts the invite. They
   see only the Hangar computer, not your other devices.
3. They join with the same address. If the name does not work for them, use the computer's
   Tailscale address (`100.x.y.z`, shown in the admin console) with `:25565`.

## Minecraft (Bedrock)

**Minecraft (Bedrock)** is the edition that runs on phones, tablets, consoles, and Windows. It is
a separate app with its own world, installed the same way: open **Apps**, pick **Minecraft
(Bedrock)**, accept the EULA, and press **Install**. Its address is the computer's Tailscale name
on port `19132`, like `hangar.tail1234.ts.net:19132`; it uses a UDP port, which Hangar publishes
on the Tailscale address only.

In the game, open **Play**, then **Servers**, then **Add Server**, and enter the name and port.
Friends join the same way, after you share the computer with them in Tailscale (see "Invite
friends" above). Both editions can run at once: their ports differ.

- **Consoles** (Xbox, PlayStation, Switch) have no "add server" button, and cannot run Tailscale.
  The usual way round is a small app that adds a server to the console's friends list; it needs the
  server to be reachable from the console's own network, which Hangar does not open for you.
- **The server follows Minecraft's newest version** each time it starts, and clients update with
  the game. If friends cannot join after a game update, press **Update** on the app.
- Settings are env vars under the app's **Environment** tab, like `GAMEMODE`, `DIFFICULTY`, and
  `ALLOW_CHEATS`; the full list is in the
  [image's documentation](https://github.com/itzg/docker-minecraft-bedrock-server). Press **Deploy
  now** after changing one.

## Settings

The server reads its settings from env vars, under the app's **Environment** tab. Change one, then
press **Deploy now** so the server starts again with it. Some useful ones:

| Env var      | What it does                                                                | Example     |
| ------------ | --------------------------------------------------------------------------- | ----------- |
| `OPS`        | Players who are operators (can use admin commands)                          | `alex,sam`  |
| `MOTD`       | The line players see in the server list                                     | `Our world` |
| `DIFFICULTY` | `peaceful`, `easy`, `normal`, or `hard`                                     | `normal`    |
| `MODE`       | The game mode for new players                                               | `survival`  |
| `WHITELIST`  | Only these players may join                                                 | `alex,sam`  |
| `MEMORY`     | How much memory the game itself uses (keep it below the app's memory limit) | `2G`        |

The full list is in the server image's
[documentation](https://docker-minecraft-server.readthedocs.io/en/latest/variables/).

## Good to know

- **The world is kept** in the app's `data` storage, with the players and the server's settings.
  It survives restarts, updates, and Hangar's own updates.
- **The game version is pinned** (`VERSION`, 26.3 at install). A world opened by a newer version
  cannot go back to an older one, so change `VERSION` deliberately.
- **Memory.** The app may use up to 3 GB. Raise the limit under **Settings** if many players join
  or you add a large world, and raise `MEMORY` with it.
- **Only one Minecraft server** can use port 25565 on the computer at a time.
