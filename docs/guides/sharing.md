# Share Hangar with family or a team

One Hangar can be shared. Each person has their own account and sees only their own apps, logs,
and settings; admins manage accounts but cannot see other people's apps either. Everyone can
deploy their own code and install the apps that need nothing from the computer, like Uptime Kuma
or Mealie; apps that read its folders, like Jellyfin, are an admin's to install.

## 1. Give them access to the computer

The Control Tower answers only on your Tailscale network, so the person needs to reach your
Hangar computer:

- **Same household, one Tailscale account?** Nothing to do: they sign in to Tailscale with it.
- **Their own Tailscale account?** In the Tailscale admin console, open **Machines**, choose your
  Hangar computer, and **Share** it with them
  ([how sharing works](https://tailscale.com/kb/1084/sharing)). They see only that one computer.

## 2. Invite them

1. In the dashboard, open **People**, optionally note who it is for, and press **Create invite
   link**.
2. Send them the link. It works once, for 7 days, and is shown only once.
3. They open it with Tailscale on, and choose a username and password, or continue with GitHub.

Their account then appears under **People**. To deploy their own code, they connect their own
GitHub ([Connect GitHub](github.md)).

## Good to know

- Everyone's apps run on the same computer, so invite people you trust. See
  [Security](security.md#who-can-do-what) for what members and admins can do.
- To make someone an admin, change their role under **People**.
- Forgotten password? An admin can create a reset link under **People**, or on the computer:
  `sudo hangar-admin reset-password <username>`.
- People can delete their own accounts under **Account**. Their apps go with the account; their
  kept data stays until an admin deletes it (see
  [what is kept](updating.md#what-is-kept-when-you-delete)).
