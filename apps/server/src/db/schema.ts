import {
  ADDRESS_STATUSES,
  APP_KINDS,
  DEPLOY_STRATEGIES,
  PORT_PROTOCOLS,
  DEPLOYMENT_STATUSES,
  DEPLOYMENT_TRIGGERS,
  DESIRED_STATES,
  FAILURE_CODES,
  LINK_KINDS,
  LOG_STREAMS,
  TRIGGER_MODES,
  USER_ROLES,
  RUN_STATUSES,
  RUN_TRIGGERS,
  ALERT_KINDS,
  type AlertSettings,
  type AppAdvancedSettings,
  DEFAULT_BUILD_TIMEOUT_MINUTES,
  DEFAULT_MEMORY_LIMIT_MB,
  type Quota,
  type CatalogService,
  BACKUP_RUN_KINDS,
  BACKUP_RUN_STATUSES,
  type ActivityKind,
  type AgentReport,
  type AttackKind,
  type KeptSession,
  type McpPermission,
  type QueueStatus,
  type TrafficSource,
} from '@hangar/shared'
import { sql } from 'drizzle-orm'
import {
  type AnyPgColumn,
  bigint,
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core'

// Columns are camelCase here and snake_case in Postgres (casing: 'snake_case').

const id = () =>
  uuid()
    .primaryKey()
    .default(sql`uuidv7()`)
const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow()
const updatedAt = () =>
  timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date())

export const deploymentStatus = pgEnum('deployment_status', DEPLOYMENT_STATUSES)
export const deploymentTrigger = pgEnum('deployment_trigger', DEPLOYMENT_TRIGGERS)
export const failureCode = pgEnum('failure_code', FAILURE_CODES)
export const triggerMode = pgEnum('trigger_mode', TRIGGER_MODES)
export const desiredState = pgEnum('desired_state', DESIRED_STATES)
export const logStream = pgEnum('log_stream', LOG_STREAMS)
export const userRole = pgEnum('user_role', USER_ROLES)
export const linkKind = pgEnum('link_kind', LINK_KINDS)
export const addressStatus = pgEnum('address_status', ADDRESS_STATUSES)
export const appKind = pgEnum('app_kind', APP_KINDS)
export const deployStrategy = pgEnum('deploy_strategy', DEPLOY_STRATEGIES)
export const portProtocol = pgEnum('port_protocol', PORT_PROTOCOLS)
export const runStatus = pgEnum('run_status', RUN_STATUSES)
export const runTrigger = pgEnum('run_trigger', RUN_TRIGGERS)
export const alertKind = pgEnum('alert_kind', ALERT_KINDS)
export const backupRunKind = pgEnum('backup_run_kind', BACKUP_RUN_KINDS)
export const backupRunStatus = pgEnum('backup_run_status', BACKUP_RUN_STATUSES)

export const users = pgTable('users', {
  id: id(),
  username: text().notNull().unique(),
  /** Null for an account created through GitHub that has not set a password. */
  passwordHash: text(),
  role: userRole().notNull().default('member'),
  /** The user's own GitHub token, for their own repositories. Encrypted. */
  githubToken: text(),
  /** When a token from the GitHub App runs out; null for a token pasted by hand. */
  githubTokenExpiresAt: timestamp({ withTimezone: true }),
  /** Renews a GitHub App token. Encrypted. */
  githubRefreshToken: text(),
  /** The GitHub account this user signs in with (GitHub's numeric id, which never changes). */
  githubUserId: bigint({ mode: 'number' }).unique(),
  githubLogin: text(),
  /** The home screen's widget layout, as the dashboard saved it. Null means the default. */
  dashboardLayout: jsonb(),
  /** Its own quota (D64), set by an admin; null means the default for members. */
  quota: jsonb().$type<Quota>(),
  /** Where its alerts go and its quiet hours (D66); null: the dashboard only. */
  alertSettings: jsonb().$type<AlertSettings>(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

export const sessions = pgTable(
  'sessions',
  {
    id: text().primaryKey(), // SHA-256 of the session token
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    lastSeenAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.userId)],
)

/** One-time links an admin hands out: an invite creates an account, a reset sets a password. */
export const accessLinks = pgTable(
  'access_links',
  {
    id: id(),
    kind: linkKind().notNull(),
    tokenHash: text().notNull().unique(), // SHA-256 of the token in the link
    /** The account a reset link is for. Null on an invite. */
    userId: uuid().references(() => users.id, { onDelete: 'cascade' }),
    /** The role an invited account gets. */
    role: userRole().notNull().default('member'),
    label: text(),
    /** The quota an invited account starts with (D64); null means the default for members. */
    quota: jsonb().$type<Quota>(),
    createdBy: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.userId)],
)

export const settings = pgTable('settings', {
  key: text().primaryKey(),
  value: jsonb().notNull(),
  updatedAt: updatedAt(),
})

/**
 * Teams (D85): people who share apps. An admin makes a team and chooses its members; an app's
 * owner can share the app with a team they are in, and then every member uses it as the owner
 * does, except deleting it, moving it and choosing its team.
 */
export const teams = pgTable('teams', {
  id: id(),
  name: text().notNull().unique(),
  createdAt: createdAt(),
})

export const teamMembers = pgTable(
  'team_members',
  {
    teamId: uuid()
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    addedAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.teamId, t.userId] }), index().on(t.userId)],
)

