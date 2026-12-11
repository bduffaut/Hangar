import { BUILD_TIMEOUT_MAX_MINUTES } from '@hangar/shared'
import { PgBoss } from 'pg-boss'
import type { Logger } from '../logger.ts'

// Jobs carry only IDs. Handlers re-read the database and check status before acting.
export interface JobMap {
  build: { deploymentId: string }
  deploy: { deploymentId: string }
  gc: Record<string, never>
  reconcile: Record<string, never>
  poll: Record<string, never>
  /** Checks one project's public addresses, or every project's. */
  addresses: { projectId?: string }
  /** Adds public apps to Umami and refreshes the routes that put its script on pages (D59). */
  visitors: Record<string, never>
  /** Records what each running app uses, for its page (modules/insight). */
  samples: Record<string, never>
  /** Runs one job run (D65), in a fresh container of the app's image. */
  run: { runId: string }
  /** Starts the jobs whose schedule is due this minute. */
  cron: Record<string, never>
  /** Sends one alert to its person's channels (D66). */
  alert: { alertId: string }
  /** One backup, check of the backups, or restore (D68), one at a time. */
  backup: { runId: string }
}

export type JobName = keyof JobMap

const QUEUE_OPTIONS: Record<JobName, { expireInSeconds: number }> = {
  // The pipeline enforces each app's build time limit itself. The queue only gives up after the
  // longest one allowed, plus a margin for starting, health checks, and cleanup.
  build: { expireInSeconds: BUILD_TIMEOUT_MAX_MINUTES * 60 + 600 },
  deploy: { expireInSeconds: 300 },
  gc: { expireInSeconds: 600 },
  reconcile: { expireInSeconds: 300 },
  poll: { expireInSeconds: 300 },
  addresses: { expireInSeconds: 300 },
  visitors: { expireInSeconds: 120 },
  samples: { expireInSeconds: 120 },
  // A run enforces its own time limit (at most 23 hours); the queue gives up a little after. The
  // queue refuses any limit over a day.
  run: { expireInSeconds: 23 * 3600 + 600 },
  cron: { expireInSeconds: 120 },
  alert: { expireInSeconds: 120 },
  // A first backup of a lot of photos can take hours.
  backup: { expireInSeconds: 23 * 3600 },
}

export function createQueue(options: { connectionString: string; log: Logger }) {
  const boss = new PgBoss({ connectionString: options.connectionString })
  boss.on('error', (error) => options.log.error({ err: error }, 'Job queue error'))

  let started: Promise<void> | null = null
  const working = new Set<JobName>()

  /** Idempotent; also called by `send` and `work`, so short-lived callers need not call it. */
  function start(): Promise<void> {
    started ??= (async () => {
      await boss.start()
      for (const [name, queueOptions] of Object.entries(QUEUE_OPTIONS)) {
        // A failed pipeline already marked its deployment failed; retrying would only repeat it.
        await boss.createQueue(name, { ...queueOptions, retryLimit: 0 })
        // createQueue leaves an existing queue as it was; carry changed limits to older installs.
        await boss.updateQueue(name, { ...queueOptions, retryLimit: 0 })
      }
    })()
    return started
  }

  return {
    start,

    async send<N extends JobName>(name: N, data: JobMap[N]): Promise<void> {
      await start()
      await boss.send(name, data)
    },

    /** Handles one job at a time from this process, or `concurrency` at once. */
    async work<N extends JobName>(
      name: N,
      handler: (data: JobMap[N]) => Promise<void>,
      concurrency = 1,
    ): Promise<void> {
      await start()
      working.add(name)
      await boss.work<JobMap[N]>(
        name,
        { batchSize: 1, localConcurrency: concurrency },
        async ([job]) => {
          if (job) await handler(job.data)
        },
      )
    },

    async schedule(name: JobName, cron: string): Promise<void> {
      await start()
      await boss.schedule(name, cron)
    },

    /** Stops fetching new jobs; jobs already running carry on. */
    async stopWorking(): Promise<void> {
      await Promise.all([...working].map((name) => boss.offWork(name, { wait: false })))
      working.clear()
    },

    async stop(): Promise<void> {
      if (started) await boss.stop({ graceful: false })
    },
  }
}

export type Queue = ReturnType<typeof createQueue>
