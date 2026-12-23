// Charter nodes (D90): extra computers that run queued jobs while nobody is using them. Hangar
// keeps the queue and decides when a computer may work; k3s runs the jobs there. Jobs never run
// on the server itself.
import { z } from 'zod'

export const CLUSTER_MODULE_ID = 'cluster'

/** Where the command-line setup on a new computer finds its files. Public, and hold no secrets. */
export const CHARTER_FILES = [
  'setup.sh',
  'charter.py',
  'watcher.ps1',
  'install-watcher.ps1',
  'terminal.py',
  'keeper.ps1',
] as const

export const COMPUTER_STATES = [
  'never',
  'offline',
  'joining',
  'idle',
  'working',
  'in_use',
  'away',
  'paused',
] as const
export type ComputerState = (typeof COMPUTER_STATES)[number]

export const QUEUE_STATUSES = ['waiting', 'running', 'succeeded', 'failed', 'cancelled'] as const
export type QueueStatus = (typeof QUEUE_STATUSES)[number]

export const QUEUE_JOBS_LISTED = 50
export const DEFAULT_IDLE_MINUTES = 10

export const computerName = z
  .string()
  .trim()
  .regex(/^[a-z][a-z0-9-]{1,30}$/, 'Use 2 to 31 lowercase letters, numbers and dashes.')

/** A terminal session on a computer: a tmux session of the person who set it up (D91). */
export const terminalSessionName = z
  .string()
  .trim()
  .regex(/^[a-z0-9][a-z0-9-]{0,30}$/, 'Use up to 31 lowercase letters, numbers and dashes.')

