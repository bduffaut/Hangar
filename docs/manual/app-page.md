# An app's page

Every app has a page, opened from **Your apps**, its row on the home screen, or Quick open's
stopped or failed tiles. The line above its name, **Your apps / name**, leads back to the list. Its state stays in view at the top on every tab, with the buttons to **Deploy**,
**Restart** and **Stop** or **Start** it.

## Overview

How the app has been doing over the last day: **CPU and memory**, its **Public addresses** and
whether each one works, **Deploys** over the last 30 days, its **Kept folders**, and **Visitors**
when it counts them.

Each public address shows what the last real request found:

| Address state         | Meaning                                      |
| --------------------- | -------------------------------------------- |
| **Live**              | The app answered over the internet           |
| **App not answering** | The address works, but the app did not reply |
| **Not running**       | There is no running app behind this address  |
| **Points elsewhere**  | Another server answered at this address      |
| **Not reachable**     | This address did not reach Hangar            |
| **No tunnel**         | Hangar has no tunnel to the internet yet     |

## Deploys

Every deploy, newest first, with how it was started (a GitHub push, a new commit found,
deployed by hand, or a rollback). Open one to read its **Build log**. Press **Roll back** beside
an earlier version to go back to it. See
[Deploy your own code](publish-code.md#how-to-roll-back).

## Logs

Live output from the running app: what it prints, as it prints it. An app made of several parts
(from a compose file or a catalog app with a database) has a switch for each part. If the
connection drops, press **Reconnect**.

Lines that report a problem, like `[security]` or `[error]`, are marked so you can find them. When
Hangar knows a line, a note above the log says what it means. If there's a safe fix, press the
button in the note: Hangar shows what it will change, asks you first, then sets it and starts a
deploy. **Do it yourself** under the note shows the same change, to make by hand.

## Environment

Settings your app reads, like API keys.

1. Press **Add variables** (or **Edit**).
2. Press **Add variable** for each one, with its name and value.
3. Press **Save**, then **Deploy now** to apply them.

Values are encrypted on disk and hidden until you press **Show** beside one. The build gets them
as secrets. A change applies on the next deploy.

## Schedule

Commands the app runs on a schedule, and a box to run one now. See [Schedule](jobs.md).

## Visitors

Who opens the app's public addresses, counted by Umami: how many people, which pages and where they
came from. The tab shows once the app has a public address and visitor tracking is on. See
[Server settings](server-settings.md#visitors).

## Settings

Everything about how the app is built, reached and kept. See [An app's settings](app-settings.md).
