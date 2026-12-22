// Changes to hangar.yml through a tool (D102): small replacements rather than a whole file, so
// nothing is retyped that was not meant to change, and what only a person may do is refused.
import { MCP_MODULE_ID } from '@hangar/shared'
import { z } from 'zod'
import type { PlanGuard, Proposal } from '../../core/config/sync.ts'
import { UserError } from '../../errors.ts'
import type { KeyHolder } from './keys.ts'
import { hideUnsealed } from './text.ts'

const EDITS_MAX = 20

export const edits = z
  .array(
    z.object({
      old_text: z
        .string()
        .min(1)
        .max(20_000)
        .describe('Text in the file now, exactly, with its spaces. It must be there only once.'),
      new_text: z.string().max(20_000).describe('What to put in its place'),
    }),
  )
  .min(1)
  .max(EDITS_MAX)
  .describe('Replacements, made in order')

type Edits = z.output<typeof edits>

/** Makes the replacements in the file's text. */
export const editor =
  (list: Edits) =>
  (text: string): string => {
    // Whether a replacement matches would otherwise tell what a hidden value is.
    if (hideUnsealed(text) !== text) {
      throw new UserError(
        409,
        'edit_pending',
        'hangar.yml has an edit with values that are not sealed yet.',
        'Wait a few seconds for Hangar to apply it, or finish it under Settings → Configuration.',
      )
    }
    return list.reduce((now, { old_text, new_text }, i) => {
      const at = now.indexOf(old_text)
      if (at < 0 || now.indexOf(old_text, at + 1) >= 0) {
        throw new UserError(
          409,
          at < 0 ? 'no_match' : 'many_matches',
          at < 0
            ? `The old_text of edit ${i + 1} is not in hangar.yml.`
            : `The old_text of edit ${i + 1} is in hangar.yml more than once. Include the lines around it.`,
          'get_hangar_yml shows the file as it is now.',
        )
      }
      return now.slice(0, at) + new_text + now.slice(at + old_text.length)
    }, text)
  }

/** What stays with a person in the dashboard: deleting, sharing, and Claude Code's own access. */
export const guardFor =
  (holder: KeyHolder): PlanGuard =>
  (plan, current) =>
    plan.changes.flatMap((change): string[] => {
      const only = 'That can only be done in the dashboard.'
      switch (change.kind) {
        case 'server':
          return []
        case 'module':
          return change.id === MCP_MODULE_ID
            ? [`This changes the settings of Claude Code’s own access. ${only}`]
            : []
        case 'remove':
          return [`This would delete the app ${change.app}. ${only}`]
        case 'create':
          return [
            ...(change.to.owner === holder.user.username
              ? []
              : [`This would add ${change.app} to someone else’s account. ${only}`]),
            ...(change.to.team ? [`This would share ${change.app} with a team. ${only}`] : []),
          ]
        case 'update': {
          const { app, to, fields } = change
          const from = current.apps[app]
          const has = (field: (typeof fields)[number]) => fields.includes(field)
          const loses =
            has('storage') &&
            !from?.storage.every((s) =>
              to.storage.some((t) => t.name === s.name && t.drive === s.drive),
            )
          return [
            ...(has('team') ? [`This would change who can use ${app}. ${only}`] : []),
            ...(loses ? [`This would take storage away from ${app}. ${only}`] : []),
            ...(has('addons') && !from?.addons.every((a) => to.addons.includes(a))
              ? [`This would remove a database from ${app}. ${only}`]
              : []),
          ]
        }
      }
    })

/** Nothing was changed, and why, as the tool's failure. */
export function refuse(outcome: Proposal): never {
  if (outcome.state === 'refused') {
    throw new UserError(409, 'refused', `Nothing was changed.\n${outcome.problems.join('\n')}`)
  }
  throw new UserError(
    409,
    'config_changed',
    'Nothing was changed: hangar.yml, or what this would do, is different from the plan.',
    'Run plan_hangar_yml again and show the user the new plan.',
  )
}
