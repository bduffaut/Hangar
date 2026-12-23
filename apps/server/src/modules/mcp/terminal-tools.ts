// Terminals on the owner's computers, for Claude Code (D103): the same tmux sessions as the
// browser's, over the computer's own link (D91). The key's permission is enough; what a session
// does after that is everything the person's account can do.
import { CLUSTER_MODULE_ID, terminalSessionName } from '@hangar/shared'
import { setTimeout as sleep } from 'node:timers/promises'
import { z } from 'zod'
import type { Ctx } from '../../context.ts'
import { UserError } from '../../errors.ts'
import { listComputers } from '../cluster/store.ts'
import { type ControlAnswer, type ControlStep, terminals } from '../cluster/terminal.ts'
import { quoteLog } from './text.ts'
import { moduleSettings, tool } from './tool.ts'

const DEFAULT_SESSION = 'claude-code'
const LOOK_EVERY_MS = 400
/** Well inside the 5 minutes after which Claude Code gives up on a silent call. */
const WAIT_MAX = 120
const LINES_MAX = 500
const KEYS = [
  'Enter',
  'Escape',
  'Tab',
  'BTab',
  'Space',
  'BSpace',
  'Up',
  'Down',
  'Left',
  'Right',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'C-a',
  'C-c',
  'C-d',
  'C-e',
  'C-l',
  'C-r',
  'C-u',
  'C-z',
] as const

const where = {
  computer: z
    .string()
    .min(1)
    .max(60)
    .describe('Which computer, by its name in list_computers. The server can be one.'),
  session: terminalSessionName
    .default(DEFAULT_SESSION)
    .describe('A session’s name. Left out: Claude Code’s own.'),
}
const lines = z.number().int().min(1).max(LINES_MAX).default(60).describe('At most this many lines')
const target = (i: { computer: string; session: string }) => `${i.computer}, ${i.session}`

/** Takes one step, after checking again that the terminal is on: it can be switched off any time. */
async function step(ctx: Ctx, name: string, what: ControlStep): Promise<ControlAnswer> {
  await moduleSettings(ctx, CLUSTER_MODULE_ID)
  const computer = (await listComputers(ctx.db)).find((c) => c.name === name)
  if (!computer) {
    throw new UserError(
      404,
      'not_found',
      `There is no computer called ${name}.`,
      'list_computers shows the names.',
    )
  }
  if (!computer.terminal) {
    throw new UserError(
      409,
      'terminal_off',
      `The terminal is switched off for ${name}.`,
      'The user can switch it on under Computers.',
    )
  }
  return terminals.control(computer.id, name, what)
}

const screen = (seen: ControlAnswer) => {
  const state = seen.prompt ? 'At a prompt' : `Running ${seen.program || 'a program'}`
  const text = seen.text.trim() ? quoteLog(seen.text.split('\n'), {}) : 'The screen is empty.'
  return `${state}, in ${seen.folder}.\n${text}`
}

/**
 * How the last command ended, asked as a command of its own: added to the first one it would break
 * on a comment or an `&`. The space in front keeps it out of the history where the shell does that.
 */
async function exitCode(
  ctx: Ctx,
  { computer, session }: { computer: string; session: string },
  shell: string,
): Promise<number | null> {
  const last = shell.replace(/^-/, '') === 'fish' ? '$status' : '$?'
  try {
    const { line } = await step(ctx, computer, {
      do: 'run',
      session,
      text: ` echo "exit:${last}"`,
    })
    const look = () => step(ctx, computer, { do: 'read', session, lines: 5, since: line })
    const { seen } = await settle(look, 5)
    const code = /^exit:(\d{1,3})$/m.exec(seen.text)?.[1]
    return code === undefined ? null : Number(code)
  } catch {
    // The person started something in the session meanwhile, or it ended. The output still counts.
    return null
  }
}

