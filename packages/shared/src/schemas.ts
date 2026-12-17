// Request and response shapes for the API. Responses are parsed on the way out, so any field not
// listed here (a secret, an internal column) can never leak.
import { z } from 'zod'
import { PROJECT_NAME_MAX_LENGTH } from './hostnames.ts'
import {
  APP_KINDS,
  PORT_PROTOCOLS,
  DEPLOY_STRATEGIES,
  IMAGE_TAG_PATTERN,
  MAX_APP_LIBRARIES,
  MAX_INSTALL_ENV,
  MAX_APP_VOLUMES,
  VOLUME_NAME_PATTERN,
} from './apps.ts'
import {
  ADDRESS_STATUSES,
  DEPLOYMENT_TRIGGERS,
  DESIRED_STATES,
  LINK_KINDS,
  LOG_STREAMS,
  RUN_STATUSES,
  RUN_TRIGGERS,
  TRIGGER_MODES,
  USER_ROLES,
} from './enums.ts'
import { FAILURE_CODES } from './failures.ts'
import { DEPLOYMENT_STATUSES } from './statuses.ts'
import { ENV_KEY_PATTERN, MAX_PROJECT_HOSTNAMES, MAX_PUBLIC_DOMAINS } from './constants.ts'
import {
  MEMORY_LIMIT_MAX_MB,
  MEMORY_LIMIT_MIN_MB,
  BUILD_TIMEOUT_MAX_MINUTES,
  BUILD_TIMEOUT_MIN_MINUTES,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  USERNAME_PATTERN,
} from './validation.ts'
import { ADDON_KINDS } from './addons.ts'
import { appAdvancedInput } from './advanced.ts'
import { quotaShape } from './quotas.ts'
import { isValidTimeZone, parseCron } from './cron.ts'
import {
  ALERT_CHANNEL_KINDS,
  EMAIL_CHANNEL_PATTERN,
  ALERT_KINDS,
  MAX_ALERT_CHANNELS,
  QUIET_TIME_PATTERN,
} from './alerts.ts'

const id = z.uuid()
const timestamp = z.iso.datetime({ offset: true })
const port = z
  .number({ error: 'The port must be a number from 1 to 65535.' })
  .int()
  .min(1)
  .max(65535)

export const ok = z.object({ ok: z.literal(true) })
export const idParams = z.object({ id })

export const errorBody = z.object({
  error: z.object({ code: z.string(), message: z.string(), hint: z.string().optional() }),
})
export type ErrorBody = z.infer<typeof errorBody>

const BUILD_TIMEOUT_PROBLEM = `The build time limit must be a whole number of minutes from ${BUILD_TIMEOUT_MIN_MINUTES} to ${BUILD_TIMEOUT_MAX_MINUTES}.`
const MEMORY_LIMIT_PROBLEM = `The memory limit must be a whole number of MB from ${MEMORY_LIMIT_MIN_MB} to ${MEMORY_LIMIT_MAX_MB}.`

// Auth and setup

const username = z.string().trim().toLowerCase().regex(USERNAME_PATTERN, {
  error:
    'Usernames are 3 to 32 characters: lowercase letters, digits, dots, dashes, and underscores.',
})
const password = z
  .string()
  .min(PASSWORD_MIN_LENGTH, {
    error: `Passwords must be at least ${PASSWORD_MIN_LENGTH} characters.`,
  })
  .max(PASSWORD_MAX_LENGTH, {
    error: `Passwords can be at most ${PASSWORD_MAX_LENGTH} characters.`,
  })

export const setupStatus = z.object({
  needsSetup: z.boolean(),
  /** Whether the sign-in page offers "Sign in with GitHub". */
  githubSignIn: z.boolean(),
})
export const setupComplete = z.object({
  setupCode: z
    .string()
    .trim()
    .min(1, { error: 'Enter the setup code the installer printed.' })
    .max(100, { error: 'That setup code is not correct.' }),
  username,
  password,
})
const WRONG_LOGIN = 'The username or password is not correct.'
export const login = z.object({
  username: z.string().max(64, { error: WRONG_LOGIN }),
  password: z.string().max(PASSWORD_MAX_LENGTH, { error: WRONG_LOGIN }),
})
export const session = z.object({
  user: z.object({
    id,
    username: z.string(),
    role: z.enum(USER_ROLES),
  }),
  /** Send as X-CSRF-Token on every non-GET request. */
  csrfToken: z.string(),
})
export type Session = z.infer<typeof session>

export const changePassword = z.object({
  currentPassword: z.string().max(PASSWORD_MAX_LENGTH, { error: WRONG_LOGIN }),
  newPassword: password,
})

// One-time links: an invite creates an account, a reset sets a new password. There is no sign-up.

const linkTokenValue = z.string().trim().min(1).max(100)
export const linkToken = z.object({ token: linkTokenValue })
export const linkInfo = z.object({
  valid: z.boolean(),
  kind: z.enum(LINK_KINDS).nullable(),
  /** The account a reset link is for. */
  username: z.string().nullable(),
})
export const redeemLink = z.object({
  token: linkTokenValue,
  /** Required on an invite; a reset link already belongs to an account. */
  username: username.optional(),
  password,
})
export const createdLink = z.object({
  /** Shown once. Only its hash is stored, so it can never be read back. */
  token: z.string(),
  expiresAt: timestamp,
})
export type CreatedLink = z.infer<typeof createdLink>

export const userView = z.object({
  id,
  username: z.string(),
  role: z.enum(USER_ROLES),
  projectCount: z.number().int(),
  /** Its own quota (D64); null when the default for members applies (admins have none). */
  quota: quotaShape.nullable(),
  createdAt: timestamp,
})
export type UserView = z.infer<typeof userView>
export const userPatch = z.object({ role: z.enum(USER_ROLES) })

/** A group of people who share apps (D85). Admins make teams; an owner shares an app with one. */
export const TEAM_NAME = { min: 1, max: 40 } as const
export const teamName = z
  .string()
  .trim()
  .min(TEAM_NAME.min, { error: 'Give the team a name.' })
  .max(TEAM_NAME.max, { error: `Keep the name under ${TEAM_NAME.max} characters.` })
