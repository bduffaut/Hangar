// Boots catalog templates in plain Docker and checks that each one answers, the way Hangar would
// start it: its supporting services first, its kept folders and files, its secrets and answers,
// then the app, until its port answers (a web page, or a port that accepts a connection).
//
//   node scripts/boot-templates.mjs --list               every template id, as JSON (for CI)
//   node scripts/boot-templates.mjs --list --changed REF  only templates that differ from REF
//   node scripts/boot-templates.mjs <id> [<id> ...]       boot these and check them
//
// Everything it makes is named hgboot-<run>-… and removed afterwards, pass or fail. It never
// touches other containers. Hardware (the graphics chip, the computer's network) is left out:
// those parts need a real computer, and the app must still start without them. An app that needs a
// USB device to run at all (Zigbee2MQTT) cannot start here, so for it only the image is checked.
import { execFileSync, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const ROOT = path.resolve(import.meta.dirname, '..')
const CATALOG_FILE = path.join(ROOT, 'packages/shared/src/apps.ts')
/** A small image with a shell, `nc`, and `wget`, for writing files and knocking on ports. */
const TOOL_IMAGE = 'alpine:3.22'
const DEFAULT_TIMEOUT_S = 300

async function loadCatalog(file) {
  const shared = await import(pathToFileURL(file).href)
  return shared
}

function docker(args, { input, allowFail = false } = {}) {
  const result = spawnSync('docker', args, { input, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (result.status !== 0 && !allowFail) {
    throw new Error(`docker ${args.slice(0, 3).join(' ')} failed: ${(result.stderr || '').trim()}`)
  }
  return {
    ok: result.status === 0,
    out: (result.stdout || '').trim(),
    err: (result.stderr || '').trim(),
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const log = (line) => process.stdout.write(`${line}\n`)

/** Template ids whose definition differs from the one at `ref` (new ones included). */
async function changedIds(ref, catalog) {
  const dir = mkdtempSync(path.join(tmpdir(), 'hgboot-'))
  try {
    const old = path.join(dir, 'apps.ts')
    writeFileSync(
      old,
      execFileSync('git', ['show', `${ref}:packages/shared/src/apps.ts`], { cwd: ROOT }),
    )
    const before = new Map((await loadCatalog(old)).CATALOG.map((t) => [t.id, JSON.stringify(t)]))
    return catalog.filter((t) => before.get(t.id) !== JSON.stringify(t)).map((t) => t.id)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** The env Hangar gives the app at install: its env and answers, `${SECRET}`s filled, secrets. */
function appEnv(template, shared) {
  const secrets = Object.fromEntries(
    (template.secrets ?? []).map((k) => [k, randomBytes(24).toString('hex')]),
  )
  const answers = Object.fromEntries((template.questions ?? []).map((q) => [q.env, q.value]))
  const env = { ...shared.fillEnv({ ...template.env, ...answers }, secrets), ...secrets }
  if (template.privateHttps?.env)
    env[template.privateHttps.env] = 'https://hangar.example.ts.net:8401'
  if (template.addressEnv) env[template.addressEnv] = env[template.addressEnv] ?? ''
  return env
}

const envArgs = (env) => Object.entries(env).flatMap(([k, v]) => ['-e', `${k}=${v}`])

async function waitHealthy(name, timeoutS) {
  const end = Date.now() + timeoutS * 1000
  while (Date.now() < end) {
    const { out } = docker(
      [
        'inspect',
        '-f',
        '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}',
        name,
      ],
      { allowFail: true },
    )
    const [state, health] = out.split(' ')
    if (state !== 'running') throw new Error(`${name} stopped (${state || 'gone'})`)
    if (!health || health === 'healthy') return
    await sleep(2000)
  }
  throw new Error(`${name} was not healthy after ${timeoutS} s`)
}

/** Does the app answer? A web app must send back an HTTP status line; others accept a connection. */
function knock(network, host, port, web) {
  const script = web
    ? // wget waits for the answer; a bare nc closes its side first, which some servers treat as
      // the visitor leaving (and then send nothing). Any status counts, an error page included.
      `wget -S -T 5 -O /dev/null http://${host}:${port}/ 2>&1 | grep -m 1 'HTTP/'`
    : `nc -z -w 5 ${host} ${port} && echo open`
  const { out } = docker(['run', '--rm', '--network', network, TOOL_IMAGE, 'sh', '-c', script], {
    allowFail: true,
  })
  return web ? /^\s*HTTP\/\d(\.\d)? \d{3}/.test(out) : out === 'open'
}

async function boot(template, shared, timeoutS) {
  const run = `hgboot-${randomBytes(3).toString('hex')}`
  const network = `${run}-net`
  const containers = []
  const volumes = []
  const volume = (name) => {
    const full = `${run}-${name}`
    volumes.push(full)
    return full
  }
  const started = Date.now()
  try {
    docker(['network', 'create', network])
    const env = appEnv(template, shared)

    // Files the app needs before its first start, written into its kept folders (D53).
    for (const file of template.files ?? []) {
      const target = path.posix.join('/v', file.path)
      docker(
        [
          'run',
          '--rm',
          '-i',
          '-v',
          `${run}-${file.volume}:/v`,
          TOOL_IMAGE,
          'sh',
          '-c',
          `mkdir -p "$(dirname '${target}')" && cat > '${target}'`,
        ],
        { input: file.content },
      )
      if (!volumes.includes(`${run}-${file.volume}`)) volumes.push(`${run}-${file.volume}`)
    }

    for (const service of template.services ?? []) {
      const name = `${run}-${service.name}`
      const args = [
        'run',
        '-d',
        '--name',
        name,
        '--network',
        network,
        '--network-alias',
        service.name,
        '--memory',
        `${service.memoryLimitMb}m`,
        ...envArgs(shared.serviceEnv(service, env)),
      ]
      for (const v of service.volumes)
        args.push('-v', `${volume(`${service.name}-${v.name}`)}:${v.mountPath}`)
      if (service.shmSizeMb) args.push('--shm-size', `${service.shmSizeMb}m`)
      if (service.healthCommand) {
        args.push(
          '--health-cmd',
          service.healthCommand,
          '--health-interval',
          '3s',
          '--health-retries',
          '60',
        )
      }
      log(`  starting ${service.name} (${shared.serviceImage(service, template.image)})`)
      docker([...args, shared.serviceImage(service, template.image)])
      containers.push(name)
    }
    for (const service of template.services ?? [])
      await waitHealthy(`${run}-${service.name}`, timeoutS)

    const app = `${run}-app`
    const args = [
      'run',
      '-d',
      '--name',
      app,
      '--network',
      network,
      '--network-alias',
      'app',
      '--memory',
      `${template.memoryLimitMb}m`,
      ...envArgs(env),
    ]
    for (const v of template.volumes) {
      const full = `${run}-${v.name}`
      if (!volumes.includes(full)) volumes.push(full)
      args.push('-v', `${full}:${v.mountPath}`)
    }
    // An empty library in place of the owner's folder of files.
    if (template.library) args.push('-v', `${volume('library')}:${template.library.mountPath}`)
    log(`  starting ${template.id} (${template.image})`)
    docker([...args, template.image, ...(template.command ?? [])])
    containers.push(app)

    // A game server may only listen on UDP: then staying up is the check.
    const tcp = template.web === false ? template.ports?.find((p) => p.protocol === 'tcp') : null
    const end = started + timeoutS * 1000
    let steady = 0
    while (Date.now() < end) {
      const { out: state } = docker(['inspect', '-f', '{{.State.Status}}', app], {
        allowFail: true,
      })
      if (state !== 'running') throw new Error(`the app stopped (${state || 'gone'})`)
      if (template.web === false && !tcp) {
        if (++steady >= 12) return Math.round((Date.now() - started) / 1000)
      } else if (knock(network, 'app', tcp?.port ?? template.port, template.web !== false)) {
        return Math.round((Date.now() - started) / 1000)
      }
      await sleep(5000)
    }
    throw new Error(`nothing answered on port ${tcp?.port ?? template.port} after ${timeoutS} s`)
  } catch (error) {
    for (const name of containers) {
      const { out, err } = docker(['logs', '--tail', '60', name], { allowFail: true })
      log(`\n----- ${name} (last 60 lines) -----\n${[out, err].filter(Boolean).join('\n')}`)
    }
    throw error
  } finally {
    for (const name of containers.reverse()) docker(['rm', '-f', '-v', name], { allowFail: true })
    for (const name of volumes) docker(['volume', 'rm', '-f', name], { allowFail: true })
    docker(['network', 'rm', network], { allowFail: true })
  }
}

async function main(argv) {
  // `--catalog <file>` reads templates from another file, to test this script itself.
  const catalogAt = argv.indexOf('--catalog')
  const shared = await loadCatalog(
    catalogAt === -1 ? CATALOG_FILE : path.resolve(argv[catalogAt + 1]),
  )
  const catalog = shared.CATALOG
  if (argv.includes('--list')) {
    const at = argv.indexOf('--changed')
    const ids = at === -1 ? catalog.map((t) => t.id) : await changedIds(argv[at + 1], catalog)
    log(JSON.stringify(ids))
    return 0
  }
  const timeoutAt = argv.indexOf('--timeout')
  const timeoutS = timeoutAt === -1 ? DEFAULT_TIMEOUT_S : Number(argv[timeoutAt + 1])
  const ids = argv.filter(
    (a, i) => !a.startsWith('--') && !['--timeout', '--catalog', '--changed'].includes(argv[i - 1]),
  )
  if (!ids.length) {
    log('Usage: node scripts/boot-templates.mjs <template-id> [...] | --list [--changed <git-ref>]')
    return 2
  }
  if (!docker(['image', 'inspect', TOOL_IMAGE], { allowFail: true }).ok) {
    docker(['pull', '-q', TOOL_IMAGE])
  }
  let failed = 0
  for (const id of ids) {
    const template = catalog.find((t) => t.id === id)
    if (!template) {
      log(`✗ ${id}: no such template`)
      failed++
      continue
    }
    log(`${template.name} (${id})`)
    if (template.device) {
      const pulled = docker(['pull', '-q', template.image], { allowFail: true })
      if (pulled.ok) {
        log(
          `✓ ${id}: the image pulls; it needs its ${template.device.label} to start, so not booted`,
        )
      } else {
        log(`✗ ${id}: the image did not pull: ${pulled.err}`)
        failed++
      }
      continue
    }
    try {
      const seconds = await boot(
        template,
        shared,
        Math.max(timeoutS, (template.buildTimeoutMinutes ?? 0) * 60),
      )
      log(`✓ ${id} answered after ${seconds} s`)
    } catch (error) {
      log(`✗ ${id}: ${error instanceof Error ? error.message : String(error)}`)
      failed++
    }
  }
  return failed ? 1 : 0
}

process.exitCode = await main(process.argv.slice(2))
