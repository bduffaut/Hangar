// The shape of hangar.yml (D76): the desired state of the whole server, validated the same way by
// the server, the CLI, and the dashboard. Everything here is optional except `version`, so an
// empty file is a valid server with nothing on it, and every advanced setting is an override of a
// default that already works.
import { z } from 'zod'
import { ADDON_KINDS } from '../addons.ts'
import { RESTART_POLICIES } from '../advanced.ts'
import { DEPLOY_STRATEGIES, isValidImageRef, PORT_PROTOCOLS, VOLUME_NAME_PATTERN } from '../apps.ts'
import { ENV_KEY_PATTERN, MAX_PROJECT_HOSTNAMES, MAX_PUBLIC_DOMAINS } from '../constants.ts'
import { DESIRED_STATES, TRIGGER_MODES } from '../enums.ts'
import { checkProjectName, checkPublicHostname } from '../hostnames.ts'
import {
  BUILD_TIMEOUT_MAX_MINUTES,
  BUILD_TIMEOUT_MIN_MINUTES,
  isValidBranchName,
  isValidDomain,
  isValidRepoUrl,
  MEMORY_LIMIT_MAX_MB,
  MEMORY_LIMIT_MIN_MB,
  normalizeRootDir,
  USERNAME_PATTERN,
} from '../validation.ts'

export const CONFIG_VERSION = 1

/**
 * A value Hangar encrypted with the server's instance key: `sealed:v1.<iv>.<tag>.<ciphertext>`.
 * Anything else in an `env` map is plain text that Hangar seals on the next apply.
 */
export const SEALED_PREFIX = 'sealed:'
export const isSealed = (value: string) => value.startsWith(SEALED_PREFIX)

export const HTTPS_MODES = ['tailscale', 'acme', 'cloudflare', 'off'] as const
export type HttpsMode = (typeof HTTPS_MODES)[number]

export { RESTART_POLICIES, type RestartPolicy } from '../advanced.ts'

/** Module ids: lowercase words, like `instruments` or `radar`. */
export const MODULE_ID_PATTERN = /^[a-z][a-z0-9-]{1,31}$/

const appName = z.string().superRefine((name, ctx) => {
  const problem = checkProjectName(name)
  if (problem === 'reserved') ctx.addIssue({ code: 'custom', message: `${name} is reserved` })
  else if (problem) {
    ctx.addIssue({
      code: 'custom',
      message: 'app names are lowercase letters, digits, and dashes, up to 40 characters',
    })
  }
})

const domain = z
  .string()
  .transform((value) => value.trim().toLowerCase())
  .refine(isValidDomain, { message: 'must be a domain name like example.com' })

/** A duration like 30s, 5m, 12h, or 15d. */
export const DURATION_PATTERN = /^(\d{1,5})(s|m|h|d)$/
const duration = z.string().regex(DURATION_PATTERN, { message: 'must be like 30s, 5m, 12h or 15d' })

/** Seconds in a duration like `15d`. */
export function durationSeconds(value: string): number {
  const match = DURATION_PATTERN.exec(value)
  if (!match) throw new Error(`Not a duration: ${value}`)
  const unit = { s: 1, m: 60, h: 3600, d: 86_400 }[match[2] as 's' | 'm' | 'h' | 'd']
  return Number(match[1]) * unit
}

const port = z.number().int().min(1).max(65535)

const source = z
  .object({
    /** An https:// address, without a password in it. Private repositories use the owner's token. */
    repo: z.string().refine(isValidRepoUrl, {
      message: 'must be an https:// repository address, without a password in it',
    }),
    /** Defaults to the repository's default branch. */
    branch: z
      .string()
      .refine(isValidBranchName, { message: 'is not a valid branch name' })
      .optional(),
    /** The folder inside the repository to build, for a repository with several apps. */
    root: z
      .string()
      .refine((value) => normalizeRootDir(value) !== null, {
        message: 'must be a folder inside the repository, like apps/web',
      })
      .optional(),
    /** How new commits are noticed: webhook (instant), poll (every minute), or manual. */
    trigger: z.enum(TRIGGER_MODES).optional(),
    /** An app of its own for each pull request from a branch of this repository. */
    previews: z.boolean().optional(),
  })
  .strict()

