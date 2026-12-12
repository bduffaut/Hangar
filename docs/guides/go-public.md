# Put your apps on the internet

Every app answers on your Tailscale network as soon as it is deployed. To let anyone visit it at
your own domain, like `blog.example.com`, connect a **Cloudflare Tunnel**. It is free, needs no
router changes, and keeps your home IP address private.

Only the apps you give a public address are public. The Control Tower never is: Hangar refuses
dashboard requests that arrive through the tunnel.

## What you need

- **A domain, added to a free Cloudflare account** (Cloudflare manages its DNS). Any registrar
  works; Cloudflare's
  [guide](https://developers.cloudflare.com/fundamentals/manage-domains/add-site/) shows how to
  move DNS over. Moving DNS can take a few hours to take effect.
- **An admin account in Hangar**, to set up the tunnel and the domain. After that, everyone can
  give their own apps addresses.

## 1. Create the tunnel

1. In the Cloudflare dashboard, open **Zero Trust → Networks → Tunnels** and press **Create a
   tunnel**. Choose **Cloudflared**, and name it `hangar`.
2. On the next page, Cloudflare shows install commands. **Do not run them.** Copy only the long
   token that follows `--token`.
3. In Hangar, open **Settings → Public access**, paste the token under **1. Connect a tunnel**,
   and press **Save token**. Hangar runs the tunnel for you, in its own container
   (`hangar-tunnel`).

A minute later, the tunnel shows as **Healthy** in Cloudflare, and **Connected** in Hangar.

## 2. Send your domain through the tunnel

Back in Cloudflare, open the tunnel and add a public hostname (the tab is called **Public
Hostname**, or **Published application routes** in newer dashboards):

| Field     | Value                        |
| --------- | ---------------------------- |
| Subdomain | `*`                          |
| Domain    | your domain                  |
| Service   | `HTTP` · `hangar-proxy:8081` |

The `*` sends every name under the domain to Hangar, which then routes each one to the right app.
So you do this once per domain, not once per app.

If you also want an app on the bare domain (`example.com`), add a second hostname with an empty
subdomain and the same service.

## 3. Tell Hangar about the domain

In **Settings → Public access**, under **2. Add your domains**, add the domain (`example.com`,
without `https://`) and press **Check**. Hangar asks the internet for a test address under it and
confirms that it reaches your computer. You can add several domains; the first is the default for
new apps.

## 4. Give an app an address

Open the app, then **Settings → Public addresses**. New apps get `<name>.<your domain>` by
default; you can choose any name under your domains, or the domain itself. Press **Save
addresses**: changes apply right away, without a deploy. Ready-made apps can also get one while
installing, with **Also put it on the internet**.

Within a minute, the app's page shows what a real request from the internet found for each
address:

| It shows              | Means                                        | What to do                                                                               |
| --------------------- | -------------------------------------------- | ---------------------------------------------------------------------------------------- |
| **Live**              | Your app answered over the internet          | Nothing. It works.                                                                       |
| **No tunnel**         | Hangar has no tunnel yet                     | Do step 1.                                                                               |
| **Not reachable**     | The address did not reach Hangar             | Check the `*` hostname in step 2, and that the domain's DNS is on Cloudflare.            |
| **Points elsewhere**  | Another server answered                      | An older DNS record or another tunnel has this name. Remove it in Cloudflare's DNS page. |
| **Not running**       | No running app is behind this address        | Start or deploy the app.                                                                 |
| **App not answering** | The address works, but the app did not reply | Open its **Radio** tab to see what it prints. See [Troubleshooting](troubleshooting.md). |

## Instant deploys from GitHub

With a domain set up, GitHub can tell Hangar about pushes straight away, instead of Hangar
checking every minute.

1. Open the app's **Settings**, set **New commits** to **GitHub webhook**, and save.
2. The **GitHub webhook** panel shows a payload URL (on `hooks.<your default domain>`) and a
   secret.
3. On GitHub, open the repository's **Settings → Webhooks**. When your GitHub connection may add
   webhooks, Hangar has already added it there. Otherwise press **Add webhook**, paste the URL and
   the secret, choose content type `application/json`, and pick **Pushes** and **Pull requests**.

Only signed GitHub requests are accepted. GitHub's **Recent Deliveries** tab on the webhook shows
whether each push reached Hangar.

### A preview for each pull request

With the webhook set, turn on **Pull request previews** in the app's Settings. Each pull request
opened from a branch of the same repository gets an app of its own, named `<app>-pr-<number>`,
with the app's settings and environment variables, fresh storage, and its own address. A new push
to the branch deploys it again, and closing the pull request removes it with its data. Pull
requests from forks never get a preview, since their code would run with your environment
variables. A webhook added before previews existed needs **Pull requests** ticked under its
events.

## On a server the internet can reach

A VPS or a computer with its own public address doesn't need the tunnel: Hangar can get a
certificate for each public address from Let's Encrypt and answer on port 443 itself. See
[HTTPS with Let's Encrypt](config.md#https-with-lets-encrypt).

## Before you publish

- **Set an app up first.** Many apps make whoever opens them first their admin. Create your account
  on the private address, then add a public one.
- **A public app is open to everyone.** Give it its own login if it holds anything private. Media
  servers and photo libraries are usually best left private: Tailscale already reaches them from
  anywhere.
- **Want to know who visits?** [Count your visitors](visitors.md) with Umami.