export const projects = pgTable(
  'projects',
  {
    id: id(),
    /** Restricted: deleting an account removes its projects first, with their containers. */
    ownerId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    /** The team it is shared with (D85), or null for the owner alone. */
    teamId: uuid().references(() => teams.id, { onDelete: 'set null' }),
    name: text().notNull().unique(),
    /** source: built from `repoUrl`. image: pulls `image` (D42); repo fields are then empty. */
    kind: appKind().notNull().default('source'),
    image: text(),
    catalogId: text(),
    strategy: deployStrategy().notNull().default('rolling'),
    /** Pass the computer's graphics chip (/dev/dri) to the container. Granted by an admin. */
    gpu: boolean().notNull().default(false),
    /** False for an app that is not a web page (D51): never routed, checked by its TCP port. */
    web: boolean().notNull().default(true),
    /** On the computer's own network (D54), for apps that find devices there. Admins only. */
    hostNetwork: boolean().notNull().default(false),
    /** The port of its private HTTPS on the Tailscale name (D57), unique among apps; null: none. */
    httpsPort: integer().unique(),
    /**
     * Count visits to its public addresses with the computer's Umami (D59). On by default; the
     * owner may turn it off. Only applies while an admin has visitor tracking on.
     */
    trackVisitors: boolean().notNull().default(true),
    /** Its website in Umami, an id Hangar chose when it created it; null until then. */
    visitorsSiteId: uuid().unique(),
    repoUrl: text().notNull(),
    branch: text().notNull(),
    rootDir: text().notNull().default(''),
    port: integer(), // null = auto-detect
    memoryLimitMb: integer().notNull().default(DEFAULT_MEMORY_LIMIT_MB),
    /** How long a build or an image download may run before it is stopped. */
    buildTimeoutMinutes: integer().notNull().default(DEFAULT_BUILD_TIMEOUT_MINUTES),
    triggerMode: triggerMode().notNull().default('poll'),
    webhookSecret: text(), // encrypted
    lastSeenSha: text(),
    currentDeploymentId: uuid().references((): AnyPgColumn => deployments.id, {
      onDelete: 'set null',
    }),
    desiredState: desiredState().notNull().default('running'),
    /** Public addresses, like blog.example.com or example.com. Public entrypoint only. */
    hostnames: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** Databases and caches attached to it (D63), run as its stack's services. */
    addons: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** The services of an app imported from a compose file (D67), run as its stack (D44). */
    services: jsonb().$type<CatalogService[]>(),
    /** Make a preview app for each pull request from a branch of its repository (D73). */
    previews: boolean().notNull().default(false),
    /** A preview (D73): the app it previews and its pull request's number. Removed with it. */
    previewOf: uuid().references((): AnyPgColumn => projects.id, { onDelete: 'cascade' }),
    previewNumber: integer(),
    nextDeploymentNumber: integer().notNull().default(1),
    /** Overrides of its defaults (CPU, restart policy, health check, build commands). */
    advanced: jsonb().$type<AppAdvancedSettings>().notNull().default({}),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.ownerId)],
)

