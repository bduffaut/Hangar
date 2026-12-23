// The sample hangar shown on the tour (/tour): two servers, a handful of apps, two weeks of
// deployments, and one deploy that keeps happening while you watch. Everything lives in this
// module; nothing is sent anywhere. Shapes follow the API contract exactly, so the real dashboard
// renders it unchanged.
import {
  catalogApp,
  INSTRUMENT_RANGES,
  type InstrumentPoint,
  type InstrumentRange,
  type InstrumentsOverview,
  type ModuleList,
  type RadarOverview,
  type ClusterOverview,
  type McpOverview,
  isAppWidgetKind,
  findAddon,
  nextCronRun,
  parseCron,
  serviceImage,
  type AccountView,
  type AlertList,
  type AppWidgetView,
  type AlertSettings,
  type AddonKind,
  type AddressView,
  type AppBackupsView,
  type BackupsView,
  type ComposePlan,
  type DeploymentView,
  type FlightStats,
  type JobRunDetail,
  type JobView,
  type LibraryView,
  type LogLineView,
  type MetricsSample,
  type OtherContainer,
  type PeopleAppsView,
  type ProjectInsight,
  type ProjectView,
  type ProjectVisitorsView,
  type QuotaView,
  type Session,
  type SettingsView,
  type ServiceView,
  type StorageOverview,
  type StorageView,
  type SystemInfo,
  type VisitorRange,
  type VisitorsSettingsView,
} from '@hangar/shared'

const HOUR = 3_600_000
const DAY = 24 * HOUR
const now = () => Date.now()
const iso = (ms: number) => new Date(ms).toISOString()

/** A stable, valid UUID for sample record `n` of a kind. */
function uuid(kind: number, n: number): string {
  const hex = (kind * 0x10000 + n).toString(16).padStart(12, '0')
  return `00000000-0000-4000-8000-${hex}`
}

/** A deterministic pseudo-random sequence, so the sample looks the same on every visit. */
function seeded(seed: number) {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return s / 4294967296
  }
}

const LAN_IP = '100.88.12.34'
const LAN_DOMAIN = `${LAN_IP.replaceAll('.', '-')}.sslip.io`
const DOMAIN = 'example.com'

export const demoSession: Session = {
  user: { id: uuid(1, 1), username: 'you', role: 'admin' },
  csrfToken: 'tour',
}

interface Seed {
  name: string
  repo: string
  hostnames: string[]
  stopped?: boolean
  framework: string
  commits: string[]
  /** An app from the catalog: runs this image, with the template's storage and parts. */
  image?: string
  catalogId?: string
  /** On the computer's own network (D54), as an admin can choose for Home Assistant. */
  hostNetwork?: boolean
  /** Databases added beside the app (D63). */
  addons?: AddonKind[]
}

const LIBRARY_ID = uuid(9, 1)
export const demoLibraries: LibraryView[] = [
  {
    id: LIBRARY_ID,
    name: 'Movies',
    path: '/srv/media/movies',
    writable: false,
    storage: false,
    usedBy: ['jellyfin'],
    createdAt: iso(now() - 12 * DAY),
  },
  {
    id: uuid(9, 2),
    name: 'Big drive',
    path: '/mnt/hdd/hangar',
    writable: false,
    storage: true,
    usedBy: [],
    createdAt: iso(now() - 6 * DAY),
  },
]

/** The sample Home Assistant runs the catalog's own version. */
const HOME_ASSISTANT_IMAGE = catalogApp('home-assistant')!.image
const UMAMI_IMAGE = catalogApp('umami')!.image

const SEEDS: Seed[] = [
  {
    name: 'portfolio',
    repo: 'you/portfolio',
    hostnames: [DOMAIN, `www.${DOMAIN}`],
    framework: 'Vite',
    commits: [
      'Add the new case study',
      'Tighten spacing on small screens',
      'Swap the hero photo',
      'Fix the contact form link',
      'Dark mode for the project pages',
    ],
  },
  {
    name: 'recipes-api',
    repo: 'you/recipes-api',
    hostnames: [`api.${DOMAIN}`],
    framework: 'Node.js',
    addons: ['postgres'],
    commits: [
      'Cache search results for a minute',
      'Add pagination to /recipes',
      'Upgrade to Node 24',
      'Return 404 for missing recipes',
      'Log slow queries',
    ],
  },
  {
    name: 'blog',
    repo: 'you/blog',
    hostnames: [`blog.${DOMAIN}`],
    framework: 'Astro',
    commits: [
      'Post: what I learned self-hosting',
      'Add an RSS feed',
      'Fix image sizes in posts',
      'Post: a year with a home server',
      'Syntax highlighting for code blocks',
    ],
  },
  {
    name: 'jellyfin',
    repo: '',
    hostnames: [],
    framework: 'Image',
    commits: ['jellyfin/jellyfin:12.4'],
    image: 'jellyfin/jellyfin:12.4',
    catalogId: 'jellyfin',
  },
  {
    name: 'discord-bot',
    repo: 'you/discord-bot',
    hostnames: [],
    stopped: true,
    framework: 'Python',
    commits: ['Add the /weather command', 'Reconnect after network drops', 'Pin dependencies'],
  },
  // Last, so the other samples keep their ids. An app made of several parts (D44).
  {
    name: 'immich',
    repo: '',
    hostnames: [],
    framework: 'Image',
    commits: ['ghcr.io/immich-app/immich-server:v3.4.2'],
    image: 'ghcr.io/immich-app/immich-server:v3.4.2',
    catalogId: 'immich',
  },
  // An app that is not a web page (D51): players connect to its port.
  {
    name: 'minecraft',
    repo: '',
    hostnames: [],
    framework: 'Image',
    commits: ['itzg/minecraft-server:2026.11.1-java25'],
    image: 'itzg/minecraft-server:2026.11.1-java25',
    catalogId: 'minecraft',
  },
  // An app that only works on https:// (D57), at a port of its own on the Tailscale name.
  {
    name: 'vaultwarden',
    repo: '',
    hostnames: [],
    framework: 'Image',
    commits: ['vaultwarden/server:1.37.5'],
    image: 'vaultwarden/server:1.37.5',
    catalogId: 'vaultwarden',
  },
  // The smart home (D54): on the computer's own network, so it finds devices there.
  {
    name: 'home-assistant',
    repo: '',
    hostnames: [],
    framework: 'Image',
    commits: [HOME_ASSISTANT_IMAGE],
    image: HOME_ASSISTANT_IMAGE,
    catalogId: 'home-assistant',
    hostNetwork: true,
  },
  // Counts the visits to the public samples (D59).
  {
    name: 'umami',
    repo: '',
    hostnames: [],
    framework: 'Image',
    commits: [UMAMI_IMAGE],
    image: UMAMI_IMAGE,
    catalogId: 'umami',
  },
]

interface ProjectRecord {
  view: Omit<ProjectView, 'current' | 'latest' | 'recent'>
  seed: Seed
  deployments: DeploymentView[]
}

const sha = (r: () => number) =>
  Array.from({ length: 40 }, () => Math.floor(r() * 16).toString(16)).join('')

/** The tour's one team (D85). */
const DEMO_TEAM_ID = uuid(15, 1)