export const teamView = z.object({
  id,
  name: z.string(),
  members: z.array(z.object({ id, username: z.string() })),
  /** How many apps are shared with it. */
  appCount: z.number().int(),
  createdAt: timestamp,
})
export type TeamView = z.infer<typeof teamView>
export const teamInput = z.object({
  name: teamName,
  /** Account ids. Everyone else on the team is taken off it. */
  memberIds: z.array(id).max(200).default([]),
})
export type TeamInput = z.infer<typeof teamInput>
/** The teams a person is on, for picking who to share an app with. */
export const myTeamView = z.object({ id, name: z.string() })
export type MyTeamView = z.infer<typeof myTeamView>
export const projectTeamInput = z.object({ teamId: id.nullable() })
export const inviteInput = z.object({
  role: z.enum(USER_ROLES).default('member'),
  /** A note for the admin, like who the link is for. */
  label: z.string().trim().max(100, { error: 'Keep the note under 100 characters.' }).optional(),
  /** The quota the account starts with (D64); the default for members when left out. */
  quota: quotaShape.optional(),
})

/** A whole class at once (D64): one link per name, each starting with the same quota. */
export const classInvitesInput = z.object({
  names: z
    .array(z.string().trim().min(1).max(100, { error: 'Keep each name under 100 characters.' }))
    .min(1, { error: 'Add at least one name.' })
    .max(100, { error: 'Invite at most 100 people at once.' }),
  quota: quotaShape.optional(),
})
export const classInvites = z.array(
  z.object({ name: z.string(), token: z.string(), expiresAt: timestamp }),
)

export const quotaUsage = z.object({
  memoryMb: z.number().int(),
  apps: z.number().int(),
  storageBytes: z.number(),
})
/** An account's limits and what it uses now (D64). */
export const quotaView = z.object({ limits: quotaShape, usage: quotaUsage })
export type QuotaView = z.infer<typeof quotaView>
export const userQuotaInput = z.object({ quota: quotaShape.nullable() })

/** Everyone's apps on one page, for a teacher (D64): names and states, nothing inside them. */
export const peopleAppsView = z.array(
  z.object({
    userId: id,
    username: z.string(),
    role: z.enum(USER_ROLES),
    limits: quotaShape,
    usage: quotaUsage,
    apps: z.array(
      z.object({
        name: z.string(),
        kind: z.enum(APP_KINDS),
        catalogId: z.string().nullable(),
        state: z.enum(['running', 'stopped', 'failed', 'deploying', 'new']),
        memoryLimitMb: z.number().int(),
      }),
    ),
  }),
)
export type PeopleAppsView = z.infer<typeof peopleAppsView>
export const inviteView = z.object({
  id,
  role: z.enum(USER_ROLES),
  label: z.string().nullable(),
  expiresAt: timestamp,
  createdAt: timestamp,
})
export type InviteView = z.infer<typeof inviteView>

// Dashboard layout

/** Generous for a home screen; keeps one account from storing megabytes of layout. */
const DASHBOARD_LAYOUT_MAX_BYTES = 32_768
const cell = z.int().min(0).max(1000)
/** One widget as the dashboard grid saves it. Other fields the grid adds are kept as they are. */
const dashboardWidget = z.looseObject({
  id: z.string().min(1).max(100),
  type: z.string().min(1).max(100),
  x: cell,
  y: cell,
  w: cell,
  h: cell,
})
export const dashboardLayout = z.object({
  layout: z
    .array(dashboardWidget)
    .max(100)
    .refine((widgets) => JSON.stringify(widgets).length <= DASHBOARD_LAYOUT_MAX_BYTES, {
      error: 'The layout is too large.',
    }),
})
/** `layout` is null until the owner customizes the dashboard. */
export const dashboardLayoutView = z.object({ layout: z.array(z.unknown()).nullable() })
export type DashboardLayoutView = z.infer<typeof dashboardLayoutView>

// Settings

export const settingsView = z.object({
  lanIp: z.string().nullable(),
  lanDomain: z.string().nullable(),
  /** The server's domains for public access; the first is the default. */
  publicDomains: z.array(z.string()),
  defaultDomain: z.string().nullable(),
  /** Whether the signed-in user has connected their own GitHub token. */
  githubConnected: z.boolean(),
  tunnelConfigured: z.boolean(),
  towerUrl: z.string().nullable(),
  /**
   * The Control Tower's private HTTPS address on the owner's Tailscale network (D40), such as
   * https://hangar.tail1234.ts.net. Null when Hangar was installed without Tailscale.
   */
  privateUrl: z.string().nullable(),
  /** What a member account may use unless an admin set its own limits (D64). */
  memberQuota: quotaShape,
})
export type SettingsView = z.infer<typeof settingsView>

export const settingsPatch = z
  .object({
    lanIp: z.ipv4({ error: 'Enter an IPv4 address, like 192.168.1.50.' }),
    /** The whole list, default first. */
    publicDomains: z
      .array(z.string().trim().toLowerCase().max(253, { error: 'That domain is too long.' }))
      .max(MAX_PUBLIC_DOMAINS, { error: `Hangar can use at most ${MAX_PUBLIC_DOMAINS} domains.` }),
    memberQuota: quotaShape,
  })
  .partial()
export const githubToken = z.object({
  token: z.string().trim().max(500, { error: 'That GitHub token is too long.' }).nullable(),
})
export const githubAccount = z.object({ connected: z.boolean(), login: z.string().nullable() })

/** The signed-in person's own sign-in methods and GitHub connection. */
const githubAppView = z
  .object({
    slug: z.string(),
    owner: z.string(),
    /** The app's page on GitHub, where its owner manages it. */
    settingsUrl: z.string(),
    /** Where a person chooses which repositories Hangar may see. */
    installUrl: z.string(),
  })
  .nullable()

export const accountView = z.object({
  hasPassword: z.boolean(),
  /** The GitHub App for "Sign in with GitHub", once an admin has created it. */
  githubApp: githubAppView,
  github: z.object({
    /** Hangar holds a working token for this person's repositories. */
    connected: z.boolean(),
    /** `app` came from Connect with GitHub; `token` was pasted by hand. */
    kind: z.enum(['app', 'token']).nullable(),
    /** The GitHub account they sign in with, if any. */
    login: z.string().nullable(),
  }),
})
export type AccountView = z.infer<typeof accountView>
export const setFirstPassword = z.object({ password })
/** The account's username, typed again, so an account is never deleted by a stray click. */
export const deleteAccount = z.object({ confirm: z.string().trim().max(64) })

// Sign in with GitHub (D37). GitHub sends the browser back to /auth/github with a code and the
// state Hangar made, and the dashboard hands both to githubFinish.