/**
 * Folders on the computer that apps may use (D42), registered by an admin. `path` was checked
 * when added (and is checked again at each deploy): a plain folder, no links, no system folders.
 */
export const libraries = pgTable('libraries', {
  id: id(),
  name: text().notNull().unique(),
  path: text().notNull().unique(),
  writable: boolean().notNull().default(false),
  /** A place for apps' kept folders (D56), not files to share: apps never mount it as it is. */
  storage: boolean().notNull().default(false),
  createdAt: createdAt(),
})

/**
 * Storage an app keeps across deploys: Docker volume `hangar-data-<app>-<name>`, or
 * `hangar-drive-<app>-<name>` for a folder kept on a drive (D56).
 */
export const appVolumes = pgTable(
  'app_volumes',
  {
    projectId: uuid()
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    mountPath: text().notNull(),
    /** The stack service it belongs to (D44), or null for the app's own container. */
    service: text(),
    /** The storage library it is kept on (D56); null is Docker's own storage on the main disk. */
    libraryId: uuid().references(() => libraries.id, { onDelete: 'restrict' }),
  },
  (t) => [
    primaryKey({ columns: [t.projectId, t.name] }),
    unique().on(t.projectId, t.service, t.mountPath).nullsNotDistinct(),
  ],
)

/**
 * Ports an app publishes on the computer's Tailscale address (D51). A port on the computer belongs
 * to one app at a time, whoever owns it.
 */
export const appPorts = pgTable(
  'app_ports',
  {
    projectId: uuid()
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    /** Inside the container. */
    port: integer().notNull(),
    protocol: portProtocol().notNull(),
    /** On the computer's Tailscale address. */
    hostPort: integer().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.projectId, t.port, t.protocol] }),
    unique().on(t.hostPort, t.protocol),
  ],
)

/** USB devices passed to an app (D55), by their stable /dev/serial/by-id path. Admins only. */
export const appDevices = pgTable(
  'app_devices',
  {
    projectId: uuid()
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    path: text().notNull(),
    /** Where the app sees it, like /dev/zigbee. */
    mountPath: text().notNull(),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.mountPath] })],
)

/** Libraries mounted into an app. A library in use cannot be removed. */
export const appLibraries = pgTable(
  'app_libraries',
  {
    projectId: uuid()
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    libraryId: uuid()
      .notNull()
      .references(() => libraries.id, { onDelete: 'restrict' }),
    mountPath: text().notNull(),
    writable: boolean().notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.mountPath] })],
)

/** The newest real result for each public address, written by modules/addresses. */
export const addressChecks = pgTable(
  'address_checks',
  {
    hostname: text().primaryKey(),
    projectId: uuid()
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    status: addressStatus().notNull(),
    message: text().notNull(),
    checkedAt: timestamp({ withTimezone: true }).notNull(),
    lastLiveAt: timestamp({ withTimezone: true }),
  },
  (t) => [index().on(t.projectId)],
)

/**
 * What each running app used, once a minute, for the last day (modules/insight). Written by the
 * worker, pruned as it goes.
 */
export const appSamples = pgTable(
  'app_samples',
  {
    projectId: uuid()
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    at: timestamp({ withTimezone: true }).notNull(),
    cpuPercent: real().notNull(),
    memoryBytes: bigint({ mode: 'number' }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.at] })],
)

/** Every address check (D33) with how long the app took to answer, for the last day. */
export const addressSamples = pgTable(
  'address_samples',
  {
    projectId: uuid()
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    hostname: text().notNull(),
    at: timestamp({ withTimezone: true }).notNull(),
    live: boolean().notNull(),
    /** Milliseconds until the app's answer; null when it did not answer. */
    responseMs: integer(),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.hostname, t.at] })],
)

/**
 * Uptime per app per day (UTC), kept for a year: minutes it should have run and did, and the
 * address checks (D33) that answered. The app page draws the last 90 days from it.
 */
