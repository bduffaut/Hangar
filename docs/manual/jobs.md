# Schedule

An app can run commands on a schedule, like a nightly cleanup or a weekly report, and you can run a
one-off command, like a database migration. Each runs in a fresh copy of the live app, with its
variables, storage and databases, and goes away when it finishes.

## How to run a command once

1. Open the app's **Schedule** tab.
2. Type the command under **Run a command**, like `npm run migrate`.
3. Press **Run**. Its output shows as it runs. **Stop** ends it early.

## How to schedule a command

1. On the **Schedule** tab, press **Add a scheduled command**.
2. Give it a **Name**: lowercase letters, numbers and dashes.
3. Type the **Command**. It runs with `sh -c` in the app's image, so pipes and `&&` work.
4. Pick **When**: every 15 minutes, every hour, every day at 03:00, every Monday at 09:00, the 1st
   of each month, or **Custom**. Custom takes five fields, `minute hour day month weekday`, like
   `30 3 * * *` for 03:30 every day. Times are in the server's time zone.
5. Set **Stop it after (minutes)** so a stuck command cannot run forever.
6. Press **Save**.

The command shows its **Next** run. Turn it off with its **On** switch to pause it without deleting it.
**Run now** runs it at once, outside its schedule.

## How to read past runs

**Recent runs** lists each run as **Running**, **Finished**, **Failed** or **Stopped**, with how it
started (on schedule, by hand, or from the command box) and its exit code. Open one to read what it
printed. Only the end of a long output is kept.

A scheduled command that fails sends an alert. A stopped app skips them.

## How to delete a scheduled command

Press **Delete** on it and confirm. It stops running and its past runs are deleted.
