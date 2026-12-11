import {
  type JobRunDetail,
  type JobRunView,
  type JobView,
  MAX_JOBS_PER_APP,
  nextCronRun,
  parseCron,
  type RunTrigger,
} from '@hangar/shared'
import type { Ctx } from '../../context.ts'
import { conflict, notFound } from '../../errors.ts'
import type { Project } from '../projects/repo.ts'
import * as repo from './repo.ts'

// Jobs (D65): commands an app runs on a schedule or on demand, like a nightly cleanup or a
// database migration. Each run starts a fresh container of the app's live image, with its env
// vars, storage and private network, runs one command with `sh -c`, keeps what it printed, and
// goes away. The command box on an app's page is the same thing without a schedule.

/** How much of a run's output is kept: its end, which holds the error when there is one. */
export const RUN_OUTPUT_MAX_BYTES = 256 * 1024
/** Runs kept per app, newest first; older ones are deleted by the hourly cleanup. */
export const RUNS_KEPT_PER_APP = 100

const iso = (d: Date | null) => (d ? d.toISOString() : null)

export function runView(
  run: Omit<repo.JobRun, 'output' | 'truncated' | 'projectId' | 'timeoutMinutes'>,
): JobRunView {
  return {
    id: run.id,
    jobId: run.jobId,
    command: run.command,
    trigger: run.trigger,
    status: run.status,
    exitCode: run.exitCode,
    error: run.error,
    startedAt: run.startedAt.toISOString(),
    finishedAt: iso(run.finishedAt),
  }
}

export function runDetail(run: repo.JobRun): JobRunDetail {
  return { ...runView(run), output: run.output, truncated: run.truncated }
}

function jobView(job: repo.Job, lastRun: repo.JobRun | undefined, now = new Date()): JobView {
  const cron = parseCron(job.schedule)
  return {
    id: job.id,
    name: job.name,
    command: job.command,
    schedule: job.schedule,
    timezone: job.timezone,
    timeoutMinutes: job.timeoutMinutes,
    enabled: job.enabled,
    nextRunAt: job.enabled && cron ? iso(nextCronRun(cron, now, job.timezone)) : null,
    lastRun: lastRun ? runView(lastRun) : null,
    createdAt: job.createdAt.toISOString(),
  }
}

export async function listJobViews(ctx: Ctx, project: Project): Promise<JobView[]> {
  const jobs = await repo.listJobs(ctx.db, project.id)
  const last = await repo.lastRuns(
    ctx.db,
    jobs.map((j) => j.id),
  )
  return jobs.map((j) => jobView(j, last.get(j.id)))
}

async function oneJobView(ctx: Ctx, job: repo.Job): Promise<JobView> {
  const last = await repo.lastRuns(ctx.db, [job.id])
  return jobView(job, last.get(job.id))
}

const nameTaken = (name: string) =>
  conflict('job_exists', `This app already has a job called ${name}.`, 'Choose another name.')

export async function createJob(
  ctx: Ctx,
  project: Project,
  input: {
    name: string
    command: string
    schedule: string
    timezone: string
    timeoutMinutes: number
    enabled: boolean
  },
): Promise<JobView> {
  const existing = await repo.listJobs(ctx.db, project.id)
  if (existing.length >= MAX_JOBS_PER_APP) {
    throw conflict('too_many_jobs', `An app can have at most ${MAX_JOBS_PER_APP} jobs.`)
  }
  if (existing.some((j) => j.name === input.name)) throw nameTaken(input.name)
  // A new job starts counting from now, so it never runs a minute that has already passed.
  const job = await repo.insertJob(ctx.db, {
    ...input,
    projectId: project.id,
    lastScheduledAt: new Date(),
  })
  return oneJobView(ctx, job)
}

export async function updateJob(
  ctx: Ctx,
  project: Project,
  jobId: string,
  patch: Partial<Parameters<typeof createJob>[2]>,
): Promise<JobView> {
  const job = await repo.getJob(ctx.db, project.id, jobId)
  if (!job) throw notFound('Job')
  if (patch.name && patch.name !== job.name) {
    const existing = await repo.listJobs(ctx.db, project.id)
    if (existing.some((j) => j.name === patch.name)) throw nameTaken(patch.name)
  }
  const updated = await repo.updateJob(ctx.db, job.id, {
    ...patch,
    // A changed schedule starts from now, like a new job.
    ...(patch.schedule || patch.timezone || patch.enabled ? { lastScheduledAt: new Date() } : {}),
  })
  return oneJobView(ctx, updated)
}

export async function deleteJob(ctx: Ctx, project: Project, jobId: string): Promise<void> {
  const job = await repo.getJob(ctx.db, project.id, jobId)
  if (!job) throw notFound('Job')
  await repo.deleteJob(ctx.db, job.id)
}

/** Records a run and hands it to the worker. */
export async function startRun(
  ctx: Ctx,
  project: Project,
  run: { jobId: string | null; command: string; trigger: RunTrigger; timeoutMinutes: number },
): Promise<repo.JobRun> {
  if (!project.currentDeploymentId) {
    throw conflict(
      'not_deployed',
      'This app has not been deployed yet, so there is nothing to run the command in.',
      'Deploy it once, then try again.',
    )
  }
  const created = await repo.insertRun(ctx.db, { ...run, projectId: project.id })
  await ctx.queue.send('run', { runId: created.id })
  return created
}

export async function runJobNow(ctx: Ctx, project: Project, jobId: string): Promise<JobRunView> {
  const job = await repo.getJob(ctx.db, project.id, jobId)
  if (!job) throw notFound('Job')
  return runView(
    await startRun(ctx, project, {
      jobId: job.id,
      command: job.command,
      trigger: 'manual',
      timeoutMinutes: job.timeoutMinutes,
    }),
  )
}

export async function projectRun(ctx: Ctx, project: Project, runId: string) {
  const run = await repo.getRun(ctx.db, runId)
  if (!run || run.projectId !== project.id) throw notFound('Run')
  return run
}

/** Marks a run cancelled and tells the worker to stop its container. */
export async function stopRun(ctx: Ctx, project: Project, runId: string): Promise<void> {
  const run = await projectRun(ctx, project, runId)
  if (run.status !== 'running') return
  await repo.updateRun(ctx.db, run.id, { status: 'cancelled' })
  await ctx.events.publish('run_cancel', { runId: run.id })
}