function buildProjects(): ProjectRecord[] {
  const random = seeded(7)
  let deploymentSeq = 0
  return SEEDS.map((seed, index) => {
    const id = uuid(3, index + 1)
    const template = seed.catalogId ? catalogApp(seed.catalogId) : null
    const createdAt = now() - (20 + index * 3) * DAY
    const deployments: DeploymentView[] = []
    const count = seed.stopped ? 5 : seed.image ? 3 : 9 + index * 2
    let at = createdAt
    for (let n = 1; n <= count; n++) {
      at += ((now() - 2 * HOUR - at) / (count - n + 1)) * (0.6 + random() * 0.4)
      // recipes-api's newest build failed: the previous version keeps running, which is the point.
      const failed =
        (seed.name === 'recipes-api' && n === count) || (!seed.image && n > 2 && random() < 0.12)
      const seconds = 25 + Math.floor(random() * 70)
      // Starting and the health check take a few seconds; the rest is the build or download.
      const startSeconds = 4 + Math.floor(random() * 6)
      deployments.push({
        id: uuid(4, ++deploymentSeq),
        projectId: id,
        number: n,
        commitSha: seed.image ? sha(random) + sha(random).slice(0, 24) : sha(random),
        commitMessage: seed.commits[(count - n) % seed.commits.length]!,
        commitAuthor: seed.image ? null : 'you',
        branch: seed.image ? '' : 'main',
        status: failed ? 'failed' : 'ready',
        failureCode: failed ? 'build_failed' : null,
        failureReason: failed ? 'The build command exited with code 1.' : null,
        trigger: n === 1 ? 'manual' : random() < 0.8 ? 'push' : 'manual',
        sourceDeploymentId: null,
        port: template?.port ?? (seed.framework === 'Node.js' ? 8080 : 3000),
        isCurrent: false,
        createdAt: iso(at),
        startedAt: iso(at + 2000),
        deployingAt: failed ? null : iso(at + 2000 + (seconds - startSeconds) * 1000),
        finishedAt: iso(at + 2000 + seconds * 1000),
      })
    }
    const lastReady = deployments.findLast((d) => d.status === 'ready')
    if (lastReady) lastReady.isCurrent = true
    const addresses: AddressView[] = seed.hostnames.map((hostname) => ({
      hostname,
      url: `https://${hostname}`,
      status: 'live',
      message: null,
      checkedAt: iso(now() - 40_000),
      lastLiveAt: iso(now() - 40_000),
    }))
    return {
      seed,
      deployments,
      view: {
        id,
        name: seed.name,
        kind: seed.image ? 'image' : 'source',
        image: seed.image ?? null,
        catalogId: seed.catalogId ?? null,
        strategy: seed.image ? 'recreate' : 'rolling',
        gpu: Boolean(template?.gpu),
        web: template?.web !== false,
        hostNetwork: seed.hostNetwork ?? false,
        httpsPort: template?.privateHttps ? 8401 : null,
        httpsUrl: template?.privateHttps ? 'https://hangar.tail1234.ts.net:8401' : null,
        httpsProblem: null,
        previews: index === 1,
        preview: null,
        // Public sites are counted by the sample Umami (D59).
        trackVisitors: true,
        visitorsTracked: seed.hostnames.length > 0,
        devices: [],
        ports: (template?.ports ?? []).map((p) => ({
          port: p.port,
          protocol: p.protocol,
          hostPort: p.port,
          address: `hangar.tail1234.ts.net:${p.port}`,
        })),
        volumes: (template?.volumes ?? []).map(({ name, mountPath }) => ({ name, mountPath })),
        libraries: template?.library
          ? [{ libraryId: LIBRARY_ID, name: 'Movies', mountPath: '/media', readOnly: true }]
          : [],
        repoUrl: seed.repo ? `https://github.com/${seed.repo}` : '',
        branch: seed.image ? '' : 'main',
        rootDir: '',
        port: template?.port ?? null,
        memoryLimitMb: template?.memoryLimitMb ?? 512,
        buildTimeoutMinutes: 15,
        triggerMode: seed.image ? 'manual' : index === 1 ? 'webhook' : 'poll',
        desiredState: seed.stopped ? 'stopped' : 'running',
        advanced: {},
        url: template?.privateHttps
          ? 'https://hangar.tail1234.ts.net:8401'
          : template?.web === false
            ? null
            : `http://${seed.name}.${LAN_DOMAIN}`,
        hostnames: seed.hostnames,
        publicUrls: seed.hostnames.map((h) => `https://${h}`),
        addresses,
        addons: seed.addons ?? [],
        owner: { id: uuid(1, 1), username: 'you' },
        // Shared with the household (D85), so sam can use it too.
        team: seed.name === 'jellyfin' ? { id: DEMO_TEAM_ID, name: 'Family' } : null,
        createdAt: iso(createdAt),
      },
    }
  })
}

const projects = buildProjects()

const demoTemplate = (record: ProjectRecord) =>
  record.seed.catalogId ? catalogApp(record.seed.catalogId) : null

/** The parts of a sample app made of several (D44), all running. */
export function demoServices(projectId: string): ServiceView[] {
  const record = projects.find((p) => p.view.id === projectId)
  if (!record) return []
  const template = record.seed.image ? (demoTemplate(record)?.services ?? []) : []
  const addons = (record.seed.addons ?? []).flatMap((kind) => findAddon(kind)?.service ?? [])
  return [...template, ...addons].map((service) => ({
    name: service.name,
    image: serviceImage(service, record.seed.image ?? ''),
    state: 'running',
    memoryLimitMb: service.memoryLimitMb,
  }))
}

function toView(record: ProjectRecord): ProjectView {
  const list = record.deployments
  return {
    ...record.view,
    current: list.find((d) => d.isCurrent) ?? null,
    latest: list.at(-1) ?? null,
    recent: list.slice(-12).map((d) => ({ id: d.id, number: d.number, status: d.status })),
  }
}

export const demoProjects = () => projects.map(toView)
export const demoProject = (id: string) => {
  const record = projects.find((p) => p.view.id === id)
  return record ? toView(record) : null
}
export const demoDeployments = (projectId: string, limit = 20) =>
  (projects.find((p) => p.view.id === projectId)?.deployments ?? []).slice(-limit).reverse()
export const demoDeployment = (id: string) =>
  projects.flatMap((p) => p.deployments).find((d) => d.id === id) ?? null
export const isRunning = (projectId: string) =>
  projects.find((p) => p.view.id === projectId)?.view.desiredState === 'running'

export function demoStats(): FlightStats {
  const all = projects.flatMap((p) => p.deployments)
  const days = Array.from({ length: 14 }, (_, i) => {
    const date = iso(now() - (13 - i) * DAY).slice(0, 10)
    const that = all.filter((d) => d.createdAt.slice(0, 10) === date)
    return {
      date,
      ready: that.filter((d) => d.status === 'ready').length,
      failed: that.filter((d) => d.status === 'failed').length,
    }
  })
  const week = all.filter((d) => Date.parse(d.createdAt) > now() - 7 * DAY)
  const durations = all
    .filter((d) => d.status === 'ready' && d.startedAt && d.finishedAt)
    .slice(-30)
    .map((d) => (Date.parse(d.finishedAt!) - Date.parse(d.startedAt!)) / 1000)
    .sort((a, b) => a - b)
  return {
    days,
    deploys7d: week.length,
    ready7d: week.filter((d) => d.status === 'ready').length,
    failed7d: week.filter((d) => d.status === 'failed').length,
    medianDeploySeconds: durations[Math.floor(durations.length / 2)] ?? null,
    lastDeployAt:
      all
        .map((d) => d.createdAt)
        .sort()
        .at(-1) ?? null,
  }
}

export const demoSystemInfo: SystemInfo = {
  version: '0.3.0',
  imageDiskBytes: 3.4 * 1024 ** 3,
  cpuModel: 'Intel(R) Core(TM) i5-8350U CPU @ 1.70GHz',
  cpuThreads: 8,
  kernel: '6.8.0-48-generic',
  hostname: 'thinkpad',
  os: 'Ubuntu 24.04.1 LTS',
  gpu: true,
}

const VOLUME_SIZES: Record<string, number> = {
  config: 184 * 1024 ** 2,
  cache: 2.3 * 1024 ** 3,
  library: 38.4 * 1024 ** 3,
  database: 1.1 * 1024 ** 3,
  'model-cache': 820 * 1024 ** 2,
}

