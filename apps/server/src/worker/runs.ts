import { cronDue, parseCron } from '@hangar/shared'
import type { Ctx } from '../context.ts'
import { getDeployment } from '../modules/deployments/repo.ts'
import { getEnv } from '../modules/env-vars/service.ts'
import { alertJobFailed } from '../modules/alerts/service.ts'
import { isRestoring } from '../modules/backups/repo.ts'
import * as repo from '../modules/jobs/repo.ts'
import { RUN_OUTPUT_MAX_BYTES, RUNS_KEPT_PER_APP, startRun } from '../modules/jobs/service.ts'
import { getProject } from '../modules/projects/repo.ts'
import { ownerMayRun, resolveMounts } from '../modules/storage/service.ts'
import { ensureOwnerNetwork } from './app-container.ts'
import { ensureStack } from './stack.ts'

// Running jobs (D65). Output is saved every couple of seconds while a run goes, so the command box
// can show it as it comes, and once more at the end.

const FLUSH_MS = 2_000
/** How far back a schedule missed during a restart is still honoured. */
const CATCH_UP_MINUTES = 5

/** The container of one run, e.g. `hangar-run-blog-1a2b3c4d`. */
export const runContainerName = (projectName: string, runId: string) =>
  `hangar-run-${projectName}-${runId.slice(0, 8)}`

/** Keeps the end of a run's output under the limit, cutting at a line break where it can. */
export function keepTail(text: string, max = RUN_OUTPUT_MAX_BYTES): { text: string; cut: boolean } {
  if (Buffer.byteLength(text) <= max) return { text, cut: false }
  let tail = Buffer.from(text).subarray(-max).toString('utf8')
  const newline = tail.indexOf('\n')
  if (newline >= 0 && newline < 1000) tail = tail.slice(newline + 1)
  return { text: tail, cut: true }
}

export async function executeRun(
  ctx: Ctx,
  runId: string,
  controllers: Map<string, AbortController>,
): Promise<void> {
  const run = await repo.getRun(ctx.db, runId)
  if (!run || run.status !== 'running') return
  const finish = async (patch: Partial<repo.JobRun>) => {
    // A run someone stopped stays "cancelled"; everything else records how it ended.
    const now = await repo.getRun(ctx.db, runId)
    const cancelled = now?.status === 'cancelled'
    await repo.updateRun(ctx.db, runId, {
      ...patch,
      ...(cancelled ? { status: 'cancelled' } : {}),
      finishedAt: new Date(),
    })
    // The owner hears about failed jobs (D66), but not about the command box: they are watching.
    if (patch.status === 'failed' && !cancelled && run.trigger !== 'console') {
      const job = run.jobId ? await repo.getJobById(ctx.db, run.jobId) : null
      const reason =
        patch.error ??
        (patch.exitCode != null ? `It exited with code ${patch.exitCode}` : 'It failed')
      await alertJobFailed(ctx, run, job?.name ?? null, reason)
    }
  }

  const project = await getProject(ctx.db, run.projectId)
  const deployment = project?.currentDeploymentId
    ? await getDeployment(ctx.db, project.currentDeploymentId)
    : null
  if (!project || !deployment?.imageTag || !(await ctx.docker.imageExists(deployment.imageTag))) {
    await finish({
      status: 'failed',
      error: 'The app has no live version to run the command in. Deploy it, then try again.',
    })
    return
  }

  // A command would start the app's databases on files that are being replaced.
  if (await isRestoring(ctx.db, project.id)) {
    await finish({
      status: 'failed',
      error: 'A backup of this app is being restored. Try again when it is done.',
    })
    return
  }
  // The same check as at every deploy: what only an admin can grant goes with the admin role.
  if (!(await ownerMayRun(ctx, project))) {
    await finish({
      status: 'failed',
      error:
        'This app uses something only an admin can grant, like a library or the computer’s network, and its owner is no longer an admin.',
    })
    return
  }

  const controller = new AbortController()
  controllers.set(runId, controller)
  const timer = setTimeout(() => controller.abort('timeout'), run.timeoutMinutes * 60_000)
  let output = ''
  let truncated = false
  let dirty = false
  const flush = async () => {
    if (!dirty) return
    dirty = false
    await repo.updateRun(ctx.db, runId, { output, truncated }).catch(() => {})
  }
  const flusher = setInterval(() => void flush(), FLUSH_MS)
  try {
    const env = await getEnv(ctx, project.id)
    const network = await ensureOwnerNetwork(ctx, project.ownerId)
    const mounts = await resolveMounts(ctx, project, null)
    // Its databases (D63) and other parts (D44) are up, so a migration can reach them.
    const stackNetwork = await ensureStack(ctx, project)
    const exitCode = await ctx.docker.runOnce(
      {
        name: runContainerName(project.name, runId),
        image: deployment.imageTag,
        projectId: project.id,
        runId,
        command: run.command,
        env: { ...env, PORT: String(deployment.port ?? project.port ?? 3000) },
        memoryLimitMb: project.memoryLimitMb,
        network,
        mounts,
        hostNetwork: project.hostNetwork,
        ...(stackNetwork ? { extraNetworks: [stackNetwork] } : {}),
      },
      (text) => {
        const kept = keepTail(output + text)
        output = kept.text
        truncated ||= kept.cut
        dirty = true
      },
      controller.signal,
    )
    clearInterval(flusher)
    const timedOut = controller.signal.reason === 'timeout'
    await finish({
      status: exitCode === 0 && !timedOut ? 'succeeded' : 'failed',
      exitCode,
      output,
      truncated,
      error: timedOut
        ? `It was stopped after ${run.timeoutMinutes} minutes, its time limit.`
        : null,
    })
  } catch (error) {
    clearInterval(flusher)
    const message = error instanceof Error ? error.message : String(error)
    const noShell = /executable file not found|no such file or directory/i.test(message)
    await finish({
      status: 'failed',
      output,
      truncated,
      error: noShell
        ? 'This app’s image has no shell (sh), so Hangar cannot run commands in it.'
        : `The command could not start: ${message}`,
    })
    ctx.log.warn({ err: error, runId }, 'A job run failed to start')
  } finally {
    clearTimeout(timer)
    controllers.delete(runId)
  }
}

