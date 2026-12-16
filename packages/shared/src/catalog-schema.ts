// A catalog manifest (D79): one YAML file per app in catalog/apps/, and on a server any extra ones
// in /opt/hangar/config/catalog.d/. This schema is the contract for both, so an app someone adds
// locally is held to the same rules as Hangar's own: pinned images, kept folders that do not
// clash, an admin for anything that touches hardware or the computer's folders, and no password
// written into the manifest.
import { z } from 'zod'
import {
  CATALOG_MODULE_NETWORKS,
  type CatalogApp,
  checkHostPort,
  checkMountPath,
  isPinnedImage,
  isTemplateFilePath,
  isValidImageRef,
  PORT_PROTOCOLS,
  serviceImage,
  VOLUME_NAME_PATTERN,
} from './apps.ts'
import { ENV_KEY_PATTERN } from './constants.ts'
import { checkProjectName } from './hostnames.ts'

export const CATALOG_CATEGORIES = [
  'media',
  'photos',
  'files',
  'passwords',
  'home',
  'smart-home',
  'monitoring',
  'games',
  'developer',
] as const

const ENV_NAME = /^[A-Z][A-Z0-9_]*$/
/** Env names that hold a secret: their value must come from a generated secret. */
const SECRET_ENV = /(PASSWORD|PASSWD|SECRET|TOKEN|API_KEY|PRIVATE_KEY)$/
const REFERENCE = /\$\{([A-Z0-9_]+)\}/g

const volume = z.object({
  name: z.string().regex(VOLUME_NAME_PATTERN, 'must be a short lowercase name'),
  mountPath: z.string(),
  purpose: z.string().min(1),
  backup: z.boolean(),
})
const env = z.record(z.string().regex(ENV_KEY_PATTERN, 'is not an env var name'), z.string())

const service = z.object({
  name: z.string().regex(VOLUME_NAME_PATTERN, 'must be a short lowercase name'),
  image: z.string(),
  memoryLimitMb: z.number().int().min(16).max(65536),
  env: env,
  volumes: z.array(volume),
  healthCommand: z.string().optional(),
  shmSizeMb: z.number().int().positive().optional(),
})