/** Storage of a sample app: its own kept folders, then its parts' (D44). */
export function demoStorage(projectId: string): StorageView {
  const record = projects.find((p) => p.view.id === projectId)
  if (!record) return { volumes: [], libraries: [] }
  const project = record.view
  const services = demoTemplate(record)?.services ?? []
  const volume = (v: { name: string; mountPath: string }, service: string | null) => ({
    name: v.name,
    mountPath: v.mountPath,
    service,
    dockerName: `hangar-data-${project.name}-${v.name}`,
    sizeBytes: VOLUME_SIZES[v.name] ?? 12 * 1024 ** 2,
    location: null,
  })
  return {
    volumes: [
      ...project.volumes.map((v) => volume(v, null)),
      ...services.flatMap((s) => s.volumes.map((v) => volume(v, s.name))),
    ],
    libraries: project.libraries.map((l) => ({
      libraryId: l.libraryId,
      name: l.name,
      path: demoLibraries.find((d) => d.id === l.libraryId)?.path ?? '',
      mountPath: l.mountPath,
      readOnly: l.readOnly,
    })),
  }
}

export const demoSettings: SettingsView = {
  lanIp: LAN_IP,
  lanDomain: LAN_DOMAIN,
  publicDomains: [DOMAIN],
  defaultDomain: DOMAIN,
  githubConnected: true,
  tunnelConfigured: true,
  towerUrl: `http://tower.${LAN_DOMAIN}`,
  privateUrl: 'https://hangar.tail1234.ts.net',
  memberQuota: { memoryMb: 4096, apps: 10, storageGb: 50 },
}

export const demoAccount: AccountView = {
  hasPassword: false,
  githubApp: null,
  github: { connected: true, kind: 'app', login: 'you' },
}

/** The tour's one team (D85): the household, sharing the media server. */
export const demoTeams = () => [
  {
    id: DEMO_TEAM_ID,
    name: 'Family',
    members: [
      { id: uuid(1, 2), username: 'sam' },
      { id: uuid(1, 1), username: 'you' },
    ],
    appCount: 1,
    createdAt: iso(now() - 5 * DAY),
  },
]

export const demoUsers = [
  {
    id: demoSession.user.id,
    username: 'you',
    role: 'admin' as const,
    projectCount: 4,
    quota: null,
    createdAt: iso(now() - 30 * DAY),
  },
  {
    id: uuid(1, 2),
    username: 'sam',
    role: 'member' as const,
    projectCount: 0,
    quota: null,
    createdAt: iso(now() - 6 * DAY),
  },
]

export const demoRepos = [
  // Apps installed from an image have no repository to list.
  ...SEEDS.filter((s) => s.repo).map((s, i) => ({
    fullName: s.repo,
    url: `https://github.com/${s.repo}`,
    private: i % 2 === 1,
    defaultBranch: 'main',
    updatedAt: iso(now() - (i + 1) * 5 * HOUR),
  })),
  {
    fullName: 'you/weekend-project',
    url: 'https://github.com/you/weekend-project',
    private: false,
    defaultBranch: 'main',
    updatedAt: iso(now() - 3 * DAY),
  },
  {
    fullName: 'you/dotfiles',
    url: 'https://github.com/you/dotfiles',
    private: true,
    defaultBranch: 'master',
    updatedAt: iso(now() - 12 * DAY),
  },
]

export const demoEnvKeys = ['DATABASE_URL', 'NODE_ENV', 'SESSION_SECRET']

// Build logs: what a deployment's Flight Recorder shows. Hangar's own lines read as the pipeline
// writes them (worker/pipeline.ts), so the deployment page finds its steps in them.

type TimedLine = [at: number, stream: LogLineView['stream'], line: string]

function buildLog(d: DeploymentView): TimedLine[] {
  const record = projects.find((p) => p.view.id === d.projectId)
  const framework = record?.seed.framework ?? 'Node.js'
  const name = record?.view.name ?? 'app'
  const start = Date.parse(d.startedAt ?? d.createdAt)
  const end = d.finishedAt ? Date.parse(d.finishedAt) : start + 40_000
  const live = d.deployingAt ? Date.parse(d.deployingAt) : end - 6000
  const sha7 = d.commitSha.slice(0, 7)
  const image = record?.view.image
  // Spread `lines` evenly between two moments.
  const between = (from: number, to: number, lines: [LogLineView['stream'], string][]) =>
    lines.map(([stream, line], i): TimedLine => [
      from + ((to - from) * i) / Math.max(1, lines.length),
      stream,
      line,
    ])
  const source: TimedLine[] = image
    ? between(start, live, [
        ['system', `Pulling ${image}`],
        ['stdout', 'Pulling fs layer'],
        ['stdout', 'Download complete'],
        ['stdout', 'Pull complete'],
        ['system', `Pulled ${image} (sha256:${d.commitSha.slice(0, 5)})`],
      ])
    : [
        ...between(start, start + 3000, [
          ['system', `Cloning ${record?.view.repoUrl ?? 'the repository'} at ${sha7}`],
          ['system', `Commit: ${d.commitMessage ?? ''} (you)`],
        ]),
        ...between(start + 3000, live, [
          ['system', 'No Dockerfile found; detecting the framework with Railpack'],
          ['stdout', `Detected ${framework}`],
          ['stdout', '#1 [internal] load build definition'],
          ['stdout', '#2 [install] npm ci'],
          ['stdout', '#2 added 312 packages in 9s'],
          ['stdout', '#3 [build] npm run build'],
          ['stdout', `#3 ${framework === 'Astro' ? 'astro build' : 'vite build'}`],
          ['stdout', '#3 ✓ 214 modules transformed.'],
          ['stdout', '#3 ✓ built in 3.81s'],
          ['stdout', '#4 exporting to image'],
          ['system', `Built hangar/${name}:${d.number}-${sha7}`],
        ]),
      ]
  if (d.status === 'failed') {
    const failedAt = Date.parse(d.finishedAt ?? d.createdAt)
    return [
      ...source
        .slice(0, 8)
        .map(([at, stream, line]): TimedLine => [Math.min(at, failedAt - 1500), stream, line]),
      [failedAt - 1000, 'stderr', '#3 Error: Cannot find module "./routes/search.js"'],
      [
        failedAt - 500,
        'stderr',
        '#3 ERROR: process "npm run build" did not complete successfully: exit code: 1',
      ],
      [failedAt, 'system', 'Failed: The build command exited with code 1.'],
    ]
  }
  const seconds = Math.max(1, Math.round((end - live - 2500) / 1000))
  return [
    ...source,
    ...between(live, end, [
      ['system', `Starting the app (port ${d.port ?? 3000}, memory limit 512 MB)`],
      ['stdout', `${name} listening on :${d.port ?? 3000}`],
      ['system', `The app answered with HTTP 200 after ${seconds} s`],
      ['system', 'Switching traffic to the new version'],
    ]),
    [end, 'system', `Deployment #${d.number} is live; stopping the previous version`],
  ]
}

export function demoLog(d: DeploymentView): LogLineView[] {
  return buildLog(d).map(([at, stream, line], seq) => ({ seq, stream, line, ts: iso(at) }))
}

// The live deploy: every so often one of the running apps gets a push and goes through
// waiting, building, deploying and live, with its log written as it goes.

type Listener = (deployment: DeploymentView) => void
const listeners = new Set<Listener>()
export const onDeployment = (listener: Listener) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
export const activeDeployments = () =>
  projects
    .flatMap((p) => p.deployments)
    .filter((d) => ['queued', 'building', 'deploying'].includes(d.status))

let simulating = false
let round = 0
const LIVE_MESSAGES = [
  'Fix a typo on the about page',
  'Post: notes from the weekend',
  'Speed up the image gallery',
]

function emit(d: DeploymentView) {
  for (const listener of listeners) listener({ ...d })
}

