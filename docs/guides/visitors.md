# Count your visitors

See how many people open the sites you put on the internet, which pages they read, and which
sites sent them, right on each app's page in Hangar. It works for every app with a public address,
with nothing to change in your code.

Hangar does this with **Umami**, an open-source analytics app that runs on your own computer. It
sets no cookies and keeps no personal data, and nothing leaves your computer. One Umami counts
every site, however many you have.

You need:

- An admin account in Hangar, to install Umami once for the whole computer.
- At least one app with a public address ([Put your apps on the internet](go-public.md)).

## 1. Install Umami

Open **Apps**, pick **Umami**, and press **Install Umami**. It runs as two parts, the app and its
own database, and takes a minute or two to start the first time.

That is all. Once it is live, Hangar:

1. replaces Umami's well-known starting password with a long random one (kept in the app's
   `UMAMI_PASSWORD`, under its **Environment** tab),
2. adds every app that has a public address to Umami, as a website of its own,
3. adds Umami's small script to those apps' pages as they are served.

Hangar repeats steps 2 and 3 every minute, so apps you publish later are counted without anything
to do.

## 2. See the numbers

Open any app with a public address and pick its **Visitors** tab:

- **People on it now**, in the last five minutes.
- **Visitors, page views, and visits** for the last 24 hours, 7 days, or 30 days, each compared
  with the period before.
- **Left after one page** (the bounce rate) and the **typical visit** length.
- A chart per hour or day, the **top pages**, and **where visitors came from**.

The tab refreshes by itself every 30 seconds. The first numbers appear a minute or so after the
first visit. To check it works, open the app's public address on your phone (with Wi-Fi off, or
from a browser without an ad blocker), then watch **People on it now**.

## How it works

When someone opens a page at a public address, the request passes through Hangar's proxy on its
way to your app. On the way back, the proxy adds one line, a `<script>` tag, just before the
page's `</head>`. The visitor's browser runs that script, which tells Umami that the page was
opened.

- The script and the visits go to your site's own address, under `/_hangar/visits/`. The proxy
  passes those two paths to Umami; nothing else of Umami is on the internet.
- Your app is not changed: the tag is added to each page as it is served, not to your code or
  your files.
- Hangar reads the numbers from Umami for you, so nobody needs Umami's console to see their own.

## What is and is not counted

- Only **public addresses** are counted. Visits through the private (Tailscale) address are not.
- Only **page loads** in a browser. Calls to an API, files, and most bots are not page views.
- A site that sets a strict **Content Security Policy** (with nonces or `strict-dynamic`) blocks
  the script, and is not counted. Sites that allow their own address (`'self'`) work as they are.
- Pages larger than 4 MB are passed through as they are, without the script.
- Some ad blockers block analytics scripts, so the real number of visitors is a little higher.

## Turn it off

- **For one app:** its **Settings** tab, **Visitor tracking**. Its numbers so far stay readable.
- **For the whole computer (admins):** **Settings → Visitors**. That page also lists every public
  app and whether it is counted.

Deleting Umami stops the counting everywhere until another one is installed.

## If the numbers do not appear

The **Visitors** tab says why an app is not counted. The usual reasons:

| It says                                         | What to do                                                                                     |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| "It has no public address"                      | Add one under the app's **Settings → Public addresses**.                                       |
| "Hangar is adding it to Umami"                  | Wait a minute.                                                                                 |
| "Umami is not counting right now"               | An admin opens **Settings → Visitors**, which says what is wrong (not running, not answering). |
| "The proxy has not loaded visitor tracking yet" | Run `sudo hangar-update` on the computer; coming from 0.4.0 or older, run it twice.            |

If Hangar says it **cannot sign in to Umami**, someone changed Umami's admin password in its own
console. Put the new password in the Umami app's `UMAMI_PASSWORD` (under **Environment**, then
**Edit** and **Save**).

## Umami's own console

For more (countries, browsers, devices, custom reports), an admin can open Umami itself: its
address is on its app page, and each app's **Visitors** tab links to that site in it. Sign in as
`admin` with the value of `UMAMI_PASSWORD`. If you change the password there, put the new one in
`UMAMI_PASSWORD` too, or Hangar can no longer read the numbers.

> **Who sees what.** Each person sees their own apps' numbers in Hangar. The admin who signs in to
> Umami's console sees every site on the computer: names, public addresses, and visits. Nothing
> private about the visitors is kept.