export const uptimeDays = pgTable(
  'uptime_days',
  {
    projectId: uuid()
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    /** YYYY-MM-DD, in UTC. */
    day: text().notNull(),
    minutesExpected: integer().notNull().default(0),
    minutesUp: integer().notNull().default(0),
    checks: integer().notNull().default(0),
    live: integer().notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.day] })],
)

/**
 * An app widget's token (D74), sealed with the instance key, and for Home Assistant the entities
 * to show. One per app; removed with it.
 */
export const appWidgets = pgTable('app_widgets', {
  projectId: uuid()
    .primaryKey()
    .references(() => projects.id, { onDelete: 'cascade' }),
  tokenSealed: text().notNull(),
  entities: jsonb().$type<string[]>().notNull().default([]),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
})

export const deployments = pgTable(
  'deployments',
  {
    id: id(),
    projectId: uuid()
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    number: integer().notNull(),
    commitSha: text().notNull(),
    commitMessage: text(),
    commitAuthor: text(),
    branch: text().notNull(),
    status: deploymentStatus().notNull().default('queued'),
    failureCode: failureCode(),
    failureReason: text(),
    imageTag: text(),
    /** SHA-256 of the env vars a build used (see builder.ts), to detect a stale build cache. */
    secretsHash: text(),
    containerId: text(),
    port: integer(),
    trigger: deploymentTrigger().notNull(),
    sourceDeploymentId: uuid().references((): AnyPgColumn => deployments.id, {
      onDelete: 'set null',
    }),
    createdAt: createdAt(),
    startedAt: timestamp({ withTimezone: true }),
    /** When it moved to `deploying`: the build or download is done, starting begins. */
    deployingAt: timestamp({ withTimezone: true }),
    finishedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    unique().on(t.projectId, t.number),
    index('deployments_active_idx')
      .on(t.status)
      .where(sql`${t.status} in ('queued', 'building', 'deploying')`),
  ],
)

/**
 * Times an app, or a part of it, stopped by itself (D104): it crashed, ended, or was killed for
 * using too much memory. Stops Hangar or a person asked for are not here. The same thing again
 * within a few minutes adds to `times`, so an app that keeps crashing is one row. Kept 30 days.
 */
export const appStops = pgTable(
  'app_stops',
  {
    id: id(),
    projectId: uuid()
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    /** The stack service (D44) it was, or null for the app's own container. */
    part: text(),
    reason: text().$type<'exit' | 'memory'>().notNull(),
    exitCode: integer(),
    times: integer().notNull().default(1),
    firstAt: timestamp({ withTimezone: true }).notNull(),
    lastAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [index().on(t.projectId, t.lastAt), index().on(t.lastAt)],
)

export const deploymentLogs = pgTable(
  'deployment_logs',
  {
    deploymentId: uuid()
      .notNull()
      .references(() => deployments.id, { onDelete: 'cascade' }),
    seq: integer().notNull(),
    stream: logStream().notNull(),
    line: text().notNull(),
    ts: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.deploymentId, t.seq] })],
)

