// Threats (D82): someone trying their luck right now. Two sources: failed sign-ins to the Control
// Tower, which core records itself, and the proxy's log of refused requests (4xx and 5xx only),
// which Traefik writes to a volume core reads. Pure: the sweep reads both and hands them over.
import type { Draft } from './finding.ts'

/** Everything in the last hour counts. */
export const THREAT_WINDOW_MS = 60 * 60_000

/** Traefik entrypoints whose visitors come from outside: the home network, the tunnel, port 443. */
const OUTSIDE_ENTRYPOINTS = new Set(['web', 'public', 'websecure'])

export interface ProxyRequest {
  at: number
  ip: string
  host: string
  path: string
  status: number
}

export interface SignInFailure {
  at: number
  ip: string
  subject: string
}

/**
 * Reads Traefik's JSON access log. Requests through Cloudflare's tunnel all come from cloudflared,
 * so the visitor's own address is the Cf-Connecting-Ip header the log keeps. Lines it can't read
 * are skipped: the file may end halfway through one.
 */
export function parseAccessLog(text: string, since: number): ProxyRequest[] {
  const requests: ProxyRequest[] = []
  for (const line of text.split('\n')) {
    if (!line.startsWith('{')) continue
    let entry: Record<string, unknown>
    try {
      entry = JSON.parse(line) as Record<string, unknown>
    } catch {
      continue
    }
    const entrypoint = typeof entry.entryPointName === 'string' ? entry.entryPointName : ''
    if (!OUTSIDE_ENTRYPOINTS.has(entrypoint)) continue
    const at = Date.parse(String(entry.StartUTC ?? entry.time ?? ''))
    if (!Number.isFinite(at) || at < since) continue
    const forwarded = Object.entries(entry).find(
      ([k]) => k.toLowerCase() === 'request_cf-connecting-ip',
    )?.[1]
    const ip = String((entrypoint === 'public' && forwarded) || entry.ClientHost || '')
    const status = Number(entry.DownstreamStatus)
    if (!ip || !Number.isInteger(status)) continue
    requests.push({
      at,
      ip,
      host: String(entry.RequestHost ?? ''),
      path: String(entry.RequestPath ?? '').split('?')[0]!,
      status,
    })
  }
  return requests
}

/** Paths that only scripts looking for a known hole ask for. */
const PROBES = [
  '/.env',
  '/.git/',
  '/.aws/',
  '/.ssh/',
  '/wp-login.php',
  '/wp-admin',
  '/xmlrpc.php',
  '/phpmyadmin',
  '/pma/',
  '/vendor/phpunit',
  '/cgi-bin/',
  '/boaform',
  '/hnap1',
  '/actuator',
  '/server-status',
  '/.ds_store',
  '/config.php',
  '/shell',
  '/solr/',
  '/owa/',
  '/remote/login',
]
export const isProbe = (path: string) => {
  const p = path.toLowerCase()
  return PROBES.some((probe) => p === probe.replace(/\/$/, '') || p.startsWith(probe))
}

const blockSteps = (ip: string) => [
  `If ${ip} isn't you or someone you know, block it: in Cloudflare (Security, then WAF, then Tools) for addresses on the tunnel, or on the computer with \`sudo ufw deny from ${ip}\`.`,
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

  // Failed sign-ins to the Control Tower, and refused sign-ins (401) at the apps.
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
        ? `${g.tower} failed sign-in${g.tower === 1 ? '' : 's'} to the Control Tower${g.names.size ? ` (as ${[...g.names].slice(0, 3).join(', ')}${g.names.size > 3 ? ' and others' : ''})` : ''}`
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
    const probes = new Set(list.filter((r) => isProbe(r.path)).map((r) => r.path))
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
