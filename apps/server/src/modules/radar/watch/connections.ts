// What apps talk to (D101): the kernel's connection tables of each app's container, read through
// the same read-only probe as the computer's own ports (D82). Pure parsing, then the look itself.
import type { WatchConnections } from '@hangar/shared'
import type { Ctx } from '../../../context.ts'
import { readContainerNetworks } from '../../../platform/host.ts'
import { canonicalAddress, isInternet } from '../../../platform/net.ts'
import { listProjects } from '../../projects/repo.ts'
import type { Draft } from '../finding.ts'
import { ipv4, ipv6 } from '../host.ts'
import { deleteState, getState, setState } from '../store.ts'

const SERVICES: Record<number, string> = {
  21: 'FTP',
  22: 'SSH',
  25: 'Mail',
  53: 'DNS',
  80: 'Web',
  123: 'Time',
  143: 'Mail',
  443: 'Web',
  465: 'Mail',
  587: 'Mail',
  853: 'DNS',
  993: 'Mail',
  1883: 'MQTT',
  3306: 'MySQL',
  5222: 'Chat',
  5228: 'Google push',
  5432: 'PostgreSQL',
  6379: 'Redis',
  6881: 'BitTorrent',
  8080: 'Web',
  8443: 'Web',
  8883: 'MQTT',
  27017: 'MongoDB',
  51413: 'BitTorrent',
}

/** Ports almost only used by coin miners' pools, and by the chat networks botnets take orders on. */
const MINING = new Set([3333, 3334, 4444, 5555, 7777, 9999, 14433, 14444, 45560, 45700])
const BOTNET = new Set([6660, 6661, 6662, 6663, 6664, 6665, 6666, 6667, 6668, 6669])
/** Services worms look for on other computers. A few connections are fine; many are not. */
const SPREADING = new Set([22, 23, 25, 445, 2323, 3389])
const SPREADING_FROM = 10

const ESTABLISHED = '01'
const SYN_SENT = '02'
const LISTEN = '0A'

export interface Traffic {
  sent: number
  received: number
}
export interface Look {
  /** Connections this container made to the internet, by address and port. */
  outside: { address: string; port: number; connections: number }[]
  inside: number
  bytes: Traffic
}

function endpointOf(text: string): { address: string; port: number } | null {
  const [hex = '', port = ''] = text.split(':')
  if (hex.length !== 8 && hex.length !== 32) return null
  const address = canonicalAddress(hex.length === 8 ? ipv4(hex) : ipv6(hex))
  return address ? { address, port: Number.parseInt(port, 16) } : null
}

/** One container's /proc/<pid>/net/tcp, tcp6 and dev, one after the other. */
export function parseNetwork(text: string): Look {
  const rows: string[][] = []
  const bytes: Traffic = { sent: 0, received: 0 }
  for (const line of text.split('\n')) {
    const fields = line.trim().split(/\s+/)
    const nic = /^([^\s:]+):\s*(\d+)((?:\s+\d+){15})$/.exec(line.trim())
    if (nic && /[a-z]/i.test(nic[1]!)) {
      if (nic[1] === 'lo') continue
      const rest = nic[3]!.trim().split(/\s+/)
      bytes.received += Number(nic[2])
      bytes.sent += Number(rest[7])
    } else if (fields.length >= 4 && /^\d+:$/.test(fields[0]!)) rows.push(fields)
  }
  const listening = new Set(rows.filter((r) => r[3] === LISTEN).map((r) => endpointOf(r[1]!)?.port))
  const outside = new Map<string, { address: string; port: number; connections: number }>()
  let inside = 0
  for (const r of rows) {
    if (r[3] !== ESTABLISHED && r[3] !== SYN_SENT) continue
    const [local, remote] = [endpointOf(r[1]!), endpointOf(r[2]!)]
    // Someone came to a port the app answers on: a visitor, which the traffic counts cover.
    if (!local || !remote || listening.has(local.port)) continue
    if (!isInternet(remote.address)) {
      inside++
      continue
    }
    const key = `${remote.address} ${remote.port}`
    const known = outside.get(key)
    if (known) known.connections++
    else outside.set(key, { ...remote, connections: 1 })
  }
  return {
    outside: [...outside.values()].sort((a, b) => b.connections - a.connections),
    inside,
    bytes,
  }
}