export const envVars = pgTable(
  'env_vars',
  {
    id: id(),
    projectId: uuid()
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    key: text().notNull(),
    valueEncrypted: text().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [unique().on(t.projectId, t.key)],
)

/**
 * A deleted app's generated secrets, kept with its kept data: a database inside that data was made
 * with them, so reinstalling the app by the same name reuses them instead of new ones (D61).
 * Encrypted like env vars, tied to the account and the app's name.
 */
export const keptSecrets = pgTable(
  'kept_secrets',
  {
    id: id(),
    ownerId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    appName: text().notNull(),
    /** The catalog app they were made for: only a reinstall of that same app reuses them. */
    catalogId: text(),
    key: text().notNull(),
    valueEncrypted: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [unique().on(t.ownerId, t.appName, t.key)],
)

/** Commands an app runs on a schedule (D65), each run in a fresh container of its live image. */
export const jobs = pgTable(
  'jobs',
  {
    id: id(),
    projectId: uuid()
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    command: text().notNull(),
    /** Five cron fields, read in `timezone`. */
    schedule: text().notNull(),
    timezone: text().notNull(),
    timeoutMinutes: integer().notNull().default(30),
    enabled: boolean().notNull().default(true),
    /** The minute it last started on schedule, so a minute is never run twice. */
    lastScheduledAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [unique().on(t.projectId, t.name)],
)

/** One run of a job, or of a command typed in the app's command box (no job). */
export const jobRuns = pgTable(
  'job_runs',
  {
    id: id(),
    projectId: uuid()
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    jobId: uuid().references(() => jobs.id, { onDelete: 'cascade' }),
    command: text().notNull(),
    trigger: runTrigger().notNull(),
    status: runStatus().notNull().default('running'),
    exitCode: integer(),
    error: text(),
    /** The end of what it printed, at most RUN_OUTPUT_MAX_BYTES. */
    output: text().notNull().default(''),
    truncated: boolean().notNull().default(false),
    timeoutMinutes: integer().notNull(),
    startedAt: createdAt(),
    finishedAt: timestamp({ withTimezone: true }),
  },
  (t) => [index().on(t.projectId, t.startedAt), index().on(t.jobId, t.startedAt)],
)

/**
 * One alert for one person (D66). Kept for 30 days; the dashboard lists the newest. `heldAt` is set
 * when quiet hours held it back from their channels, `sentAt` when it went out (or was summed up
 * after quiet hours).
 */
export const alerts = pgTable(
  'alerts',
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    projectId: uuid().references(() => projects.id, { onDelete: 'cascade' }),
    kind: alertKind().notNull(),
    title: text().notNull(),
    body: text().notNull(),
    /** Alerts with the same key are not repeated while one is recent (see the alerts service). */
    dedupeKey: text().notNull(),
    heldAt: timestamp({ withTimezone: true }),
    sentAt: timestamp({ withTimezone: true }),
    readAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.userId, t.createdAt), index().on(t.userId, t.dedupeKey)],
)

/** Each backup, check of the backups, and restore (D68), kept for the dashboard. */
export const backupRuns = pgTable(
  'backup_runs',
  {
    id: id(),
    kind: backupRunKind().notNull(),
    status: backupRunStatus().notNull().default('running'),
    /** The app a restore was for; restores of a deleted app keep their row. */
    projectId: uuid().references(() => projects.id, { onDelete: 'set null' }),
    /** The backup a restore went back to. */
    fromRunId: uuid(),
    bytesAdded: bigint({ mode: 'number' }),
    bytesTotal: bigint({ mode: 'number' }),
    error: text(),
    startedAt: createdAt(),
    finishedAt: timestamp({ withTimezone: true }),
  },
  (t) => [index().on(t.kind, t.startedAt)],
)

/**
 * One volume copied by one backup: a restic snapshot. A restore puts every snapshot of one run
 * back. Rows go when restic forgets their snapshot.
 */
export const backupSnapshots = pgTable(
  'backup_snapshots',
  {
    id: id(),
    runId: uuid()
      .notNull()
      .references(() => backupRuns.id, { onDelete: 'cascade' }),
    /** Null for Hangar's own database. */
    projectId: uuid().references(() => projects.id, { onDelete: 'cascade' }),
    /** The app volume's name, or `database` for Hangar's own. */
    name: text().notNull(),
    /** The stack service the volume belongs to (D44), or null for the app's own. */
    service: text(),
    /** The path inside the snapshot, where a restore puts it back. */
    path: text().notNull(),
    snapshotId: text().notNull(),
    bytes: bigint({ mode: 'number' }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.projectId, t.createdAt), index().on(t.runId)],
)

/**
 * Each version of hangar.yml Hangar applied or wrote (D76): what changed and what could not be
 * applied, for `hangar config history` and the alert about a bad edit. `text` is the file as written;
 * its env values are sealed, so it holds no secret in plain text.
 */
export const configRevisions = pgTable(
  'config_revisions',
  {
    id: id(),
    hash: text().notNull(),
    text: text().notNull(),
    /** file: an edit to the file. dashboard: written after a change in the dashboard or API. cli:
     * `hangar config apply`. export: written by Hangar on its own, like the first file. editor:
     * saved from Settings → Configuration. mcp: Claude Code, with an access key (D102). */
    source: text().$type<'file' | 'dashboard' | 'cli' | 'export' | 'editor' | 'mcp'>().notNull(),
    /** One line per change, as `hangar config plan` prints them. Never holds a value. */
    changes: jsonb().$type<string[]>().notNull().default([]),
    /** Why the file, or part of it, was not applied. Empty when all of it was. */
    problems: jsonb().$type<string[]>().notNull().default([]),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.createdAt)],
)

