import type pg from 'pg'
import type { Logger } from '../logger.ts'

/**
 * Waits for Postgres before Hangar starts. After a reboot or a power cut Docker starts every
 * container at once and ignores the order compose gives, so the database can still be starting
 * when Hangar does. Waiting here keeps the logs to one clear line instead of a crash loop.
 */
export async function waitForDatabase(
  pool: Pick<pg.Pool, 'query'>,
  log: Pick<Logger, 'info' | 'warn'>,
  {
    tries = 30,
    delayMs = 2000,
    sleep = (ms: number) => new Promise((r) => setTimeout(r, ms)),
  } = {},
): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await pool.query('select 1')
      if (attempt > 1) log.info({ attempt }, 'The database is ready')
      return
    } catch (error) {
      if (attempt >= tries) throw error
      if (attempt === 1) log.warn('Waiting for the database to start')
      await sleep(delayMs)
    }
  }
}
