# Connect GitHub

Hangar needs to read your repositories to build them. There are two ways to connect, and both
give Hangar **read-only** access to the repositories you choose. Each person connects their own
GitHub, used only for their own apps.

- **Sign in with GitHub** is easiest when several people share the Hangar, or if you would rather
  not manage tokens. An admin sets it up once.
- **A personal access token** takes two minutes and needs no setup by an admin. **Set up
  Hangar** asks for one.

Public repositories need neither: see [Public repositories](#public-repositories).

## Sign in with GitHub

An admin sets this up once:

1. Open **People → Sign in with GitHub** and press **Set up on GitHub**.
2. GitHub asks you to confirm a new GitHub App that belongs to you. Confirm it, and GitHub sends
   you back to Hangar.

After that, each person:

1. Opens **Account** and presses **Connect with GitHub**.
2. Presses **Choose repositories** and picks which repositories Hangar may see. Include the
   repositories of apps you already have.

The sign-in page then also offers **Sign in with GitHub**, for accounts that already exist. The
app asks GitHub for read access to code and metadata, and permission to add webhooks.

## A personal access token

1. On GitHub, open **Settings → Developer settings → Personal access tokens → Fine-grained
   tokens**, and press **Generate new token**.
2. Choose the repositories Hangar should see.
3. Under **Repository permissions**, set **Contents** to _Read-only_ (Metadata is added
   automatically). Add **Webhooks: Read and write** if you want Hangar to set up instant deploys.
4. Generate it and copy it.
5. In Hangar, open **Account → Use a token instead** and paste it.

Tokens are encrypted on your Hangar computer and never shown again. Fine-grained tokens expire:
when yours does, deploys of private repositories fail with "Hangar could not download this
commit". Make a new one and paste it the same way.

## How you know it works

**Add an app → Deploy from GitHub** lists your repositories. A repository missing from the list is not shared with Hangar:
press **Choose repositories on GitHub** (or add it to your token) and come back.

## Public repositories

Public repositories deploy without any GitHub connection. Open **Add an app → Advanced → Set up
by hand** and paste the repository's address, like `https://github.com/you/app`.
