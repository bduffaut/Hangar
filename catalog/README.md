# The catalog

Every app in Hangar's catalog is one YAML file in `apps/`, named for the app's id. `index.yml`
lists them in the order the dashboard shows them.

The dashboard and the server do not read these files directly. `pnpm catalog` checks each one and
writes `packages/shared/src/catalog.generated.ts`; CI fails if that file is out of date.

## Adding an app

1. Copy a manifest close to what you need (`uptime-kuma.yml` is a small one) to `apps/<id>.yml`.
2. Add the id to `index.yml`.
3. Run `pnpm catalog`. It names the file and the field for anything it refuses.
4. Add a glyph for the app in `frontend/src/components/apps/glyphs.ts`.

The rules, in `packages/shared/src/catalog-schema.ts`, are the same for every manifest:

- **Pinned images.** `image` and every service image carry a version tag or a digest, never
  `latest`.
- **No passwords in the file.** An env var whose name ends in `PASSWORD`, `SECRET`, `TOKEN`,
  `API_KEY` or `PRIVATE_KEY` must take its value from a generated secret (`${NAME}` with `NAME`
  in `secrets`) or a question.
- **An admin for anything that reaches past the app.** A library, a GPU, a USB device or a port
  on the computer needs `tier: elevated`.
- **Kept folders do not clash.** Volume names and mount paths are unique across the app and its
  services, and starting files land inside the app's own volumes.
- **No unknown fields.** A typo is an error, not a setting that quietly does nothing.

There is no setting to run an app privileged or to give it the Docker socket, and there will not
be one.

## Your own apps on your server

A server also reads manifests from `catalog.d/` beside its `hangar.yml` (on a default install,
`/opt/hangar/config/catalog.d/`). They follow the same rules and show up in the dashboard's catalog
within a few seconds. One that fails a rule is left out, and admins see why under Apps. A local
manifest cannot reuse the id of one of Hangar's own apps.
