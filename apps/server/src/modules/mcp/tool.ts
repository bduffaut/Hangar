// What a tool is (D100), and what the files of tools share.
import type { McpPermission } from '@hangar/shared'
import type { z } from 'zod'
import type { Ctx } from '../../context.ts'
import { moduleRegistry } from '../../core/modules/index.ts'
import { UserError } from '../../errors.ts'
import type { KeyHolder } from './keys.ts'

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
