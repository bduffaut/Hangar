# Pull request previews

With previews on, each pull request opened from a branch of the app's own repository gets an app of
its own, so you can try a change before you merge it.

- It is built from the pull request's branch, with this app's settings and variables.
- Its storage starts empty, so it never touches the real app's data.
- Its name ends in the pull request's number, like `blog-pr-12`, and when the app has a public
  address the preview gets one on the same domain.
- A new push to the branch deploys it again.
- Closing or merging the pull request removes it, with its data.
- Pull requests from forks never get one, because their code would run with the app's variables.

## How to turn previews on

1. Open the app's **Settings**.
2. Set **New commits** to **GitHub webhook**, and add the webhook on GitHub as the **GitHub
   webhook** panel shows. Previews come from the webhook, which needs public access.
3. Make sure the webhook sends the **Pull requests** event as well as **Pushes**. Hangar asks for
   both when it sets the webhook up for you.
4. Turn on **Pull request previews**.

Open a pull request and its preview appears on the home screen and in **Your apps** within a minute.

`previews: true` on the app in `hangar.yml` does the same.