function runOnce() {
  const record = projects.filter((p) => p.view.desiredState === 'running')[round % 3]!
  const message = LIVE_MESSAGES[round % LIVE_MESSAGES.length]!
  round++
  const random = seeded(round * 31)
  const previous = record.deployments.at(-1)!
  const d: DeploymentView = {
    ...previous,
    id: uuid(5, round),
    number: previous.number + 1,
    commitSha: sha(random),
    commitMessage: message,
    status: 'queued',
    failureCode: null,
    failureReason: null,
    trigger: 'push',
    isCurrent: false,
    createdAt: iso(now()),
    startedAt: null,
    deployingAt: null,
    finishedAt: null,
  }
  record.deployments.push(d)
  emit(d)
  const step = (after: number, change: Partial<DeploymentView>, then?: () => void) =>
    setTimeout(() => {
      Object.assign(d, change)
      then?.()
      emit(d)
    }, after)
  step(2500, { status: 'building', startedAt: iso(now() + 2500) })
  step(16_000, { status: 'deploying', deployingAt: iso(now() + 16_000) })
  step(22_000, { status: 'ready', finishedAt: iso(now() + 22_000), isCurrent: true }, () => {
    for (const other of record.deployments)
      if (other !== d && other.isCurrent) {
        other.isCurrent = false
        emit(other)
      }
  })
}

/** Starts the live deploys once; the first begins a few seconds after the tour opens. */
export function startSimulation() {
  if (simulating) return
  simulating = true
  setTimeout(runOnce, 4000)
  setInterval(runOnce, 60_000)
}

/** How far the live deploy's log has got: the lines whose time has come. */
export function liveLogLines(d: DeploymentView): LogLineView[] {
  if (d.status === 'queued') return []
  const started = Date.parse(d.startedAt ?? d.createdAt)
  // The live deploy takes about 20 s: building until 16 s after it was queued, then live.
  const all = demoLog({
    ...d,
    status: 'ready',
    startedAt: d.startedAt ?? d.createdAt,
    deployingAt: d.deployingAt ?? iso(started + 13_500),
    finishedAt: d.finishedAt ?? iso(started + 19_500),
  })
  if (d.status === 'ready') return all
  return all.filter((line) => Date.parse(line.ts) <= now())
}

// Readings for the flight deck and gauges: a laptop on a shelf, mostly idle.

const BASE_MEMORY = 5.1 * 1024 ** 3
export function demoSample(at = now()): MetricsSample {
  const t = at / 1000
  const wave = (period: number, amp: number) => Math.sin(t / period) * amp
  const busy = activeDeployments().some((d) => d.status === 'building') ? 38 : 0
  return {
    ts: iso(at),
    host: {
      cpuPercent: Math.max(2, 9 + wave(17, 5) + wave(5, 3) + busy),
      memoryUsedBytes: BASE_MEMORY + wave(60, 0.3 * 1024 ** 3) + busy * 20 * 1024 ** 2,
      memoryTotalBytes: 16 * 1024 ** 3,
      diskUsedBytes: 61 * 1024 ** 3,
      diskTotalBytes: 238 * 1024 ** 3,
      loadAverage: 0.4 + wave(40, 0.2) + busy / 30,
      uptimeSeconds: 19 * 86400 + (t % 86400),
      temperatures: [
        { name: 'CPU', celsius: 46 + wave(23, 3) + busy / 4 },
        { name: 'SSD', celsius: 38 + wave(90, 1) },
      ],
      battery: { percent: 100, status: 'Full' },
    },
    containers: projects
      .filter((p) => p.view.desiredState === 'running')
      .map((p, i) => ({
        projectId: p.view.id,
        cpuPercent: Math.max(0.1, 0.8 + i * 0.6 + wave(7 + i * 3, 0.6)),
        // Each well inside its memory limit, as a healthy app would be.
        memoryUsedBytes:
          Math.min(60 + i * 45, p.view.memoryLimitMb * 0.45) * 1024 ** 2 +
          wave(30 + i, 6 * 1024 ** 2),
      })),
  }
}

/** What each part of the sample Immich prints, for its Radio. */
const PART_LINES: Record<string, string[]> = {
  database: [
    'LOG:  checkpoint starting: time',
    'LOG:  checkpoint complete: wrote 42 buffers (0.3%)',
    'LOG:  automatic vacuum of table "immich.public.asset"',
  ],
  redis: [
    '1:M * 100 changes in 300 seconds. Saving...',
    '1:M * Background saving started',
    '1:M * Background saving terminated with success',
  ],
  'immich-machine-learning': [
    'INFO  Loading visual model ViT-B-32__openai to memory',
    'INFO  POST /predict 200 (faces)',
    'INFO  POST /predict 200 (search)',
  ],
}

/** What the sample Home Assistant prints: devices found on the home network and automations. */
const HOME_LINES = [
  'INFO (MainThread) [homeassistant.components.zeroconf] Discovered Hue Bridge at 192.168.1.40',
  'INFO (MainThread) [homeassistant.components.automation.hallway_lights] Hallway lights at sunset: Running automation actions',
  'INFO (MainThread) [homeassistant.components.mqtt] Connected to MQTT server mosquitto:1883',
  'INFO (SyncWorker_3) [homeassistant.components.sensor] Living room temperature: 20.5 °C',
]

/** What an app printed when it started, before the requests: the sample portfolio's warning (D96). */
export function demoRuntimeStart(projectId: string): string[] {
  const name = projects.find((p) => p.view.id === projectId)?.view.name
  if (name !== 'portfolio') return []
  const at = new Date(Date.now() - 60_000).toISOString()
  return [
    `${at} Listening on http://0.0.0.0:3000`,
    `${at} [security] NUXT_TRUST_PROXY is off: visitor addresses come from the proxy`,
  ]
}

/** Requests an app answers, for its Radio (runtime log), or a line from one of its parts. */
export function demoRuntimeLine(projectId: string, random = Math.random, part?: string): string {
  const pick = (lines: string[]) => lines[Math.floor(random() * lines.length)]!
  if (part && PART_LINES[part]) return `${new Date().toISOString()} ${pick(PART_LINES[part])}`
  const name = projects.find((p) => p.view.id === projectId)?.view.name ?? 'app'
  if (name === 'home-assistant') return `${new Date().toISOString()} ${pick(HOME_LINES)}`
  const paths =
    name === 'recipes-api'
      ? ['/recipes?page=2', '/recipes/314', '/search?q=pasta', '/health']
      : ['/', '/about', '/posts/a-year-with-a-home-server', '/rss.xml', '/assets/index.css']
  const path = paths[Math.floor(random() * paths.length)]!
  const ms = Math.floor(2 + random() * 40)
  return `${new Date().toISOString()} GET ${path} 200 ${ms}ms`
}

// Visitor tracking (D59): a sample Umami counts the public samples, busiest on the portfolio.

export function demoVisitorsSettings(on = true): VisitorsSettingsView {
  const umami = projects.find((p) => p.seed.catalogId === 'umami')!
  return {
    on,
    app: { id: umami.view.id, name: 'umami', url: `http://umami.${LAN_DOMAIN}` },
    state: on ? 'ready' : 'off',
    message: null,
    sites: projects
      .filter((p) => p.view.hostnames.length)
      .map((p) => ({
        app: p.view.name,
        owner: 'you',
        hostnames: p.view.hostnames,
        tracked: on,
        reason: on ? null : 'An admin turned visitor tracking off under Settings.',
      })),
  }
}

const VISITS_PER_DAY: Record<string, number> = { portfolio: 140, blog: 85, 'recipes-api': 12 }
const SPAN: Record<VisitorRange, { buckets: number; step: number }> = {
  '24h': { buckets: 24, step: HOUR },
  '7d': { buckets: 7, step: DAY },
  '30d': { buckets: 30, step: DAY },
}

