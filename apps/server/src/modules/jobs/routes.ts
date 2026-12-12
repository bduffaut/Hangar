import { contract } from '@hangar/shared'
import { type Http, OK, route } from '../../http/server.ts'
import { usableProject } from '../projects/service.ts'
import { listRuns } from './repo.ts'
import {
  createJob,
  deleteJob,
  listJobViews,
  projectRun,
  runDetail,
  runJobNow,
  runView,
  startRun,
  stopRun,
  updateJob,
} from './service.ts'

export function jobRoutes(http: Http) {
  const { ctx } = http
  const owned = (userId: string, id: string) => usableProject(ctx, userId, id)

  route(http, contract.listJobs, async ({ auth, params }) =>
    listJobViews(ctx, await owned(auth.user.id, params.id)),
  )
  route(http, contract.createJob, async ({ auth, params, body }) =>
    createJob(ctx, await owned(auth.user.id, params.id), body),
  )
  route(http, contract.updateJob, async ({ auth, params, body }) =>
    updateJob(ctx, await owned(auth.user.id, params.id), params.jobId, body),
  )
  route(http, contract.deleteJob, async ({ auth, params }) => {
    await deleteJob(ctx, await owned(auth.user.id, params.id), params.jobId)
    return OK
  })
  route(http, contract.runJob, async ({ auth, params }) =>
    runJobNow(ctx, await owned(auth.user.id, params.id), params.jobId),
  )
  route(http, contract.listJobRuns, async ({ auth, params }) => {
    const project = await owned(auth.user.id, params.id)
    return (await listRuns(ctx.db, project.id)).map(runView)
  })
  route(http, contract.getJobRun, async ({ auth, params }) =>
    runDetail(await projectRun(ctx, await owned(auth.user.id, params.id), params.runId)),
  )
  route(http, contract.stopJobRun, async ({ auth, params }) => {
    await stopRun(ctx, await owned(auth.user.id, params.id), params.runId)
    return OK
  })
  // The command box (D65): one command, run once, like a job without a schedule.
  route(http, contract.runCommand, async ({ auth, params, body }) => {
    const project = await owned(auth.user.id, params.id)
    return runView(
      await startRun(ctx, project, {
        jobId: null,
        command: body.command,
        trigger: 'console',
        timeoutMinutes: body.timeoutMinutes,
      }),
    )
  })
}
