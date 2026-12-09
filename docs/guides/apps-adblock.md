# Ad blocking for all your devices

Block ads, trackers, and malware on your phone, laptop, and TV at once, with nothing to install on
them. **AdGuard Home** runs on the Hangar computer and answers your devices' DNS lookups (turning
`example.com` into an address), refusing the ones for ads, trackers, and malware. Once your tailnet
points its DNS at it, every device with Tailscale on uses it.

You need:

- An admin account in Hangar: AdGuard Home takes port 53 of the computer, so an admin installs it.
- Access to your [Tailscale admin console](https://login.tailscale.com/admin/dns), to change your
  tailnet's DNS.

## 1. Install it

Open **Apps**, pick **AdGuard Home**, and press **Install AdGuard Home**. It answers DNS on port
53 of the computer's Tailscale address, so nothing on your home network or the internet can use
it.

![Installing AdGuard Home: DNS on port 53 of the computer's Tailscale address](../images/guides/install-adguard-home.png)

## 2. Set it up

Open the app's address and follow its setup:

1. Under **Admin Web Interface**, set the port to **3000**, not 80. Hangar reaches the app on
   3000, so another port makes its address stop working.
2. Keep **DNS server** on port 53.
3. Create your account.

## 3. Point your tailnet at it

1. In the [Tailscale admin console](https://login.tailscale.com/admin/dns), open **DNS**.
2. Under **Nameservers**, add a custom nameserver: the Hangar computer's Tailscale address
   (`100.x.y.z`, shown on its line under **Machines**).
3. Turn on **Override DNS servers**.

Browse on any device with Tailscale on, then open AdGuard Home's **Query Log**: each lookup is
there, and blocked ones are in red. Add more block lists under **Filters**.

> **When the Hangar computer is off,** devices using it for DNS cannot look anything up while
> Tailscale is on. Add a second nameserver (such as `1.1.1.1`) after it in Tailscale's DNS page
> if you want a fallback, knowing lookups that go there are not filtered.

## 4. Check that it works

- On a phone with Tailscale on, open a news site you know shows ads: most are gone, and the page
  loads faster.
- AdGuard Home's **Dashboard** counts the lookups it blocked today, per device.

## Allow a site it blocks

Some links (shopping deals, email tracking links) stop working when their tracker is blocked. Open
AdGuard Home's **Query Log**, find the blocked name, and press **Unblock**. To turn blocking off for
a while, use **Disable protection** at the top of its dashboard.

## Turn it off

In the Tailscale admin console, under **DNS**, remove the Hangar computer's address from
**Nameservers** (or turn off **Override DNS servers**). Devices go back to their usual DNS within a
minute. Then stop or delete the app in Hangar.