/** Starts every enabled job whose schedule is due this minute. */
export async function startDueJobs(ctx: Ctx, now = new Date()): Promise<void> {
  const minute = new Date(Math.floor(now.getTime() / 60_000) * 60_000)
  for (const job of await repo.listEnabledJobs(ctx.db)) {
    const cron = parseCron(job.schedule)
    if (!cron) continue
    // The last few minutes too: a job due while Hangar was restarting still runs, once. Claiming
    // the minute keeps one that already ran, or was made since, from running again.
    const due = Array.from({ length: CATCH_UP_MINUTES + 1 }, (_, i) => i)
      .map((ago) => new Date(minute.getTime() - ago * 60_000))
      .find((at) => cronDue(cron, at, job.timezone))
    if (!due || !(await repo.claimMinute(ctx.db, job.id, due))) continue
    const project = await getProject(ctx.db, job.projectId)
    // A stopped app's jobs wait until it runs again.
    if (!project || project.desiredState !== 'running' || !project.currentDeploymentId) continue
    await startRun(ctx, project, {
      jobId: job.id,
      command: job.command,
      trigger: 'schedule',
      timeoutMinutes: job.timeoutMinutes,
    }).catch((error: unknown) =>
      ctx.log.warn({ err: error, job: job.name }, 'Could not start a scheduled job'),
    )
  }
}

/** After a restart: runs cut short are marked as such, and their containers removed. */
export async function recoverRuns(ctx: Ctx): Promise<void> {
  for (const run of await repo.listRunningRuns(ctx.db)) {
    await repo.updateRun(ctx.db, run.id, {
      status: 'failed',
      error: 'Hangar restarted while this was running.',
      finishedAt: new Date(),
    })
  }
  for (const container of await ctx.docker.listManagedRuns()) {
    await ctx.runtime.remove(container.id)
  }
}

export const pruneRuns = (ctx: Ctx) => repo.pruneRuns(ctx.db, RUNS_KEPT_PER_APP)
