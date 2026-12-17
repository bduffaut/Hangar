// Posture (D82): weak spots that are there whether or not anyone is trying them. Pure: the sweep
// gathers a snapshot, and this turns it into findings, so every rule is tested without a computer.
import type { PublishedPort } from '../../platform/docker.ts'
import type { Draft } from './finding.ts'
import { DATABASE_PORTS, DOCKER_API_PORTS, type ListeningSocket, type SshSettings } from './host.ts'

export interface PostureApp {
  id: string
  name: string
  /** Env var names holding a weak password (never the values). */
  weakSecrets: string[]
  /** The newer image, when the update check found one. */
  update: { current: string; newest: string } | null
  /** Whether it keeps folders, so backups would have something to keep. */
  keepsData: boolean
}

export interface PostureSnapshot {
  /** Null when the computer's sockets could not be read. */
  sockets: ListeningSocket[] | null
  /** Null when there is no SSH server, or its settings could not be read. */
  ssh: SshSettings | null
  published: PublishedPort[]
  apps: PostureApp[]
  backupsOn: boolean
  /** proxy.https is acme: the internet reaches this computer directly, not through a tunnel. */
  facesInternet: boolean
  /** Whether `sudo hangar-cluster` set up a cluster here (D90), so k3s's own ports are Hangar's. */
  cluster: boolean
}

/**
 * Ports that are meant to answer everywhere: SSH (its settings are checked on their own), and
 * Traefik's web ports. Hangar's own apps publish on the LAN or Tailscale address only (D51).
 */
const EXPECTED_PORTS = new Set([22, 80, 443])

/**
 * The cluster's API, the kubelet and kube-proxy's health check. Computers join through the first
 * two over Tailscale, so blocking them in the firewall breaks the cluster: the fix is to listen on
 * the Tailscale address only, which `sudo hangar-cluster` does when it runs again (D96).
 */
export const CLUSTER_PORTS = [6443, 10250, 10256]

const FIREWALL_STEP =
  "If nothing outside this computer needs it, bind it to 127.0.0.1 in that program's settings, or block the port in the computer's firewall (for example `sudo ufw deny <port>`)."

function portFinding(
  port: number,
  where: { container: string; image: string; projectId: string | null } | null,
  facesInternet: boolean,
): Draft {
  const owner = where
    ? `The container ${where.container} (${where.image})`
    : 'A program on this computer'
  const reach = facesInternet
    ? 'every network, the internet included'
    : 'every network this computer is on'
  const step = FIREWALL_STEP.replace('<port>', String(port))
  if (DOCKER_API_PORTS.includes(port)) {
    return {
      check: 'docker-api-open',
      subject: `port:${port}`,
      severity: 'high',
      title: `Docker's control port ${port} is open`,
      detail: `${owner} answers on port ${port} on ${reach}. Anyone who reaches it can run any container, which is the same as being root on this computer.`,
      steps: [
        'Remove the `-H tcp://` option (or the "hosts" entry for tcp) from Docker\'s settings in `/etc/docker/daemon.json` or its service file, then restart Docker.',
        'If another computer needs it, use SSH (`docker -H ssh://...`) instead.',
      ],
      projectId: null,
      fix: null,
    }
  }
  const database = DATABASE_PORTS[port]
  if (database) {
    return {
      check: 'database-open',
      subject: `port:${port}`,
      severity: facesInternet ? 'high' : 'medium',
      title: `${database} answers on every network (port ${port})`,
      detail: `${owner} lets ${reach} reach ${database} on port ${port}. Databases are a favourite target for scripts that try default passwords.`,
      steps: [
        where
          ? `Publish it on 127.0.0.1 only (\`-p 127.0.0.1:${port}:${port}\`), or not at all if only other containers use it.`
          : step,
      ],
      projectId: where?.projectId ?? null,
      fix: null,
    }
  }
  return {
    check: where ? 'container-port-open' : 'port-open',
    subject: `port:${port}`,
    severity: facesInternet ? 'medium' : 'low',
    title: where
      ? `${where.container} publishes port ${port} on every network`
      : `Port ${port} answers on every network`,
    detail: `${owner} answers on port ${port} on ${reach}. Hangar's own apps only listen on this computer's home network or Tailscale address.`,
    steps: [
      where
        ? `Publish it on one address only (\`-p 127.0.0.1:${port}:...\`), or run it as a Hangar app.`
        : step,
    ],
    projectId: where?.projectId ?? null,
    fix: null,
  }
}