/** Looks until the session is back at a prompt and its screen is still, or the time is up. */
async function settle(
  look: () => Promise<ControlAnswer>,
  seconds: number,
): Promise<{ seen: ControlAnswer; done: boolean }> {
  const end = Date.now() + seconds * 1000
  let before: string | null = null
  for (;;) {
    await sleep(LOOK_EVERY_MS)
    const seen = await look()
    if (seen.prompt && seen.text === before) return { seen, done: true }
    if (Date.now() >= end) return { seen, done: false }
    before = seen.prompt ? seen.text : null
  }
}

export const TERMINAL_TOOLS = [
  tool({
    name: 'open_session',
    title: 'Open a terminal session',
    description:
      'Starts a terminal session on a computer, or finds the one with that name. list_computers shows the open ones.',
    permission: 'terminal',
    changes: 'adds',
    input: z.object({
      ...where,
      folder: z.string().max(300).default('~').describe('Where a new session starts'),
    }),
    target,
    async run(ctx, _holder, { computer, session, folder }) {
      const seen = await step(ctx, computer, { do: 'open', session, folder })
      return seen.made
        ? `${session} is open on ${computer}, in ${seen.folder}.`
        : `${session} was open already on ${computer}, in ${seen.folder}, ${seen.prompt ? 'at a prompt' : `running ${seen.program}`}.`
    },
  }),
  tool({
    name: 'run_command',
    title: 'Run a command on a computer',
    description:
      'Types a command into a session that is at its prompt, opening the session if needed, and returns what it printed. Waits up to `wait_seconds`; a command that takes longer keeps running, and read_screen shows how it is getting on. The exit code comes with it.',
    permission: 'terminal',
    changes: 'interrupts',
    input: z.object({
      ...where,
      command: z.string().min(1).max(4000).describe('One line, for the shell'),
      wait_seconds: z.number().int().min(1).max(WAIT_MAX).default(20),
      lines,
    }),
    // On record for the person to see, unlike keys, which may be a password.
    target: (i) => `${target(i)}: ${i.command.slice(0, 200)}`,
    async run(ctx, _holder, input) {
      const { computer, session } = input
      const opened = await step(ctx, computer, { do: 'open', session })
      if (opened.made) {
        // The shell reads its settings first; what is typed before that can be lost.
        await settle(() => step(ctx, computer, { do: 'read', session, lines: 5 }), 10)
      }
      const { line } = await step(ctx, computer, { do: 'run', session, text: input.command })
      const { seen, done } = await settle(
        () => step(ctx, computer, { do: 'read', session, lines: input.lines, since: line }),
        input.wait_seconds,
      )
      if (!done) {
        return `Not finished after ${input.wait_seconds} seconds, and still running. Look with read_screen.\n${screen(seen)}`
      }
      const code = await exitCode(ctx, input, seen.program)
      return `${code === null ? '' : `Exit code ${code}. `}${screen(seen)}`
    },
  }),
  tool({
    name: 'read_screen',
    title: 'Read a terminal',
    description: 'The newest lines of a terminal session, and what is running in it.',
    permission: 'terminal',
    input: z.object({ ...where, lines }),
    target,
    run: async (ctx, _holder, { computer, session, lines: count }) =>
      screen(await step(ctx, computer, { do: 'read', session, lines: count })),
  }),
  tool({
    name: 'send_keys',
    title: 'Type into a terminal',
    description:
      'Types text into whatever a session is running, then presses keys, and returns the screen a second later. For answering a question or stopping a program (C-c). To run a command, use run_command.',
    permission: 'terminal',
    changes: 'interrupts',
    input: z.object({
      ...where,
      text: z.string().max(4000).default('').describe('Typed as it is, without Enter'),
      keys: z.array(z.enum(KEYS)).max(20).default([]).describe('Pressed after the text, in order'),
    }),
    // Never the text: it may answer a password prompt.
    target: (i) =>
      [target(i), i.text && 'text', ...i.keys].filter(Boolean).join(', ').slice(0, 200),
    async run(ctx, _holder, { computer, session, text, keys }) {
      if (!text && !keys.length) {
        throw new UserError(400, 'nothing_to_type', 'Give some text or keys.')
      }
      await step(ctx, computer, { do: 'keys', session, text, keys })
      await sleep(1000)
      return screen(await step(ctx, computer, { do: 'read', session, lines: 50 }))
    },
  }),
]