/** Splits what the probe printed into one text for each container it read. */
export function splitProbe(output: string): Map<number, string> {
  const found = new Map<number, string>()
  for (const part of output.split(/^#@pid /m).slice(1)) {
    const newline = part.indexOf('\n')
    if (newline < 0) continue
    const text = part.slice(newline + 1)
    // Nothing at all: the container is gone, or this computer cannot see its processes.
    if (text.trim()) found.set(Number(part.slice(0, newline)), text)
  }
  return found
}

function warningFor(port: number, ofPort: number): string | null {
  if (MINING.has(port)) return 'Coin miners use this port.'
  if (BOTNET.has(port)) return 'An old chat network that hacked computers take orders on.'
  if (SPREADING.has(port) && ofPort >= SPREADING_FROM)
    return 'Many computers at once on this port, the way a worm spreads or spam is sent.'
  return null
}

interface Snapshot {
  at: string
  apps: { projectId: string; look: Look; rate: Traffic | null }[]
  /** Byte counts per container, to work out speeds next time. */
  counters: Record<string, Traffic>
}
const STATE = 'connections'
const PROBLEM = 'connections-problem'

function add(a: Look, b: Look): Look {
  const outside = new Map(a.outside.map((o) => [`${o.address} ${o.port}`, { ...o }]))
  for (const o of b.outside) {
    const known = outside.get(`${o.address} ${o.port}`)
    if (known) known.connections += o.connections
    else outside.set(`${o.address} ${o.port}`, { ...o })
  }
  return {
    outside: [...outside.values()],
    inside: a.inside + b.inside,
    bytes: { sent: a.bytes.sent + b.bytes.sent, received: a.bytes.received + b.bytes.received },
  }
}

/** Looks at every app's connections now, and keeps the result for the page and the checks. */
export async function lookAtConnections(ctx: Ctx, now = new Date()): Promise<void> {
  try {
    const [apps, services] = await Promise.all([
      ctx.runtime.list({ kind: 'app' }),
      ctx.runtime.list({ kind: 'service' }),
    ])
    const running = [...apps, ...services].filter((w) => w.running && w.projectId)
    // On the computer's own network, an app's table is the whole computer's: not the app's alone.
    const shared = new Set(
      (await listProjects(ctx.db)).filter((p) => p.hostNetwork).map((p) => p.id),
    )
    const own = running.filter((w) => !shared.has(w.projectId!))
    const pids = await ctx.docker.containerPids(own.map((w) => w.id))
    const output = pids.size ? await readContainerNetworks(ctx, [...pids.values()]) : ''
    const texts = splitProbe(output)
    const before = await getState<Snapshot>(ctx.db, STATE)
    const seconds = before ? (now.getTime() - Date.parse(before.at)) / 1000 : 0
    const snapshot: Snapshot = { at: now.toISOString(), apps: [], counters: {} }
    for (const w of own) {
      const text = texts.get(pids.get(w.id) ?? -1)
      if (text === undefined) continue
      const look = parseNetwork(text)
      snapshot.counters[w.id] = look.bytes
      const old = before?.counters[w.id]
      const rate =
        old && seconds > 0
          ? {
              sent: Math.max(0, look.bytes.sent - old.sent) / seconds,
              received: Math.max(0, look.bytes.received - old.received) / seconds,
            }
          : null
      const known = snapshot.apps.find((a) => a.projectId === w.projectId)
      if (!known) {
        snapshot.apps.push({ projectId: w.projectId!, look, rate })
        continue
      }
      known.look = add(known.look, look)
      if (rate)
        known.rate = {
          sent: (known.rate?.sent ?? 0) + rate.sent,
          received: (known.rate?.received ?? 0) + rate.received,
        }
    }
    await setState(ctx.db, STATE, snapshot)
    // Docker Desktop runs containers in a machine of its own. Say so: an empty list would read as
    // "no connections".
    if (pids.size && !texts.size) {
      await setState(
        ctx.db,
        PROBLEM,
        'Hangar cannot see what apps connect to on this computer. Docker Desktop hides it; on a Linux server with Docker Engine it works.',
      )
    } else {
      await deleteState(ctx.db, PROBLEM)
    }
  } catch (error) {
    ctx.log.warn({ err: error }, 'Could not look at the connections of apps')
    await setState(
      ctx.db,
      PROBLEM,
      'Hangar could not look at what apps connect to. It tries again every five minutes.',
    )
  }
}

const perPort = (look: Look) => {
  const by = new Map<number, number>()
  for (const o of look.outside) by.set(o.port, (by.get(o.port) ?? 0) + 1)
  return by
}

const LISTED = 40

export async function watchConnections(ctx: Ctx): Promise<WatchConnections> {
  const [snapshot, problem, projects] = await Promise.all([
    getState<Snapshot>(ctx.db, STATE),
    getState<string>(ctx.db, PROBLEM),
    listProjects(ctx.db),
  ])
  const names = new Map(projects.map((p) => [p.id, p.name]))
  return {
    checkedAt: snapshot?.at ?? null,
    problem,
    apps: (snapshot?.apps ?? [])
      .filter((a) => names.has(a.projectId))
      .map(({ projectId, look, rate }) => {
        const ports = perPort(look)
        return {
          name: names.get(projectId)!,
          sentPerSecond: rate?.sent ?? null,
          receivedPerSecond: rate?.received ?? null,
          inside: look.inside,
          outside: look.outside
            .map((o) => ({
              ...o,
              service: SERVICES[o.port] ?? null,
              warning: warningFor(o.port, ports.get(o.port)!),
            }))
            .sort(
              (a, b) =>
                Number(b.warning !== null) - Number(a.warning !== null) ||
                b.connections - a.connections,
            )
            .slice(0, LISTED),
        }
      })
      .sort((a, b) => b.outside.length - a.outside.length || a.name.localeCompare(b.name)),
  }
}

/** Findings for connections that deserve a look. One for each app, naming the worst. */
export function connectionFindings(
  apps: { projectId: string; name: string; look: Look }[],
): Draft[] {
  const found: Draft[] = []
  for (const app of apps) {
    const ports = perPort(app.look)
    const odd = app.look.outside
      .map((o) => ({ ...o, warning: warningFor(o.port, ports.get(o.port)!) }))
      .filter((o) => o.warning !== null)
    const [first] = odd
    if (!first) continue
    found.push({
      check: 'odd-connection',
      subject: `app:${app.projectId}`,
      severity: 'high',
      title: `${app.name} connects somewhere odd`,
      detail: `${app.name} is connected to ${first.address} on port ${first.port}${odd.length > 1 ? ` and ${odd.length - 1} more like it` : ''}. ${first.warning} It can be harmless, but it is also what an app that was broken into does.`,
      steps: [
        `If you don't know why ${app.name} would do this, stop it now from its page.`,
        'Look through its Logs for anything you did not expect.',
        'If it was broken into, restore its data from a backup, deploy a fixed version, and change every password it holds.',
      ],
      projectId: app.projectId,
      fix: null,
    })
  }
  return found
}

export async function oddConnections(ctx: Ctx): Promise<Draft[]> {
  const snapshot = await getState<Snapshot>(ctx.db, STATE)
  const names = new Map((await listProjects(ctx.db)).map((p) => [p.id, p.name]))
  return connectionFindings(
    (snapshot?.apps ?? [])
      .filter((a) => names.has(a.projectId))
      .map((a) => ({ projectId: a.projectId, look: a.look, name: names.get(a.projectId)! })),
  )
}