export function demoProjectVisitors(projectId: string, range: VisitorRange): ProjectVisitorsView {
  const record = projects.find((p) => p.view.id === projectId)
  const name = record?.view.name ?? ''
  const daily = VISITS_PER_DAY[name] ?? 0
  const random = seeded(daily + range.length)
  const { buckets, step } = SPAN[range]
  const last = Math.floor(now() / step) * step
  const series = Array.from({ length: buckets }, (_, i) => {
    const at = last - (buckets - 1 - i) * step
    // Busier in the day and early evening (UTC here), quieter at night.
    const hour = new Date(at).getUTCHours()
    const shape = step === HOUR ? 0.3 + Math.max(0, Math.sin(((hour - 6) / 24) * 2 * Math.PI)) : 1
    const base = step === HOUR ? daily / 24 : daily
    const visitors = Math.round(base * shape * (0.6 + random() * 0.8))
    return { at: iso(at), views: Math.round(visitors * (1.6 + random())), visitors }
  })
  const sum = (key: 'views' | 'visitors') => series.reduce((total, b) => total + b[key], 0)
  const visitors = sum('visitors')
  const views = sum('views')
  const totals = {
    views,
    visitors,
    visits: Math.round(visitors * 1.2),
    bounceRate: 0.41,
    averageSeconds: 96,
  }
  const pages =
    name === 'blog'
      ? ['/', '/posts/a-year-with-a-home-server', '/posts/what-i-learned-self-hosting', '/rss.xml']
      : name === 'recipes-api'
        ? ['/recipes', '/search', '/recipes/314']
        : ['/', '/work/case-study', '/about', '/contact']
  return {
    tracked: daily > 0,
    reason:
      daily > 0 ? null : 'It has no public address. Visits are counted on public addresses only.',
    range,
    now: daily ? 2 + Math.round(daily / 60) : 0,
    totals,
    previous: {
      ...totals,
      views: Math.round(views * 0.88),
      visitors: Math.round(visitors * 0.9),
      bounceRate: 0.45,
      averageSeconds: 88,
    },
    series,
    pages: pages.map((path, i) => ({ path, visitors: Math.round(visitors / (i + 1.6)) })),
    referrers: daily
      ? [
          { source: 'news.ycombinator.com', visitors: Math.round(visitors * 0.22) },
          { source: 'google.com', visitors: Math.round(visitors * 0.18) },
          { source: 'github.com', visitors: Math.round(visitors * 0.09) },
          { source: 'linkedin.com', visitors: Math.round(visitors * 0.04) },
        ]
      : [],
    consoleUrl: `http://umami.${LAN_DOMAIN}/websites/${projectId}`,
  }
}

// Insight: a day of readings for each running sample, shaped like a real one (modules/insight).

const BUCKET = 5 * 60_000
const median = (values: number[]) => {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
}

/** The sample apps' home screen widgets (D74), as if each had a token. */
export function demoAppWidget(projectId: string): AppWidgetView {
  const record = projects.find((p) => p.view.id === projectId)
  const kind = record?.view.catalogId
  if (!isAppWidgetKind(kind)) {
    throw Object.assign(new Error('This app has no widget.'), { status: 400, code: 'no_widget' })
  }
  const base = { kind, configured: true, entities: [], problem: null, at: new Date().toISOString() }
  switch (kind) {
    case 'jellyfin':
      return {
        ...base,
        reading: {
          kind,
          sessions: 3,
          playing: [
            {
              user: 'ben',
              title: 'The Long Night',
              series: 'Night Shift',
              paused: false,
              progress: 0.42,
            },
            { user: 'sam', title: 'Paper Planes', series: null, paused: true, progress: 0.81 },
          ],
        },
      }
    case 'immich':
      return {
        ...base,
        reading: { kind, photos: 18_432, videos: 611, usageBytes: 214 * 1024 ** 3 },
      }
    case 'home-assistant': {
      const entities = ['sensor.outside_temperature', 'light.living_room', 'lock.front_door']
      return {
        ...base,
        entities,
        reading: {
          kind,
          total: 142,
          lightsOn: 3,
          entities: [
            { id: entities[0]!, name: 'Outside', state: '6.5', unit: '°C' },
            { id: entities[1]!, name: 'Living room', state: 'on', unit: null },
            { id: entities[2]!, name: 'Front door', state: 'locked', unit: null },
          ],
        },
      }
    }
    case 'uptime-kuma':
      return {
        ...base,
        reading: {
          kind,
          monitors: [
            { name: 'benduffaut.com', state: 'up' },
            { name: 'Jellyfin', state: 'up' },
          ],
        },
      }
  }
}

export function demoInsight(projectId: string): ProjectInsight {
  const record = projects.find((p) => p.view.id === projectId)
  if (!record) throw Object.assign(new Error('Not found'), { status: 404, code: 'not_found' })
  const running = projects.filter((p) => p.view.desiredState === 'running')
  const index = running.indexOf(record)
  const current = record.deployments.find((d) => d.isCurrent) ?? null
  const up = index !== -1 && current !== null
  const random = seeded(index + 11)
  const last = Math.floor(now() / BUCKET) * BUCKET
  const buckets = Array.from({ length: 288 }, (_, i) => last - (287 - i) * BUCKET)
  // Readings only since the current version went live, at most a day.
  const since = current?.finishedAt ? Date.parse(current.finishedAt) : now()
  const shown = up ? buckets.filter((at) => at >= since) : []
  const baseMb = Math.min(60 + Math.max(0, index) * 45, record.view.memoryLimitMb * 0.45)
  const resources = shown.map((at) => {
    const hour = new Date(at).getUTCHours()
    const daytime = Math.max(0, Math.sin(((hour - 6) / 24) * 2 * Math.PI))
    return {
      at: iso(at),
      cpuPercent: Math.max(0.1, 0.6 + index * 0.5 + daytime * 2.2 + random() * 1.4),
      memoryUsedBytes: (baseMb + daytime * 14 + random() * 6) * 1024 ** 2,
    }
  })
  const addresses = record.view.web
    ? record.view.hostnames.map((hostname, h) => {
        const series = shown.map((at, i) => {
          // The blog had a short outage overnight; everything else answered every time.
          const down = record.view.name === 'blog' && i >= 100 && i < 102
          const ms = down
            ? null
            : Math.round(140 + h * 25 + random() * 90 + (i % 37 === 0 ? 260 : 0))
          return { at: iso(at), live: !down, ms }
        })
        const checks = series.length * 5
        const live = checks - series.filter((s) => !s.live).length * 5
        return {
          hostname,
          checks,
          live,
          medianMs: median(series.flatMap((s) => (s.ms === null ? [] : [s.ms]))),
          series,
        }
      })
    : []
  const firstDay = new Date(now() - 29 * DAY)
  firstDay.setUTCHours(0, 0, 0, 0)
  const days = Array.from({ length: 30 }, (_, i) => {
    const date = iso(firstDay.getTime() + i * DAY).slice(0, 10)
    const that = record.deployments.filter((d) => d.createdAt.slice(0, 10) === date)
    return {
      date,
      ready: that.filter((d) => d.status === 'ready').length,
      failed: that.filter((d) => d.status === 'failed').length,
    }
  })
  const ready = record.deployments.filter((d) => d.status === 'ready' && d.finishedAt).slice(-30)
  const span = (from: string | null, to: string | null) =>
    from && to ? (Date.parse(to) - Date.parse(from)) / 1000 : null
  const med = (values: (number | null)[]) => {
    const m = median(values.filter((v): v is number => v !== null))
    return m === null ? null : Math.round(m)
  }
  const failures = record.deployments.filter((d) => d.status === 'failed')
  const template = demoTemplate(record)
  // Uptime: apps in the tour arrived at different times; the blog had a rough night 12 days ago.
  const firstUp = new Date(now() - 89 * DAY)
  firstUp.setUTCHours(0, 0, 0, 0)
  const arrived = Date.parse(record.view.createdAt)
  const uptimeDays = Array.from({ length: 90 }, (_, i) => {
    const at = firstUp.getTime() + i * DAY
    const date = iso(at).slice(0, 10)
    if (at + DAY < arrived || !up) return { date, percent: null }
    const rough = record.view.name === 'blog' && i === 77
    const percent = rough ? 93.75 : random() < 0.08 ? 99.3 + Math.round(random() * 6) / 10 : 100
    return { date, percent }
  })
  const counted = uptimeDays.flatMap((d) => (d.percent === null ? [] : [d.percent]))
  return {
    container: up
      ? {
          state: 'running',
          startedAt: current.finishedAt,
          restartCount: record.view.name === 'recipes-api' ? 1 : 0,
          oomKilled: false,
          health: template?.services?.length ? 'healthy' : null,
          failingStreak: template?.services?.length ? 0 : null,
        }
      : null,
    resources,
    addresses,
    deploys: {
      days,
      total: days.reduce((sum, d) => sum + d.ready + d.failed, 0),
      ready: days.reduce((sum, d) => sum + d.ready, 0),
      failed: days.reduce((sum, d) => sum + d.failed, 0),
      medianBuildSeconds: med(ready.map((d) => span(d.startedAt, d.deployingAt))),
      medianStartSeconds: med(ready.map((d) => span(d.deployingAt, d.finishedAt))),
      medianTotalSeconds: med(ready.map((d) => span(d.startedAt, d.finishedAt))),
      lastFailureAt: failures.at(-1)?.finishedAt ?? null,
      lastReadyAt: ready.at(-1)?.finishedAt ?? null,
    },
    uptime: {
      days: uptimeDays,
      percent: counted.length
        ? Math.round((counted.reduce((a, b) => a + b, 0) / counted.length) * 100) / 100
        : null,
    },
  }
}

