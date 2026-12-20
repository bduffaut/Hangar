# The command line and hangar.yml

Everything in the dashboard can also be done from a terminal on the server, or from your laptop
over SSH. SSH is how Hangar knows it's you: there is no other port or password, and whoever can run
these commands is treated as the first admin.

```sh
ssh you@server sudo hangar status
```

## The `hangar` command

| Command                                       | What it does                                                                                                                 |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `hangar status`                               | Every app and module, and whether it is running.                                                                             |
| `hangar deploy <app>`                         | Builds the latest commit and follows the log until it is live. `--sha <sha>` deploys one commit; `--detach` returns at once. |
| `hangar logs <app>`                           | What the app is printing. `-f` keeps following, `--build` shows the latest build log, `--part <name>` picks a part.          |
| `hangar exec <app> -- <command>`              | Runs a command inside the app, like `hangar exec web -- ls /data`.                                                           |
| `hangar history <app>`                        | The app's recent deploys.                                                                                                    |
| `hangar config show`                          | `hangar.yml` as Hangar would write it now.                                                                                   |
| `hangar config edit`                          | Opens the file in your editor, checks it and applies it.                                                                     |
| `hangar config validate`                      | Checks the file without changing anything.                                                                                   |
| `hangar config plan`                          | What applying the file would change.                                                                                         |
| `hangar config apply`                         | Applies the file now, instead of within a minute.                                                                            |
| `hangar config history`                       | When the file changed, where from, and what changed.                                                                         |
| `hangar modules`                              | The installed modules and whether each is on.                                                                                |
| `hangar modules enable <id>` / `disable <id>` | Turns a module on or off.                                                                                                    |
| `hangar radar sweep`                          | Looks for weak spots now. Exits with 1 while anything serious is open.                                                       |
| `hangar version`                              | The version of Hangar this server runs.                                                                                      |

## The other commands

| Command                                        | What it does                                                                |
| ---------------------------------------------- | --------------------------------------------------------------------------- |
| `hangar-update`                                | Updates Hangar. Backs up the database first; apps keep running.             |
| `hangar-doctor`                                | Checks the server and Hangar and says what is wrong.                        |
| `hangar-tailscale`                             | Sets up or repairs Tailscale, and HTTPS on the private addresses.           |
| `hangar-uninstall`                             | Removes Hangar.                                                             |
| `hangar-admin issue-setup-code`                | A new one-time setup code, before the first account exists.                 |
| `hangar-admin reset-password <username>`       | Sets a new password and signs that account out everywhere.                  |
| `hangar-admin set-lan-ip <address>`            | Changes the address devices use, if the server's IP changed.                |
| `hangar-admin set-https <mode> [--staging]`    | How public addresses get HTTPS: `tailscale`, `acme`, `cloudflare` or `off`. |
| `hangar-admin install-app <id> <owner> [name]` | Installs a catalog app for an account and starts it.                        |
| `hangar-admin library add <name> <path>`       | Adds a folder of the computer as a library (`--writable` to allow writing). |
| `hangar-admin library list`                    | The libraries apps may use.                                                 |

Run each with `sudo`.

## hangar.yml

Everything you set up in the dashboard is also written to `/opt/hangar/config/hangar.yml`: every
app and how it runs, your domains, how HTTPS is served, and which modules are on. You can ignore it
and use the dashboard, or edit it, keep it in git and copy it to a new server. Both stay in step: a
change in the dashboard rewrites the file a moment later, and an edit to the file is checked and
applied within a minute.

### How to change something in the file

The easiest way is in the browser: **Settings**, then **Configuration**. See
[Configuration](server-settings.md#configuration). On the server itself:

1. Run `sudo hangar config edit`. The file opens in your editor.
2. Make the change and save.
3. Hangar checks it. A mistake is never applied: it names the line, the last good file keeps
   running, and the dashboard shows an alert.

Type a variable's value in plain text and Hangar encrypts it on the next apply, replacing it with
`sealed:v1.…`. A sealed value only opens on the server that sealed it, so the file is safe to commit.
The last 20 versions of the file are kept beside it in `history/`.

### What an app can say

| Key            | What it does                                                                              |
| -------------- | ----------------------------------------------------------------------------------------- |
| `source`       | Built from a repository: `{ repo, branch }`.                                              |
| `image`        | A ready-made image, like `ghcr.io/me/app:1.2`.                                            |
| `catalog`      | An app from the catalog, by id.                                                           |
| `owner`        | The account it belongs to. The first admin when left out.                                 |
| `team`         | The team it is shared with, by name.                                                      |
| `state`        | `running` or `stopped`.                                                                   |
| `domains`      | Its public addresses.                                                                     |
| `env`          | Its variables.                                                                            |
| `volumes`      | Its kept folders.                                                                         |
| `libraries`    | Folders on the computer it may read. Admins only.                                         |
| `addons`       | Databases beside it: `postgres`, `mysql`, `redis`, `mongodb`.                             |
| `privateHttps` | Its private `https://` address on Tailscale.                                              |
| `previews`     | Pull request previews.                                                                    |
| `visitors`     | Visitor tracking.                                                                         |
| `advanced`     | Port, memory, CPUs, restart, health check, build and start commands, strategy and copies. |

The full reference, with an example file, is in
[Your server in one file](../guides/config.md).