export const GITHUB_PURPOSES = ['login', 'link', 'invite'] as const
export type GithubPurpose = (typeof GITHUB_PURPOSES)[number]
export const githubStart = z.object({
  purpose: z.enum(GITHUB_PURPOSES),
  /** The invite being accepted, for `invite`. */
  token: linkTokenValue.optional(),
  /** For `invite`: a username of their choice, instead of their GitHub name. */
  username: username.optional(),
})
export const githubRedirect = z.object({ url: z.string() })
const oauthCode = z.string().trim().min(1).max(200)
export const githubFinish = z.object({ code: oauthCode, state: z.string().min(1).max(100) })
export const githubFinished = z.object({
  purpose: z.enum(GITHUB_PURPOSES),
  /** A new session, after signing in or creating an account. */
  session: session.nullable(),
  /** No repositories are shared with Hangar yet: send them to `installUrl`. */
  needsInstall: z.boolean(),
  installUrl: z.string().nullable(),
})
export type GithubFinished = z.infer<typeof githubFinished>
/** A form the dashboard posts to GitHub, which creates the app and comes back with a code. */
export const githubAppManifest = z.object({ action: z.string(), manifest: z.string() })

/** The GitHub App behind "Sign in with GitHub". Only people with an account or invite get in. */
export const accessView = z.object({ githubApp: githubAppView })
export type AccessView = z.infer<typeof accessView>

export const tunnelToken = z.object({
  token: z.string().trim().max(4000, { error: 'That tunnel token is too long.' }).nullable(),
})

/** Whether a public address reaches this Hangar. `wildcard` probes a random name under a domain. */
export const addressCheck = z.object({
  hostname: z.string().trim().toLowerCase().max(253),
  wildcard: z.boolean().optional(),
})
export const ADDRESS_CHECK_STATUSES = ['ok', 'elsewhere', 'unreachable', 'no_tunnel'] as const
export const addressCheckResult = z.object({
  status: z.enum(ADDRESS_CHECK_STATUSES),
  /** What was found, and what to do about it, in plain words. */
  message: z.string(),
})
export type AddressCheckResult = z.infer<typeof addressCheckResult>

// GitHub

export const githubRepo = z.object({
  fullName: z.string(),
  url: z.string(),
  private: z.boolean(),
  defaultBranch: z.string(),
  updatedAt: z.string().nullable(),
})
const repoSlug = z.string().regex(/^[\w.-]+\/[\w.-]+$/)
export const githubBranchesQuery = z.object({ repo: repoSlug })
const gitRef = z
  .string()
  .min(1)
  .max(250)
  .regex(/^[\w./-]+$/)
  .refine((ref) => !ref.includes('..'))
export const githubComposeFilesQuery = z.object({ repo: repoSlug, ref: gitRef })
export const githubComposeFileQuery = z.object({
  repo: repoSlug,
  ref: gitRef,
  path: z
    .string()
    .min(1)
    .max(500)
    .regex(/^[\w ./-]+\.ya?ml$/)
    .refine((path) => !path.split('/').includes('..') && !path.startsWith('/')),
})
export const githubComposeFile = z.object({ yaml: z.string() })

// Projects

export const projectInput = z.object({
  name: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, { error: 'Enter a project name.' })
    .max(PROJECT_NAME_MAX_LENGTH, {
      error: `Project names can be at most ${PROJECT_NAME_MAX_LENGTH} characters.`,
    }),
  repoUrl: z.string().trim().max(500, { error: 'That repository address is too long.' }),
  /** Defaults to the repository's default branch. */
  branch: z.string().trim().max(200, { error: 'That branch name is too long.' }).optional(),
  rootDir: z.string().max(500, { error: 'That root directory is too long.' }).optional(),
  /** Omit or null to detect it from the image, falling back to 3000. */
  port: port.nullable().optional(),
  memoryLimitMb: z
    .number({ error: MEMORY_LIMIT_PROBLEM })
    .int()
    .min(MEMORY_LIMIT_MIN_MB)
    .max(MEMORY_LIMIT_MAX_MB)
    .optional(),
  triggerMode: z.enum(TRIGGER_MODES).optional(),
  /** How long a build may run before it is stopped. */
  buildTimeoutMinutes: z
    .number({ error: BUILD_TIMEOUT_PROBLEM })
    .int({ error: BUILD_TIMEOUT_PROBLEM })
    .min(BUILD_TIMEOUT_MIN_MINUTES, { error: BUILD_TIMEOUT_PROBLEM })
    .max(BUILD_TIMEOUT_MAX_MINUTES, { error: BUILD_TIMEOUT_PROBLEM })
    .optional(),
  /**
   * Public addresses, each the root of one of the owner's domains or one name under it. Omit for
   * the default, `<name>.<default domain>`; an empty list keeps the app on the network only.
   */
  hostnames: z
    .array(z.string().trim().toLowerCase().max(253, { error: 'That address is too long.' }))
    .max(MAX_PROJECT_HOSTNAMES, {
      error: `A project can have at most ${MAX_PROJECT_HOSTNAMES} public addresses.`,
    })
    .optional(),
  /** Deploy the branch head right away (default true). */
  deploy: z.boolean().optional(),
})

// Storage and libraries (D42)

/** Storage Hangar keeps for an app: a Docker volume mounted at `mountPath`, kept across deploys. */
const volumeInput = z.object({
  name: z.string().trim().toLowerCase().regex(VOLUME_NAME_PATTERN, {
    error: 'Storage names are 1 to 32 lowercase letters, digits, and dashes, like "data".',
  }),
  mountPath: z.string().trim().max(200),
  /**
   * The storage library (a drive) this folder lives on (D56), or none for Docker's own storage on
   * the main disk. Admins only; a folder on a drive stays on one.
   */
  libraryId: id.nullable().optional(),
})
/** A library mounted into an app. Read-only unless the library allows writing and this asks. */
const libraryMountInput = z.object({
  libraryId: id,
  mountPath: z.string().trim().max(200),
  writable: z.boolean().optional(),
})
const appStorage = {
  volumes: z
    .array(volumeInput)
    .max(MAX_APP_VOLUMES, { error: `An app can have at most ${MAX_APP_VOLUMES} storage folders.` })
    .optional(),
  libraries: z
    .array(libraryMountInput)
    .max(MAX_APP_LIBRARIES, { error: `An app can use at most ${MAX_APP_LIBRARIES} libraries.` })
    .optional(),
  /** Pass the computer's graphics chip (/dev/dri) to the app. Admins only. */
  gpu: z.boolean().optional(),
  strategy: z.enum(DEPLOY_STRATEGIES).optional(),
}