/** A program Hangar keeps running in a terminal session, such as Claude Code (D91). */
export const keptSession = z.object({
  name: terminalSessionName,
  /** Where it starts: a folder in that person's home, like ~/code/hangar. */
  folder: z
    .string()
    .trim()
    .min(1, 'Say which folder it runs in.')
    .max(200)
    .regex(/^(~|\/)[^\0\n'"`$\\]*$/, 'Start the folder with ~ or /, like ~/code/hangar.'),
  command: z.string().trim().min(1, 'Say what to run.').max(500),
})
export type KeptSession = z.infer<typeof keptSession>

/** What Hangar keeps running for Claude Code, by default in the home folder. */
export const CLAUDE_KEPT_SESSION: KeptSession = {
  name: 'claude',
  folder: '~',
  command: 'claude remote-control',
}

export const KEPT_STATES = ['running', 'starting', 'failing', 'unknown'] as const

export const terminalSessionView = z.object({
  name: z.string(),
  /** Browser tabs and terminals showing it now. */
  attached: z.number(),
  createdAt: z.string().nullable(),
  /** The program running in it, like `claude`. Null is a shell at its prompt, or not known. */
  running: z.string().nullable(),
})

/**
 * What a computer's terminal agent can do beyond carrying keys and output (D99); `control` is Claude
 * Code using a session (D103), and `history` is the browser scrolling by itself (D106). The agent on a computer is updated by hand, so an older one may lack
 * these.
 */
export const TERMINAL_FEATURES = ['files', 'scroll', 'control', 'history'] as const
export type TerminalFeature = (typeof TERMINAL_FEATURES)[number]

/** The largest file the terminal takes, and the bytes of it sent in one message. */
export const TERMINAL_FILE_MAX = 25 * 1024 * 1024
export const TERMINAL_FILE_PIECE = 192 * 1024

/** Lines of a session's history the browser asks for, to scroll through by itself (D106). */
export const TERMINAL_HISTORY_LINES = 5000

export const keptSessionView = keptSession.extend({
  state: z.enum(KEPT_STATES),
  /** Times Hangar started it again since the computer's agent started. */
  restarts: z.number(),
  startedAt: z.string().nullable(),
})

/** What keeps the computer reachable while you are away, as it last reported (D91). */
export const computerHealth = z.object({
  /** When Windows last started; null on Linux or when not known. */
  windowsStartedAt: z.string().max(40).nullable(),
  /** When Linux (WSL) last started. */
  linuxStartedAt: z.string().max(40).nullable(),
  /** Whether WSL is set to start with Windows, before anyone signs in. */
  startsWithWindows: z.boolean().nullable(),
  /** Each part Hangar needs, and whether it is running. */
  services: z
    .array(
      z.object({
        name: z.string().max(60),
        running: z.boolean(),
        restarts: z.number().int().nonnegative().max(1_000_000),
      }),
    )
    .max(20),
})
export type ComputerHealth = z.infer<typeof computerHealth>

export const computerView = z.object({
  id: z.uuid(),
  name: z.string(),
  /** The computer Hangar runs on (D105): it has a terminal, and never runs queued jobs. */
  isServer: z.boolean(),
  state: z.enum(COMPUTER_STATES),
  /** What it has, as it last reported. */
  cores: z.number().nullable(),
  memoryGb: z.number().nullable(),
  gpu: z.string().nullable(),
  lastSeenAt: z.string().nullable(),
  awayUntil: z.string().nullable(),
  paused: z.boolean(),
  idleMinutes: z.number(),
  /**
   * Someone is signed in to Windows but its watcher is not reporting, so Hangar cannot tell
   * whether they are using it and gives it no jobs. Run install-watcher.ps1 on it.
   */
  watcherMissing: z.boolean(),
  health: computerHealth.nullable(),
  terminal: z.object({
    /** Allowed in Hangar for this computer. */
    enabled: z.boolean(),
    /** Its terminal agent is connected now. */
    connected: z.boolean(),
    /** What its agent can do; empty for one from before these existed. */
    features: z.array(z.enum(TERMINAL_FEATURES)),
    sessions: z.array(terminalSessionView),
    kept: z.array(keptSessionView),
  }),
})
export type ComputerView = z.infer<typeof computerView>

export const queueJobView = z.object({
  id: z.uuid(),
  name: z.string(),
  image: z.string(),
  command: z.string(),
  cores: z.number(),
  memoryGb: z.number(),
  gpu: z.boolean(),
  status: z.enum(QUEUE_STATUSES),
  computer: z.string().nullable(),
  /** Why it is where it is, such as that it stopped because you came back. */
  note: z.string().nullable(),
  log: z.string(),
  createdAt: z.string(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
})
export type QueueJobView = z.infer<typeof queueJobView>

export const clusterOverview = z.object({
  /** False until `sudo hangar-cluster` has set k3s up on the server. */
  ready: z.boolean(),
  computers: z.array(computerView),
  jobs: z.array(queueJobView),
})
export type ClusterOverview = z.infer<typeof clusterOverview>

export const computerCreate = z.object({ name: computerName })
export const computerCreated = z.object({
  /** Run inside the new computer's Linux. It holds that computer's key, shown only now. */
  command: z.string(),
  overview: clusterOverview,
})
export const computerUpdate = z.object({
  paused: z.boolean().optional(),
  /** Null ends away mode. */
  awayUntil: z.iso
    .datetime()
    .refine((at) => {
      const ahead = new Date(at).getTime() - Date.now()
      return ahead > 0 && ahead < 366 * 24 * 60 * 60_000
    }, 'Pick a time within the next year.')
    .nullable()
    .optional(),
  idleMinutes: z.number().int().min(1).max(240).optional(),
  terminal: z.boolean().optional(),
  kept: z
    .array(keptSession)
    .max(8, 'Keep at most 8 programs running.')
    .refine((list) => new Set(list.map((k) => k.name)).size === list.length, {
      message: 'Give each kept program its own session name.',
    })
    .optional(),
})
export type ComputerUpdate = z.infer<typeof computerUpdate>
export const clusterIdParams = z.object({ id: z.uuid() })
export const terminalSessionParams = z.object({ id: z.uuid(), name: terminalSessionName })
/** What the browser asks for when it opens a terminal. */
export const terminalQuery = z.object({
  session: terminalSessionName.default('main'),
  cols: z.coerce.number().int().min(10).max(500).default(80),
  rows: z.coerce.number().int().min(4).max(300).default(24),
})

/** What a browser says to its terminal beside the keys, which go as bytes. */
export const terminalMessage = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('resize'),
    cols: z.number().int().min(2).max(500),
    rows: z.number().int().min(2).max(300),
  }),
  /** The mouse wheel, in lines; negative is up, into the session's history. */
  z.object({ type: z.literal('scroll'), lines: z.number().int().min(-200).max(200) }),
  /** What the session printed before, at most this many lines; 0 only asks who does the scrolling. */
  z.object({
    type: z.literal('history'),
    lines: z.number().int().min(0).max(TERMINAL_HISTORY_LINES),
  }),
  z.object({
    type: z.literal('file-start'),
    id: z.number().int().min(1).max(1_000_000),
    name: z.string().min(1).max(200),
    size: z.number().int().min(1).max(TERMINAL_FILE_MAX),
  }),
  z.object({
    type: z.literal('file-data'),
    id: z.number().int().min(1).max(1_000_000),
    /** base64 */
    data: z
      .string()
      .min(1)
      .max(Math.ceil(TERMINAL_FILE_PIECE / 3) * 4),
  }),
])
export type TerminalMessage = z.infer<typeof terminalMessage>