/** What your account uses of its limits (D64). The admin of the tour has none. */
export function demoQuota(): QuotaView {
  const memoryMb = projects
    .filter((p) => p.view.desiredState === 'running')
    .reduce((sum, p) => sum + p.view.memoryLimitMb, 0)
  return {
    limits: { memoryMb: null, apps: null, storageGb: null },
    usage: { memoryMb, apps: projects.length, storageBytes: 18.4 * 1024 ** 3 },
  }
}

/** Everyone's apps, as a teacher sees them (D64). */
export function demoPeopleApps(): PeopleAppsView {
  const state = (p: ProjectRecord) =>
    p.view.desiredState === 'stopped'
      ? ('stopped' as const)
      : p.deployments.at(-1)?.status === 'failed'
        ? ('failed' as const)
        : ('running' as const)
  return [
    {
      userId: demoUsers[0]!.id,
      username: 'you',
      role: 'admin',
      limits: { memoryMb: null, apps: null, storageGb: null },
      usage: demoQuota().usage,
      apps: projects.map((p) => ({
        name: p.view.name,
        kind: p.view.kind,
        catalogId: p.view.catalogId,
        state: state(p),
        memoryLimitMb: p.view.memoryLimitMb,
      })),
    },
    {
      userId: demoUsers[1]!.id,
      username: 'sam',
      role: 'member',
      limits: { memoryMb: 4096, apps: 10, storageGb: 50 },
      usage: { memoryMb: 0, apps: 0, storageBytes: 0 },
      apps: [],
    },
  ]
}

/** Sample jobs (D65): the recipes API cleans up at night and sends a weekly report. */
export function demoJobs(projectId: string): JobView[] {
  const record = projects.find((p) => p.view.id === projectId)
  if (record?.view.name !== 'recipes-api') return []
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  const job = (n: number, name: string, command: string, schedule: string): JobView => {
    const cron = parseCron(schedule)!
    const last = demoRuns(projectId).find((r) => r.jobId === uuid(11, n)) ?? null
    return {
      id: uuid(11, n),
      name,
      command,
      schedule,
      timezone: zone,
      timeoutMinutes: 30,
      enabled: true,
      nextRunAt: nextCronRun(cron, new Date(), zone)?.toISOString() ?? null,
      lastRun: last,
      createdAt: iso(now() - 9 * DAY),
    }
  }
  return [
    job(1, 'nightly-cleanup', 'node scripts/cleanup.js --older-than 30d', '0 3 * * *'),
    job(2, 'weekly-report', 'node scripts/report.js | tee /data/reports/latest.txt', '0 9 * * 1'),
  ]
}

const DEMO_OUTPUT = [
  'Connecting to postgres:5432…',
  'Found 1,284 sessions older than 30 days.',
  'Deleted 1,284 sessions in 0.4 s.',
  'Vacuumed the sessions table.',
  'Done.',
].join('\n')

export function demoRuns(projectId: string): JobRunDetail[] {
  const record = projects.find((p) => p.view.id === projectId)
  if (record?.view.name !== 'recipes-api') return []
  const start = (daysAgo: number, hour: number) => {
    const d = new Date(now() - daysAgo * DAY)
    d.setHours(hour, 0, 0, 0)
    return d.getTime()
  }
  const run = (n: number, jobId: string | null, command: string, at: number, ok = true) => ({
    id: uuid(12, n),
    jobId,
    command,
    trigger: (jobId ? 'schedule' : 'console') as JobRunDetail['trigger'],
    status: (ok ? 'succeeded' : 'failed') as JobRunDetail['status'],
    exitCode: ok ? 0 : 1,
    error: null,
    startedAt: iso(at),
    finishedAt: iso(at + 3_400),
    output: ok ? DEMO_OUTPUT : 'Error: connect ECONNREFUSED 10.0.4.2:5432',
    truncated: false,
  })
  return [
    run(1, uuid(11, 1), 'node scripts/cleanup.js --older-than 30d', start(0, 3)),
    run(2, null, 'npm run migrate', start(1, 14)),
    run(3, uuid(11, 1), 'node scripts/cleanup.js --older-than 30d', start(1, 3)),
    run(4, uuid(11, 1), 'node scripts/cleanup.js --older-than 30d', start(2, 3), false),
    run(5, uuid(11, 2), 'node scripts/report.js | tee /data/reports/latest.txt', start(4, 9)),
  ]
}

/** A few alerts of the kind a week brings (D66): one failed job, an app that went down and came back. */
const demoAlertList = (): AlertList => {
  const recipes = projects.find((p) => p.view.name === 'recipes-api')?.view
  const bot = projects.find((p) => p.view.name === 'discord-bot')?.view
  const alerts = [
    {
      id: uuid(14, 1),
      kind: 'job_failed' as const,
      title: 'recipes-api: job weekly-report failed',
      body: 'It exited with code 1',
      projectName: recipes?.name ?? null,
      createdAt: iso(now() - 50 * 60_000),
      readAt: null,
    },
    {
      id: uuid(14, 2),
      kind: 'app_recovered' as const,
      title: 'discord-bot is running again',
      body: 'It answered again after being down.',
      projectName: bot?.name ?? null,
      createdAt: iso(now() - 26 * HOUR),
      readAt: iso(now() - 20 * HOUR),
    },
    {
      id: uuid(14, 3),
      kind: 'app_down' as const,
      title: 'discord-bot is down',
      body: 'It has not been running for 3 minutes. Its page shows the latest logs.',
      projectName: bot?.name ?? null,
      createdAt: iso(now() - 26.5 * HOUR),
      readAt: iso(now() - 20 * HOUR),
    },
  ]
  return { alerts, unread: alerts.filter((a) => !a.readAt).length }
}
export const demoAlerts = demoAlertList

export const demoAlertSettings = (): AlertSettings => ({
  channels: [
    {
      id: 'phone',
      kind: 'ntfy',
      name: 'My phone',
      url: 'https://ntfy.sh/hangar-tour-example',
      kinds: ['deploy_failed', 'job_failed', 'app_down', 'disk_nearly_full', 'temperature_high'],
      enabled: true,
    },
  ],
  quietHours: { start: '22:00', end: '07:00', timezone: 'UTC' },
})