export const projectPatch = projectInput
  .pick({
    branch: true,
    rootDir: true,
    port: true,
    memoryLimitMb: true,
    triggerMode: true,
    buildTimeoutMinutes: true,
    hostnames: true,
  })
  .extend({
    /** Image apps: the image to run from the next update on. */
    image: z.string().trim().max(255).optional(),
    /** Another USB stick for an app whose template needs one (D55). Admins only. */
    device: z.string().max(255).optional(),
    /** Turn private HTTPS on the Tailscale name on or off for the app (D57). */
    privateHttps: z.boolean().optional(),
    /** Count visits to its public addresses with the computer's Umami (D59). */
    trackVisitors: z.boolean().optional(),
    /** A preview app for each pull request from a branch of its repository (D73). */
    previews: z.boolean().optional(),
    /** Advanced overrides, as a whole set (progressive disclosure). Applied on the next deploy. */
    advanced: appAdvancedInput.optional(),
    ...appStorage,
  })
  .partial()

/** Installs an app that runs a published image, from the catalog or by name (admins). */
export const imageAppInput = z.object({
  name: projectInput.shape.name,
  image: z.string().trim().max(255, { error: 'That image name is too long.' }),
  port: port.nullable().optional(),
  memoryLimitMb: projectInput.shape.memoryLimitMb,
  buildTimeoutMinutes: projectInput.shape.buildTimeoutMinutes,
  hostnames: projectInput.shape.hostnames,
  /** Initial env vars, such as a template's. More can be set later like any project's. */
  env: z.record(z.string().regex(ENV_KEY_PATTERN), z.string().max(4096)).optional(),
  /** The catalog template it came from, for its icon and first steps. */
  catalogId: z.string().max(64).optional(),
  /** False for an app that is not a web page, like a game server (D51). */
  web: z.boolean().optional(),
  /** The computer's own network, for a catalog template that offers it (D54). */
  hostNetwork: z.boolean().optional(),
  /** A USB stick for a catalog template that needs one (D55). */
  device: z.string().max(255).optional(),
  /** Ports published on the computer's Tailscale address, at the same number (D51). */
  ports: z
    .array(z.object({ port, protocol: z.enum(PORT_PROTOCOLS) }))
    .max(8, { error: 'An app can publish at most 8 ports.' })
    .optional(),
  deploy: z.boolean().optional(),
  ...appStorage,
})

/**
 * Installing a catalog template (D43). Only what is the installer's to choose: the template sets
 * the image, port, storage, and env vars on the server.
 */
export const catalogInstallInput = z.object({
  name: projectInput.shape.name,
  memoryLimitMb: projectInput.shape.memoryLimitMb,
  hostnames: projectInput.shape.hostnames,
  /** The library for a template that asks for one. Admins only. */
  libraryId: id.optional(),
  /** Keep the template's big folders (photos, documents) on this storage library. Admins only. */
  storageLibraryId: id.optional(),
  /** Use the graphics chip, for a template that offers it. Admins only. */
  gpu: z.boolean().optional(),
  /** Run on the computer's own network, for a template that offers it (D54). Admins only. */
  hostNetwork: z.boolean().optional(),
  /** The USB stick for a template that needs one, by its /dev/serial/by-id path (D55). Admins. */
  device: z.string().max(255).optional(),
  /** The `env` of each question the installer accepted (D52), such as a licence. */
  accepted: z.array(z.string().max(64)).max(8).optional(),
  /**
   * Another version of the template's own image (D60): a tag of the same repository, never another
   * image. Omitted, or the template's own tag, installs exactly what the template pins.
   */
  version: z
    .string()
    .trim()
    .regex(IMAGE_TAG_PATTERN, {
      error: 'A version is a tag like 1.2.3: letters, digits, dots, dashes, and underscores.',
    })
    .optional(),
  /**
   * Env vars of the installer's own, added to the template's (D60). They may change a template's
   * value but never its generated secrets, its question answers, or what Hangar sets itself.
   */
  env: z
    .record(
      z.string().max(200).regex(ENV_KEY_PATTERN, {
        error:
          'Variable names can use letters, digits, and underscores, and cannot start with a digit.',
      }),
      z.string().max(4096, { error: 'Each value can be at most 4 KB.' }),
    )
    .refine((v) => Object.keys(v).length <= MAX_INSTALL_ENV, {
      error: `At most ${MAX_INSTALL_ENV} variables can be added while installing.`,
    })
    .optional(),
  /** False to install without starting it; it starts when its owner presses Start or Update. */
  deploy: z.boolean().optional(),
})
export type CatalogInstall = z.infer<typeof catalogInstallInput>

/** The versions a catalog app can be installed at (D60), newest first. */
export const catalogVersionsView = z.object({
  /** The template's own version. */
  current: z.string().nullable(),
  /** Releases in the same style as `current`, from the image's registry; it is always among them. */
  versions: z.array(z.string()),
  /** When the registry was last read; null when it could not be (only `current` is offered). */
  checkedAt: timestamp.nullable(),
})
export type CatalogVersionsView = z.infer<typeof catalogVersionsView>

export const catalogParams = z.object({ id: z.string().regex(/^[a-z0-9-]{1,64}$/) })

export const addonInput = z.object({ kind: z.enum(ADDON_KINDS) })
export const addonParams = z.object({ id, kind: z.enum(ADDON_KINDS) })
export const addonRemoveQuery = z.object({
  /** `delete` also removes its data; by default it is kept, so adding it back reopens it. */
  data: z.enum(['keep', 'delete']).default('keep'),
})

export const projectDeleteQuery = z.object({
  /** `delete` also removes the app's storage; by default it is kept for a reinstall. */
  data: z.enum(['keep', 'delete']).default('keep'),
})

export const libraryView = z.object({
  id,
  name: z.string(),
  path: z.string(),
  /** Whether apps may be given write access. Read-only otherwise. */
  writable: z.boolean(),
  /**
   * A place for apps' kept folders (D56), not a folder of files to share: Hangar makes a folder
   * per app inside it. Such a library is never mounted into an app as it is.
   */
  storage: z.boolean(),
  /** The apps that use it. */
  usedBy: z.array(z.string()),
  createdAt: timestamp,
})
export type LibraryView = z.infer<typeof libraryView>

/** A USB serial device plugged into the computer (D55), as an admin picks it. */
export const deviceView = z.object({
  path: z.string(),
  name: z.string(),
  /** What it points to right now, like /dev/ttyUSB0. */
  target: z.string(),
  /** The apps that use it. */
  usedBy: z.array(z.string()),
})
export type DeviceView = z.infer<typeof deviceView>

