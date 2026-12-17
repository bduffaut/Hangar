# Developer tools

- **Forgejo** is your own Git server: repositories with a web page for code, issues, pull
  requests, and releases, like a private GitHub.
- **code-server** is VS Code in your browser, running on the Hangar computer.
- **IT-Tools** gathers small tools in one page: format JSON, decode a JWT, make a UUID.
- **n8n** automates tasks between services, like your own Zapier.
- **Open WebUI** is a ChatGPT-style page for the AI models you choose.

Every account can install all of them.

## Forgejo

### 1. Install it

Open **Apps**, pick **Forgejo**, and press **Install Forgejo**.

### 2. Set it up

Open the app's address on a device with Tailscale. The first page is Forgejo's setup, filled in
already:

1. Under **Server and third-party service settings**, set **Server domain** and **Forgejo base
   URL** to the app's address, so clone links point at it.
2. At the bottom, under **Administrator account settings**, create your account. Do it now: until
   then, whoever opens the page first can.
3. Press **Install Forgejo**.

### 3. Use it

- **Create a repository**, then clone it over HTTP with the address Forgejo shows. Sign in with
  your Forgejo account, or an access token from **Settings → Applications**.
- **Mirror a GitHub repository** with **New migration**, to keep a copy at home that updates by
  itself.

Cloning over SSH is off: Hangar does not publish Forgejo's SSH port. Everything is kept in the
app's `data` storage.

Your own apps in Hangar still deploy from GitHub; Forgejo is for code you keep at home.

## code-server

1. Open **Apps**, pick **code-server**, and install it.
2. Its password is made for this install: find it under the app's **Environment** tab
   (`PASSWORD`), then open the app and sign in. Change it there and press **Deploy now** to use
   your own.
3. Open a terminal (**Terminal → New Terminal**) and clone a repository into `/home/coder`.

Your code folders, settings, and extensions are kept in the app's `home` storage. Its terminal runs inside
the app's own container, with the same limits as any app: it cannot reach the rest of the
computer.

## IT-Tools

Open **Apps**, pick **IT-Tools**, and install it. There is nothing to set up: it keeps nothing,
and every tool runs in your browser.

## n8n

1. Open **Apps**, pick **n8n**, and install it.
2. Open it and create the owner account right away: until then, whoever opens it first can.
3. Build a workflow: start from a trigger (a schedule, a webhook, a new email), then add the steps.

Workflows that other services call (webhooks) need a public address: add one under the app's
**Settings**, then add `WEBHOOK_URL` with that address under **Environment** and press
**Update**. Workflows and saved credentials are kept in the app's `data` storage.

## Open WebUI

1. Open **Apps**, pick **Open WebUI**, and install it. It is a large download, and its first start
   takes a few minutes while it prepares its search over your documents.
2. Open it and create the admin account right away: the first account gets it.
3. Under **Admin Panel → Settings → Connections**, add your AI provider's address and API key
   (OpenAI, or any service with the same kind of API), or the address of an Ollama server.

New accounts wait for an admin's approval under **Admin Panel → Users**. Conversations and
documents are kept in the app's `data` storage.