/** Where the tour computer's disk goes. */
export function demoStorageOverview(): StorageOverview {
  const apps = projects
    .map((record) => {
      const volumes = demoStorage(record.view.id).volumes
      return {
        name: record.view.name,
        bytes: volumes.reduce((sum, v) => sum + (v.sizeBytes ?? 0), 0),
        volumes: volumes.length,
      }
    })
    .filter((a) => a.volumes > 0)
    .sort((a, b) => b.bytes - a.bytes)
  return {
    disk: { usedBytes: 291 * 1024 ** 3, totalBytes: 476 * 1024 ** 3 },
    imagesBytes: 14.2 * 1024 ** 3,
    apps,
    libraries: demoLibraries.map((l, i) => ({
      id: l.id,
      name: l.name,
      path: l.path,
      usedBytes: (i === 0 ? 1.62 : 0.41) * 1024 ** 4,
      totalBytes: 3.64 * 1024 ** 4,
    })),
  }
}

export const demoOtherContainers = (): OtherContainer[] => [
  {
    name: 'pihole',
    image: 'pihole/pihole:2025.11.0',
    running: true,
    status: 'Up 12 days',
    cpuPercent: 0.4,
    memoryBytes: 92 * 1024 ** 2,
  },
  {
    name: 'old-nextcloud',
    image: 'nextcloud:29',
    running: false,
    status: 'Exited (0) 3 weeks ago',
    cpuPercent: null,
    memoryBytes: null,
  },
]

/** What the tour's compose import shows, for the example file on the page. */
export function demoComposePlan(): ComposePlan {
  return {
    name: 'app',
    appService: 'app',
    services: [
      {
        name: 'db',
        image: 'postgres:16',
        role: 'service',
        volumes: [{ name: 'pgdata', mountPath: '/var/lib/postgresql/data' }],
        envKeys: ['POSTGRES_PASSWORD'],
        memoryLimitMb: 512,
      },
      {
        name: 'app',
        image: 'ghcr.io/owner/app:1.2',
        role: 'app',
        volumes: [],
        envKeys: ['DATABASE_URL'],
        memoryLimitMb: null,
      },
    ],
    notes: [
      {
        service: 'db',
        severity: 'info',
        message: 'Its ports are not published. The app reaches it at db:5432.',
      },
      {
        service: 'app',
        severity: 'info',
        message: 'Its web page (port 8080) becomes the app’s address.',
      },
    ],
    canImport: true,
  }
}

/** The tour's backups: nightly to an off-site bucket, the last one a moment ago. */
export function demoBackups(): BackupsView {
  const night = (daysAgo: number) => {
    const at = new Date()
    at.setDate(at.getDate() - daysAgo)
    at.setHours(3, 0, 0, 0)
    return at
  }
  const runs: BackupsView['runs'] = Array.from({ length: 6 }, (_, i) => ({
    id: `00000000-0000-7000-8000-00000000000${i}`,
    kind: 'backup' as const,
    status: 'succeeded' as const,
    projectName: null,
    startedAt: night(i).toISOString(),
    finishedAt: new Date(night(i).getTime() + 4 * 60_000).toISOString(),
    bytesAdded: [212, 96, 404, 51, 133, 18_400][i]! * 1024 ** 2,
    bytesTotal: 41.2 * 1024 ** 3,
    error: null,
  }))
  const next = night(-1)
  return {
    settings: {
      enabled: true,
      time: '03:00',
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      keep: { daily: 7, weekly: 4, monthly: 6 },
      destination: {
        kind: 's3',
        endpoint: 'https://s3.us-west-004.backblazeb2.com',
        bucket: 'home-backups',
        prefix: 'hangar',
        region: '',
        accessKeyId: '004a1b2c3d4e5f6000000001',
        hasSecret: true,
      },
    },
    runs,
    nextAt: next.toISOString(),
    lastSuccessAt: runs[0]!.finishedAt,
    lastCheckAt: night(9).toISOString(),
  }
}

export function demoAppBackups(): AppBackupsView {
  return {
    enabled: true,
    volumes: 2,
    points: demoBackups().runs.map((run) => ({
      runId: run.id,
      at: run.startedAt,
      bytes: 3.4 * 1024 ** 3,
      volumes: ['data', 'database'],
    })),
  }
}

/** The tour's one module (D77), on, with its page. */
export const demoModules = (): ModuleList => ({
  modules: [
    {
      id: 'instruments',
      name: 'Metrics',
      description:
        "Charts of the computer's CPU, memory, disk and temperature, and each app's own use, over the last hour, day or week.",
      enabled: true,
      pages: [{ path: '/m/instruments', title: 'Metrics', icon: 'gauge' }],
      services: [
        { name: 'prometheus', running: true },
        { name: 'node-exporter', running: true },
      ],
    },
    {
      id: 'radar',
      name: 'Security',
      description:
        'Looks for weak spots (open ports, SSH, weak passwords, old versions), unusual CPU and memory use, and someone guessing passwords, and tells you what to do about each.',
      enabled: true,
      pages: [{ path: '/m/radar', title: 'Security', icon: 'radar' }],
      services: [],
    },
    {
      id: 'cluster',
      name: 'Computers',
      description:
        'Lets another computer, such as a gaming PC, run queued jobs while nobody is using it.',
      enabled: true,
      pages: [{ path: '/m/cluster', title: 'Computers', icon: 'monitor' }],
      services: [{ name: 'queue', running: true }],
    },
    {
      id: 'mcp',
      name: 'Claude Code',
      description:
        'Lets Claude Code on your own computers look at your apps, logs and settings, over Tailscale, with a key you make under Settings → Claude Code.',
      enabled: true,
      pages: [],
      services: [],
    },
  ],
})

/** The tour's Settings → Claude Code (D100): one key, and what it was used for. */
export function demoMcp(): McpOverview {
  const at = (minutes: number) => new Date(now() - minutes * 60_000).toISOString()
  const call = (
    n: number,
    minutes: number,
    tool: string,
    target: string | null,
    error: string | null = null,
  ) => ({
    id: `call-${n}`,
    at: at(minutes),
    keyName: 'Mac',
    tool,
    target,
    status: error ? ('failed' as const) : ('ok' as const),
    error,
    ms: 40 + n * 13,
  })
  return {
    problem: null,
    keys: [
      {
        id: 'key-1',
        name: 'Mac',
        username: demoSession.user.username,
        permissions: ['read', 'manage'],
        createdAt: at(60 * 24 * 9),
        expiresAt: at(-60 * 24 * 81),
        expired: false,
        lastUsedAt: at(4),
      },
    ],
    calls: [
      call(1, 4, 'get_build_log', 'blog #42'),
      call(2, 6, 'deploy_app', 'blog'),
      call(3, 7, 'get_app_logs', 'blgo', 'There is no app called blgo that this key can see.'),
      call(4, 7, 'list_apps', null),
      call(5, 60 * 26, 'list_security_findings', null),
    ],
  }
}