const catalog = z.union([
  z.string().regex(/^[a-z0-9-]{1,64}$/, { message: 'must be a catalog app id, like jellyfin' }),
  z
    .object({
      id: z.string().regex(/^[a-z0-9-]{1,64}$/, { message: 'must be a catalog app id' }),
      /** Another tag of the template's own image. */
      version: z
        .string()
        .regex(/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/)
        .optional(),
    })
    .strict(),
])

const healthCheck = z
  .object({
    /** The path Hangar requests to decide the app is up. Defaults to `/`. */
    path: z
      .string()
      .regex(/^\/[^\s?#]*$/, { message: 'must be a path like /healthz' })
      .max(200)
      .optional(),
    /** How long a new version has to answer before the deploy fails. Defaults to 60s. */
    timeout: duration.optional(),
  })
  .strict()

const advanced = z
  .object({
    /** The port the app listens on. Detected from the image when left out, falling back to 3000. */
    port: port.optional(),
    /** Memory limit in megabytes. Defaults to 512 (a catalog app's own amount for catalog apps). */
    memory: z.number().int().min(MEMORY_LIMIT_MIN_MB).max(MEMORY_LIMIT_MAX_MB).optional(),
    /** CPU limit in cores, like 1.5. No limit by default. */
    cpus: z.number().positive().max(256).optional(),
    /** Minutes a build or image download may take. Defaults to 15. */
    buildTimeout: z
      .number()
      .int()
      .min(BUILD_TIMEOUT_MIN_MINUTES)
      .max(BUILD_TIMEOUT_MAX_MINUTES)
      .optional(),
    /** rolling: start the new version before stopping the old. recreate: one at a time. */
    strategy: z.enum(DEPLOY_STRATEGIES).optional(),
    /** What Docker does when the app exits. Defaults to unless-stopped. */
    restart: z.enum(RESTART_POLICIES).optional(),
    healthCheck: healthCheck.optional(),
    /**
     * Copies of the app behind its address, load-balanced on this computer (D84). Defaults to 1.
     * Only for a web app with no storage of its own, no ports on the computer and no USB device.
     */
    replicas: z.number().int().min(1).max(8).optional(),
    /** Overrides for the automatic build, for apps built from a repository. */
    build: z
      .object({
        command: z.string().min(1).max(500).optional(),
        start: z.string().min(1).max(500).optional(),
      })
      .strict()
      .optional(),
    /** Ports opened on the computer's private address, for apps that are not web pages. */
    ports: z
      .array(z.object({ port, protocol: z.enum(PORT_PROTOCOLS).default('tcp') }).strict())
      .max(8)
      .optional(),
    /** False for an app that is not a web page, like a game server: it gets no address. */
    web: z.boolean().optional(),
    /** Count visits to its public addresses with the computer's visitor tracking. */
    trackVisitors: z.boolean().optional(),
    /** Pass the computer's graphics chip to the app, for video transcoding. Admins only. */
    gpu: z.boolean().optional(),
    /** A USB device by its /dev/serial/by-id path, for an app whose template takes one. */
    device: z
      .string()
      .regex(/^\/dev\/serial\/by-id\/[^\s/]+$/, {
        message: 'must be a /dev/serial/by-id/... path',
      })
      .optional(),
    /** On the computer's own network, for apps that find devices there. Set when installed. */
    hostNetwork: z.boolean().optional(),
  })
  .strict()

const libraryMount = z
  .object({
    /** A folder an admin added under Settings, by its name there. */
    library: z.string().min(1).max(64),
    /** Where the app sees it. */
    path: z.string().regex(/^\/[^\s]*$/, { message: 'must be an absolute path like /media' }),
    writable: z.boolean().optional(),
  })
  .strict()

export const appConfigSchema = z
  .object({
    /** The account it belongs to, by username. Defaults to the first admin. */
    owner: z.string().regex(USERNAME_PATTERN, { message: 'must be a username' }).optional(),
    /** The team it is shared with (D85), by name. Teams themselves are made in the dashboard. */
    team: z.string().trim().min(1).max(40).optional(),
    /** Built from a repository. */
    source: source.optional(),
    /** A published image, like ghcr.io/me/app:1.2. */
    image: z
      .string()
      .refine(isValidImageRef, { message: 'must be an image like nginx:1.27' })
      .optional(),
    /** An app from the catalog, by id, optionally at another version. */
    catalog: catalog.optional(),
    state: z.enum(DESIRED_STATES).optional(),
    /** Public addresses, each on one of `proxy.domains`. */
    domains: z
      .array(z.string().transform((value) => value.trim().toLowerCase()))
      .max(MAX_PROJECT_HOSTNAMES)
      .optional(),
    /** Environment variables. Plain values are sealed by Hangar on the next apply. */
    env: z
      .record(
        z.string().regex(ENV_KEY_PATTERN, { message: 'is not a valid variable name' }),
        z.union([z.string(), z.number(), z.boolean()]).transform(String).pipe(z.string().max(8192)),
      )
      .optional(),
    /** Kept folders: storage that survives updates. */
    storage: z
      .array(
        z
          .object({
            name: z.string().regex(VOLUME_NAME_PATTERN, { message: 'must be like data' }),
            path: z
              .string()
              .regex(/^\/[^\s]*$/, { message: 'must be an absolute path like /data' }),
            /** A storage drive added under Settings, by name. Docker's own storage when left out. */
            drive: z.string().min(1).max(64).optional(),
          })
          .strict(),
      )
      .max(8)
      .optional(),
    /** Folders on the computer the app may read, like a media library. Admins only. */
    libraries: z.array(libraryMount).max(8).optional(),
    /**
     * For a catalog app that asks you to accept something before it is installed, like a licence:
     * the variable of each question you accept, as the catalog lists them.
     */
    accept: z.array(z.string().regex(ENV_KEY_PATTERN)).max(8).optional(),
    /** Imported from a compose file: its other services are managed in the dashboard for now. */
    compose: z.literal(true).optional(),
    /** Databases and caches beside it, with their address put into its env vars. */
    addons: z.array(z.enum(ADDON_KINDS)).max(ADDON_KINDS.length).optional(),
    /** HTTPS on the computer's private Tailscale name. */
    privateHttps: z.boolean().optional(),
    advanced: advanced.optional(),
  })
  .strict()
  .superRefine((app, ctx) => {
    const kinds = (['source', 'image', 'catalog'] as const).filter((key) => app[key] !== undefined)
    if (kinds.length !== 1) {
      ctx.addIssue({
        code: 'custom',
        message:
          kinds.length === 0
            ? 'needs one of source, image or catalog'
            : `has ${kinds.join(' and ')}; pick one`,
      })
    }
    if (app.advanced?.build && !app.source) {
      ctx.addIssue({
        code: 'custom',
        path: ['advanced', 'build'],
        message: 'only applies to apps built from a repository',
      })
    }
    if (app.accept && app.catalog === undefined) {
      ctx.addIssue({ code: 'custom', path: ['accept'], message: 'only applies to catalog apps' })
    }
    if (app.catalog !== undefined && app.storage) {
      ctx.addIssue({
        code: 'custom',
        path: ['storage'],
        message: 'is set by the catalog app itself',
      })
    }
    const names = new Set<string>()
    for (const [i, folder] of (app.storage ?? []).entries()) {
      if (names.has(folder.name)) {
        ctx.addIssue({ code: 'custom', path: ['storage', i, 'name'], message: 'is used twice' })
      }
      names.add(folder.name)
    }
    if (new Set(app.addons ?? []).size !== (app.addons ?? []).length) {
      ctx.addIssue({ code: 'custom', path: ['addons'], message: 'lists an add-on twice' })
    }
  })

const proxy = z
  .object({
    https: z
      .object({
        /**
         * tailscale: HTTPS on the private Tailscale name (default). acme: Let's Encrypt on port 443,
         * for a server the internet can reach: each app's public address gets its own certificate.
         * cloudflare: public sites through a Cloudflare Tunnel. off: plain HTTP on the local network.
         * Let's Encrypt needs no contact address (it stopped sending expiry mail in 2025), so none
         * is asked for.
         */
        mode: z.enum(HTTPS_MODES).default('tailscale'),
        /** Use Let's Encrypt's test service, for trying acme without its rate limits. */
        staging: z.boolean().optional(),
      })
      .strict()
      .default({ mode: 'tailscale' }),
    /** Your domains. The first is the default for new apps' addresses. */
    domains: z.array(domain).max(MAX_PUBLIC_DOMAINS).default([]),
  })
  .strict()

const server = z
  .object({
    /** Count visits to public sites with the visitor tracking app, when one is installed. */
    visitors: z.boolean().optional(),
  })
  .strict()

/** A module's section: `enabled`, then the module's own settings, checked by the module. */
export const moduleSectionSchema = z.looseObject({ enabled: z.boolean().optional() })

export const hangarConfigSchema = z
  .object({
    version: z.literal(CONFIG_VERSION, { message: `must be ${CONFIG_VERSION}` }),
    server: server.default({}),
    proxy: proxy.default({ https: { mode: 'tailscale' }, domains: [] }),
    modules: z
      .record(
        z.string().regex(MODULE_ID_PATTERN, { message: 'is not a module id' }),
        moduleSectionSchema,
      )
      .default({}),
    apps: z.record(appName, appConfigSchema).default({}),
  })
  .strict()
  .superRefine((config, ctx) => {
    // An address belongs to one app, on one of the server's domains.
    const seen = new Map<string, string>()
    for (const [name, app] of Object.entries(config.apps)) {
      for (const [i, hostname] of (app.domains ?? []).entries()) {
        const path = ['apps', name, 'domains', i]
        const owner = seen.get(hostname)
        if (owner) {
          ctx.addIssue({ code: 'custom', path, message: `is already ${owner}'s address` })
        }
        seen.set(hostname, name)
        const problem = checkPublicHostname(hostname, config.proxy.domains)
        if (problem) {
          const domains = config.proxy.domains.join(', ')
          ctx.addIssue({
            code: 'custom',
            path,
            message: {
              invalid: 'must be an address like blog.example.com',
              not_your_domain: domains
                ? `must be on one of proxy.domains (${domains})`
                : 'needs its domain in proxy.domains first',
              too_deep: 'can be at most one name under the domain, like blog.example.com',
              reserved: 'is reserved for Hangar itself',
              admin_only: 'is reserved for Hangar itself',
            }[problem],
          })
        }
      }
    }
  })

export type HangarConfig = z.infer<typeof hangarConfigSchema>
export type HangarConfigInput = z.input<typeof hangarConfigSchema>
export type AppConfig = z.infer<typeof appConfigSchema>
export type AppAdvanced = NonNullable<AppConfig['advanced']>

/** What kind of app an entry is, from the one of `source`, `image`, `catalog` it has. */
export function appKindOf(app: AppConfig): 'source' | 'image' | 'catalog' {
  return app.source ? 'source' : app.catalog !== undefined ? 'catalog' : 'image'
}

/** The catalog id and version of a catalog app entry. */
export function catalogRef(app: AppConfig): { id: string; version?: string } | null {
  if (app.catalog === undefined) return null
  return typeof app.catalog === 'string' ? { id: app.catalog } : app.catalog
}

/** An empty server. */
export const EMPTY_CONFIG: HangarConfig = hangarConfigSchema.parse({ version: CONFIG_VERSION })
