// Threats (D82): someone trying their luck right now. Two sources: failed sign-ins to the Control
// Tower, which core records itself, and the refused and suspicious requests the watch keeps (D101).
// Pure: the sweep reads both and hands them over.
import type { AttackKind } from '@hangar/shared'
import type { Draft } from './finding.ts'

/** Everything in the last hour counts. */
export const THREAT_WINDOW_MS = 60 * 60_000

export interface ProxyRequest {
  at: number
  ip: string
  host: string
  path: string
  status: number
  /** What it was after, when it looked like an attack (D101). */
  kind: AttackKind | null
}

export interface SignInFailure {
  at: number
  ip: string
  subject: string
}

const blockSteps = (ip: string) => [
  `If ${ip} isn't you or someone you know, press Look closer and block it. Hangar's proxy then turns it away from every app.`,
  'Check that every account has a long password, and that apps you only use yourself are private (Tailscale only).',
]

export function threatFindings(input: {
  signIns: SignInFailure[]
  requests: ProxyRequest[]
}): Draft[] {
  const found: Draft[] = []
  const group = <T extends { ip: string }>(items: T[]) => {
    const by = new Map<string, T[]>()
    for (const item of items) by.set(item.ip, [...(by.get(item.ip) ?? []), item])
    return [...by].sort(([a], [b]) => a.localeCompare(b))
  }

  // Failed sign-ins to the dashboard, and refused sign-ins (401) at the apps.
  const guessed = new Map<string, { tower: number; apps: number; names: Set<string> }>()
  for (const [ip, list] of group(input.signIns)) {
    guessed.set(ip, { tower: list.length, apps: 0, names: new Set(list.map((s) => s.subject)) })
  }
  for (const [ip, list] of group(input.requests)) {
    const refused = list.filter((r) => r.status === 401).length
    if (!refused) continue
    const g = guessed.get(ip) ?? { tower: 0, apps: 0, names: new Set<string>() }
    g.apps = refused
    guessed.set(ip, g)
  }
  for (const [ip, g] of [...guessed].sort(([a], [b]) => a.localeCompare(b))) {
    if (g.tower < 10 && g.apps < 30) continue
    const total = g.tower + g.apps
    const where = [
      g.tower
        ? `${g.tower} failed sign-in${g.tower === 1 ? '' : 's'} to the dashboard${g.names.size ? ` (as ${[...g.names].slice(0, 3).join(', ')}${g.names.size > 3 ? ' and others' : ''})` : ''}`
        : '',
      g.apps ? `${g.apps} refused sign-in${g.apps === 1 ? '' : 's'} at the apps` : '',
    ]
      .filter(Boolean)
      .join(' and ')
    found.push({
      check: 'sign-in-guessing',
      subject: `ip:${ip}`,
      severity: total >= 50 ? 'high' : 'medium',
      title: `${ip} is guessing passwords`,
      detail: `${where} in the last hour, all from ${ip}.`,
      steps: blockSteps(ip),
      projectId: null,
      fix: null,
    })
  }

  for (const [ip, list] of group(input.requests)) {
    const probes = new Set(list.filter((r) => r.kind !== null).map((r) => r.path))
    const missing = new Set(list.filter((r) => r.status === 404).map((r) => r.path))
    if (probes.size >= 3 || missing.size >= 30) {
      const examples = [...(probes.size ? probes : missing)].slice(0, 3).join(', ')
      found.push({
        check: 'scanning',
        subject: `ip:${ip}`,
        severity: 'low',
        title: `${ip} is probing for weak spots`,
        detail: `${ip} asked for ${probes.size >= 3 ? `${probes.size} paths that only attack scripts ask for` : `${missing.size} pages that don't exist`} in the last hour (${examples}). Every server the internet can reach sees this; it matters if one of them answers.`,
        steps: ['Nothing to do while every request is refused.', ...blockSteps(ip).slice(0, 1)],
        projectId: null,
        fix: null,
      })
      continue
    }
    const refused = list.filter((r) => r.status === 403 || r.status === 429).length
    if (refused >= 60) {
      found.push({
        check: 'refused-burst',
        subject: `ip:${ip}`,
        severity: 'low',
        title: `${ip} keeps being refused`,
        detail: `${refused} requests from ${ip} were refused in the last hour, mostly ${list[0]!.host || 'one site'}.`,
        steps: blockSteps(ip).slice(0, 1),
        projectId: null,
        fix: null,
      })
    }
  }
  return found
}