/** A port an app holds on the computer (D51), for the admin's list of everything that listens. */
export const publishedPortView = z.object({
  app: z.string(),
  owner: z.string(),
  port: z.number().int(),
  protocol: z.enum(PORT_PROTOCOLS),
  hostPort: z.number().int(),
  address: z.string().nullable(),
})
export type PublishedPortView = z.infer<typeof publishedPortView>

export const libraryInput = z.object({
  name: z
    .string()
    .trim()
    .min(1, { error: 'Give the library a name, like Movies.' })
    .max(40, { error: 'Library names can be at most 40 characters.' }),
  path: z.string().trim().max(400),
  writable: z.boolean().optional(),
  storage: z.boolean().optional(),
})
export const libraryPatch = libraryInput
  .pick({ name: true, writable: true, storage: true })
  .partial()

/** An app's storage, with how much each holds (measured every few minutes). */
export const storageView = z.object({
  volumes: z.array(
    z.object({
      name: z.string(),
      mountPath: z.string(),
      /** The stack service it belongs to (D44), or null for the app's own container. */
      service: z.string().nullable(),
      dockerName: z.string(),
      sizeBytes: z.number().nullable(),
      /** The drive it is kept on (D56), or null for Docker's own storage on the main disk. */
      location: z.object({ libraryId: id, name: z.string(), path: z.string() }).nullable(),
    }),
  ),
  libraries: z.array(
    z.object({
      libraryId: id,
      name: z.string(),
      path: z.string(),
      mountPath: z.string(),
      readOnly: z.boolean(),
    }),
  ),
})
export type StorageView = z.infer<typeof storageView>

/** Every volume Hangar keeps on this computer, including those of deleted apps. Admins only. */
export const volumeListView = z.array(
  z.object({
    dockerName: z.string(),
    app: z.string().nullable(),
    /** The app it belonged to was deleted with "keep its data". */
    orphaned: z.boolean(),
    sizeBytes: z.number().nullable(),
    /** The folder on a drive that holds it (D56), or null when it is on the main disk. */
    location: z.string().nullable(),
  }),
)
export const volumeParams = z.object({ name: z.string().regex(/^hangar-(data|drive)-[a-z0-9-]+$/) })

export const deploymentView = z.object({
  id,
  projectId: id,
  number: z.number().int(),
  commitSha: z.string(),
  commitMessage: z.string().nullable(),
  commitAuthor: z.string().nullable(),
  branch: z.string(),
  status: z.enum(DEPLOYMENT_STATUSES),
  failureCode: z.enum(FAILURE_CODES).nullable(),
  failureReason: z.string().nullable(),
  trigger: z.enum(DEPLOYMENT_TRIGGERS),
  sourceDeploymentId: id.nullable(),
  port: z.number().int().nullable(),
  isCurrent: z.boolean(),
  createdAt: timestamp,
  startedAt: timestamp.nullable(),
  /** When the build (or download) ended and starting began; null before then and on old rows. */
  deployingAt: timestamp.nullable(),
  finishedAt: timestamp.nullable(),
})
export type DeploymentView = z.infer<typeof deploymentView>

/** The newest real result for one public address. `checking` until the first one is in. */
export const addressView = z.object({
  hostname: z.string(),
  url: z.string(),
  status: z.enum([...ADDRESS_STATUSES, 'checking']),
  /** What was found, and what to do about it, in plain words. */
  message: z.string().nullable(),
  checkedAt: timestamp.nullable(),
  /** The last time the address answered. */
  lastLiveAt: timestamp.nullable(),
})
export type AddressView = z.infer<typeof addressView>

/** What adding an add-on did (D63). */
export const addonResult = z.object({
  /** Env var names the project already had, kept instead of the add-on's values. */
  kept: z.array(z.string()),
  /** A new deploy started so the app picks up its new env vars. */
  deploying: z.boolean(),
})

export const projectView = z.object({
  id,
  name: z.string(),
  kind: z.enum(APP_KINDS),
  /** Image apps: the image they run, like jellyfin/jellyfin:12.4. */
  image: z.string().nullable(),
  catalogId: z.string().nullable(),
  strategy: z.enum(DEPLOY_STRATEGIES),
  gpu: z.boolean(),
  /** False for an app that is not a web page (D51): it has no browser address. */
  web: z.boolean(),
  /** On the computer's own network (D54): it answers on every network the computer is on. */
  hostNetwork: z.boolean(),
  /** The app's port on the Tailscale name for private HTTPS (D57), or null when it has none. */
  httpsPort: z.number().int().nullable(),
  /** `https://<machine>.<tailnet>.ts.net:<port>`, when private HTTPS is on. */
  httpsUrl: z.string().nullable(),
  /** What the computer's helper said went wrong serving it, in words; null when nothing did. */
  httpsProblem: z.string().nullable(),
  /** The owner's choice to count visits to its public addresses (D59). */
  trackVisitors: z.boolean(),
  /** Whether they are counted right now: tracking on, a public address, and Umami ready. */
  visitorsTracked: z.boolean(),
  /** USB sticks passed to the app (D55), by their stable path on the computer. */
  devices: z.array(z.object({ path: z.string(), name: z.string(), mountPath: z.string() })),
  /** Ports published on the computer's Tailscale address (D51), with the address to connect to. */
  ports: z.array(
    z.object({
      port: z.number().int(),
      protocol: z.enum(PORT_PROTOCOLS),
      hostPort: z.number().int(),
      address: z.string().nullable(),
    }),
  ),
  volumes: z.array(volumeInput),
  libraries: z.array(
    z.object({ libraryId: id, name: z.string(), mountPath: z.string(), readOnly: z.boolean() }),
  ),
  /** Databases and caches attached to it (D63). */
  addons: z.array(z.enum(ADDON_KINDS)),
  /** Whether each pull request gets a preview app (D73). */
  previews: z.boolean(),
  /** For a preview: the app it previews and its pull request's number. */
  preview: z.object({ of: id, ofName: z.string(), number: z.number().int() }).nullable(),
  repoUrl: z.string(),
  branch: z.string(),
  rootDir: z.string(),
  port: z.number().int().nullable(),
  memoryLimitMb: z.number().int(),
  buildTimeoutMinutes: z.number().int(),
  triggerMode: z.enum(TRIGGER_MODES),
  desiredState: z.enum(DESIRED_STATES),
  /** Advanced overrides of its defaults; `{}` when it runs on the defaults. */
  advanced: appAdvancedInput,
  url: z.string().nullable(),
  /** Public addresses (hostnames) and the same as https:// URLs. */
  hostnames: z.array(z.string()),
  publicUrls: z.array(z.string()),
  addresses: z.array(addressView),
  current: deploymentView.nullable(),
  latest: deploymentView.nullable(),
  /** The most recent deployments, oldest first: the runway lights on a project card. */
  recent: z.array(z.object({ id, number: z.number().int(), status: z.enum(DEPLOYMENT_STATUSES) })),
  /** Who owns it. Only the owner can delete it, move it or choose its team (D85). */
  owner: z.object({ id, username: z.string() }),
  /** The team it is shared with, whose members can use it like its owner (D85). */
  team: myTeamView.nullable(),
  createdAt: timestamp,
})
export type ProjectView = z.infer<typeof projectView>

