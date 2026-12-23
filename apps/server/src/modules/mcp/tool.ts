// What a tool is (D100), and what the files of tools share.
import type { McpPermission } from '@hangar/shared'
import { z } from 'zod'
import type { Ctx } from '../../context.ts'
import { moduleRegistry } from '../../core/modules/index.ts'
import { UserError } from '../../errors.ts'
import type { Project } from '../projects/repo.ts'
import { listUsableProjects } from '../teams/repo.ts'
import type { KeyHolder } from './keys.ts'
import { cap } from './text.ts'

export interface Tool<I extends z.ZodObject> {
  name: string
  title: string
  description: string
  permission: McpPermission
  /** Changes something. */
  changes?: 'adds' | 'interrupts'
  input: I
  /** What the activity list says the call was about. Never put a secret or an answer here. */
  target?: (input: z.output<I>) => string | null
  run: (ctx: Ctx, holder: KeyHolder, input: z.output<I>) => Promise<string>
}

export const tool = <I extends z.ZodObject>(t: Tool<I>) => t as unknown as Tool<z.ZodObject>

export const json = (value: unknown) => cap(JSON.stringify(value, null, 1))

export const app = z.string().min(1).max(100).describe('The app’s name, as list_apps shows it')

/** An app this key's admin can use, by name; the same rule as the dashboard (D85). */
export async function findApp(ctx: Ctx, holder: KeyHolder, name: string): Promise<Project> {
  const project = (await listUsableProjects(ctx.db, holder.user.id)).find((p) => p.name === name)
  if (!project) {
    throw new UserError(
      404,
      'not_found',
      `There is no app called ${name} that this key can see.`,
      'list_apps shows the names.',
    )
  }
  return project
}

/** A module's settings, or why there is nothing to use while it is off. */
export async function moduleSettings(ctx: Ctx, id: string): Promise<Record<string, unknown>> {
  const registry = moduleRegistry(ctx)
  const { enabled, settings } = await registry.state(id)
  if (!enabled) {
    throw new UserError(
      409,
      'module_off',
      `The ${registry.get(id).name} module is off, so there is nothing to read.`,
      'It can be turned on under Settings → System → Modules.',
    )
  }
  return settings
}
