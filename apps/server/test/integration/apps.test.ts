// Apps that run a published image, and storage that survives deploys (D42), through the real
// dev stack: the worker in hangar-core pulls, starts, health-checks, and routes them.
import { readFileSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { queueBranchHead, queueDeployment } from '../../src/modules/deployments/service.ts'
import { getEnv, setEnv } from '../../src/modules/env-vars/service.ts'
import { getProject, updateProject } from '../../src/modules/projects/repo.ts'
import {
  checkPart,
  createImageApp,
  deleteProject,
  followRuntimeLogs,
  installCatalogApp,
  needsRestartForAddresses,
  projectView,
  setDesiredState,
  updateProjectSettings,
} from '../../src/modules/projects/service.ts'
import { replaceAppStorage } from '../../src/modules/storage/repo.ts'
import { createLibrary, storageView } from '../../src/modules/storage/service.ts'
import { stackStatus } from '../../src/worker/stack.ts'
import { deviceList } from '../../src/modules/devices/service.ts'
import { portList } from '../../src/modules/ports/service.ts'
import { ownerNetworkName } from '../../src/platform/names.ts'
import { createFixtureRepo, createHarness, docker, eventually } from './harness.ts'

const h = createHarness()
const repo = createFixtureRepo(h.runId)
let v1: string

beforeAll(async () => {
  await h.start()
  v1 = repo.commit('Fixtures v1')
})

afterAll(async () => {
  await h.close()
  repo.remove()
})

describe('an app from a published image', () => {
  it('pulls, names, starts, and routes it, and updates it in place', async () => {
    const project = await h.createProject('whoami', {
      repoUrl: '',
      branch: '',
      kind: 'image',
      image: 'traefik/whoami:v1.11',
      port: 80,
    })
    const first = await h.waitForEnd(await queueBranchHead(h.ctx, project, 'manual'))
    expect(first.failureReason).toBeNull()
    expect(first.status).toBe('ready')
    // The image's digest stands in for a commit, and the pulled image gets the app's own name.
    expect(first.commitSha).toMatch(/^[a-f0-9]{64}$/)
    expect(first.commitMessage).toBe('traefik/whoami:v1.11')
    expect(first.imageTag).toBe(`hangar/${project.name}:1-${first.commitSha.slice(0, 7)}`)
    expect((await h.fetchApp(project.name)).body).toContain('Hostname:')

    const second = await h.waitForEnd(
      await queueBranchHead(h.ctx, (await getProject(h.ctx.db, project.id))!, 'manual'),
    )
    expect(second.status).toBe('ready')
    expect(second.commitSha).toBe(first.commitSha)
    expect((await h.fetchApp(project.name)).status).toBe(200)
  })

  it('checks a health path of its own when advanced settings name one', async () => {
    const project = await h.createProject('health', {
      repoUrl: '',
      branch: '',
      kind: 'image',
      image: 'nginx:1.27-alpine',
      port: 80,
      advanced: { healthPath: '/missing', healthTimeoutSeconds: 10 },
    })
    const failed = await h.waitForEnd(await queueBranchHead(h.ctx, project, 'manual'))
    expect(failed.status).toBe('failed')
    expect(failed.failureReason).toContain('/missing answered with HTTP 404')

    await updateProject(h.ctx.db, project.id, { advanced: { healthPath: '/index.html' } })
    const fixed = await h.waitForEnd(
      await queueBranchHead(h.ctx, (await getProject(h.ctx.db, project.id))!, 'manual'),
    )
    expect(fixed.failureReason).toBeNull()
    expect(fixed.status).toBe('ready')
  })

  it('runs several copies behind one address, and changes their number at once (D84)', async () => {
    const project = await h.createProject('copies', {
      repoUrl: '',
      branch: '',
      kind: 'image',
      image: 'traefik/whoami:v1.11',
      port: 80,
      advanced: { replicas: 2 },
    })
    const done = await h.waitForEnd(await queueBranchHead(h.ctx, project, 'manual'))
    expect(done.failureReason).toBeNull()
    expect(done.status).toBe('ready')
    const copies = async () =>
      (await h.ctx.runtime.list({ kind: 'app', projectId: project.id }))
        .filter((w) => w.running)
        .map((w) => w.name)
        .sort()
    expect(await copies()).toEqual([
      `hangar-app-${project.name}-1`,
      `hangar-app-${project.name}-1-r2`,
    ])
    // whoami answers with its container's hostname: Traefik takes turns between the copies.
    await eventually(async () => {
      const seen = new Set<string>()
      for (let i = 0; i < 6; i++) {
        const { body } = await h.fetchApp(project.name)
        seen.add(/Hostname: (\S+)/.exec(body)?.[1] ?? '')
      }
      expect(seen.size).toBe(2)
    })

    // Copies cannot share storage: adding some to a multi-copy app is refused.
    const fresh = (await getProject(h.ctx.db, project.id))!
    await expect(
      updateProjectSettings(h.ctx, 'admin', fresh, {
        volumes: [{ name: 'data', mountPath: '/data' }],
      }),
    ).rejects.toThrow(/one copy/)

    await updateProjectSettings(h.ctx, 'admin', fresh, { advanced: { replicas: 3 } })
    expect(await copies()).toHaveLength(3)
    await updateProjectSettings(h.ctx, 'admin', (await getProject(h.ctx.db, project.id))!, {
      advanced: {},
    })
    expect(await copies()).toEqual([`hangar-app-${project.name}-1`])
    // Routing written from this process goes to a folder of its own; hangar-core rewrites
    // Traefik's from the database when it reconciles.
    await h.ctx.queue.send('reconcile', {})
    await eventually(async () => {
      for (let i = 0; i < 4; i++) expect((await h.fetchApp(project.name)).status).toBe(200)
    })
  })

  it('answers to its own name for the other apps of its account (D50)', async () => {
    const project = await h.createProject('named', {
      repoUrl: '',
      branch: '',
      kind: 'image',
      image: 'traefik/whoami:v1.11',
      port: 80,
    })
    const done = await h.waitForEnd(await queueBranchHead(h.ctx, project, 'manual'))
    expect(done.status).toBe('ready')
    const network = ownerNetworkName(await h.ownerId())
    const ask = (net: string) =>
      docker(
        'run',
        '--rm',
        '--network',
        net,
        'busybox:1.37',
        'wget',
        '-qO-',
        '-T',
        '5',
        `http://${project.name}/`,
      )
    expect(ask(network)).toContain('Hostname:')
    // Another network (another account's) does not know the name.
    const other = `hangar-test-other-${h.runId}`
    docker('network', 'create', other)
    try {
      expect(() => ask(other)).toThrow()
    } finally {
      docker('network', 'rm', other)
    }
  })

  it('fails clearly when the image does not exist', async () => {
    const project = await h.createProject('missing', {
      repoUrl: '',
      branch: '',
      kind: 'image',
      image: 'traefik/whoami:no-such-version-anywhere',
    })
    const done = await h.waitForEnd(await queueBranchHead(h.ctx, project, 'manual'))
    expect(done.status).toBe('failed')
    expect(done.failureCode).toBe('pull_failed')
  })
})

describe('an app that is not a web page (D51, D52)', () => {
  it('asks its questions, keeps its port to itself, and gets no public address', async () => {
    const ownerId = await h.ownerId()
    const admin = { id: ownerId, role: 'admin' as const }
    // A licence must be accepted by the request itself.
    await expect(
      installCatalogApp(h.ctx, admin, 'minecraft', { name: h.appName('mc-no') }),
    ).rejects.toThrow('Accept the Minecraft EULA first.')
    // A port on the computer is an admin's to give.
    await expect(
      installCatalogApp(h.ctx, { id: ownerId, role: 'member' }, 'minecraft', {
        name: h.appName('mc-member'),
        accepted: ['EULA'],
      }),
    ).rejects.toMatchObject({ code: 'admin_only' })

    const project = await installCatalogApp(h.ctx, admin, 'minecraft', {
      name: h.appName('mc'),
      accepted: ['EULA'],
    })
    h.adopt(project)
    expect(project.web).toBe(false)
    expect(project.strategy).toBe('recreate')
    expect((await getEnv(h.ctx, project.id)).EULA).toBe('TRUE')
    const view = await projectView(h.ctx, project)
    expect(view.url).toBeNull()
    expect(view.ports).toEqual([
      { port: 25565, protocol: 'tcp', hostPort: 25565, address: expect.stringMatching(/:25565$/) },
    ])

    // The admin's list of everything that listens on the computer has it, with its owner.
    expect(await portList(h.ctx)).toContainEqual(
      expect.objectContaining({ app: project.name, hostPort: 25565, protocol: 'tcp' }),
    )
    // One app per port on the computer, whoever installs the second.
    await expect(
      installCatalogApp(h.ctx, admin, 'minecraft', {
        name: h.appName('mc-two'),
        accepted: ['EULA'],
      }),
    ).rejects.toMatchObject({ code: 'port_taken' })
    await expect(
      updateProjectSettings(h.ctx, 'admin', project, { hostnames: ['mc.example.com'] }),
    ).rejects.toThrow('not a web page')
  })
})

describe('any image as an app that is not a web page (D51)', () => {
  it('publishes its port, checks it by connecting, and gives it no route', async () => {
    const admin = { id: await h.ownerId(), role: 'admin' as const }
    const project = await createImageApp(h.ctx, admin, {
      name: h.appName('tcp'),
      image: 'traefik/whoami:v1.11',
      port: 18080,
      env: { WHOAMI_PORT_NUMBER: '18080' },
      web: false,
      ports: [{ port: 18080, protocol: 'tcp' }],
    })
    h.adopt(project)
    const done = await h.waitForEnd(await queueBranchHead(h.ctx, project, 'manual'))
    expect(done.failureReason).toBeNull()
    expect(done.status).toBe('ready')
    // On the computer's address (127.0.0.1 in development), like a game server.
    const res = await fetch('http://127.0.0.1:18080/')
    expect(await res.text()).toContain('Hostname:')
    // Not routed: its private address belongs to no container.
    expect((await h.fetchApp(project.name)).body).not.toContain('Hostname:')
  })
})

describe('the computer’s own network (D54)', () => {
  it('runs on the host network for an admin, and is still reached at its private address', async () => {
    const ownerId = await h.ownerId()
    await expect(
      installCatalogApp(h.ctx, { id: ownerId, role: 'member' }, 'host-test', {
        name: h.appName('host-member'),
        hostNetwork: true,
      }),
    ).rejects.toMatchObject({ code: 'admin_only' })

    const project = await installCatalogApp(h.ctx, { id: ownerId, role: 'admin' }, 'host-test', {
      name: h.appName('host'),
      hostNetwork: true,
    })
    h.adopt(project)
    expect(project.hostNetwork).toBe(true)
    expect(project.strategy).toBe('recreate')
    const done = await h.waitForEnd(await queueBranchHead(h.ctx, project, 'manual'))
    expect(done.failureReason).toBeNull()
    const app = `hangar-app-${project.name}-${done.number}`
    expect(docker('inspect', app, '--format', '{{.HostConfig.NetworkMode}}')).toBe('host')
    // Traefik reaches it through the computer itself.
    expect((await h.fetchApp(project.name)).body).toContain('Hostname:')
  })
})

describe('a USB stick (D55)', () => {
  // A stand-in stick: a stable name under /dev/serial/by-id pointing at /dev/null, made on the
  // computer Docker runs on (Docker Desktop's VM here, the CI machine on Linux).
  const STICK = 'usb-Hangar_Test_Stick_0123456789abcdef-if00-port0'
  const PATH = `/dev/serial/by-id/${STICK}`
  const STICK_TWO = 'usb-Hangar_Test_Stick_Two_0123456789abcdef-if00-port0'
  const PATH_TWO = `/dev/serial/by-id/${STICK_TWO}`
  const onHost = (script: string) =>
    docker('run', '--rm', '--privileged', '-v', '/dev:/hostdev', 'busybox:1.37', 'sh', '-c', script)
  afterAll(() => onHost(`rm -f /hostdev/serial/by-id/${STICK} /hostdev/serial/by-id/${STICK_TWO}`))

  it('is picked from what is plugged in, passed at start, and missed in plain words', async () => {
    onHost(`mkdir -p /hostdev/serial/by-id && ln -sf ../../null /hostdev/serial/by-id/${STICK}`)
    const listed = await deviceList(h.ctx)
    expect(listed).toContainEqual(
      expect.objectContaining({
        path: PATH,
        target: '/dev/null',
        name: 'Hangar Test Stick',
        usedBy: [],
      }),
    )

    const ownerId = await h.ownerId()
    const admin = { id: ownerId, role: 'admin' as const }
    await expect(
      installCatalogApp(h.ctx, admin, 'device-test', { name: h.appName('stick-none') }),
    ).rejects.toThrow('needs a test stick')
    await expect(
      installCatalogApp(h.ctx, admin, 'device-test', {
        name: h.appName('stick-gone'),
        device: '/dev/serial/by-id/usb-Not_Here-if00',
      }),
    ).rejects.toThrow('is not plugged in')

    const project = await installCatalogApp(h.ctx, admin, 'device-test', {
      name: h.appName('stick'),
      device: PATH,
    })
    h.adopt(project)
    const done = await h.waitForEnd(await queueBranchHead(h.ctx, project, 'manual'))
    expect(done.failureReason).toBeNull()
    const app = `hangar-app-${project.name}-${done.number}`
    expect(docker('inspect', app, '--format', '{{json .HostConfig.Devices}}')).toContain(
      '"PathInContainer":"/dev/teststick"',
    )
    expect((await projectView(h.ctx, project)).devices).toEqual([
      { path: PATH, name: 'Hangar Test Stick', mountPath: '/dev/teststick' },
    ])

    // Another stick, picked under Settings by an admin only.
    onHost(`ln -sf ../../null /hostdev/serial/by-id/${STICK_TWO}`)
    await expect(
      updateProjectSettings(h.ctx, 'member', project, { device: PATH_TWO }),
    ).rejects.toMatchObject({ code: 'admin_only' })
    const swapped = await updateProjectSettings(h.ctx, 'admin', project, { device: PATH_TWO })
    expect((await projectView(h.ctx, swapped)).devices).toEqual([
      { path: PATH_TWO, name: 'Hangar Test Stick Two', mountPath: '/dev/teststick' },
    ])

    // Unplugged: the next start says so, and the running version keeps going.
    onHost(`rm -f /hostdev/serial/by-id/${STICK_TWO}`)
    const again = await h.waitForEnd(
      await queueBranchHead(h.ctx, (await getProject(h.ctx.db, project.id))!, 'manual'),
    )
    expect(again.status).toBe('failed')
    expect(again.failureReason).toContain('Hangar Test Stick Two is not plugged in')
  })
})

describe('starting files (D53)', () => {
  it('writes a template file once, and never over the owner’s own edit', async () => {
    const owner = { id: await h.ownerId(), role: 'admin' as const }
    const project = await installCatalogApp(h.ctx, owner, 'files-test', {
      name: h.appName('files'),
    })
    h.adopt(project)
    const volume = `hangar-data-${project.name}-settings`
    const read = () =>
      docker('run', '--rm', '-v', `${volume}:/v`, 'busybox:1.37', 'cat', '/v/conf/app.conf')

    const first = await h.waitForEnd(await queueBranchHead(h.ctx, project, 'manual'))
    expect(first.failureReason).toBeNull()
    expect(read()).toBe('greeting=hello')

    docker(
      'run',
      '--rm',
      '-v',
      `${volume}:/v`,
      'busybox:1.37',
      'sh',
      '-c',
      'echo mine > /v/conf/app.conf',
    )
    const second = await h.waitForEnd(
      await queueBranchHead(h.ctx, (await getProject(h.ctx.db, project.id))!, 'manual'),
    )
    expect(second.status).toBe('ready')
    expect(read()).toBe('mine')
  })
})

describe('storage', () => {
  it('keeps what an app writes across deploys, stopping the old version first', async () => {
    const project = await h.createProject('stateful', {
      repoUrl: repo.url,
      rootDir: 'stateful-app',
      strategy: 'recreate',
    })
    await replaceAppStorage(h.ctx.db, project.id, {
      volumes: [{ name: 'data', mountPath: '/data' }],
    })
    const first = await h.waitForEnd(
      await queueDeployment(h.ctx, project, { commitSha: v1, trigger: 'manual' }),
    )
    expect(first.failureReason).toBeNull()
    expect((await h.fetchApp(project.name)).body).toContain('starts=1')

    const second = await h.waitForEnd(
      await queueDeployment(h.ctx, project, { commitSha: v1, trigger: 'manual' }),
    )
    expect(second.status).toBe('ready')
    // A fresh container, the same storage.
    expect((await h.fetchApp(project.name)).body).toContain('starts=2')
    const volumes = await h.ctx.docker.listDataVolumes()
    expect(volumes.find((v) => v.name === `hangar-data-${project.name}-data`)).toBeDefined()
  })
})

describe('a stack (D44)', () => {
  it('runs its services privately beside the app, keeps them across deploys, and removes them with it', async () => {
    const owner = { id: await h.ownerId(), role: 'admin' as const }
    const project = await installCatalogApp(h.ctx, owner, 'stack-test', {
      name: h.appName('stack'),
    })
    h.adopt(project)
    const service = `hangar-svc-${project.name}-redis`
    const network = `hangar-stack-${project.id}`

    const first = await h.waitForEnd(await queueBranchHead(h.ctx, project, 'manual'))
    expect(first.failureReason).toBeNull()
    expect(first.status).toBe('ready')
    expect((await h.fetchApp(project.name)).status).toBe(200)

    // The service answers at its name on the stack network, which the app joins and nothing else
    // does: it is not on the account's network, so other apps cannot reach it.
    expect(docker('exec', service, 'valkey-cli', '-h', 'redis', 'ping')).toContain('PONG')
    const app = `hangar-app-${project.name}-${first.number}`
    const appNetworks = docker('inspect', app, '--format', '{{json .NetworkSettings.Networks}}')
    expect(appNetworks).toContain(network)
    const serviceNetworks = docker(
      'inspect',
      service,
      '--format',
      '{{json .NetworkSettings.Networks}}',
    )
    expect(Object.keys(JSON.parse(serviceNetworks))).toEqual([network])

    // Each part's state, and its output on Radio; only the template's own parts can be asked for.
    expect(await stackStatus(h.ctx, project)).toMatchObject([{ name: 'redis', state: 'running' }])
    const reading = new AbortController()
    const output = await followRuntimeLogs(h.ctx, project, reading.signal, 'redis')
    const firstChunk = await new Promise<string>((resolve) =>
      output!.once('data', (chunk: Buffer) => resolve(chunk.toString())),
    )
    reading.abort()
    expect(firstChunk.length).toBeGreaterThan(0)
    expect(() => checkPart(h.ctx, project, 'hangar-core')).toThrow(/no part named/)

    // Its secret was made for this install and reaches the service through ${TEST_SECRET}.
    const env = await getEnv(h.ctx, project.id)
    expect(env.TEST_SECRET).toMatch(/^[a-f0-9]{48}$/)
    expect(docker('inspect', service, '--format', '{{json .Config.Env}}')).toContain(
      `SECRET_COPY=${env.TEST_SECRET}`,
    )
    // Its storage is a kept folder of the app, labelled with the service.
    const storage = await storageView(h.ctx, project)
    expect(storage.volumes).toMatchObject([{ name: 'cache', mountPath: '/data', service: 'redis' }])
    docker('exec', service, 'valkey-cli', 'set', 'kept', 'yes')
    docker('exec', service, 'valkey-cli', 'save')

    // A redeploy leaves an unchanged service alone.
    const serviceId = docker('inspect', service, '--format', '{{.Id}}').trim()
    const again = await h.waitForEnd(
      await queueBranchHead(h.ctx, (await getProject(h.ctx.db, project.id))!, 'manual'),
    )
    expect(again.status).toBe('ready')
    expect(docker('inspect', service, '--format', '{{.Id}}').trim()).toBe(serviceId)

    // A changed secret replaces it; its data survives in the kept folder.
    await setEnv(h.ctx, project.id, { TEST_SECRET: 'changed' })
    const third = await h.waitForEnd(
      await queueBranchHead(h.ctx, (await getProject(h.ctx.db, project.id))!, 'manual'),
    )
    expect(third.status).toBe('ready')
    expect(docker('inspect', service, '--format', '{{.Id}}').trim()).not.toBe(serviceId)
    expect(docker('exec', service, 'valkey-cli', 'get', 'kept')).toContain('yes')

    // An app told its addresses (D48): a new address reaches its env through a fresh container.
    const before = (await getProject(h.ctx.db, project.id))!
    await updateProject(h.ctx.db, project.id, { hostnames: ['stack.example.com'] })
    const withAddress = (await getProject(h.ctx.db, project.id))!
    expect(needsRestartForAddresses(h.ctx, before, withAddress)).toBe(true)
    expect(needsRestartForAddresses(h.ctx, withAddress, withAddress)).toBe(false)
    const fourth = await h.waitForEnd(await queueBranchHead(h.ctx, withAddress, 'manual'))
    expect(fourth.status).toBe('ready')
    expect(
      docker(
        'inspect',
        `hangar-app-${project.name}-${fourth.number}`,
        '--format',
        '{{json .Config.Env}}',
      ),
    ).toContain('PUBLIC_ORIGINS=https://stack.example.com')
    await updateProject(h.ctx.db, project.id, { hostnames: [] })

    // Stopping the app stops its services; starting it brings them back first.
    const current = (await getProject(h.ctx.db, project.id))!
    await setDesiredState(h.ctx, current, 'stopped')
    await eventually(async () => {
      expect(docker('inspect', service, '--format', '{{.State.Running}}').trim()).toBe('false')
    })
    expect(await stackStatus(h.ctx, project)).toMatchObject([{ name: 'redis', state: 'stopped' }])
    await setDesiredState(h.ctx, (await getProject(h.ctx.db, project.id))!, 'running')
    await eventually(async () => {
      expect(docker('inspect', service, '--format', '{{.State.Running}}').trim()).toBe('true')
      expect((await h.fetchApp(project.name)).status).toBe(200)
    })

    // Deleting the app removes its services and network.
    await deleteProject(h.ctx, (await getProject(h.ctx.db, project.id))!, 'delete')
    expect(await h.ctx.runtime.list({ kind: 'service', projectId: project.id })).toEqual([])
    expect(() => docker('network', 'inspect', network)).toThrow()
  })
})

describe('kept folders on a drive (D56)', () => {
  // A stand-in drive: a folder on the computer Docker runs on. Docker Desktop cannot show
  // computer folders to containers, so this runs where Docker is native, as on a Hangar server.
  const desktop = docker('info', '--format', '{{.OperatingSystem}}').includes('Docker Desktop')
  const root = `/srv/hangar-drive-${h.runId}`
  const onHost = (script: string) =>
    docker('run', '--rm', '-v', '/srv:/srv', 'busybox:1.37', 'sh', '-c', script)
  afterAll(() => {
    if (!desktop) onHost(`rm -rf ${root}`)
  })

  it.skipIf(desktop)(
    'moves what an app kept onto the drive, stops cleanly when the drive is away, and deletes only what it made',
    async () => {
      onHost(`mkdir -p ${root}/drive`)
      const library = await createLibrary(h.ctx, {
        name: `drive-${h.runId}`,
        path: `${root}/drive`,
        storage: true,
      })
      const owner = { id: await h.ownerId(), role: 'admin' as const }
      const project = await createImageApp(h.ctx, owner, {
        name: h.appName('ondrive'),
        image: 'traefik/whoami:v1.11',
        port: 80,
        volumes: [{ name: 'library', mountPath: '/data' }],
      })
      h.adopt(project)
      const folder = `${root}/drive/${project.name}/library`
      const mainDisk = `hangar-data-${project.name}-library`
      const onDrive = `hangar-drive-${project.name}-library`

      // Some data on the main disk first, as an app that has been running would have.
      const first = await h.waitForEnd(await queueBranchHead(h.ctx, project, 'manual'))
      expect(first.failureReason).toBeNull()
      docker(
        'run',
        '--rm',
        '-v',
        `${mainDisk}:/v`,
        'busybox:1.37',
        'sh',
        '-c',
        'mkdir -p /v/upload && echo photo > /v/upload/a.jpg && echo secret > /v/.hidden',
      )

      // Choosing the drive changes nothing until the next update, which copies and checks first.
      const moved = await updateProjectSettings(h.ctx, 'admin', project, {
        volumes: [{ name: 'library', mountPath: '/data', libraryId: library.id }],
      })
      const second = await h.waitForEnd(
        await queueBranchHead(h.ctx, (await getProject(h.ctx.db, project.id))!, 'manual'),
      )
      expect(second.failureReason).toBeNull()
      expect(docker('volume', 'inspect', onDrive, '--format', '{{.Options.device}}')).toBe(folder)
      expect(onHost(`cat ${folder}/upload/a.jpg ${folder}/.hidden`)).toBe('photo\nsecret')
      expect(onHost(`ls -A ${folder}`)).toContain('.hangar-storage')
      // The app sees it as its own kept folder.
      const app = `hangar-app-${project.name}-${second.number}`
      expect(docker('inspect', app, '--format', '{{json .Mounts}}')).toContain(onDrive)
      // The old copy stays for a rollback; Settings → Storage lists it as left over.
      expect(docker('volume', 'ls', '-q', '--filter', `name=${mainDisk}`)).toBe(mainDisk)
      const view = (await storageView(h.ctx, moved)).volumes[0]!
      expect(view).toMatchObject({
        dockerName: onDrive,
        location: { name: library.name, path: `${root}/drive` },
      })
      expect(view.sizeBytes).toBeGreaterThan(0)

      // The drive goes away: the deploy says so, the running version keeps going, and nothing is
      // made on the main disk in its place.
      onHost(`mv ${root}/drive ${root}/away`)
      const gone = await h.waitForEnd(
        await queueBranchHead(h.ctx, (await getProject(h.ctx.db, project.id))!, 'manual'),
      )
      expect(gone.status).toBe('failed')
      expect(gone.failureReason).toContain('is missing')
      expect(onHost(`ls ${root}`)).toBe('away')
      onHost(`mv ${root}/away ${root}/drive`)

      // Deleting with data removes what Hangar made, and never a folder it did not.
      onHost(`mkdir -p ${root}/drive/stranger && echo keep > ${root}/drive/stranger/file`)
      await deleteProject(h.ctx, (await getProject(h.ctx.db, project.id))!, 'delete')
      expect(onHost(`ls ${root}/drive`)).toBe('stranger')
      expect(onHost(`cat ${root}/drive/stranger/file`)).toBe('keep')
      expect(docker('volume', 'ls', '-q', '--filter', `name=hangar-drive-${project.name}`)).toBe('')
      expect(docker('volume', 'ls', '-q', '--filter', `name=${mainDisk}`)).toBe('')
    },
  )
})

describe('private https:// addresses (D57)', () => {
  const asksProxy = (port: number): Promise<{ status: number; body: string }> =>
    new Promise((resolve, reject) => {
      const req = httpRequest(
        { host: '127.0.0.1', port, path: '/', headers: { host: 'hangar.test.ts.net' } },
        (res) => {
          let body = ''
          res.on('data', (chunk) => (body += chunk))
          res.on('end', () => resolve({ status: res.statusCode ?? 0, body }))
        },
      )
      req.on('error', reject)
      req.end()
    })

  it('gives an app a port of its own on the Tailscale name, tells it the page is https, and takes it back', async () => {
    const owner = { id: await h.ownerId(), role: 'admin' as const }
    const project = await h.createProject('secure', {
      repoUrl: '',
      branch: '',
      kind: 'image',
      image: 'traefik/whoami:v1.11',
      port: 80,
    })
    const done = await h.waitForEnd(await queueBranchHead(h.ctx, project, 'manual'))
    expect(done.status).toBe('ready')

    expect((await projectView(h.ctx, project)).httpsUrl).toBeNull()
    const on = await updateProjectSettings(h.ctx, 'member', project, { privateHttps: true })
    expect(on.httpsPort).toBeGreaterThanOrEqual(8401)
    expect(on.httpsPort).toBeLessThanOrEqual(8420)
    expect((await projectView(h.ctx, on)).httpsUrl).toBe(
      `https://hangar.test.ts.net:${on.httpsPort}`,
    )

    // In production the API and the worker are one process, so changing the setting writes the
    // routes. Here the test is a second process: ask the dev stack's core to write them.
    // The list the computer's helper reads to run `tailscale serve` (D57).
    const portsFile = path.join(h.ctx.config.stateDir, 'https-ports')
    expect(readFileSync(portsFile, 'utf8').split('\n')).toContain(String(on.httpsPort))
    await h.ctx.queue.send('reconcile', {})
    // Through the proxy's own entrypoint for that port, like Tailscale would bring it.
    await eventually(async () => {
      const res = await asksProxy(on.httpsPort!)
      expect(res.status).toBe(200)
      expect(res.body).toContain('Hostname:')
      expect(res.body.toLowerCase()).toContain('x-forwarded-proto: https')
    })

    // Another app gets another port; turning it off frees the port and removes the route.
    const other = await h.createProject('secure-too', {
      repoUrl: '',
      branch: '',
      kind: 'image',
      image: 'traefik/whoami:v1.11',
      port: 80,
    })
    const second = await updateProjectSettings(h.ctx, 'admin', other, { privateHttps: true })
    expect(second.httpsPort).not.toBe(on.httpsPort)
    const off = await updateProjectSettings(h.ctx, 'admin', on, { privateHttps: false })
    expect(off.httpsPort).toBeNull()
    expect(readFileSync(portsFile, 'utf8').split('\n')).not.toContain(String(on.httpsPort))
    expect(readFileSync(portsFile, 'utf8').split('\n')).toContain(String(second.httpsPort))
    await h.ctx.queue.send('reconcile', {})
    await eventually(async () => expect((await asksProxy(on.httpsPort!)).status).toBe(404))
    void owner
  })
})

describe('visitor tracking (D59)', () => {
  it('has a proxy that loaded Hangar’s own middleware from the release', async () => {
    // Core writes a check router that uses the plugin; Traefik only enables it when the plugin
    // compiled and loaded. A plugin Traefik cannot run must never reach a release.
    await h.ctx.queue.send('reconcile', {})
    await eventually(async () => expect(await h.ctx.proxy.visitsPluginReady()).toBe(true), 60_000)
  })
})

describe('reinstalling over kept data (D61)', () => {
  it('reuses the secrets the kept data was made with, and forgets them with the data', async () => {
    const owner = { id: await h.ownerId(), role: 'admin' as const }
    const name = h.appName('kept')
    const first = await installCatalogApp(h.ctx, owner, 'stack-test', { name })
    const secret = (await getEnv(h.ctx, first.id)).TEST_SECRET
    expect(secret).toMatch(/^[0-9a-f]{48}$/)
    await deleteProject(h.ctx, first, 'keep')
    // Another app under the same name in between leaves them kept for the stack.
    const other = await installCatalogApp(h.ctx, owner, 'files-test', { name })
    await deleteProject(h.ctx, other, 'keep')

    const again = await installCatalogApp(h.ctx, owner, 'stack-test', { name })
    expect((await getEnv(h.ctx, again.id)).TEST_SECRET).toBe(secret)
    await deleteProject(h.ctx, again, 'delete')

    const fresh = await installCatalogApp(h.ctx, owner, 'stack-test', { name })
    h.adopt(fresh)
    expect((await getEnv(h.ctx, fresh.id)).TEST_SECRET).not.toBe(secret)
  })
})
