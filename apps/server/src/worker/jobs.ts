import type { Ctx } from '../context.ts'
import { refreshAddresses } from '../modules/addresses/service.ts'
import { listDeployments, listDeploymentsByStatus } from '../modules/deployments/repo.ts'
import {
  queueBranchHead,
  queueDeployment,
  sendJob,
  transition,
} from '../modules/deployments/service.ts'
import { listCurrentDeployments, listProjects } from '../modules/projects/repo.ts'
import { collectGarbage, sweepBuildDirs } from './gc.ts'
import { ABORT_CANCEL, ABORT_SHUTDOWN, runDeployment } from './pipeline.ts'
import { pollProjects } from './poller.ts'
import { reconcile, reconnectOwnerNetworks } from './reconciler.ts'
import { removeStack } from './stack.ts'
import { syncVisitorSites } from '../modules/visitors/service.ts'
import { recordAppSamples } from '../modules/insight/service.ts'
import {
  checkAppsUp,
  checkComputer,
  deliverAlert,
  retryAlerts,
  sendHeldAlerts,
} from '../modules/alerts/service.ts'
import { pruneAlerts } from '../modules/alerts/repo.ts'
import { executeRun, pruneRuns, recoverRuns, startDueJobs } from './runs.ts'
import { executeBackupRun, recoverBackups, startDueBackup } from '../modules/backups/service.ts'
import { configSync } from '../core/config/sync.ts'
import { moduleRegistry } from '../core/modules/index.ts'
import { pruneSecurityEvents } from '../core/security/events.ts'
import { startWatch } from '../modules/radar/watch/service.ts'
import { pruneStops, watchStops } from './stops.ts'

const SHUTDOWN_WAIT_MS = 5_000
const RUN_CONCURRENCY = 3
/** A deploy that a restart cut short this recently is tried again when Hangar starts. */
const RETRY_INTERRUPTED_MS = 15 * 60_000
/** How often the worker looks for an edit to hangar.yml (one read and a hash when nothing changed). */
const CONFIG_CHECK_MS = 5_000

/**
 * Tries again, once, each app's newest deployment that a restart cut short (an update of Hangar,
 * a reboot). Without this, a commit the poller had already seen would wait for the next one. A
 * retry that was itself cut short is left alone, so restarts in a loop never rebuild forever, and
 * rollbacks are not repeated.
 */
export async function retryInterrupted(ctx: Ctx): Promise<void> {
  const since = Date.now() - RETRY_INTERRUPTED_MS
  for (const project of await listProjects(ctx.db)) {
    if (project.desiredState !== 'running') continue
    const [latest, previous] = await listDeployments(ctx.db, project.id, 2)
    if (!latest || latest.failureCode !== 'interrupted' || latest.trigger === 'rollback') continue
    if (!latest.finishedAt || latest.finishedAt.getTime() < since) continue
    if (previous?.failureCode === 'interrupted' && previous.commitSha === latest.commitSha) continue
    const retry =
      project.kind === 'image'
        ? await queueBranchHead(ctx, project, latest.trigger)
        : await queueDeployment(ctx, project, {
            commitSha: latest.commitSha,
            trigger: latest.trigger,
          })
    ctx.log.info(
      { project: project.name, interrupted: latest.number, retry: retry.number },
      'Trying an interrupted deployment again',
    )
  }
}

/**
 * After a crash or restart: fail whatever was mid-flight, remove containers that are not live,
 * converge Docker and Traefik to the database, and make sure queued deployments have a job.
 */
export async function recover(ctx: Ctx): Promise<void> {
  for (const deployment of await listDeploymentsByStatus(ctx.db, ['building', 'deploying'])) {
    await transition(ctx, deployment.id, deployment.status, 'failed', {
      failureCode: 'interrupted',
      failureReason: 'Hangar restarted while this deployment was in progress',
      finishedAt: new Date(),
    })
    ctx.log.warn({ deploymentId: deployment.id }, 'Marked interrupted deployment as failed')
  }

  const live = new Set((await listCurrentDeployments(ctx.db)).map((row) => row.deployment.id))
  for (const container of await ctx.runtime.list({ kind: 'app' })) {
    if (container.deploymentId && live.has(container.deploymentId)) continue
    await ctx.runtime.remove(container.id)
    ctx.log.info({ container: container.name }, 'Removed leftover app container')
  }
  // Stack services (D44) of apps that no longer exist.
  const projectIds = new Set((await listProjects(ctx.db)).map((p) => p.id))
  for (const container of await ctx.runtime.list({ kind: 'service' })) {
    if (container.projectId && projectIds.has(container.projectId)) continue
    if (container.projectId) await removeStack(ctx, container.projectId)
    else await ctx.runtime.remove(container.id)
    ctx.log.info({ container: container.name }, 'Removed a leftover stack service')
  }

  await recoverBackups(ctx)
  await recoverRuns(ctx)
  await sweepBuildDirs(ctx)
  await reconcile(ctx)

  for (const deployment of await listDeploymentsByStatus(ctx.db, ['queued'])) {
    await sendJob(ctx, deployment)
  }
  await retryInterrupted(ctx)
}

