import { DEPLOYMENT_STATUSES, projectTabsCopy, settingsCopy, statusCopy } from '@hangar/shared'
import { describe, expect, it } from 'vitest'
import dockerignore from '../../../.dockerignore?raw'
import dockerfile from '../../../docker/core.Dockerfile?raw'
import {
  GUIDE_ORDER,
  MANUAL_ORDER,
  dashboardGuide,
  guideSources,
  manualSources,
  publicGuides,
} from './guides.ts'

// The Guide is the manual for the whole dashboard (docs/manual). These checks keep it from falling
// behind: a new tab, settings section, module, page or app panel fails here until the manual has
// a section for it. Add the section in the same change, then map it below.

const groups = dashboardGuide('/guide')
const pages = new Map(groups.flatMap((g) => g.guides).map((g) => [g.slug, g]))

/** Every heading id (h2 and h3) of a page. */
const idsOf = (slug: string) =>
  new Set([...(pages.get(slug)?.html.matchAll(/<h[23] id="([^"]+)"/g) ?? [])].map((m) => m[1]))

/** Where each thing in the dashboard is explained: a page, and a section of it. */
type Place = [slug: string, section?: string]

const TABS: Record<string, Place> = {
  overview: ['app-page', 'overview'],
  deployments: ['app-page', 'deploys'],
  radio: ['app-page', 'logs'],
  environment: ['app-page', 'environment'],
  jobs: ['jobs'],
  visitors: ['app-page', 'visitors'],
  settings: ['app-settings'],
}

const SETTINGS: Record<string, Place> = {
  network: ['server-settings', 'network'],
  public: ['server-settings', 'public-access'],
  storage: ['server-settings', 'storage'],
  backups: ['backups-and-moves', 'nightly-backups'],
  visitors: ['server-settings', 'visitors'],
  system: ['server-settings', 'system'],
  config: ['server-settings', 'configuration'],
  claude: ['claude-code'],
}

const MODULES: Record<string, Place> = {
  instruments: ['modules', 'metrics'],
  radar: ['modules', 'security'],
  cluster: ['computers'],
  mcp: ['claude-code'],
}

/** The dashboard's pages. `null` for pages that are not part of a signed-in dashboard. */
const VIEWS: Record<string, Place | null> = {
  AccountView: ['account'],
  AddView: ['manual', 'add-an-app'],
  AppListView: ['manual', 'your-apps'],
  AppInstallView: ['catalog-apps', 'how-to-install-an-app'],
  AppsView: ['catalog-apps'],
  ComputersView: ['computers'],
  ComposeImportView: ['catalog-apps', 'how-to-import-a-compose-file'],
  DeploymentView: ['publish-code', 'how-to-read-a-build-log'],
  DocsView: null,
  GithubCallbackView: null,
  GuideView: ['manual'],
  HomeView: ['home-screen'],
  InstrumentsView: ['modules', 'metrics'],
  LandingView: null,
  LegalView: null,
  LinkView: ['people-and-teams', 'how-to-invite-someone'],
  LoginView: null,
  MoveImportView: ['backups-and-moves', 'moving-an-app-to-another-hangar'],
  NewProjectView: ['publish-code', 'how-to-deploy-a-repository'],
  NotFoundView: null,
  ProjectView: ['app-page'],
  PublishView: ['publish-code'],
  RadarView: ['modules', 'security'],
  SettingsView: ['server-settings'],
  SetupView: ['getting-started'],
  StartView: ['manual', 'where-things-are'],
  TerminalView: ['computers', 'terminal'],
  UsersView: ['people-and-teams', 'people'],
}

/** The panels on an app's page. */
const APP_PANELS: Record<string, Place> = {
  AddressEditor: ['app-settings', 'public-addresses'],
  AddressStatus: ['app-page', 'overview'],
  AdvancedSettings: ['app-settings', 'advanced'],
  AppBackups: ['app-settings', 'backups'],
  AppMove: ['app-settings', 'move-to-another-hangar'],
  AppTeam: ['app-settings', 'team'],
  AppWidgetSetup: ['app-settings', 'home-screen-widget'],
  DatabasesEditor: ['app-settings', 'databases'],
  DeviceEditor: ['app-settings', 'device'],
  EnvEditor: ['app-page', 'environment'],
  HttpsEditor: ['app-settings', 'private-https-address'],
  LogAdvicePanel: ['app-page', 'logs'],
  PreviewsSwitch: ['previews', 'how-to-turn-previews-on'],
  ProjectDeployments: ['app-page', 'deploys'],
  ProjectInstruments: ['app-page', 'overview'],
  ProjectJobs: ['jobs'],
  ProjectOverview: ['app-page', 'overview'],
  ProjectRadio: ['app-page', 'logs'],
  ProjectSettingsForm: ['app-settings'],
  ProjectVisitors: ['app-page', 'visitors'],
  RunOutput: ['jobs', 'how-to-run-a-command-once'],
  RunStatus: ['jobs', 'how-to-read-past-runs'],
  SeriesChart: ['app-page', 'overview'],
  StorageEditor: ['app-settings', 'storage'],
  UpdateNotice: ['catalog-apps', 'how-to-update-an-app'],
  VisitorsSwitch: ['app-settings', 'visitor-tracking'],
}

const nameOf = (path: string) =>
  path
    .split('/')
    .at(-1)!
    .replace(/\.(vue|ts)$/, '')
const moduleIds = Object.keys(import.meta.glob('../../../apps/server/src/modules/*/module.ts')).map(
  (p) => p.split('/').at(-2)!,
)
const views = Object.keys(import.meta.glob('../views/*.vue')).map(nameOf)
const panels = Object.keys(import.meta.glob('../components/project/*.vue')).map(nameOf)

function expectPlace(what: string, place: Place | null | undefined) {
  expect(place, `${what} has no place in the manual: add a section, then map it`).toBeDefined()
  if (!place) return
  const [slug, section] = place
  expect(pages.has(slug), `${what}: no page ${slug}`).toBe(true)
  if (section) expect(idsOf(slug).has(section), `${what}: no section ${slug}#${section}`).toBe(true)
}

describe('the manual covers the dashboard', () => {
  it('has a section for every tab of an app', () => {
    const tabs = Object.keys(projectTabsCopy).filter((k) => !k.endsWith('Meaning'))
    for (const tab of tabs) expectPlace(`The ${tab} tab`, TABS[tab])
  })

  it('has a section for every part of Settings', () => {
    for (const key of Object.keys(settingsCopy.sections)) {
      expectPlace(`Settings → ${key}`, SETTINGS[key])
    }
  })

  it('has a section for every module', () => {
    expect(moduleIds.length).toBeGreaterThan(0)
    for (const id of moduleIds) expectPlace(`The ${id} module`, MODULES[id])
  })

  it('has a page for every page of the dashboard', () => {
    expect(views.length).toBeGreaterThan(0)
    for (const view of views) {
      expect(view in VIEWS, `${view} is new: map it to its place in the manual`).toBe(true)
      if (VIEWS[view] !== null) expectPlace(view, VIEWS[view])
    }
  })

  it('has a section for every panel of an app', () => {
    for (const panel of panels) expectPlace(panel, APP_PANELS[panel])
  })

  it('explains every status, with the words the dashboard uses', () => {
    const manual = pages.get('manual')!.html
    for (const status of DEPLOYMENT_STATUSES) {
      expect(manual).toContain(`<strong>${statusCopy[status].label}</strong>`)
      expect(manual).toContain(statusCopy[status].meaning.replace(/'/g, '&#39;'))
    }
  })
})

describe('the guide pages', () => {
  it('lists every manual page in the menu', () => {
    const listed = new Set(MANUAL_ORDER.flatMap((g) => g.slugs))
    for (const { slug } of manualSources()) {
      expect(listed.has(slug), `docs/manual/${slug}.md is not in MANUAL_ORDER`).toBe(true)
    }
    for (const slug of listed) expect(pages.has(slug), `no docs/manual/${slug}.md`).toBe(true)
  })

  it('lists every public guide in the menu', () => {
    const listed = new Set(GUIDE_ORDER.flatMap((g) => g.slugs))
    for (const { slug } of guideSources()) expect(listed.has(slug), slug).toBe(true)
  })

  it('keeps manual and guide names apart', () => {
    const guides = new Set(guideSources().map((s) => s.slug))
    for (const { slug } of manualSources()) expect(guides.has(slug), slug).toBe(false)
  })

  it('links only to pages and sections that exist', () => {
    for (const page of pages.values()) {
      for (const [, slug, hash] of page.html.matchAll(
        /href="\/guide\/([a-z0-9-]+)(?:#([^"]+))?"/g,
      )) {
        expect(pages.has(slug!), `${page.slug} links to a missing page ${slug}`).toBe(true)
        if (hash) {
          expect(idsOf(slug!).has(hash), `${page.slug} links to a missing ${slug}#${hash}`).toBe(
            true,
          )
        }
      }
    }
  })

  it('keeps the site guides linked under /docs', () => {
    const html = publicGuides('/docs')
      .flatMap((g) => g.guides)
      .map((g) => g.html)
      .join('')
    expect(html).not.toMatch(/href="(?!https?:)[^"]*\.md/)
    expect(html).toContain('href="/docs/')
  })
})

// The production image builds the dashboard from a copy of the repo that leaves out docs/. The
// manual has to be copied in on purpose, or the Guide tab is blank on the server (D94).
describe('the Guide in the production image', () => {
  it('copies the manual and guides into the build', () => {
    for (const dir of ['docs/manual', 'docs/guides', 'docs/images/guides']) {
      expect(dockerfile, dir).toContain(`COPY ${dir} ${dir}`)
      expect(dockerignore.split('\n'), dir).toContain(`!${dir}`)
    }
  })
})