/**
 * What Security found (D82), one row per thing: `key` is `<check>:<subject>`, so finding it again
 * updates the row. A finding no longer found is resolved; found again, it reopens. `ignoredAt`
 * marks one someone chose to live with: still listed, never alerted. Rows resolved over 30 days ago
 * are removed.
 */
export const radarFindings = pgTable(
  'radar_findings',
  {
    key: text().primaryKey(),
    check: text().notNull(),
    sweep: text().$type<'posture' | 'anomaly' | 'threat'>().notNull(),
    severity: text().$type<'high' | 'medium' | 'low'>().notNull(),
    projectId: uuid().references(() => projects.id, { onDelete: 'cascade' }),
    title: text().notNull(),
    detail: text().notNull(),
    steps: jsonb().$type<string[]>().notNull().default([]),
    /** What the fix does, when Security can make it: an id its sweep knows, and the words shown. */
    fix: jsonb().$type<{ id: string; label: string; effect: string } | null>(),
    firstSeenAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp({ withTimezone: true }),
    ignoredAt: timestamp({ withTimezone: true }),
    /** Why, when Claude Code did it with the owner's word (D104). */
    ignoredReason: text(),
  },
  (t) => [index().on(t.resolvedAt), index().on(t.projectId)],
)

/**
 * Things worth counting for threat detection (D82), written by the core as they happen: a failed
 * sign-in, with the address it came from. Kept 7 days; holds no password or session.
 */
export const securityEvents = pgTable(
  'security_events',
  {
    id: id(),
    kind: text().$type<ActivityKind>().notNull(),
    ip: text().notNull(),
    /** The username tried, which may not exist; for a change, who made it. */
    subject: text().notNull(),
    /** For a change (D101): the endpoint's name, and the app or thing it was about. */
    what: text(),
    target: text(),
    at: createdAt(),
  },
  (t) => [index().on(t.at), index().on(t.kind, t.at)],
)

/**
 * Traffic through the proxy (D101), counted per five minutes, source and app. `app` is a name, not
 * a key, so the counts outlive the app; '' is a request no app answers for.
 */
export const trafficBuckets = pgTable(
  'traffic_buckets',
  {
    at: timestamp({ withTimezone: true }).notNull(),
    source: text().$type<TrafficSource>().notNull(),
    app: text().notNull(),
    requests: integer().notNull().default(0),
    refused: integer().notNull().default(0),
    errors: integer().notNull().default(0),
    attacks: integer().notNull().default(0),
    blocked: integer().notNull().default(0),
    bytes: doublePrecision().notNull().default(0),
    ms: doublePrecision().notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.at, t.source, t.app] })],
)

/** Each address that asked for something (D101), per day. IPv6 is kept per /64. */
export const trafficAddresses = pgTable(
  'traffic_addresses',
  {
    address: text().notNull(),
    day: text().notNull(),
    country: text(),
    agent: text(),
    app: text().notNull().default(''),
    requests: integer().notNull().default(0),
    refused: integer().notNull().default(0),
    errors: integer().notNull().default(0),
    blocked: integer().notNull().default(0),
    attacks: integer().notNull().default(0),
    /** Suspicious requests of each kind. */
    kinds: jsonb().$type<Partial<Record<AttackKind, number>>>().notNull().default({}),
    firstSeenAt: timestamp({ withTimezone: true }).notNull(),
    lastSeenAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.address, t.day] }), index().on(t.day)],
)

/** Refused and suspicious requests one by one (D101). Paths never keep what follows `?`. */
export const trafficRequests = pgTable(
  'traffic_requests',
  {
    id: id(),
    at: timestamp({ withTimezone: true }).notNull(),
    address: text().notNull(),
    app: text().notNull(),
    host: text().notNull(),
    method: text().notNull(),
    path: text().notNull(),
    status: integer().notNull(),
    kind: text().$type<AttackKind>(),
  },
  (t) => [index().on(t.at), index().on(t.address, t.at)],
)

