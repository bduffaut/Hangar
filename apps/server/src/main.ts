import { buildApp } from './app.ts'
import { ConfigError, loadConfig } from './config.ts'
import { createContext } from './context.ts'
import { configSync } from './core/config/sync.ts'
import { runMigrations } from './db/migrate.ts'
import { waitForDatabase } from './db/wait.ts'
import { createLogger } from './logger.ts'
import { seedSettings } from './modules/settings/service.ts'
import { startWorker } from './worker/jobs.ts'

async function main() {
  const config = loadConfig(process.env)
  const log = createLogger(config)
  const { ctx, close } = createContext(config, log)

  await waitForDatabase(ctx.db.$client, log)
  await runMigrations(ctx.db.$client, config.migrationsDir)
  log.info('Database is up to date')
  await seedSettings(ctx)

  const runsApi = config.role !== 'worker'
  const runsWorker = config.role !== 'api'

  const worker = runsWorker ? await startWorker(ctx) : null
  const app = runsApi ? buildApp(ctx) : null
  await app?.listen({ host: '0.0.0.0', port: config.port })

  const shutdown = async (signal: string) => {
    log.info({ signal }, 'Shutting down')
    // Docker kills the process after 10 seconds; leave before that even if something hangs.
    setTimeout(() => process.exit(1), 8000).unref()
    await app?.close()
    await configSync(ctx)
      .flush()
      .catch((error: unknown) => log.warn({ err: error }, 'Could not write hangar.yml'))
    await worker?.stop()
    await close()
    process.exit(signal === 'uncaughtException' ? 1 : 0)
  }
  process.once('SIGTERM', shutdown)
  process.once('SIGINT', shutdown)

  // A promise nobody awaited is logged with its stack and Hangar keeps serving: one failed
  // background step must not take the dashboard and every app's builds down.
  process.on('unhandledRejection', (reason) => {
    log.error({ err: reason }, 'A background task failed and nothing handled it')
  })
  // A throw nothing caught may leave things half done, so Hangar logs it and starts over cleanly;
  // Docker's restart policy (unless-stopped) brings it back within seconds.
  process.on('uncaughtException', (error, origin) => {
    log.fatal({ err: error, origin }, 'An unexpected error reached the top; restarting')
    void shutdown('uncaughtException').finally(() => process.exit(1))
  })
}

main().catch((error: unknown) => {
  console.error(error instanceof ConfigError ? error.message : error)
  process.exit(1)
})
