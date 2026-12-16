# Under the hood

You never need this chapter to use Hangar. It is here for when something looks odd on the server
itself, or you want to know what you are running.

## What runs on the server

Hangar is three containers, started by Docker from `/opt/hangar/docker-compose.yml`:

| Container      | What it does                                                                       |
| -------------- | ---------------------------------------------------------------------------------- |
| `hangar-core`  | The Control Tower, its API and the worker that builds and starts your apps.        |
| `hangar-db`    | Postgres. It holds everything Hangar knows: apps, deploys, logs, people, settings. |
| `hangar-proxy` | Traefik. It sends each address to the right app, and the tower's address to core.  |

Your apps run beside them, each in its own container named `hangar-app-<app>-<n>`. Databases you
add to an app run as their own containers next to it. Apps of one account share a network with each
other and the proxy, and never with the database that holds Hangar's own data.

Two more pieces may be there:

- **Tailscale** runs on the computer itself. It is how your devices reach the tower privately,
  and how the tower gets HTTPS. See [Private access with Tailscale](../guides/tailscale.md).
- **`hangar-tunnel`** runs `cloudflared` when you open an app to the internet through
  Cloudflare. See [Going public](../guides/go-public.md).

## Where things are kept

| Path                              | What is in it                                         |
| --------------------------------- | ----------------------------------------------------- |
| `/opt/hangar/`                    | Hangar's own files: the compose file and settings.    |
| `/opt/hangar/config/hangar.yml`   | [Your server in one file](command-line.md#hangaryml). |
| Docker volume `hangar-db-data`    | Hangar's database.                                    |
| Docker volumes named for each app | Each app's kept folders.                              |

Nightly backups go wherever you chose under **Settings → Backups**. See
[Backups and moving apps](backups-and-moves.md).

## How a deploy reaches you

1. Core clones your code, or pulls the image.
2. Docker builds it, with the build log streamed to the dashboard.
3. Core starts the new container and waits for its health check.
4. Once it answers, the proxy switches the address over and the old container stops.

If any step fails, the old version keeps serving. That is why a failed deploy never takes a running
app down.

## Keeping state in step

Postgres is the one place that says what should be running. Every minute, Hangar compares the
containers, the proxy's routes and the tunnel with it and fixes any difference. If you stop a
container by hand, Hangar starts it again; if you want it stopped, stop it in the dashboard.

## What is built but not switched on

- **A Kubernetes runtime.** Hangar can run apps on a cluster such as k3s instead of plain Docker.
  It is finished and tested, but stays off until a cluster is set up.
- **Charter nodes.** Next comes letting another computer, such as a gaming PC, join as a part-time
  worker: it picks up queued jobs when it is idle and hands itself back when you sit down at it.
  The design is in `plan.md` in the repository.

When either is switched on, this chapter and its own chapter of the Guide will say how to set it
up.