/** The tour's Computers page (D90): a gaming PC that is free, with a job or two. */
export function demoCluster(): ClusterOverview {
  const at = (ms: number) => new Date(now() - ms).toISOString()
  const job = (
    n: number,
    name: string,
    status: ClusterOverview['jobs'][number]['status'],
    note: string | null = null,
  ): ClusterOverview['jobs'][number] => ({
    id: `00000000-0000-4000-8000-00000000000${n}`,
    name,
    image: 'python:3.13',
    command: 'python /data/work.py',
    cores: 8,
    memoryGb: 16,
    gpu: n === 1,
    status,
    computer: status === 'waiting' ? null : 'gaming-pc',
    note,
    log: status === 'succeeded' ? 'Done: 1200 photos sorted.' : '',
    createdAt: at(n * 40 * 60_000),
    startedAt: status === 'waiting' ? null : at(n * 30 * 60_000),
    finishedAt: status === 'succeeded' ? at(10 * 60_000) : null,
  })
  return {
    ready: true,
    computers: [
      {
        id: '00000000-0000-4000-8000-000000000009',
        name: 'gaming-pc',
        isServer: false,
        state: 'working',
        cores: 32,
        memoryGb: 27,
        gpu: 'NVIDIA GeForce RTX 4080 SUPER',
        lastSeenAt: at(2000),
        awayUntil: null,
        paused: false,
        idleMinutes: 10,
        watcherMissing: false,
        health: {
          windowsStartedAt: at(3 * 86_400_000),
          linuxStartedAt: at(3 * 86_400_000 - 60_000),
          startsWithWindows: true,
          services: [
            { name: 'tailscaled', running: true, restarts: 0 },
            { name: 'k3s-agent', running: true, restarts: 1 },
            { name: 'hangar-charter', running: true, restarts: 0 },
            { name: 'hangar-terminal', running: true, restarts: 0 },
          ],
        },
        terminal: {
          enabled: true,
          connected: true,
          features: ['files', 'scroll', 'control', 'history'],
          sessions: [
            { name: 'main', attached: 0, createdAt: at(2 * 3_600_000), running: null },
            { name: 'claude', attached: 0, createdAt: at(3 * 86_400_000), running: 'claude' },
          ],
          kept: [
            {
              name: 'claude',
              folder: '~/code/hangar',
              command: 'claude remote-control --name "Gaming PC"',
              state: 'running',
              restarts: 0,
              startedAt: at(3 * 86_400_000),
            },
          ],
        },
      },
      {
        id: '00000000-0000-4000-8000-000000000008',
        name: 'homeserver',
        isServer: true,
        state: 'idle',
        cores: null,
        memoryGb: null,
        gpu: null,
        lastSeenAt: at(3_600_000),
        awayUntil: null,
        paused: false,
        idleMinutes: 10,
        watcherMissing: false,
        health: null,
        terminal: {
          enabled: true,
          connected: true,
          features: ['files', 'scroll', 'control', 'history'],
          sessions: [{ name: 'main', attached: 0, createdAt: at(3_600_000), running: null }],
          kept: [],
        },
      },
    ],
    jobs: [job(1, 'train-model', 'running'), job(2, 'sort-photos', 'succeeded')],
  }
}

/** Findings the tour can ignore and watch again; kept for the visit. */
const demoRadarIgnored = new Set<string>()

/** A few findings for the tour's Radar page (D82): one of each kind someone is likely to meet. */
export function demoRadar(): RadarOverview {
  const [first, second] = demoProjects()
  const at = (ms: number) => new Date(now() - ms).toISOString()
  const findings: RadarOverview['findings'] = [
    {
      key: 'database-open:port:5432',
      check: 'database-open',
      severity: 'medium',
      title: 'A database answers on port 5432 on every network',
      detail:
        'Anyone on your network can try to sign in to this database. Apps reach it inside Hangar, so it does not need a port of its own.',
      steps: ['Open the app that publishes port 5432.', 'Under Ports, remove 5432 and redeploy.'],
      projectId: second?.id ?? null,
      appName: second?.name ?? null,
      fix: null,
      firstSeenAt: at(3 * DAY),
      lastSeenAt: at(10 * 60_000),
      ignoredAt: null,
      ignoredReason: null,
    },
    {
      key: `outdated-image:${first?.id ?? 'app'}`,
      check: 'outdated-image',
      severity: 'low',
      title: `A newer version of ${first?.name ?? 'an app'} is out`,
      detail:
        'Newer versions often fix security problems. Updating deploys the new version the usual way.',
      steps: ['Open Settings, then Configuration, change the image tag in hangar.yml, and deploy.'],
      projectId: first?.id ?? null,
      appName: first?.name ?? null,
      fix: {
        label: 'Update now',
        effect: 'Deploys the newest version. You can roll back from Deployments.',
      },
      firstSeenAt: at(DAY),
      lastSeenAt: at(10 * 60_000),
      ignoredAt: null,
      ignoredReason: null,
    },
    {
      key: 'cluster-port-open:cluster',
      check: 'cluster-port-open',
      severity: 'low',
      title: 'The cluster answers on every network (ports 6443, 10250)',
      detail:
        "These ports belong to the cluster that other computers join. They need a key, but they only have to answer on this computer's Tailscale address.",
      steps: [
        'On the server, run `sudo hangar-cluster` again. It moves these ports to the Tailscale address and checks that the cluster still answers there.',
        "Don't block these ports in the firewall: computers join the cluster through them.",
      ],
      projectId: null,
      appName: null,
      fix: null,
      firstSeenAt: at(2 * DAY),
      lastSeenAt: at(10 * 60_000),
      ignoredAt: null,
      ignoredReason: null,
    },
    {
      key: 'ssh-password:sshd',
      check: 'ssh-password',
      severity: 'low',
      title: 'SSH accepts passwords',
      detail:
        'Keys are much harder to guess than passwords. This only matters if SSH can be reached from outside.',
      steps: [
        'Make sure your own SSH key works first.',
        'In `/etc/ssh/sshd_config`, set `PasswordAuthentication no`.',
        'Restart SSH with `sudo systemctl restart ssh`.',
      ],
      projectId: null,
      appName: null,
      fix: null,
      firstSeenAt: at(5 * DAY),
      lastSeenAt: at(10 * 60_000),
      ignoredAt: null,
      ignoredReason: null,
    },
  ]
  for (const f of findings) if (demoRadarIgnored.has(f.key)) f.ignoredAt = at(60_000)
  const looked = at(10 * 60_000)
  return {
    findings: [...findings.filter((f) => !f.ignoredAt), ...findings.filter((f) => f.ignoredAt)],
    sweeps: { posture: looked, anomaly: at(2 * 60_000), threat: at(2 * 60_000) },
    gaps: [],
    explainer: false,
    explainerSetup: { provider: 'off', keySet: false },
  }
}

export function demoRadarIgnore(key: string, ignored: boolean): RadarOverview {
  if (ignored) demoRadarIgnored.add(key)
  else demoRadarIgnored.delete(key)
  return demoRadar()
}

/** A week of believable readings for the tour's Instruments page (D81). */
export function demoInstruments(range: InstrumentRange): InstrumentsOverview {
  const { seconds, stepSeconds: step } = INSTRUMENT_RANGES[range]
  const to = Math.floor(now() / 1000 / step) * step
  const steps = Math.floor(seconds / step) + 1
  const curve = (seed: number, base: number, swing: number, noise: number): InstrumentPoint[] => {
    const random = seeded(seed + steps)
    return Array.from({ length: steps }, (_, i) => {
      const at = to - (steps - 1 - i) * step
      const hour = new Date(at * 1000).getUTCHours()
      const daily = Math.max(0, Math.sin(((hour - 7) / 24) * 2 * Math.PI))
      const value = base + swing * daily + noise * (random() - 0.5)
      return [at, Math.round(Math.max(0, value) * 100) / 100]
    })
  }
  const apps = demoProjects()
    .slice(0, 6)
    .map((p, i) => ({
      projectId: p.id,
      name: p.name,
      cpu: curve(11 * (i + 1), 0.6 + i * 0.4, 1.5 + i, 0.8),
      memory: curve(17 * (i + 1), (60 + i * 45) * 2 ** 20, 12 * 2 ** 20, 6 * 2 ** 20),
    }))
  return {
    range,
    ready: true,
    problem: null,
    host: {
      cpu: curve(3, 9, 14, 6),
      memory: curve(5, 46, 6, 2),
      disk: curve(7, 38, 0.2, 0.1),
      temperature: curve(9, 44, 7, 2),
    },
    apps,
  }
}
