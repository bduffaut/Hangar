import { catalogApp, imageTag, type EndpointName, type WatchRange } from '@hangar/shared'
import {
  demoAccount,
  demoAlerts,
  demoAlertSettings,
  demoAppBackups,
  demoAppWidget,
  demoBackups,
  demoComposePlan,
  demoDeployment,
  demoDeployments,
  demoEnvKeys,
  demoInsight,
  demoInstruments,
  demoModules,
  demoCluster,
  demoMcp,
  demoRadar,
  demoRadarIgnore,
  demoJobs,
  demoLibraries,
  demoOtherContainers,
  demoPeopleApps,
  demoProject,
  demoProjects,
  demoProjectVisitors,
  demoQuota,
  demoRuns,
  demoRepos,
  demoSession,
  demoServices,
  demoSettings,
  demoStats,
  demoStorage,
  demoStorageOverview,
  demoUsers,
  demoSystemInfo,
  demoVisitorsSettings,
  startSimulation,
  demoTeams,
} from './data.ts'
import { askToSignUp } from './mode.ts'
import * as watch from './watch.ts'

/** Thrown for anything the tour cannot do; the install prompt opens instead. */
export class DemoActionError extends Error {
  readonly status = 0
  readonly code = 'tour'
  readonly hint = undefined
  constructor(readonly endpoint: string) {
    super('Install Hangar on your own computer to do that.')
  }
}

const notFound = () => Object.assign(new Error('Not found'), { status: 404, code: 'not_found' })

/** Answers one contract call from the sample hangar. */
const demoConfigFile = {
  available: true,
  path: '/opt/hangar/config/hangar.yml',
  hash: 'demo',
  pending: false,
  text: `version: 1
proxy:
  https:
    mode: tailscale
modules:
  instruments:
    enabled: true
    retention: 15d
apps:
  blog:
    owner: demo
    source: { repo: https://github.com/hangar-demo/blog, branch: main }
    advanced:
      memory: 512
  photos:
    catalog: immich
    state: running
`,
}

/** A small stand-in for the server's check: catches an unclosed list and counts changed lines. */
function demoCheckConfig(text: string) {
  const problems = text
    .split('\n')
    .flatMap((line, i) =>
      (line.match(/\[/g) ?? []).length > (line.match(/]/g) ?? []).length
        ? [{ path: '', line: i + 1, message: 'A list opened with [ is not closed on this line.' }]
        : [],
    )
  if (problems.length) return { problems, changes: [], warnings: [] }
  const before = new Set(demoConfigFile.text.split('\n'))
  const changed = text.split('\n').filter((line) => line.trim() && !before.has(line)).length
  return {
    problems: [],
    changes: changed ? [`hangar.yml: ${changed} changed ${changed === 1 ? 'line' : 'lines'}`] : [],
    warnings: [],
  }
}

function demoConfigHistory() {
  const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
  return {
    revisions: [
      {
        id: 'r3',
        at: ago(12),
        source: 'dashboard',
        changes: ['blog: memory 256 MB → 512 MB'],
        problems: [],
      },
      {
        id: 'r2',
        at: ago(60 * 26),
        source: 'editor',
        changes: ['modules.instruments: turned on'],
        problems: [],
      },
      { id: 'r1', at: ago(60 * 24 * 6), source: 'export', changes: [], problems: [] },
    ],
  }
}