/** How a file is getting on: each answer allows the next piece, and the last has its path. */
export const terminalFileAnswer = z.object({
  type: z.literal('file'),
  id: z.number().int(),
  received: z.number().optional(),
  path: z.string().max(1000).optional(),
  error: z.string().max(200).optional(),
})
export type TerminalFileAnswer = z.infer<typeof terminalFileAnswer>

/** A session's history, zlib-compressed and in base64. */
export const terminalHistoryAnswer = z.object({
  type: z.literal('history'),
  /** The computer does the scrolling, as for a full-screen program: send it `scroll` instead. */
  own: z.boolean(),
  data: z.string().max(800_000).optional(),
})
export type TerminalHistoryAnswer = z.infer<typeof terminalHistoryAnswer>

/**
 * Why a terminal closed, as WebSocket close codes from 4000 up, so the page can say what to do.
 * The reason sent with the code is shown as it is.
 */
export const TERMINAL_CLOSE = {
  /** The browser is not signed in as an admin. */
  forbidden: 4403,
  /** Not over Tailscale. */
  notPrivate: 4405,
  notFound: 4404,
  /** The terminal is switched off for that computer. */
  off: 4406,
  /** The computer's terminal agent is not connected. */
  offline: 4503,
  /** The session ended on the computer (exit, or ended from Hangar). */
  ended: 4000,
  /** The agent reconnected or went away mid-session. */
  lost: 4502,
} as const

export const queueJobCreate = z.object({
  name: z.string().trim().min(1, 'Give the job a name.').max(60),
  image: z
    .string()
    .trim()
    .min(1, 'Say which image to run.')
    .max(200)
    .regex(/^[a-z0-9][a-zA-Z0-9._\-/:@]*$/, 'That is not an image name, like python:3.13.'),
  /** Run by `sh -c`; empty runs what the image runs by itself. */
  command: z.string().max(4000).default(''),
  cores: z.number().min(0.5).max(256).default(4),
  memoryGb: z.number().min(0.25).max(1024).default(4),
  gpu: z.boolean().default(false),
})
export type QueueJobCreate = z.input<typeof queueJobCreate>

/** What a computer says about itself, every few seconds. */
export const agentReport = z.object({
  /** Seconds since the keyboard or mouse; null when nobody is signed in. */
  idleSeconds: z.number().nonnegative().nullable(),
  signedIn: z.boolean(),
  /** A full-screen app or game. */
  fullScreen: z.boolean(),
  /** When someone last signed in or unlocked. */
  signedInAt: z.string().max(40).nullable(),
  cores: z.number().int().positive().max(4096),
  memoryGb: z.number().positive().max(100_000),
  gpu: z.string().max(100).nullable(),
  joined: z.boolean(),
  /** Sent by agents from D91 on. */
  health: computerHealth.optional(),
})
export type AgentReport = z.infer<typeof agentReport>

export const agentReply = z.object({
  state: z.enum(COMPUTER_STATES),
  /** Keep the computer from sleeping: it is away, or a job is running. */
  keepAwake: z.boolean(),
  /** Jobs whose kept folder stays on the computer; the folder of any other is deleted. */
  keepJobs: z.array(z.uuid()),
})

export const agentJoin = z.object({
  name: z.string(),
  server: z.string(),
  token: z.string(),
  version: z.string(),
})
