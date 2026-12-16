# Backups and moving apps

## Nightly backups

Every night, each app's kept folders and Hangar's own database are copied, deduplicated and
encrypted with restic. An app with nothing kept has nothing to back up: its code or image is enough
to make it again. Admins set backups up under **Settings → Backups**.

### How to choose where backups go

1. Open **Settings → Backups**.
2. Set **At** (the time, in the server's time zone) and **Keep** (how many daily, weekly and monthly
   copies to keep).
3. Under **Where they go**, pick one:
   - **This computer**: quick to restore, but gone if the disk fails.
   - **A drive or folder**: one of your libraries, like a USB drive.
   - **Off-site (S3)**: any S3 service. Fill in the **Address**, **Bucket**, **Folder in the
     bucket**, **Region** (only if the service asks), **Access key ID** and **Secret access key**.
   - **Another computer (SFTP)**: a NAS, a friend's server or a rented box with SSH. Fill in the
     **Computer**, **Port**, **User** and **Folder**. Hangar makes its own key for it: add the line
     it shows to that computer, as it says.
4. Press **Save**, then **Back up now** to check it works.

Everything is encrypted before it leaves the computer. Press **Show the recovery password** and keep
it somewhere safe, away from this computer: with it, restic can read the backups even if this
computer is gone.

The panel shows the last backup, the next one, the last check of the copies, and recent runs. A
failed backup sends an alert.

### How to go back to a backup

1. Open the app's **Settings → Backups**. It lists the nights its storage was copied.
2. Press **Restore** beside the night you want and confirm.

Going back replaces what the app keeps now with that night's copy.

See [Updates, backups, and removing Hangar](../guides/updating.md#nightly-backups) for what a backup
needs and how to check everything.

## Moving an app to another Hangar

Moves an app's settings, variables, jobs and kept folders to another Hangar, like a new computer.

On the old Hangar:

1. Open the app's **Settings → Move to another Hangar**.
2. Choose a **Passphrase**. You type it again on the other Hangar, and the file cannot be opened
   without it.
3. Press **Make the file**. The app pauses for a moment while each folder is copied.
4. Press **Download**. The file downloads once, within 30 minutes.

On the new Hangar:

1. Open **Apps → Bring in an app**.
2. Pick the `.hangar` file, type the passphrase, and optionally a new **Name here**.
3. Press **Bring it in**. Hangar checks the whole file first, then makes the app with its kept
   folders and starts it.

Delete the app on the old Hangar once the new one works.
