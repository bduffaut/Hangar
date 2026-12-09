# Notes, bookmarks, and reading

Apps for what you write, save, and read:

- **Memos** is a quick notebook: short notes in Markdown on a timeline, as fast as a tweet.
- **Trilium Notes** keeps long notes in a tree, with links, code, and search: course notes or a
  personal wiki.
- **linkding** saves your bookmarks with tags and notes, and finds them from any browser.
- **FreshRSS** follows the sites and blogs you like and shows their new articles in one list.
- **Homebox** is an inventory of your things: where each is, its receipt, and its warranty.

Every account can install all of them. Each keeps its content in the app's `data` storage, which
survives restarts and updates.

## Memos

1. Open **Apps**, pick **Memos**, and install it.
2. Open it and sign up right away: the first account becomes its admin.
3. If only you will use it, turn off sign-ups under **Settings**.

On your phone, open the app's address in the browser and add it to the home screen.

## Trilium Notes

1. Open **Apps**, pick **Trilium Notes**, and install it.
2. Open it, choose a new document, and set its password right away: until then, whoever opens it
   first can.
3. To use the desktop app as well, choose **I have a server** in it and enter the app's address:
   notes sync both ways.

## linkding

1. Open **Apps**, pick **linkding**, and install it. Its admin account is made while it installs.
2. Find the password under the app's **Environment** tab (`LD_SUPERUSER_PASSWORD`), open the
   app, and sign in as `admin`.
3. Install the linkding extension for your browser (**Settings → Integrations**) to save the page
   you are on with one click.

## FreshRSS

1. Open **Apps**, pick **FreshRSS**, and install it.
2. Open it and follow its setup right away: keep **SQLite** as the database and create your
   account.
3. Add a feed with the **+** button, or import your list from another reader (an OPML file).

It checks for new articles twice an hour. Phone apps such as Readrops or NetNewsWire can read from
it: turn on API access under **Settings → Authentication** and set an API password in your
profile.

## Homebox

1. Open **Apps**, pick **Homebox**, and install it.
2. Open it and register your account right away.
3. Add locations (rooms, boxes), then items with photos, receipts, and warranty dates.

Once your household has accounts, close sign-ups: add `HBOX_OPTIONS_ALLOW_REGISTRATION` with the
value `false` under the app's **Environment**, and press **Update**.