/** A supporting part of a stack app (D44), as Docker sees it right now. */
export const SERVICE_STATES = ['running', 'starting', 'unhealthy', 'stopped', 'missing'] as const
export const serviceView = z.object({
  /** Its name in the template, also its address inside the stack: `database`, `redis`. */
  name: z.string(),
  image: z.string(),
  state: z.enum(SERVICE_STATES),
  memoryLimitMb: z.number().int(),
})
export type ServiceView = z.infer<typeof serviceView>

/** An image app's version, and a newer one in the same tag style if its registry lists one (D47). */
export const appVersionView = z.object({
  current: z.string().nullable(),
  newest: z.string().nullable(),
  /** When the registry was last read; null when it could not be. */
  checkedAt: timestamp.nullable(),
})
export type AppVersionView = z.infer<typeof appVersionView>

/** Which part's output Radio follows: the app itself unless a service is named. */
export const runtimeLogsQuery = z.object({ part: z.string().max(64).optional() })

export const webhookView = z.object({
  url: z.string().nullable(),
  secret: z.string(),
  contentType: z.literal('application/json'),
  active: z.boolean(),
})

// Deployments

export const deploymentListQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
})
export const logLine = z.object({
  seq: z.number().int(),
  stream: z.enum(LOG_STREAMS),
  line: z.string(),
  ts: timestamp,
})
export type LogLineView = z.infer<typeof logLine>
export const logsQuery = z.object({ after: z.coerce.number().int().min(-1).default(-1) })

// Env vars

const ENV_KEY_PROBLEM =
  'Variable names can use letters, digits, and underscores, cannot start with a digit, and can be at most 200 characters.'
const envKey = z.string().max(200, { error: ENV_KEY_PROBLEM }).regex(ENV_KEY_PATTERN, {
  error: ENV_KEY_PROBLEM,
})
export const envList = z.object({ keys: z.array(envKey) })
export const envKeyParams = z.object({ id, key: envKey })
export const logFixParams = z.object({ id, advice: z.string().regex(/^[a-z0-9-]{1,60}$/) })
export const envValue = z.object({ key: envKey, value: z.string() })
export const envReplace = z.object({
  vars: z
    .record(envKey, z.string().max(64 * 1024, { error: 'Each value can be at most 64 KB.' }), {
      error: ENV_KEY_PROBLEM,
    })
    .refine((v) => Object.keys(v).length <= 200, {
      error: 'A project can have at most 200 variables.',
    }),
})

// System

export const health = z.object({ status: z.literal('ok'), version: z.string() })
export const systemInfo = z.object({
  version: z.string(),
  imageDiskBytes: z.number(),
  cpuModel: z.string().nullable(),
  cpuThreads: z.number().int(),
  kernel: z.string().nullable(),
  /** The machine's name and operating system, as Docker reports them. */
  hostname: z.string().nullable(),
  os: z.string().nullable(),
  /** Whether the computer has a graphics chip apps can use (/dev/dri). */
  gpu: z.boolean(),
})
export type SystemInfo = z.infer<typeof systemInfo>

// Server-sent events

export const statusEvent = z.object({
  deploymentId: id,
  projectId: id,
  status: z.enum(DEPLOYMENT_STATUSES),
  deployment: deploymentView,
})
export const addressEvent = z.object({ projectId: id, addresses: z.array(addressView) })
export type AddressEvent = z.infer<typeof addressEvent>
/** How one account's deployments on a server went lately: the numbers on the home screen. */
export const flightStats = z.object({
  /** The last 14 days, oldest first; `date` is YYYY-MM-DD in UTC. */
  days: z.array(z.object({ date: z.string(), ready: z.number(), failed: z.number() })),
  deploys7d: z.number(),
  ready7d: z.number(),
  failed7d: z.number(),
  /** Median seconds from start to live, over the last 30 successful deployments. */
  medianDeploySeconds: z.number().nullable(),
  lastDeployAt: timestamp.nullable(),
})
export type FlightStats = z.infer<typeof flightStats>

export const metricsSample = z.object({
  ts: timestamp,
  /** Readings of the whole server: admins only. */
  host: z
    .object({
      cpuPercent: z.number(),
      memoryUsedBytes: z.number(),
      memoryTotalBytes: z.number(),
      diskUsedBytes: z.number(),
      diskTotalBytes: z.number(),
      loadAverage: z.number(),
      uptimeSeconds: z.number(),
      /** One reading per kind of sensor (CPU, SSD, …); empty when the machine exposes none. */
      temperatures: z.array(z.object({ name: z.string(), celsius: z.number() })),
      /** Null on machines without a battery. */
      battery: z.object({ percent: z.number(), status: z.string() }).nullable(),
    })
    .nullable(),
  containers: z.array(
    z.object({ projectId: id, cpuPercent: z.number(), memoryUsedBytes: z.number() }),
  ),
})
export type MetricsSample = z.infer<typeof metricsSample>

// Visitor tracking (D59): the computer's Umami counts the visits to every public site.

/**
 * `not_installed`: no Umami yet. `off`: an admin turned tracking off. `not_running`: Umami is
 * stopped or has not gone live. `signin_failed`: its admin password is not the one Hangar has.
 * `unreachable`: it did not answer. `plugin_missing`: the proxy has not loaded Hangar's middleware.
 * `ready`: counting.
 */
export const VISITORS_STATES = [
  'not_installed',
  'off',
  'not_running',
  'signin_failed',
  'unreachable',
  'plugin_missing',
  'ready',
] as const
export type VisitorsState = (typeof VISITORS_STATES)[number]