export async function demoCall(
  name: EndpointName,
  input: { params?: Record<string, unknown>; query?: Record<string, unknown>; body?: unknown },
): Promise<unknown> {
  startSimulation()
  // A beat of latency, so loading states look the way they do for real.
  await new Promise((resolve) => setTimeout(resolve, 120))
  const id = String(input.params?.id ?? '')
  switch (name) {
    case 'health':
      return { status: 'ok', version: '0.3.0' }
    case 'me':
      return demoSession
    case 'getAccount':
      return demoAccount
    case 'getDashboardLayout':
      return { layout: null }
    case 'saveDashboardLayout':
      // Customizing the dashboard is part of the tour; the layout just is not kept.
      return { ok: true }
    case 'getSettings':
      return demoSettings
    case 'listUsers':
      return demoUsers
    case 'listJobs':
      return demoJobs(id)
    case 'listJobRuns':
      return demoRuns(id).map(({ output: _o, truncated: _t, ...run }) => run)
    case 'getJobRun': {
      const run = demoRuns(id).find((r) => r.id === input.params?.runId)
      if (!run) throw notFound()
      return run
    }
    case 'listAlerts':
      return demoAlerts()
    case 'readAlerts':
      return { ok: true }
    case 'getAlertSettings':
      return demoAlertSettings()
    case 'getBackups':
      return demoBackups()
    case 'getMailSettings':
      return { settings: null }
    case 'appBackups':
      return demoAppBackups()
    case 'planCompose':
      return demoComposePlan()
    case 'storageOverview':
      return demoStorageOverview()
    case 'otherContainers':
      return demoOtherContainers()
    case 'myQuota':
      return demoQuota()
    case 'peopleApps':
      return demoPeopleApps()
    case 'listInvites':
      return []
    case 'listTeams':
      return demoTeams()
    case 'myTeams':
      return demoTeams().map(({ id, name }) => ({ id, name }))
    case 'getAccess':
      return { githubApp: null }
    case 'githubRepos':
      return demoRepos
    case 'githubBranches':
      return ['main', 'dev']
    case 'githubComposeFiles':
      return ['docker-compose.yml', 'deploy/compose.prod.yaml']
    case 'githubComposeFile':
      return { yaml: DEMO_COMPOSE }
    case 'listProjects':
      return demoProjects()
    case 'getProject':
    case 'checkProjectAddresses':
      return demoProject(id) ?? Promise.reject(notFound())
    case 'projectVersion': {
      // The sample Immich has a newer release waiting, so the tour shows the update notice.
      const project = demoProject(id)
      const current = project?.image?.split(':').at(-1) ?? null
      return {
        current,
        newest: project?.name === 'immich' ? 'v3.5.0' : null,
        checkedAt: new Date(Date.now() - 2 * 3_600_000).toISOString(),
      }
    }
    case 'catalogVersions': {
      // The tour cannot ask a registry: it offers the template's own version, and for Immich the
      // newer release its sample app is told about, so the version picker has a choice to show.
      const appId = String(input.params?.id ?? '')
      const image = catalogApp(appId)?.image ?? null
      const current = image ? imageTag(image) : null
      if (appId === 'immich' && current === 'v3.4.2') {
        return {
          current,
          versions: ['v3.5.0', 'v3.4.2', 'v3.4.1', 'v3.4.0'],
          checkedAt: new Date(Date.now() - 2 * 3_600_000).toISOString(),
        }
      }
      return { current, versions: current ? [current] : [], checkedAt: null }
    }
    case 'projectServices':
      return demoServices(id)
    case 'projectWebhook':
      return {
        url: 'https://hooks.example.com/api/webhooks/github',
        secret: 'sample-secret-for-the-tour',
        contentType: 'application/json',
        active: false,
      }
    case 'listDeployments':
      return demoDeployments(id, Number(input.query?.limit ?? 20))
    case 'getDeployment':
      return demoDeployment(id) ?? Promise.reject(notFound())
    case 'projectStorage':
      return demoStorage(id)
    case 'listLibraries':
      return demoLibraries
    case 'listDevices':
      return [
        {
          path: '/dev/serial/by-id/usb-ITead_Sonoff_Zigbee_3.0_USB_Dongle_Plus_e4b4cf2a-if00-port0',
          name: 'ITead Sonoff Zigbee 3.0 USB Dongle Plus',
          target: '/dev/ttyUSB0',
          usedBy: [],
        },
      ]
    case 'listPorts':
      return demoProjects().flatMap((p) =>
        p.ports.map((port) => ({ app: p.name, owner: 'you', ...port })),
      )
    case 'listVolumes':
      return demoProjects().flatMap((p) =>
        demoStorage(p.id).volumes.map((v) => ({
          dockerName: v.dockerName,
          app: p.name,
          orphaned: false,
          sizeBytes: v.sizeBytes,
          location: null,
        })),
      )
    case 'listEnv':
      return { keys: demoEnvKeys }
    case 'revealEnv': {
      const key = String(input.params?.key ?? '')
      const values: Record<string, string> = {
        DATABASE_URL: 'postgres://app:••••••@db:5432/app',
        NODE_ENV: 'production',
        SESSION_SECRET: 'a-long-random-string',
      }
      return { key, value: values[key] ?? '' }
    }
    case 'getVisitors':
      return demoVisitorsSettings()
    case 'projectVisitors':
      return demoProjectVisitors(id, (input.query?.range as '24h' | '7d' | '30d') ?? '24h')
    case 'appWidget':
      return demoAppWidget(id)
    case 'projectInsight':
      return demoInsight(id)
    case 'listModules':
      return demoModules()
    case 'getConfigFile':
      return demoConfigFile
    case 'checkConfig':
      return demoCheckConfig(String((input.body as { text?: string } | undefined)?.text ?? ''))
    case 'configHistory':
      return demoConfigHistory()
    case 'instrumentsOverview':
      return demoInstruments((input.query?.range as '1h' | '24h' | '7d') ?? '1h')
    case 'clusterOverview':
    case 'updateComputer':
    case 'removeComputer':
    case 'endTerminalSession':
    case 'queueJob':
    case 'cancelQueueJob':
    case 'retryQueueJob':
    case 'removeQueueJob':
      return demoCluster()
    case 'addComputer':
      return {
        command: 'This is the tour: a real Hangar shows the setup command here.',
        overview: demoCluster(),
      }
    case 'mcpOverview':
    case 'updateMcpKey':
      return demoMcp()
    case 'radarOverview':
    case 'radarSweep':
      return demoRadar()
    case 'radarIgnore':
      return demoRadarIgnore(
        String(input.params?.key),
        Boolean((input.body as { ignored?: boolean })?.ignored),
      )
    case 'watchOverview':
      return watch.demoWatch((input.query?.range as WatchRange) ?? '24h')
    case 'watchLive':
      return watch.demoLive(Number(input.query?.after ?? 0))
    case 'watchAddresses':
      return watch.demoAddresses(input.query?.show === 'all')
    case 'watchAddress': {
      const found = watch.demoAddress(String(input.params?.address))
      if (!found) throw notFound()
      return found
    }
    case 'watchBlocks':
      return watch.demoBlocks()
    case 'blockAddress':
      return watch.demoBlock(input.body as { address: string; hours: number | null })
    case 'unblockAddress':
      return watch.demoUnblock(String(input.params?.id))
    case 'setAutoBlock':
      return watch.demoAutoBlock(Boolean((input.body as { on?: boolean })?.on))
    case 'watchConnections':
    case 'checkConnections':
      return watch.demoConnections()
    case 'watchActivity':
      return watch.demoActivity()
    case 'flightStats':
      return demoStats()
    case 'systemInfo':
      return demoSystemInfo
    case 'checkAddress':
      return { status: 'ok', message: 'This address reaches your server.' }
    case 'logout':
      // Signing out of the tour goes back to the front page.
      window.location.assign('/')
      return { ok: true }
    default:
      askToSignUp(name)
      throw new DemoActionError(name)
  }
}

/** The compose file the tour reads from a sample repository. */
const DEMO_COMPOSE = `services:
  app:
    image: ghcr.io/you/notes:1.4
    ports: ["3000:3000"]
    environment:
      DATABASE_URL: postgres://notes:notes@db:5432/notes
    depends_on: [db]
  db:
    image: postgres:16
    environment:
      POSTGRES_USER: notes
      POSTGRES_PASSWORD: notes
    volumes:
      - pgdata:/var/lib/postgresql/data
volumes:
  pgdata:
`
