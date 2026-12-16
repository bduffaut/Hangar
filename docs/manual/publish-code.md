# Publish your own code

Hangar builds and runs code from your GitHub repositories, and gives each app its own address. A
project is one app from one repository branch. Connect GitHub first: see
[Connect GitHub](../guides/github.md).

## How to publish a repository

The quick way:

1. Open **Publish**. It lists the repositories Hangar may see.
2. Find yours with **Find a repository** and press **Publish**.

Hangar picks the defaults, builds the latest commit and opens the app's page.

The way with every option, from **New project**:

1. Under **Repository**, **Pick from GitHub** or paste the **Repository address**, and choose the
   **Branch**.
2. Under **Name and addresses**, set the **Project name**. It becomes its address on your network:
   a project called `blog` answers at `blog.<your address>`. Add an address **On the internet** if
   public access is set up.
3. Under **Build and run**, press **Show options** to set a **Root directory** (for a repository
   with several apps), the **Port**, the **Memory limit (MB)** and **New commits** (below).
4. Add any **Environment variables** it needs.
5. Press **Create and deploy**. The **Flight plan** beside the form shows what will be made.

## How Hangar builds your code

With a `Dockerfile` in the root directory, Hangar uses it. Without one, it detects the framework
(Node, Python, Go, static sites and others) and builds it the usual way. To change the build or
start command, set them under the app's **Settings → Advanced**.

## How to start from a template

1. Open **Publish** and pick one under **Start something new**.
2. Name the repository, and choose **Private repository** if only you should see the code.
3. Press **Make and deploy**. Hangar makes the repository in your GitHub with a small working app
   and deploys it.

## How new commits deploy

Choose under **New commits**, when creating the project or later in its **Settings**:

- **Check for new commits**: Hangar looks at the branch every minute and deploys new commits.
  This is the default.
- **GitHub webhook**: GitHub tells Hangar about each push, so deploys start at once. Needs public
  access to be set up. The **GitHub webhook** panel in **Settings** shows the **Payload URL** and
  **Secret** to add in the repository's settings on GitHub, under Webhooks, with content type
  `application/json` and the push and pull request events.
- **Only by hand**: nothing deploys until you press **Deploy**.

## How to deploy, restart, stop and start

From the buttons at the top of the app's page:

- **Deploy** builds and deploys the latest commit now. For an image app it reads **Update**.
- **Restart** restarts the running version without building.
- **Stop** stops the app and its status becomes **Parked**. Visitors see a "not running" page
  until you press **Start**. Its storage stays.

## How to roll back

1. Open the app's **Deployments** tab.
2. Find the version you want and press **Roll back**.

Every successful deployment keeps its image, so rolling back restarts that version in seconds
without building. New commits still deploy afterwards unless you set **New commits** to **Only by
hand**.

## How to read a build log

Open a deployment from the **Deployments** tab. The **Flight Recorder** shows its build log, live
while it builds. **Copy log** and **Download** keep a copy. The **Tail number** is the short commit
ID. When a deploy is **Grounded**, the page says which step failed and what to try; see also
[Troubleshooting](../guides/troubleshooting.md#a-deploy-failed).

## How to delete a project

Open its **Settings**, scroll to **Delete project**, type the project's name and confirm. This
stops the app and deletes its containers, images, deployments, logs and environment variables. It
cannot be undone. Only the app's owner can delete it.