export const catalogAppSchema = z
  .object({
    id: z.string(),
    name: z.string().min(1),
    category: z.enum(CATALOG_CATEGORIES),
    summary: z.string().min(1).max(120),
    description: z.string().min(1),
    website: z.url({ protocol: /^https$/ }),
    image: z.string(),
    port: z.number().int().min(1).max(65535),
    command: z.array(z.string()).optional(),
    web: z.literal(false).optional(),
    ports: z
      .array(
        z.object({
          port: z.number().int(),
          protocol: z.enum(PORT_PROTOCOLS),
          purpose: z.string().min(1),
        }),
      )
      .optional(),
    questions: z
      .array(
        z.object({
          env: z.string().regex(ENV_NAME),
          kind: z.literal('accept'),
          label: z.string().min(1),
          hint: z.string().min(1),
          link: z.url({ protocol: /^https$/ }).optional(),
          value: z.string(),
        }),
      )
      .optional(),
    files: z
      .array(z.object({ volume: z.string(), path: z.string(), content: z.string() }))
      .optional(),
    moduleNetworks: z.array(z.enum(CATALOG_MODULE_NETWORKS)).optional(),
    memoryLimitMb: z.number().int().min(16).max(65536),
    buildTimeoutMinutes: z.number().int().min(1).max(180).optional(),
    volumes: z.array(volume.extend({ bulk: z.literal(true).optional() })),
    library: z
      .object({
        label: z.string(),
        mountPath: z.string(),
        hint: z.string(),
        writable: z.boolean(),
      })
      .optional(),
    privateHttps: z
      .object({ why: z.string(), env: z.string().regex(ENV_NAME).optional() })
      .optional(),
    gpu: z.object({ hint: z.string() }).optional(),
    device: z
      .object({
        label: z.string(),
        hint: z.string(),
        mountPath: z.string().regex(/^\/dev\/[a-z0-9]+$/, 'must be like /dev/zigbee'),
      })
      .optional(),
    hostNetwork: z.object({ hint: z.string() }).optional(),
    env: env,
    secrets: z.array(z.string().regex(ENV_NAME)).optional(),
    services: z.array(service).optional(),
    addressEnv: z.string().regex(ENV_NAME).optional(),
    visitorTracker: z.literal(true).optional(),
    firstVisitorIsAdmin: z.boolean(),
    firstSteps: z.array(z.string().min(1)).min(1),
    tier: z.enum(['standard', 'elevated']),
  })
  .strict()
  .superRefine((app, ctx) => {
    const problem = (path: PropertyKey[], message: string) =>
      ctx.addIssue({ code: 'custom', path, message })

    if (checkProjectName(app.id)) problem(['id'], 'must be a valid app name, like my-app')
    if (!isValidImageRef(app.image)) problem(['image'], 'is not an image reference')
    else if (!isPinnedImage(app.image)) problem(['image'], 'must name a version, not latest')

    const targets = [...app.volumes.map((v) => v.mountPath), app.library?.mountPath].filter(
      (t): t is string => Boolean(t),
    )
    if (new Set(targets).size !== targets.length) problem(['volumes'], 'two folders share a path')
    app.volumes.forEach((v, i) => {
      if (checkMountPath(v.mountPath)) problem(['volumes', i, 'mountPath'], 'is not allowed')
    })
    if (app.library && checkMountPath(app.library.mountPath)) {
      problem(['library', 'mountPath'], 'is not allowed')
    }

    // Anything reading the computer's folders, its hardware or its ports needs an admin. (The
    // computer's own network is only offered to admins at install, so it does not count here.)
    const needsAdmin = app.library || app.gpu || app.device || app.ports?.length
    if (needsAdmin && app.tier !== 'elevated') {
      problem(['tier'], 'must be elevated: the app uses a library, hardware or ports')
    }
    if (app.visitorTracker && app.tier !== 'elevated') problem(['tier'], 'must be elevated')
    if (app.web === false && app.firstVisitorIsAdmin) {
      problem(['firstVisitorIsAdmin'], 'must be false for an app that is not a web page')
    }

    const ports = app.ports ?? []
    ports.forEach((p, i) => {
      if (checkHostPort(p.port)) problem(['ports', i, 'port'], 'is reserved or out of range')
    })
    if (new Set(ports.map((p) => `${p.port}/${p.protocol}`)).size !== ports.length) {
      problem(['ports'], 'lists a port twice')
    }

    const keptNames = new Set(app.volumes.map((v) => v.name))
    app.files?.forEach((f, i) => {
      if (!keptNames.has(f.volume)) problem(['files', i, 'volume'], 'is not one of its volumes')
      if (!isTemplateFilePath(f.path))
        problem(['files', i, 'path'], 'must be a plain relative path')
    })
    for (const [i, q] of (app.questions ?? []).entries()) {
      if (app.env[q.env] !== undefined) problem(['questions', i, 'env'], 'is also set in env')
    }

    // No password in a manifest (security from the start): secrets are generated at install.
    const secrets = new Set(app.secrets ?? [])
    const known = new Set([...Object.keys(app.env), ...secrets])
    const checkEnv = (
      values: Record<string, string>,
      path: PropertyKey[],
      allowed: Set<string>,
    ) => {
      for (const [key, value] of Object.entries(values)) {
        const refs = [...value.matchAll(REFERENCE)].map((m) => m[1]!)
        for (const ref of refs) {
          if (!allowed.has(ref)) problem([...path, key], `refers to \${${ref}}, which is not set`)
        }
        if (SECRET_ENV.test(key) && value && !refs.some((ref) => secrets.has(ref))) {
          problem([...path, key], 'holds a secret: use ${NAME} with NAME in secrets')
        }
      }
    }
    checkEnv(app.env, ['env'], secrets)

    const services = new Set<string>()
    app.services?.forEach((s, i) => {
      if (services.has(s.name)) problem(['services', i, 'name'], 'is used twice')
      services.add(s.name)
      const image = serviceImage(s, app.image)
      if (!isValidImageRef(image)) problem(['services', i, 'image'], 'is not an image reference')
      else if (!isPinnedImage(image)) problem(['services', i, 'image'], 'must name a version')
      s.volumes.forEach((v, j) => {
        // Kept folders share one namespace per app (hangar-data-<app>-<name>).
        if (keptNames.has(v.name)) problem(['services', i, 'volumes', j, 'name'], 'is used twice')
        keptNames.add(v.name)
        if (checkMountPath(v.mountPath)) {
          problem(['services', i, 'volumes', j, 'mountPath'], 'is not allowed')
        }
      })
      checkEnv(s.env, ['services', i, 'env'], known)
    })
  })

// The schema and the type stay one thing.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false
const _same: Same<z.infer<typeof catalogAppSchema>, CatalogApp> = true
void _same

/** A manifest in the server's catalog.d that was left out, and why (shown to admins only). */
export const localCatalogProblem = z.object({ file: z.string(), message: z.string() })
export type LocalCatalogProblem = z.infer<typeof localCatalogProblem>

/** This server's own catalog apps (D79), merged into the dashboard's catalog. */
export const localCatalogView = z.object({
  apps: z.array(z.custom<CatalogApp>()),
  problems: z.array(localCatalogProblem),
})
export type LocalCatalogView = z.infer<typeof localCatalogView>
