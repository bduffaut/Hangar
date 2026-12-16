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

const computerName = z
  .string()
  .trim()
  .regex(/^[a-z][a-z0-9-]{1,30}$/, 'Use 2 to 31 lowercase letters, numbers and dashes.')

export const computerView = z.object({
  id: z.uuid(),
  name: z.string(),
  state: z.enum(COMPUTER_STATES),
  /** What it has, as it last reported. */
  cores: z.number().nullable(),
  memoryGb: z.number().nullable(),
  gpu: z.string().nullable(),
  lastSeenAt: z.string().nullable(),
  awayUntil: z.string().nullable(),
  paused: z.boolean(),
  idleMinutes: z.number(),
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
  awayUntil: z.iso.datetime().nullable().optional(),
  idleMinutes: z.number().int().min(1).max(240).optional(),
})
export const clusterIdParams = z.object({ id: z.uuid() })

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
  signedInAt: z.string().nullable(),
  cores: z.number().int().positive(),
  memoryGb: z.number().positive(),
  gpu: z.string().max(100).nullable(),
  joined: z.boolean(),
})
export type AgentReport = z.infer<typeof agentReport>

export const agentReply = z.object({
  state: z.enum(COMPUTER_STATES),
  /** Keep the computer from sleeping: it is away, or a job is running. */
  keepAwake: z.boolean(),
})

export const agentJoin = z.object({
  name: z.string(),
  server: z.string(),
  token: z.string(),
  version: z.string(),
})
