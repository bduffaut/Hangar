// hangar.yml from Settings → Configuration: the same validate, plan, apply and history steps as the
// `hangar config` command, for people who never open a terminal.
import { contract } from '@hangar/shared'
import { UserError } from '../../errors.ts'
import { route, type Http } from '../../http/server.ts'
import { listRevisions } from './current.ts'
import { configSync } from './sync.ts'

const HISTORY_SHOWN = 20

export function configRoutes(http: Http) {
  const { ctx } = http
  const sync = configSync(ctx)

  const fileView = async () => ({ ...(await sync.read()), path: sync.store.file })

  route(http, contract.getConfigFile, fileView)

  route(http, contract.checkConfig, async ({ body }) => sync.preview(body.text))

  route(http, contract.saveConfig, async ({ body }) => {
    const outcome = await sync.save(body.text, body.hash)
    if (outcome.conflict) {
      throw new UserError(
        409,
        'config_changed',
        'hangar.yml changed while you were editing it.',
        'Copy your edit, load the file again, and make the edit once more.',
      )
    }
    const file = await fileView()
    if (!outcome.ok)
      return { ok: false, problems: outcome.problems, changes: [], failures: [], file }
    return {
      ok: outcome.failures.length === 0,
      problems: outcome.problems.map((message) => ({ path: '', line: null, message })),
      changes: outcome.lines,
      failures: outcome.failures,
      file,
    }
  })

  route(http, contract.configHistory, async () => ({
    revisions: (await listRevisions(ctx, HISTORY_SHOWN)).map((r) => ({
      id: r.id,
      at: r.createdAt.toISOString(),
      source: r.source,
      changes: r.changes,
      problems: r.problems,
    })),
  }))
}