/** Addresses the proxy turns away (D101): one address, or a range such as an IPv6 /64. */
export const blockedAddresses = pgTable('blocked_addresses', {
  id: id(),
  address: text().notNull().unique(),
  reason: text().notNull(),
  /** Who blocked it; null when Hangar did. */
  by: text(),
  /** How often Hangar blocked it by itself: each time lasts longer. */
  times: integer().notNull().default(1),
  createdAt: createdAt(),
  expiresAt: timestamp({ withTimezone: true }),
  /** Unblocked or run out: kept a while, so coming back counts as a repeat. */
  endedAt: timestamp({ withTimezone: true }),
  hits: integer().notNull().default(0),
  lastHitAt: timestamp({ withTimezone: true }),
})

/** Small things a module keeps between runs (D82): when Radar last swept, its sealed API key. */
export const moduleState = pgTable(
  'module_state',
  {
    module: text().notNull(),
    key: text().notNull(),
    value: jsonb().notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.module, t.key] })],
)

/** Extra computers that run queued jobs while idle (D90). */
export const clusterComputers = pgTable('cluster_computers', {
  id: id(),
  name: text().notNull().unique(),
  /** SHA-256 of the key its script signs in with. */
  tokenHash: text().notNull().unique(),
  /** The computer Hangar itself runs on (D105): a terminal and nothing else, never jobs. */
  isServer: boolean().notNull().default(false),
  report: jsonb().$type<AgentReport | null>(),
  reportedAt: timestamp({ withTimezone: true }),
  awayUntil: timestamp({ withTimezone: true }),
  /** When away mode was switched on: a sign-in after this ends it. */
  awaySetAt: timestamp({ withTimezone: true }),
  paused: boolean().notNull().default(false),
  idleMinutes: integer().notNull().default(10),
  /** Hangar's terminal may open sessions on it (D91). */
  terminal: boolean().notNull().default(true),
  /** Programs kept running in terminal sessions there, such as Claude Code (D91). */
  kept: jsonb().$type<KeptSession[]>().notNull().default([]),
  createdAt: createdAt(),
})

export const clusterJobs = pgTable(
  'cluster_jobs',
  {
    id: id(),
    name: text().notNull(),
    image: text().notNull(),
    command: text().notNull().default(''),
    cores: real().notNull(),
    memoryGb: real().notNull(),
    gpu: boolean().notNull().default(false),
    status: text().$type<QueueStatus>().notNull().default('waiting'),
    computerId: uuid().references(() => clusterComputers.id, { onDelete: 'set null' }),
    /** How many times it has been started; part of its name in the cluster. */
    attempts: integer().notNull().default(0),
    note: text(),
    log: text().notNull().default(''),
    createdAt: createdAt(),
    startedAt: timestamp({ withTimezone: true }),
    finishedAt: timestamp({ withTimezone: true }),
  },
  (t) => [index().on(t.status, t.createdAt)],
)

/** Access keys for Claude Code (D100). A key acts as the admin who made it, and goes with them. */
export const mcpKeys = pgTable('mcp_keys', {
  id: id(),
  userId: uuid()
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  name: text().notNull(),
  /** SHA-256 of the key, which is shown once and never stored. */
  tokenHash: text().notNull().unique(),
  permissions: jsonb().$type<McpPermission[]>().notNull(),
  expiresAt: timestamp({ withTimezone: true }).notNull(),
  lastUsedAt: timestamp({ withTimezone: true }),
  createdAt: createdAt(),
})

/** Each thing Claude Code asked for with a key (D100), kept 30 days. Never holds an answer. */
export const mcpCalls = pgTable(
  'mcp_calls',
  {
    id: id(),
    /** Null once the key is revoked; its name stays. */
    keyId: uuid().references(() => mcpKeys.id, { onDelete: 'set null' }),
    keyName: text().notNull(),
    tool: text().notNull(),
    target: text(),
    status: text().$type<'running' | 'ok' | 'failed'>().notNull().default('running'),
    error: text(),
    ms: integer(),
    at: createdAt(),
  },
  (t) => [index().on(t.at)],
)