function sshFindings(ssh: SshSettings, facesInternet: boolean): Draft[] {
  const found: Draft[] = []
  const passwords = ssh.passwordAuthentication || ssh.keyboardInteractive
  const restart =
    'Restart SSH (`sudo systemctl restart ssh`) while still signed in, and check a new session works before closing this one.'
  if (ssh.permitRootLogin === 'yes' && passwords) {
    found.push({
      check: 'ssh-root-login',
      subject: 'sshd',
      severity: facesInternet ? 'high' : 'medium',
      title: 'SSH lets root sign in with a password',
      detail:
        'Root can sign in over SSH with a password, and root is the account every password-guessing script tries first.',
      steps: [
        'In `/etc/ssh/sshd_config`, set `PermitRootLogin no` (or `prohibit-password` if you sign in as root with a key).',
        restart,
      ],
      projectId: null,
      fix: null,
    })
  }
  if (passwords) {
    found.push({
      check: 'ssh-password',
      subject: 'sshd',
      severity: facesInternet ? 'high' : 'low',
      title: 'SSH accepts passwords',
      detail: facesInternet
        ? 'SSH accepts passwords and this computer faces the internet, so anyone can keep guessing.'
        : 'SSH accepts passwords. Keys are much harder to guess, and Tailscale SSH needs neither.',
      steps: [
        'Add your key first: `ssh-copy-id you@this-computer` from the computer you sign in from, and check it works.',
        'In `/etc/ssh/sshd_config`, set `PasswordAuthentication no` and `KbdInteractiveAuthentication no`.',
        restart,
      ],
      projectId: null,
      fix: null,
    })
  }
  return found
}

function clusterFinding(ports: number[], facesInternet: boolean): Draft {
  const list = ports.join(', ')
  return {
    check: 'cluster-port-open',
    subject: 'cluster',
    severity: facesInternet ? 'medium' : 'low',
    title: `The cluster answers on every network (${ports.length === 1 ? 'port' : 'ports'} ${list})`,
    detail: `These ports belong to the cluster that other computers join. They need a key, but they only have to answer on this computer's Tailscale address, and now they answer on ${facesInternet ? 'every network, the internet included' : 'every network this computer is on'}.`,
    steps: [
      'On the server, run `sudo hangar-cluster` again. It moves these ports to the Tailscale address, restarts the cluster, and checks that it still answers there. Your computers stay joined.',
      "Don't block these ports in the firewall: computers join the cluster through them.",
    ],
    projectId: null,
    fix: null,
  }
}

export function postureFindings(snapshot: PostureSnapshot): Draft[] {
  const found: Draft[] = []
  const { facesInternet } = snapshot

  // A container's port shows twice: in Docker's list and as docker-proxy's socket. Report it once,
  // with the container's name.
  const byContainer = new Map<number, PublishedPort>()
  for (const p of snapshot.published)
    if (p.protocol === 'tcp' && !byContainer.has(p.port)) byContainer.set(p.port, p)
  const ports = new Set<number>(byContainer.keys())
  for (const s of snapshot.sockets ?? []) if (s.everywhere) ports.add(s.port)
  const cluster: number[] = []
  for (const port of [...ports].sort((a, b) => a - b)) {
    if (EXPECTED_PORTS.has(port)) continue
    if (snapshot.cluster && CLUSTER_PORTS.includes(port) && !byContainer.has(port)) {
      cluster.push(port)
      continue
    }
    found.push(portFinding(port, byContainer.get(port) ?? null, facesInternet))
  }
  if (cluster.length) found.push(clusterFinding(cluster, facesInternet))

  if (snapshot.ssh) found.push(...sshFindings(snapshot.ssh, facesInternet))

  for (const app of snapshot.apps) {
    if (app.weakSecrets.length) {
      const names = app.weakSecrets.map((n) => `\`${n}\``).join(', ')
      found.push({
        check: 'weak-secret',
        subject: app.id,
        severity: 'medium',
        title: `${app.name} uses a weak password`,
        detail: `${names} ${app.weakSecrets.length === 1 ? 'is' : 'are'} short, common or easy to guess. Security never shows or keeps the value.`,
        steps: [
          `Open ${app.name}, then Environment, and replace ${app.weakSecrets.length === 1 ? 'it' : 'them'} with a long random value (Hangar's Generate button makes one).`,
          'If the app keeps a database, change the password there too: many apps only read it on their first start.',
        ],
        projectId: app.id,
        fix: null,
      })
    }
    if (app.update) {
      found.push({
        check: 'outdated-image',
        subject: app.id,
        severity: 'low',
        title: `${app.name} has a newer version`,
        detail: `${app.name} runs ${app.update.current} and ${app.update.newest} is out. New versions often close security holes.`,
        steps: [
          `Open Settings, then Configuration, change ${app.name}'s image tag to ${app.update.newest} in hangar.yml, and deploy.`,
        ],
        projectId: app.id,
        fix: {
          id: 'update-image',
          label: `Update to ${app.update.newest}`,
          effect: `Sets ${app.name}'s image tag to ${app.update.newest} in hangar.yml and deploys it. You can roll back from the app's page.`,
        },
      })
    }
  }

  const keeping = snapshot.apps.filter((a) => a.keepsData)
  if (!snapshot.backupsOn && keeping.length) {
    found.push({
      check: 'no-backups',
      subject: 'backups',
      severity: 'medium',
      title: 'Nothing is backed up',
      detail: `${keeping.length === 1 ? '1 app keeps' : `${keeping.length} apps keep`} files on this computer and backups are off, so a failed disk or ransomware would take them with it.`,
      steps: ['Open Settings, then Backups, choose where backups go, and turn them on.'],
      projectId: null,
      fix: null,
    })
  }

  return found
}
