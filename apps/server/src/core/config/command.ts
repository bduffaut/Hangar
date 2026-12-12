// `config …` for both CLIs: hangar (the everyday one) and hangar-admin (kept for scripts that
// already call it). Each prints for a person and sets the exit code for a script.
import { formatProblems } from '@hangar/shared/config'
import type { Ctx } from '../../context.ts'
import { listRevisions } from './current.ts'
import { configSync } from './sync.ts'

/** All of standard input. */
export async function readAll(): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf8')
}

export async function configCommand(ctx: Ctx, args: string[], usage: () => void): Promise<void> {
  const sync = configSync(ctx)
  const [sub, arg] = args
  switch (sub) {
    case 'validate': {
      const text = arg === '-' ? await readAll() : (await sync.store.read())?.text
      if (text === undefined) throw new Error(`There is no ${sync.store.file} yet.`)
      const problems = sync.validate(text)
      if (problems.length) {
        console.log(formatProblems(problems))
        process.exitCode = 1
      } else console.error('hangar.yml is valid.')
      return
    }
    case 'plan': {
      const outcome = await sync.plan()
      if (!outcome.ok) {
        console.log(formatProblems(outcome.problems))
        process.exitCode = 1
        return
      }
      console.log(
        outcome.lines.length
          ? outcome.lines.join('\n')
          : 'Nothing to change: the server matches hangar.yml.',
      )
      return
    }
    case 'apply': {
      const outcome = await sync.apply()
      if (!outcome.ok) {
        console.log(formatProblems(outcome.problems))
        process.exitCode = 1
        return
      }
      for (const line of outcome.lines) console.log(line)
      for (const line of [...outcome.problems, ...outcome.failures]) console.log(`! ${line}`)
      if (!outcome.lines.length && !outcome.failures.length && !outcome.problems.length) {
        console.error('Nothing to change: the server matches hangar.yml.')
      }
      if (outcome.failures.length || outcome.problems.length) process.exitCode = 1
      return
    }
    case 'show':
      process.stdout.write(await sync.render())
      return
    case 'history':
      for (const revision of await listRevisions(ctx, Number(arg) || 20)) {
        const when = revision.createdAt.toISOString().slice(0, 19).replace('T', ' ')
        console.log(
          `${when}  ${revision.source}${revision.problems.length ? '  (not applied in full)' : ''}`,
        )
        for (const line of [...revision.changes, ...revision.problems.map((p) => `! ${p}`)]) {
          console.log(`    ${line}`)
        }
      }
      return
    default:
      usage()
      process.exitCode = 1
  }
}
