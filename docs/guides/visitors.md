# Count your visitors

See how many people open the sites you put on the internet, which pages they read, and which
sites sent them, right on each app's page in Hangar. It works for every app with a public address,
with nothing to change in your code.

Hangar does this with **Umami**, an open-source analytics app that runs on your own computer. It
sets no cookies and keeps no personal data, and nothing leaves your computer. One Umami counts
every site, however many you have.

## 1. Install Umami

An admin installs it once for the whole computer. Open **Apps**, pick **Umami**, and press
**Install Umami**.

That is all. Once it is live, Hangar:

- replaces Umami's starting password with a long random one of its own (kept in the app's
  `UMAMI_PASSWORD`, under its **Environment** tab),
- adds every app that has a public address to Umami,
- adds Umami's small script to those apps' pages as they are served.

## 2. See the numbers

Open any app with a public address and pick its **Visitors** tab:

- **People on it now**, in the last five minutes.
- **Visitors, page views, and visits** for the last 24 hours, 7 days, or 30 days, each compared
  with the period before.
- **Left after one page** (the bounce rate) and the **typical visit** length.
- A chart per hour or day, the **top pages**, and **where visitors came from**.

The tab refreshes by itself every 30 seconds. The first numbers appear a minute or so after the
first visit.

## Turn it off

- **For one app:** its **Settings** tab, **Visitor tracking**. Its numbers so far stay readable.
- **For the whole computer (admins):** **Settings → Visitors**. That page also lists every public
  app and whether it is counted, and says what is wrong if Umami is not counting.

## What is and is not counted

- Only **public addresses** are counted: visits through the private (Tailscale) address are not.
- Only **page loads**: the script runs when someone opens a page in a browser. Calls to an API,
  files, and bots are not page views.
- The script is served from your site's own address, under `/_hangar/visits/`. Nothing else of
  Umami is on the internet.
- A site that sets a strict **Content Security Policy** (with nonces or `strict-dynamic`) blocks
  the script, and is not counted. Sites that allow their own address (`'self'`) work as they are.
- Some ad blockers block analytics scripts, so the real number of visitors is a little higher.

## Umami's own console

For more (countries, browsers, devices, custom reports), an admin can open Umami itself: its
address is on its app page, and each app's **Visitors** tab links to that site in it. Sign in as
`admin` with the value of `UMAMI_PASSWORD`. If you change the password there, put the new one in
`UMAMI_PASSWORD` too, or Hangar can no longer read the numbers.

> **Who sees what.** Each person sees their own apps' numbers in Hangar. The admin who signs in to
> Umami's console sees every site on the computer.