/** Recovers, then starts handling jobs. Returns a function that stops in-flight work. */
export async function startWorker(ctx: Ctx): Promise<{ stop: () => Promise<void> }> {
  await recover(ctx)

  const running = new Map<string, { controller: AbortController; done: Promise<void> }>()
  await ctx.events.subscribe('deployment_cancel', ({ deploymentId }) => {
    running.get(deploymentId)?.controller.abort(ABORT_CANCEL)
  })

  const handleDeployment = async ({ deploymentId }: { deploymentId: string }) => {
    const controller = new AbortController()
    const done = runDeployment(ctx, deploymentId, controller.signal)
    running.set(deploymentId, { controller, done })
    try {
      await done
    } finally {
      running.delete(deploymentId)
    }
  }

  await ctx.queue.work('build', handleDeployment)
  await ctx.queue.work('deploy', handleDeployment)
  await ctx.queue.work('gc', async () => {
    await collectGarbage(ctx)
    await pruneRuns(ctx)
    await pruneAlerts(ctx.db)
    await pruneSecurityEvents(ctx.db)
    await pruneStops(ctx.db)
  })
  await ctx.queue.work('reconcile', () => reconcile(ctx))
  await ctx.queue.work('poll', () => pollProjects(ctx))
  await ctx.queue.work('addresses', async ({ projectId }) => {
    await reconnectOwnerNetworks(ctx)
    await refreshAddresses(ctx, projectId)
  })
  // Visitor tracking (D59): new public apps join Umami, and pages get its script.
  await ctx.queue.work('visitors', () => syncVisitorSites(ctx))
  // Each minute: what apps use, then whether any went down and whether the computer is fine.
  await ctx.queue.work('samples', async () => {
    const up = await recordAppSamples(ctx)
    await checkAppsUp(ctx, up).catch((error: unknown) =>
      ctx.log.warn({ err: error }, 'Could not check which apps are down'),
    )
    await checkComputer(ctx).catch((error: unknown) =>
      ctx.log.warn({ err: error }, 'Could not check the disk and temperature'),
    )
  })
  // Alerts (D66): each is sent on its own, and what quiet hours held goes out when they end.
  await ctx.queue.work('alert', ({ alertId }) => deliverAlert(ctx, alertId))
  // Jobs (D65): a few runs at once, so one slow job never holds up another app's.
  const runs = new Map<string, AbortController>()
  await ctx.events.subscribe('run_cancel', ({ runId }) => runs.get(runId)?.abort('cancel'))
  await ctx.queue.work('run', ({ runId }) => executeRun(ctx, runId, runs), RUN_CONCURRENCY)
  await ctx.queue.work('cron', async () => {
    // Module tasks (D77) run on their own; a slow check never holds up jobs or backups.
    void moduleRegistry(ctx).runTasks()
    await startDueJobs(ctx)
    await sendHeldAlerts(ctx)
    await retryAlerts(ctx)
    await startDueBackup(ctx).catch((error: unknown) =>
      ctx.log.warn({ err: error }, 'Could not start the nightly backup'),
    )
  })
  // Backups (D68): one at a time (the default concurrency), so restic never meets itself.
  const backupStop = new AbortController()
  await ctx.queue.work('backup', ({ runId }) => executeBackupRun(ctx, runId, backupStop.signal))
  await ctx.queue.schedule('cron', '* * * * *')
  await ctx.queue.schedule('gc', '17 * * * *')
  await ctx.queue.schedule('visitors', '* * * * *')
  await ctx.queue.schedule('poll', '* * * * *')
  await ctx.queue.schedule('addresses', '* * * * *')
  await ctx.queue.schedule('samples', '* * * * *')

  // hangar.yml (D76): the first file is written now, and edits are applied within seconds. Module
  // services (D77) follow right after, so turning a module on in the file starts it in seconds,
  // whichever process made the change.
  const sync = configSync(ctx)
  const modules = moduleRegistry(ctx)
  let checking: Promise<void> | null = null
  const checkConfig = () => {
    checking ??= sync
      .check()
      .catch((error: unknown) => ctx.log.warn({ err: error }, 'Could not check hangar.yml'))
      .then(() => modules.reconcile())
      .catch((error: unknown) => ctx.log.warn({ err: error }, 'Could not start or stop modules'))
      .finally(() => {
        checking = null
      })
    return checking
  }
  await checkConfig()
  const configTimer = setInterval(checkConfig, CONFIG_CHECK_MS)
  configTimer.unref()
  // Counts traffic from the proxy's log, and keeps blocked addresses out (D101).
  const stopWatch = startWatch(ctx)
  // Remembers when an app stopped by itself (D104).
  const stopStops = watchStops(ctx)
  ctx.log.info('Worker started')

  return {
    async stop() {
      clearInterval(configTimer)
      await stopWatch()
      await stopStops()
      await checking
      await ctx.queue.stopWorking()
      const inFlight = [...running.values()]
      for (const { controller } of inFlight) controller.abort(ABORT_SHUTDOWN)
      for (const controller of runs.values()) controller.abort('shutdown')
      backupStop.abort('shutdown')
      const timeout = new Promise((resolve) => setTimeout(resolve, SHUTDOWN_WAIT_MS))
      await Promise.race([Promise.allSettled(inFlight.map((job) => job.done)), timeout])
    },
  }
}