export const visitorsSettingsView = z.object({
  /** An admin's switch for the whole computer. */
  on: z.boolean(),
  /** The Umami app, with its private address, or null when none is installed. */
  app: z.object({ id, name: z.string(), url: z.string().nullable() }).nullable(),
  state: z.enum(VISITORS_STATES),
  /** What is wrong and what to do, in words; null when nothing is. */
  message: z.string().nullable(),
  /** Every app with a public address, and whether its visits are counted. */
  sites: z.array(
    z.object({
      app: z.string(),
      owner: z.string(),
      hostnames: z.array(z.string()),
      tracked: z.boolean(),
      /** Why not, when it is not. */
      reason: z.string().nullable(),
    }),
  ),
})
export type VisitorsSettingsView = z.infer<typeof visitorsSettingsView>

export const visitorsPatch = z.object({ on: z.boolean() })

export const VISITOR_RANGES = ['24h', '7d', '30d'] as const
export type VisitorRange = (typeof VISITOR_RANGES)[number]
export const visitorsQuery = z.object({ range: z.enum(VISITOR_RANGES).default('24h') })

const visitorTotals = z.object({
  views: z.number().int(),
  visitors: z.number().int(),
  visits: z.number().int(),
  /** Visits that saw one page and left, from 0 to 1. */
  bounceRate: z.number(),
  /** The average time a visit lasted, in seconds. */
  averageSeconds: z.number(),
})
export type VisitorTotals = z.infer<typeof visitorTotals>

export const projectVisitorsView = z.object({
  tracked: z.boolean(),
  /** Why its visits are not counted, in words, when they are not. */
  reason: z.string().nullable(),
  range: z.enum(VISITOR_RANGES),
  /** People on it in the last five minutes. */
  now: z.number().int(),
  totals: visitorTotals,
  /** The same totals for the period before, to compare. */
  previous: visitorTotals,
  /** Per hour (24h) or per day, oldest first, in UTC. */
  series: z.array(
    z.object({ at: z.string(), views: z.number().int(), visitors: z.number().int() }),
  ),
  pages: z.array(z.object({ path: z.string(), visitors: z.number().int() })),
  /** Sites that sent visitors; direct visits are not listed. */
  referrers: z.array(z.object({ source: z.string(), visitors: z.number().int() })),
  /** Umami's own page for the site, for admins who sign in to it. */
  consoleUrl: z.string().nullable(),
})
export type ProjectVisitorsView = z.infer<typeof projectVisitorsView>

// Insight: how one app has been doing, from what Hangar measured (modules/insight).

/** How long the readings on an app's page reach back. */
export const INSIGHT_HOURS = 24
export const INSIGHT_DAYS = 30
/** How far back the uptime strip on an app's page reaches. */
export const UPTIME_DAYS = 90

export const projectInsight = z.object({
  /** Its container right now, as Docker reports it; null when nothing is running. */
  container: z
    .object({
      state: z.enum(['running', 'restarting', 'stopped']),
      /** When the container last started: how long it has been up. */
      startedAt: timestamp.nullable(),
      /** Times Docker restarted it after it stopped on its own: crashes. */
      restartCount: z.number().int(),
      /** It last stopped because it ran out of memory. */
      oomKilled: z.boolean(),
      /** The image's own health check (D46), or null when the image declares none. */
      health: z.enum(['starting', 'healthy', 'unhealthy']).nullable(),
      /** Health checks failed in a row, when the image has one. */
      failingStreak: z.number().int().nullable(),
    })
    .nullable(),
  /** CPU and memory, averaged per 5 minutes over the last day, oldest first. */
  resources: z.array(
    z.object({ at: timestamp, cpuPercent: z.number(), memoryUsedBytes: z.number() }),
  ),
  /** Each public address over the last day, from the checks made every minute (D33). */
  addresses: z.array(
    z.object({
      hostname: z.string(),
      checks: z.number().int(),
      /** Checks where the app answered. */
      live: z.number().int(),
      /** Median time to the app's answer, in milliseconds. */
      medianMs: z.number().nullable(),
      /** Per 5 minutes, oldest first: whether every check answered, and the mean answer time. */
      series: z.array(z.object({ at: timestamp, live: z.boolean(), ms: z.number().nullable() })),
    }),
  ),
  deploys: z.object({
    /** The last 30 days, oldest first; `date` is YYYY-MM-DD in UTC. */
    days: z.array(z.object({ date: z.string(), ready: z.number(), failed: z.number() })),
    /** Finished deployments in those 30 days (cancelled and superseded ones left out). */
    total: z.number().int(),
    ready: z.number().int(),
    failed: z.number().int(),
    /** Medians, in seconds, over the last 30 successful deployments. Null without data. */
    medianBuildSeconds: z.number().nullable(),
    medianStartSeconds: z.number().nullable(),
    medianTotalSeconds: z.number().nullable(),
    lastFailureAt: timestamp.nullable(),
    lastReadyAt: timestamp.nullable(),
  }),
  /**
   * The last 90 days, oldest first (`date` in UTC): the share of the address checks that
   * answered, or for an app without one, of the minutes it should have run that it ran. Null on
   * a day with nothing to count (stopped, or not there yet).
   */
  uptime: z.object({
    days: z.array(z.object({ date: z.string(), percent: z.number().nullable() })),
    /** Over all the days that count. */
    percent: z.number().nullable(),
  }),
})
export type ProjectInsight = z.infer<typeof projectInsight>

// Jobs (D65): commands an app runs on a schedule, each run in a fresh container of its image.

export const JOB_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/
export const JOB_COMMAND_MAX_LENGTH = 4000
// The job queue holds a task for at most a day, so a run stops a little before that.
export const JOB_TIMEOUT_MAX_MINUTES = 23 * 60
export const MAX_JOBS_PER_APP = 20

const jobCommand = z
  .string()
  .trim()
  .min(1, { error: 'Enter a command to run.' })
  .max(JOB_COMMAND_MAX_LENGTH, { error: 'That command is too long.' })
export const jobInput = z.object({
  name: z.string().trim().toLowerCase().regex(JOB_NAME_PATTERN, {
    error: 'Use lowercase letters, numbers and dashes, like nightly-cleanup.',
  }),
  command: jobCommand,
  schedule: z
    .string()
    .trim()
    .refine((v) => parseCron(v) !== null, {
      error: 'That schedule is not valid. Use five fields: minute hour day month weekday.',
    }),
  timezone: z.string().refine(isValidTimeZone, { error: 'That time zone is not known.' }),
  timeoutMinutes: z
    .number()
    .int()
    .min(1, { error: `Give the job between 1 and ${JOB_TIMEOUT_MAX_MINUTES} minutes to run.` })
    .max(JOB_TIMEOUT_MAX_MINUTES, {
      error: `Give the job between 1 and ${JOB_TIMEOUT_MAX_MINUTES} minutes (23 hours) to run.`,
    })
    .default(30),
  enabled: z.boolean().default(true),
})
export const jobPatch = jobInput.partial()
export const jobParams = z.object({ id, jobId: id })
export const runParams = z.object({ id, runId: id })
export const consoleInput = z.object({
  command: jobCommand,
  timeoutMinutes: z.number().int().min(1).max(60).default(10),
})

