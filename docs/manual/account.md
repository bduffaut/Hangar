# Your account

Open your account from the foot of the menu (on a phone, from the top bar). Everything here is about you alone: how
you sign in, what you may use, where your alerts go and how the dashboard looks.

## Change your password

1. Under **Password**, type your current password and a new one of at least 10 characters.
2. Press **Change password**.

Every other browser signed in as you is signed out. If you joined with GitHub and have no password
yet, the panel offers **Set password** instead, so you can also sign in without GitHub.

Forgot it? An admin can send you a reset link from **People**, or run
`sudo hangar-admin reset-password <username>` on the server.

## Connect GitHub

Your GitHub connection is used only for your own apps. You need it for private repositories and for
picking repositories from a list.

1. Under **GitHub**, press **Connect with GitHub** and confirm on GitHub.
2. Press **Choose repositories** and pick the ones Hangar may see, your organizations' included.
   Hangar can read them but never change them.

If Sign in with GitHub is not set up on this server, paste a personal access token instead and press
**Save token**. With Sign in with GitHub set up, **Use a token instead** shows the same box. **Disconnect** removes the connection; apps already built keep running, but new deploys of
private repositories fail until you connect again.

## See your limits

If an admin gave your account limits, **What your account can use** shows them next to what you use
now: memory, apps and storage. With no limits the panel stays hidden. An app that would go over a
limit is refused with a message that says which one.

## Choose where your alerts go

Alerts always show under the bell. Under **Where alerts go**, add a link to also get them on your
phone or in a chat. See [Alerts and notifications](alerts.md) for the kinds of link and which alerts
reach you.

## Light or dark

Under **Appearance**, pick **Dark**, **Light** or **Match system**. **Density** is **Comfortable**
by default; **Compact** fits more on the screen and keeps text the same size. Both choices are kept
for this browser.

## Sign out everywhere

Lost a phone, or signed in on a shared computer? Press **Sign out everywhere** and confirm. Every
browser signed in as you, this one too, has to sign in again.

## Delete your account

1. Type your username in the box under **Delete account**.
2. Press **Delete my account** and confirm.

This deletes your account and every app you own, with its data. It cannot be undone, so take a
[backup](backups-and-moves.md) of anything you want to keep first. The last admin cannot delete
their own account: make someone else an admin first.
