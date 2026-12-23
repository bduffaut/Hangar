// Radar (D82): the security module. It looks for weak spots (posture), for apps or the computer
// behaving unlike themselves (anomalies, from Instruments), and for someone trying their luck
// (threats, from failed sign-ins and the proxy's error log). Each thing it finds is a finding the
// dashboard lists, with the fix where Hangar can make it and the steps where it can't.
import { z } from 'zod'

export const RADAR_MODULE_ID = 'radar'

export const RADAR_SEVERITIES = ['high', 'medium', 'low'] as const
export type RadarSeverity = (typeof RADAR_SEVERITIES)[number]

/** The three kinds of looking, each on its own schedule. */
export const RADAR_SWEEPS = ['posture', 'anomaly', 'threat'] as const
export type RadarSweep = (typeof RADAR_SWEEPS)[number]

/** Every check, the sweep it belongs to, and what it is called on the page. */
export const RADAR_CHECKS = {
  'docker-api-open': { sweep: 'posture', name: "Docker's control port is open" },
  'database-open': { sweep: 'posture', name: 'A database answers on every network' },
  'port-open': { sweep: 'posture', name: 'A port answers on every network' },
  'container-port-open': {
    sweep: 'posture',
    name: 'A container publishes a port on every network',
  },
  'cluster-port-open': { sweep: 'posture', name: 'The cluster answers on every network' },
  'ssh-root-login': { sweep: 'posture', name: 'SSH lets root sign in with a password' },
  'ssh-password': { sweep: 'posture', name: 'SSH accepts passwords' },
  'weak-secret': { sweep: 'posture', name: 'An app uses a weak password' },
  'outdated-image': { sweep: 'posture', name: 'A newer version is out' },
  'no-backups': { sweep: 'posture', name: 'Nothing is backed up' },
  'cpu-unusual': { sweep: 'anomaly', name: 'Unusual CPU use' },
  'memory-unusual': { sweep: 'anomaly', name: 'Unusual memory use' },
  'memory-climbing': { sweep: 'anomaly', name: 'Memory keeps climbing' },
  'sign-in-guessing': { sweep: 'threat', name: 'Someone is guessing passwords' },
  scanning: { sweep: 'threat', name: 'Someone is probing for weak spots' },
  'secrets-served': { sweep: 'posture', name: 'An app hands out private files' },
  'new-sign-in': { sweep: 'threat', name: 'A sign-in from a new address' },
  'odd-connection': { sweep: 'threat', name: 'An app connects somewhere odd' },
  'refused-burst': { sweep: 'threat', name: 'Many refused requests from one address' },
} as const satisfies Record<string, { sweep: RadarSweep; name: string }>
export type RadarCheck = keyof typeof RADAR_CHECKS
export const RADAR_CHECK_IDS = Object.keys(RADAR_CHECKS) as RadarCheck[]

export const radarFinding = z.object({
  /** `<check>:<subject>`, the same every time the same thing is found. */
  key: z.string(),
  check: z.enum(RADAR_CHECK_IDS as [RadarCheck, ...RadarCheck[]]),
  severity: z.enum(RADAR_SEVERITIES),
  title: z.string(),
  detail: z.string(),
  /** What to do about it, step by step, when Hangar cannot do it itself. */
  steps: z.array(z.string()),
  /** The app it is about, or null for the computer. */
  projectId: z.string().nullable(),
  appName: z.string().nullable(),
  /** A change Hangar can make for you, and what it changes in hangar.yml. */
  fix: z.object({ label: z.string(), effect: z.string() }).nullable(),
  firstSeenAt: z.string(),
  lastSeenAt: z.string(),
  /** Set when someone chose to live with it: it stays listed, but no longer alerts. */
  ignoredAt: z.string().nullable(),
  /** Why, when Claude Code was told to ignore it (D104). */
  ignoredReason: z.string().nullable(),
})
export type RadarFinding = z.infer<typeof radarFinding>

export const RADAR_EXPLAINER_PROVIDERS = ['off', 'ollama', 'anthropic', 'openai'] as const
export type RadarExplainerProvider = (typeof RADAR_EXPLAINER_PROVIDERS)[number]

export const radarOverview = z.object({
  findings: z.array(radarFinding),
  /** When each sweep last finished, or null before its first run. Admins only. */
  sweeps: z.record(z.enum(RADAR_SWEEPS), z.string().nullable()),
  /** Sweeps that could not look everywhere, in plain words (no Instruments, a probe that failed). */
  gaps: z.array(z.string()),
  /** Whether Explain is set up. */
  explainer: z.boolean(),
  /**
   * For admins: the provider hangar.yml chose, and whether its key is set, so the page can ask
   * for a key when one is needed. Null for members.
   */
  explainerSetup: z
    .object({ provider: z.enum(RADAR_EXPLAINER_PROVIDERS), keySet: z.boolean() })
    .nullable(),
})
export type RadarOverview = z.infer<typeof radarOverview>

export const radarFindingParams = z.object({ key: z.string().min(3).max(300) })
export const radarIgnoreBody = z.object({ ignored: z.boolean() })
export const radarExplanation = z.object({ text: z.string() })

/** An API key for Explain, kept sealed on the server; an empty string removes it. */
export const radarExplainerKeyBody = z.object({ apiKey: z.string().max(400) })

/** Most findings kept on the page; the rest wait until these are dealt with. */
export const RADAR_FINDINGS_LISTED = 200

/** The order findings are shown in. */
export const severityRank = (s: RadarSeverity) => RADAR_SEVERITIES.indexOf(s)
