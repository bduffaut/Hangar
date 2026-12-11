# Updates, backups, and removing Hangar

Everything here runs on the Hangar computer, in a terminal or over `ssh`.

## Update Hangar

```sh
sudo hangar-update
```

It saves a backup of the database first, downloads the new version, and restarts Hangar. Your
apps keep running while it does, and accounts, settings, and data are kept. It ends with
"Maintenance complete."

To move to a specific release: `sudo HANGAR_VERSION=0.4.0 hangar-update`. Releases and what
changed in each are on [GitHub](https://github.com/bduffaut/Hangar/releases).

If Hangar does not come back after an update, `hangar-update` stops and prints the exact commands
to go back to the version you had, using the backup it just made.

## Update your apps

- **Your own code** deploys by itself on every push (or press **Deploy** on its page).
- **Ready-made apps** keep their version until you say so. When a new one is out, the app's page
  offers **Update to …**. See [New versions](apps.md#new-versions).

## Nightly backups

Admins turn these on in **Settings → Backups**. Every night at the time you pick (03:00 unless you
change it), Hangar copies its database and every app's kept folders into one encrypted backup.

- **Where:** this computer's main disk, a drive you added as a library (pick one Hangar can write
  to), or off-site to any S3-compatible service: Amazon S3, Backblaze B2, Cloudflare R2, Wasabi,
  or MinIO, or another computer over SFTP. Off-site is the one that survives losing the computer.
  For SFTP, Hangar makes its own key and shows one line to add to the other computer's
  `~/.ssh/authorized_keys`; press **Back up now** to check it works.
- **How long:** the last 7 nights, then one a week for 4 weeks, then one a month for 6 months.
  Copies share what did not change, so each night adds only what is new.
- **While it copies:** each app is paused for a moment while its folder is copied, so the copy is
  consistent. A folder on a drive is copied without pausing. The first backup copies everything,
  so a big photo library can keep an app paused for a while that first night.
- **Checks:** once a month Hangar reads part of the backup back and restores the latest database
  copy to make sure it opens. If a backup or a check fails, you get an alert.
- **Restore:** on an app's **Settings → Backups**, pick a night and press **Restore**. Hangar stops
  the app, puts its folders back as they were that night, and starts it again. Anything saved
  since that night is replaced.

**The recovery password.** Backups are encrypted with a password Hangar makes once. Press **Show
the recovery password** and keep it with your copy of `/opt/hangar/.env` (see below). Without it,
nobody can read the backups, Hangar included if this computer is lost.

Libraries themselves (your own folders, often large) are not backed up.

## Move an app to another Hangar

On an app's **Settings → Move**, type a passphrase and press **Make the file**. Hangar writes one
file with the app's settings, environment variables, jobs, and kept folders, locked with that
passphrase; the app is paused for a moment while each folder is copied. On the other Hangar, open
**Apps → Bring in an app**, pick the file, and type the passphrase. Drives, ports on the computer,
USB devices, backups, and deploy history stay behind.

## What a backup needs

Hangar's state is in three places. Back up all three, and keep the copies off the computer:

1. **The database**: accounts, projects, settings, and encrypted environment variables and tokens.
2. **`/opt/hangar/.env`**: it holds the key that decrypts those variables and tokens. A database
   backup without it cannot be read. Keep it somewhere private, like a password manager.
3. **Your apps' kept folders**: photos, documents, a password vault, an app's own database.

Your code is on GitHub, and Hangar can rebuild it at any time, so built images need no backup.
Libraries are your own folders: back them up as you already do.

### The database

Hangar keeps a database backup from before each update (the three newest) and each reinstall in
`/opt/hangar/backups`. To make one any time:

```sh
sudo docker exec hangar-db pg_dump -U hangar hangar | gzip > hangar-backup.sql.gz
sudo cp /opt/hangar/.env hangar-env.backup
```

### Kept folders

[Nightly backups](#nightly-backups) cover these. To copy one by hand as well:

1. List them: `sudo docker volume ls --filter name=hangar-data-`. Each is named
   `hangar-data-<app>-<folder>`, like `hangar-data-vaultwarden-data`.
2. Stop the app on its page (**Stop**), so nothing writes while you copy.
3. Copy the folder into an archive in the current folder:

   ```sh
   sudo docker run --rm -v hangar-data-vaultwarden-data:/data:ro -v "$PWD":/backup alpine \
     tar czf /backup/vaultwarden-data.tar.gz -C /data .
   ```

4. Start the app again (**Start**).

Folders an admin put on another drive are ordinary folders on that drive, under the folder set
aside for apps: copy them like any other folder. Many apps also have an export of their own
(like Vaultwarden's **Export vault**), which is often the simplest
backup.

## What is kept when you delete

| You delete                                  | What goes                                                                   | What stays                                                                                       |
| ------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| **An app or project** (its **Settings**)    | Its containers, images, deployments, logs, and environment variables        | Its kept folders, unless you tick **Also delete its kept folders**. Libraries are never touched. |
| **An account** (**People**, or **Account**) | The account and all its projects, as above                                  | Their kept folders. An admin can delete them under **Settings → Storage → Kept data**.           |
| **Hangar** (`sudo hangar-uninstall`)        | Hangar and every app it runs; the rest only if you say yes to each question | Kept folders, libraries, Docker, Tailscale, and containers Hangar did not create                 |

Kept folders let you reinstall an app with the same name, in the same account, and find everything
where you left it, passwords included.

## Check everything

```sh
sudo hangar-doctor
```

It checks Docker, Hangar's containers, Tailscale, the HTTPS address, apps' private `https://`
addresses, the tunnel, and free disk, and says what to do about anything wrong. It changes
nothing. "All clear." means every check passed.

## Remove Hangar

```sh
sudo hangar-uninstall
```

It stops Hangar and the apps it deployed, then asks separately before deleting:

1. the database (projects, deployments, settings, encrypted environment variables),
2. the app images Hangar built,
3. `/opt/hangar`, with the secrets file and database backups (only if you deleted the database:
   a kept database needs it).

Containers Hangar did not create are not touched. Apps' kept folders stay; to delete them too,
run `sudo docker volume ls --filter name=hangar-data-` and remove the ones you no longer want with
`sudo docker volume rm <name>`. Tailscale stays installed, since other things may use it: remove it
with `sudo apt-get remove tailscale`.
