// Add-ons (D63): a database or cache attached to a project you deploy, run as one of its stack's
// services (D44) on the project's private network, with its connection details put into the
// project's env vars. Defined here, as typed data, like the catalog.
import type { CatalogService } from './apps.ts'

export const ADDON_KINDS = ['postgres', 'mysql', 'redis', 'mongodb'] as const
export type AddonKind = (typeof ADDON_KINDS)[number]

export interface Addon {
  kind: AddonKind
  /** What people call it. */
  name: string
  /** One plain sentence: what it is good for. */
  summary: string
  /** The container that runs it. Its name is also its address on the project's network. */
  service: CatalogService
  /** The env var holding its generated password, shared by the service and the project. */
  secret: string | null
  /** What the project is given to connect, built from the password. */
  env: (password: string) => Record<string, string>
}

export const ADDONS: readonly Addon[] = [
  {
    kind: 'postgres',
    name: 'PostgreSQL',
    summary:
      'The all-round SQL database. Works with Django, Rails, Prisma, Spring, and most others.',
    secret: 'PGPASSWORD',
    service: {
      name: 'postgres',
      image: 'postgres:18@sha256:f5cbc081c25690710f3fc6f4c61a7565382bae01ca0d0f2028a53d7926b85a20',
      memoryLimitMb: 512,
      env: { POSTGRES_USER: 'app', POSTGRES_DB: 'app', POSTGRES_PASSWORD: '${PGPASSWORD}' },
      volumes: [
        {
          // Postgres 18 keeps its files in a folder per major version under this one.
          name: 'postgres',
          mountPath: '/var/lib/postgresql',
          purpose: 'Your PostgreSQL database',
          backup: true,
        },
      ],
      healthCommand: 'pg_isready -U app -d app',
    },
    env: (password) => ({
      DATABASE_URL: `postgresql://app:${password}@postgres:5432/app`,
      PGHOST: 'postgres',
      PGPORT: '5432',
      PGUSER: 'app',
      PGPASSWORD: password,
      PGDATABASE: 'app',
    }),
  },
  {
    kind: 'mysql',
    name: 'MySQL',
    summary: 'The SQL database many PHP, Laravel, and WordPress setups expect.',
    secret: 'MYSQL_PASSWORD',
    service: {
      name: 'mysql',
      image: 'mysql:8.4@sha256:32e5836cf9530d670b55a27114f647c7d6bca27efacb87b47f83b41e7362c378',
      memoryLimitMb: 768,
      env: {
        MYSQL_DATABASE: 'app',
        MYSQL_USER: 'app',
        MYSQL_PASSWORD: '${MYSQL_PASSWORD}',
        // The same password for root: the database only answers the project on its own network.
        MYSQL_ROOT_PASSWORD: '${MYSQL_PASSWORD}',
      },
      volumes: [
        {
          name: 'mysql',
          mountPath: '/var/lib/mysql',
          purpose: 'Your MySQL database',
          backup: true,
        },
      ],
      healthCommand: 'mysqladmin ping -h 127.0.0.1 -uapp -p"$MYSQL_PASSWORD" --silent',
    },
    env: (password) => ({
      DATABASE_URL: `mysql://app:${password}@mysql:3306/app`,
      MYSQL_HOST: 'mysql',
      MYSQL_PORT: '3306',
      MYSQL_USER: 'app',
      MYSQL_PASSWORD: password,
      MYSQL_DATABASE: 'app',
    }),
  },
  {
    kind: 'redis',
    name: 'Redis',
    summary:
      'A fast in-memory store for caches, sessions, and job queues (Valkey, Redis-compatible).',
    // Only the project can reach it, on its own network, so it needs no password.
    secret: null,
    service: {
      name: 'redis',
      image:
        'valkey/valkey:9@sha256:418652cfb58ef879d4978c33553735d7147016032d5aefaa14c828e611eb9dfd',
      memoryLimitMb: 256,
      env: {},
      volumes: [{ name: 'redis', mountPath: '/data', purpose: 'Cached data', backup: false }],
      healthCommand: 'valkey-cli ping | grep -q PONG',
    },
    env: () => ({ REDIS_URL: 'redis://redis:6379', REDIS_HOST: 'redis', REDIS_PORT: '6379' }),
  },
  {
    kind: 'mongodb',
    name: 'MongoDB',
    summary: 'A document database that stores JSON-like records. Common with Express and Mongoose.',
    secret: 'MONGO_PASSWORD',
    service: {
      name: 'mongodb',
      image: 'mongo:8.0@sha256:a41c17abd625b1417858c7c316906cf295f219a8d2fa19340b96be04b3233908',
      memoryLimitMb: 1024,
      env: {
        MONGO_INITDB_ROOT_USERNAME: 'app',
        MONGO_INITDB_ROOT_PASSWORD: '${MONGO_PASSWORD}',
        MONGO_INITDB_DATABASE: 'app',
      },
      volumes: [
        { name: 'mongodb', mountPath: '/data/db', purpose: 'Your MongoDB database', backup: true },
      ],
      healthCommand: 'mongosh --quiet --eval "db.adminCommand(\'ping\').ok" | grep -q 1',
    },
    env: (password) => {
      const url = `mongodb://app:${password}@mongodb:27017/app?authSource=admin`
      return { MONGODB_URI: url, MONGO_URL: url, MONGO_PASSWORD: password }
    },
  },
]

export function findAddon(kind: string): Addon | null {
  return ADDONS.find((addon) => addon.kind === kind) ?? null
}

/** The env vars a project gets from its add-ons, from its own env (which holds the passwords). */
export function addonEnv(addon: Addon, projectEnv: Record<string, string>): Record<string, string> {
  return addon.env(addon.secret ? (projectEnv[addon.secret] ?? '') : '')
}

/**
 * The env vars to add when attaching `addon`: its own values, except names the project already
 * has (set by its owner or another add-on), which are kept as they are and listed in `kept`. The
 * password should be the project's existing value of `addon.secret` when it has one.
 */
export function addonEnvToAdd(
  addon: Addon,
  password: string,
  projectEnv: Record<string, string>,
): { add: Record<string, string>; kept: string[] } {
  const add: Record<string, string> = {}
  const kept: string[] = []
  for (const [key, value] of Object.entries(addon.env(password))) {
    if (key in projectEnv && projectEnv[key] !== value) kept.push(key)
    else if (key in projectEnv) continue
    else add[key] = value
  }
  return { add, kept }
}

/**
 * The env var names to drop when an add-on is removed: only those still holding the add-on's own
 * value, so anything the owner changed or another add-on set stays.
 */
export function addonEnvToRemove(addon: Addon, projectEnv: Record<string, string>): string[] {
  const own = addonEnv(addon, projectEnv)
  return Object.keys(own).filter((key) => projectEnv[key] === own[key])
}
