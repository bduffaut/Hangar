# Passwords with Vaultwarden

**Vaultwarden** is a password manager you run yourself. It works with the Bitwarden apps and
browser extensions, so your phone and laptop fill in passwords, cards, and notes from a vault kept
encrypted on the Hangar computer instead of someone else's servers. Every account can install it.

## What you need first: HTTPS

The Bitwarden apps and the web vault refuse to work on a page that is not `https://`. Hangar gives
Vaultwarden a private `https://` address on your Tailscale name, with a certificate Tailscale makes
and renews. Only your own devices can open it. For that, turn on **HTTPS Certificates** for your
tailnet once:

1. Open [Tailscale's DNS page](https://login.tailscale.com/admin/dns) and turn on **HTTPS
   Certificates**.
2. On the Hangar computer, run `sudo hangar-tailscale`. The Control Tower then moves to `https://`
   too.

Until this is done, Vaultwarden's install page says so and cannot be pressed.

## 1. Install it

Open **Apps**, pick **Vaultwarden**, and press **Install Vaultwarden**.

![Installing Vaultwarden: it needs a private https:// address, which Hangar turns on](../images/guides/install-vaultwarden.png)
Hangar turns on its private
`https://` address as it installs. The app's page shows the address: it looks like
`https://your-computer.your-tailnet.ts.net:8401`. Copy it.

## 2. Create your account

Open the address on a device with Tailscale on and create your account. Until you close sign-ups
(step 4), anyone who can open the address can make one, so do this right after installing.

## 3. Connect your phone and browser

1. Install **Bitwarden** on your phone, and the Bitwarden extension in your browser.
2. On the sign-in screen, choose **self-hosted** (the gear icon, or "Logging in on") and enter the
   address from step 1.
3. Sign in with the account you made. Turn on Tailscale on the phone, at home and away: the vault
   is only reachable through it.

## 4. Close sign-ups

When your household has its accounts, stop new ones. Open the app's **Environment** tab in Hangar,
add `SIGNUPS_ALLOWED` with the value `false`, and press **Update**. The admin page at
`<address>/admin` opens with `ADMIN_TOKEN`, which is in the same tab; use it to invite people later.

## Good to know

- **Your vault is kept in the app's `data` storage**, which survives updates. Hangar does not back
  it up yet: export your vault now and then (Bitwarden's **Export vault**), and keep the file
  somewhere safe and encrypted. A forgotten master password cannot be recovered, by you or by
  Hangar.
- **Its address** is under the app's **Settings → Private https:// address**, with a copy button. The
  switch is fixed on for Vaultwarden, because it cannot work without it.

  ![The Private https:// address panel on Vaultwarden's settings](../images/guides/vaultwarden-address.png)

- **Other apps** can have an `https://` address too: see [Install apps](apps.md#a-private-https-address).
