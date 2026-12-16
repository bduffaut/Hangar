import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import pg from 'pg'
import * as schema from './schema.ts'

export type Db = NodePgDatabase<typeof schema> & {
  $client: pg.Pool
  /** Connections that only hold advisory locks, so holders can always run their queries. */
  $locks?: pg.Pool
}

export function createDb(databaseUrl: string) {
  const pool = new pg.Pool({
    connectionString: databaseUrl,
    max: 10,
    // Fail loudly instead of waiting forever if the pool is ever exhausted.
    connectionTimeoutMillis: 30_000,
  })
  // An idle connection drops when Postgres restarts. Without a listener Node treats that as a crash;
  // the pool already replaces the connection, and a query that needs one reports its own error.
  pool.on('error', () => {})
  const db = drizzle(pool, { schema, casing: 'snake_case' })
  const locks = new pg.Pool({
    connectionString: databaseUrl,
    max: 20,
    connectionTimeoutMillis: 30_000,
  })
  locks.on('error', () => {})
  const end = pool.end.bind(pool) as () => Promise<void>
  pool.end = (async () => {
    await locks.end()
    await end()
  }) as typeof pool.end
  return { pool, db: Object.assign(db, { $locks: locks }) as Db }
}
