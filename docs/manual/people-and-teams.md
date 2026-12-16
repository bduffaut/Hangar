# Copies, teams and people

## Copies of an app

An app can run several copies of the same version behind its one address, so one can stop without
visitors noticing.

1. Open the app's **Settings → Advanced**.
2. Set **Copies**, from 1 to 8, and press **Save advanced settings**. It changes right away,
   without a deploy.
3. Set a **Health check path** too, so a copy that stops answering gets no visitors until it
   recovers.

Copies suit a web app that keeps nothing on its own disk. Hangar runs one copy, and says why, for an
app with kept folders, ports on the computer, a USB device, or one that is not a web page. Logs and
the command box use the first copy; CPU and memory add all the copies together. In `hangar.yml`
this is `advanced.replicas`.

## People

Everyone signs in with their own account and sees their own apps, plus any their team shares with
them. Each account can run code on the server, so invite only people you trust. **People** is for
admins.

### How to invite someone

1. Open **People**, type who it is for (optional), and press **Create invite link**.
2. Send them the link. It works once, for 7 days, and is shown only once.
3. They open it, choose a username and password (or continue with GitHub), and they are in.

They need to be able to reach the Control Tower's address, usually by joining your Tailscale
network: see [Share Hangar with family or a team](../guides/sharing.md).

### Roles

**Admins** also manage accounts, teams and server settings. **Members** manage their own apps.
Nobody sees anyone else's apps unless they are shared with a team, admins included.

### How to reset someone's password

On their row in **People**, press **Reset link** and send them the link. It works once, for 7 days.
From the server's command line, `sudo hangar-admin reset-password <username>` does the same.

### Limits

Under **Limits for new members**, set how much memory, how many apps and how much storage each
member account may use. Admins have no limits. Change one person's limits from their row. Each
person sees what they use under **Account**.

### How to invite a class

**Invite a class** takes one name per line and makes a link for each person, with the limits you
set. **Everyone's apps** then shows every account and what each uses: names and states only, never
anyone's code, logs or variables.

### Sign in with GitHub

**Sign in with GitHub** on the **People** page sets up a GitHub App, so people can sign in with
GitHub and pick repositories from a list instead of making tokens. Only people with an account or
an invite can get in. See [Connect GitHub](../guides/github.md).

## Sharing an app with a team

People on a team use the apps shared with it as if they were their own: deploy, change settings,
read logs and see variables. Only an app's owner can delete it, move it or choose its team.

1. An admin opens **People**, and under **Teams** types a **Team name**, picks the **Members** and
   presses **Make team**.
2. The app's owner opens the app's **Settings → Team** and picks the team under **Share with a
   team**. It saves at once.

Shared apps show whose they are, like "Ben's app, shared with Family". Deleting a team gives its
apps back to their owners and deletes nothing. In `hangar.yml` this is `team: Family` on the app.