export const jobRunView = z.object({
  id,
  jobId: id.nullable(),
  command: z.string(),
  trigger: z.enum(RUN_TRIGGERS),
  status: z.enum(RUN_STATUSES),
  exitCode: z.number().int().nullable(),
  /** What went wrong before the command could run, like an app with no deploy yet. */
  error: z.string().nullable(),
  startedAt: timestamp,
  finishedAt: timestamp.nullable(),
})
export type JobRunView = z.infer<typeof jobRunView>
export const jobRunDetail = jobRunView.extend({
  /** What it printed, the end of it when it printed a lot. */
  output: z.string(),
  truncated: z.boolean(),
})
export type JobRunDetail = z.infer<typeof jobRunDetail>

export const jobView = z.object({
  id,
  name: z.string(),
  command: z.string(),
  schedule: z.string(),
  timezone: z.string(),
  timeoutMinutes: z.number().int(),
  enabled: z.boolean(),
  nextRunAt: timestamp.nullable(),
  lastRun: jobRunView.nullable(),
  createdAt: timestamp,
})
export type JobView = z.infer<typeof jobView>

// Alerts (D66)

const httpUrl = z
  .url({ protocol: /^https?$/, message: 'Use a link that starts with https:// or http://' })
  .max(2000)

export const alertChannel = z
  .object({
    /** Chosen by the dashboard; only has to be unique among one person's channels. */
    id: z.string().min(1).max(40),
    kind: z.enum(ALERT_CHANNEL_KINDS),
    name: z.string().trim().min(1).max(60),
    /** A link, or for email `mailto:` and the address. */
    url: z.string().trim().max(2000),
    /** The kinds of alert this channel gets. */
    kinds: z.array(z.enum(ALERT_KINDS)).max(ALERT_KINDS.length),
    enabled: z.boolean(),
  })
  .superRefine((channel, check) => {
    const ok =
      channel.kind === 'email'
        ? EMAIL_CHANNEL_PATTERN.test(channel.url)
        : httpUrl.safeParse(channel.url).success
    if (!ok) {
      check.addIssue({
        code: 'custom',
        path: ['url'],
        message:
          channel.kind === 'email'
            ? 'Enter an email address, like you@example.com'
            : 'Use a link that starts with https:// or http://',
      })
    }
  })
export type AlertChannel = z.infer<typeof alertChannel>

export const quietHours = z.object({
  start: z.string().regex(QUIET_TIME_PATTERN, 'Use a time like 22:00'),
  end: z.string().regex(QUIET_TIME_PATTERN, 'Use a time like 07:00'),
  timezone: z.string().refine(isValidTimeZone, 'Unknown time zone'),
})

export const alertSettings = z.object({
  channels: z
    .array(alertChannel)
    .max(MAX_ALERT_CHANNELS)
    .refine((list) => new Set(list.map((c) => c.id)).size === list.length, 'Channel ids repeat'),
  /** Alerts in these hours wait, and arrive together when they end. Null: none. */
  quietHours: quietHours.nullable(),
})
export type AlertSettings = z.infer<typeof alertSettings>

export const alertTestInput = z.object({ channel: alertChannel })
export const alertTestResult = z.object({ ok: z.boolean(), error: z.string().nullable() })

export const alertView = z.object({
  id,
  kind: z.enum(ALERT_KINDS),
  title: z.string(),
  body: z.string(),
  projectName: z.string().nullable(),
  createdAt: timestamp,
  readAt: timestamp.nullable(),
})
export type AlertView = z.infer<typeof alertView>
export const alertList = z.object({ alerts: z.array(alertView), unread: z.number().int() })
export type AlertList = z.infer<typeof alertList>
export const alertsRead = z.object({
  /** The alerts to mark read; leave out to mark them all. */
  ids: z.array(id).max(200).optional(),
})

// The computer (phase 5): where its disk goes, and the containers Hangar did not start.

export const storageOverview = z.object({
  disk: z.object({ usedBytes: z.number(), totalBytes: z.number() }),
  imagesBytes: z.number(),
  /** Data kept by each app (its volumes), largest first. Null sizes are still being measured. */
  apps: z.array(z.object({ name: z.string(), bytes: z.number().nullable(), volumes: z.number() })),
  /** Each registered library and how full the drive under it is. */
  libraries: z.array(
    z.object({
      id,
      name: z.string(),
      path: z.string(),
      usedBytes: z.number().nullable(),
      totalBytes: z.number().nullable(),
    }),
  ),
})
export type StorageOverview = z.infer<typeof storageOverview>

export const otherContainer = z.object({
  name: z.string(),
  image: z.string(),
  running: z.boolean(),
  /** Docker's own words, like "Up 3 days" or "Exited (0) 2 hours ago". */
  status: z.string(),
  cpuPercent: z.number().nullable(),
  memoryBytes: z.number().nullable(),
})
export type OtherContainer = z.infer<typeof otherContainer>

// Compose import (D67)

export const COMPOSE_NOTE_SEVERITIES = ['refused', 'changed', 'info'] as const
export const composeInput = z.object({
  yaml: z
    .string()
    .min(1, { error: 'Paste a compose file.' })
    .max(100_000, { error: 'That file is too long to import.' }),
  /** The app's name; defaults to the app service's. */
  name: projectInput.shape.name.optional(),
  /** Which service is the app; defaults to the first that publishes a port. */
  appService: z.string().max(100).optional(),
  deploy: z.boolean().optional(),
})
export const composeNote = z.object({
  service: z.string().nullable(),
  severity: z.enum(COMPOSE_NOTE_SEVERITIES),
  message: z.string(),
})
export const composePlan = z.object({
  name: z.string(),
  appService: z.string().nullable(),
  services: z.array(
    z.object({
      name: z.string(),
      image: z.string(),
      role: z.enum(['app', 'service']),
      volumes: z.array(z.object({ name: z.string(), mountPath: z.string() })),
      envKeys: z.array(z.string()),
      memoryLimitMb: z.number().nullable(),
    }),
  ),
  notes: z.array(composeNote),
  canImport: z.boolean(),
})
export type ComposeInput = z.infer<typeof composeInput>
export type ComposeNote = z.infer<typeof composeNote>
export type ComposePlan = z.infer<typeof composePlan>
