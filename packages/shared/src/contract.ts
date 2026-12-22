// Every JSON endpoint of the API in one place. The server registers its routes from this table and
// the dashboard derives its typed client from it, so the two cannot drift apart.
import { z } from 'zod'
import * as b from './backups.ts'
import * as cat from './catalog-schema.ts'
import * as clu from './cluster.ts'
import * as cfg from './config-editor.ts'
import * as rad from './radar.ts'
import * as ins from './instruments.ts'
import * as m from './mail.ts'
import * as mcp from './mcp.ts'
import * as mod from './modules.ts'
import * as mv from './moves.ts'
import * as st from './starters.ts'
import * as watch from './watch.ts'
import * as w from './widgets.ts'
import * as s from './schemas.ts'

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

/**
 * `public`: anyone. `session`: a signed-in user (and a CSRF token for non-GET requests).
 * `admin`: the same, with the admin role.
 */
export type Access = 'public' | 'session' | 'admin'

export interface Endpoint {
  method: HttpMethod
  path: `/api/${string}`
  access: Access
  params?: z.ZodType
  query?: z.ZodType
  body?: z.ZodType
  response: z.ZodType
}

const endpoint = <E extends Endpoint>(e: E) => e

export const contract = {
  health: endpoint({ method: 'GET', path: '/api/health', access: 'public', response: s.health }),

  setupStatus: endpoint({
    method: 'GET',
    path: '/api/setup/status',
    access: 'public',
    response: s.setupStatus,
  }),
  setupComplete: endpoint({
    method: 'POST',
    path: '/api/setup/complete',
    access: 'public',
    body: s.setupComplete,
    response: s.session,
  }),

  login: endpoint({
    method: 'POST',
    path: '/api/auth/login',
    access: 'public',
    body: s.login,
    response: s.session,
  }),
  logout: endpoint({ method: 'POST', path: '/api/auth/logout', access: 'session', response: s.ok }),
  // POST, so the token travels in the body and never lands in a URL or a log.
  checkLink: endpoint({
    method: 'POST',
    path: '/api/auth/link/check',
    access: 'public',
    body: s.linkToken,
    response: s.linkInfo,
  }),
  redeemLink: endpoint({
    method: 'POST',
    path: '/api/auth/link/redeem',
    access: 'public',
    body: s.redeemLink,
    response: s.session,
  }),
  me: endpoint({ method: 'GET', path: '/api/auth/me', access: 'session', response: s.session }),
  githubStart: endpoint({
    method: 'POST',
    path: '/api/auth/github/start',
    access: 'public',
    body: s.githubStart,
    response: s.githubRedirect,
  }),
  githubFinish: endpoint({
    method: 'POST',
    path: '/api/auth/github/finish',
    access: 'public',
    body: s.githubFinish,
    response: s.githubFinished,
  }),
  getAccount: endpoint({
    method: 'GET',
    path: '/api/me/account',
    access: 'session',
    response: s.accountView,
  }),
  setFirstPassword: endpoint({
    method: 'POST',
    path: '/api/me/password/first',
    access: 'session',
    body: s.setFirstPassword,
    response: s.session,
  }),
  changePassword: endpoint({
    method: 'POST',
    path: '/api/me/password',
    access: 'session',
    body: s.changePassword,
    response: s.session,
  }),
  signOutEverywhere: endpoint({
    method: 'POST',
    path: '/api/me/sign-out-everywhere',
    access: 'session',
    response: s.ok,
  }),
  /** Deletes the signed-in account and its projects (D39). */
  deleteAccount: endpoint({
    method: 'POST',
    path: '/api/me/delete',
    access: 'session',
    body: s.deleteAccount,
    response: s.ok,
  }),
  getDashboardLayout: endpoint({
    method: 'GET',
    path: '/api/me/dashboard',
    access: 'session',
    response: s.dashboardLayoutView,
  }),
  saveDashboardLayout: endpoint({
    method: 'PUT',
    path: '/api/me/dashboard',
    access: 'session',
    body: s.dashboardLayout,
    response: s.ok,
  }),

  getSettings: endpoint({
    method: 'GET',
    path: '/api/settings',
    access: 'session',
    response: s.settingsView,
  }),
  updateSettings: endpoint({
    method: 'PATCH',
    path: '/api/settings',
    access: 'admin',
    body: s.settingsPatch,
    response: s.settingsView,
  }),
  setGithubToken: endpoint({
    method: 'POST',
    path: '/api/settings/github',
    access: 'session',
    body: s.githubToken,
    response: s.githubAccount,
  }),
  getAccess: endpoint({
    method: 'GET',
    path: '/api/access',
    access: 'admin',
    response: s.accessView,
  }),
  githubAppManifest: endpoint({
    method: 'POST',
    path: '/api/access/github-app/manifest',
    access: 'admin',
    response: s.githubAppManifest,
  }),
  githubAppComplete: endpoint({
    method: 'POST',
    path: '/api/access/github-app/complete',
    access: 'admin',
    body: s.githubFinish,
    response: s.accessView,
  }),
  removeGithubApp: endpoint({
    method: 'DELETE',
    path: '/api/access/github-app',
    access: 'admin',
    response: s.accessView,
  }),

  checkAddress: endpoint({
    method: 'POST',
    path: '/api/settings/check-address',
    access: 'admin',
    body: s.addressCheck,
    response: s.addressCheckResult,
  }),
  setTunnelToken: endpoint({
    method: 'POST',
    path: '/api/settings/tunnel',
    access: 'admin',
    body: s.tunnelToken,
    response: s.settingsView,
  }),

  listUsers: endpoint({
    method: 'GET',
    path: '/api/users',
    access: 'admin',
    response: z.array(s.userView),
  }),
  updateUser: endpoint({
    method: 'PATCH',
    path: '/api/users/:id',
    access: 'admin',
    params: s.idParams,
    body: s.userPatch,
    response: s.userView,
  }),
  deleteUser: endpoint({
    method: 'DELETE',
    path: '/api/users/:id',
    access: 'admin',
    params: s.idParams,
    response: s.ok,
  }),
  createResetLink: endpoint({
    method: 'POST',
    path: '/api/users/:id/reset-link',
    access: 'admin',
    params: s.idParams,
    response: s.createdLink,
  }),
  listInvites: endpoint({
    method: 'GET',
    path: '/api/invites',
    access: 'admin',
    response: z.array(s.inviteView),
  }),
  createInvite: endpoint({
    method: 'POST',
    path: '/api/invites',
    access: 'admin',
    body: s.inviteInput,
    response: s.createdLink,
  }),
  createClassInvites: endpoint({
    method: 'POST',
    path: '/api/invites/class',
    access: 'admin',
    body: s.classInvitesInput,
    response: s.classInvites,
  }),
  setUserQuota: endpoint({
    method: 'PUT',
    path: '/api/users/:id/quota',
    access: 'admin',
    params: s.idParams,
    body: s.userQuotaInput,
    response: s.userView,
  }),
  listTeams: endpoint({
    method: 'GET',
    path: '/api/teams',
    access: 'admin',
    response: z.array(s.teamView),
  }),
  createTeam: endpoint({
    method: 'POST',
    path: '/api/teams',
    access: 'admin',
    body: s.teamInput,
    response: s.teamView,
  }),
  updateTeam: endpoint({
    method: 'PUT',
    path: '/api/teams/:id',
    access: 'admin',
    params: s.idParams,
    body: s.teamInput,
    response: s.teamView,
  }),
  deleteTeam: endpoint({
    method: 'DELETE',
    path: '/api/teams/:id',
    access: 'admin',
    params: s.idParams,
    response: s.ok,
  }),
  myTeams: endpoint({
    method: 'GET',
    path: '/api/me/teams',
    access: 'session',
    response: z.array(s.myTeamView),
  }),
  setProjectTeam: endpoint({
    method: 'PUT',
    path: '/api/projects/:id/team',
    access: 'session',
    params: s.idParams,
    body: s.projectTeamInput,
    response: s.projectView,
  }),
  peopleApps: endpoint({
    method: 'GET',
    path: '/api/people/apps',
    access: 'admin',
    response: s.peopleAppsView,
  }),
  myQuota: endpoint({
    method: 'GET',
    path: '/api/me/quota',
    access: 'session',
    response: s.quotaView,
  }),
  revokeInvite: endpoint({
    method: 'DELETE',
    path: '/api/invites/:id',
    access: 'admin',
    params: s.idParams,
    response: s.ok,
  }),

  githubRepos: endpoint({
    method: 'GET',
    path: '/api/github/repos',
    access: 'session',
    response: z.array(s.githubRepo),
  }),
  githubBranches: endpoint({
    method: 'GET',
    path: '/api/github/branches',
    access: 'session',
    query: s.githubBranchesQuery,
    response: z.array(z.string()),
  }),
  /** Compose files in a repository, to import one (D67). */
  githubComposeFiles: endpoint({
    method: 'GET',
    path: '/api/github/compose-files',
    access: 'admin',
    query: s.githubComposeFilesQuery,
    response: z.array(z.string()),
  }),
  githubComposeFile: endpoint({
    method: 'GET',
    path: '/api/github/compose-file',
    access: 'admin',
    query: s.githubComposeFileQuery,
    response: s.githubComposeFile,
  }),

  listProjects: endpoint({
    method: 'GET',
    path: '/api/projects',
    access: 'session',
    response: z.array(s.projectView),
  }),
  createProject: endpoint({
    method: 'POST',
    path: '/api/projects',
    access: 'session',
    body: s.projectInput,
    response: s.projectView,
  }),
  getProject: endpoint({
    method: 'GET',
    path: '/api/projects/:id',
    access: 'session',
    params: s.idParams,
    response: s.projectView,
  }),
  updateProject: endpoint({
    method: 'PATCH',
    path: '/api/projects/:id',
    access: 'session',
    params: s.idParams,
    body: s.projectPatch,
    response: s.projectView,
  }),
  deleteProject: endpoint({
    method: 'DELETE',
    path: '/api/projects/:id',
    access: 'session',
    params: s.idParams,
    query: s.projectDeleteQuery,
    response: s.ok,
  }),
  projectStorage: endpoint({
    method: 'GET',
    path: '/api/projects/:id/storage',
    access: 'session',
    params: s.idParams,
    response: s.storageView,
  }),

  // Apps from a published image (D42). Admins only for now: an image is any software at all.
  createImageApp: endpoint({
    method: 'POST',
    path: '/api/apps',
    access: 'admin',
    body: s.imageAppInput,
    response: s.projectView,
  }),
  /** What a compose file would create (D67), without creating anything. Admins only. */
  planCompose: endpoint({
    method: 'POST',
    path: '/api/apps/compose/plan',
    access: 'admin',
    body: s.composeInput,
    response: s.composePlan,
  }),
  /** Creates the app a compose file plans, when nothing in it is refused. */
  importCompose: endpoint({
    method: 'POST',
    path: '/api/apps/compose',
    access: 'admin',
    body: s.composeInput,
    response: s.projectView,
  }),
  /** A catalog template, installed as the server's copy says. Standard templates: anyone. */
  installCatalogApp: endpoint({
    method: 'POST',
    path: '/api/catalog/:id/install',
    access: 'session',
    params: s.catalogParams,
    body: s.catalogInstallInput,
    response: s.projectView,
  }),
  /** The versions a catalog app can be installed at (D60), read from its image's registry. */
  catalogVersions: endpoint({
    method: 'GET',
    path: '/api/catalog/:id/versions',
    access: 'session',
    params: s.catalogParams,
    response: s.catalogVersionsView,
  }),

  /** This server's own catalog manifests (D79), from catalog.d beside hangar.yml. */
  localCatalog: endpoint({
    method: 'GET',
    path: '/api/catalog/local',
    access: 'session',
    response: cat.localCatalogView,
  }),

  // Libraries: folders on the computer that apps may use. Admins only.
  listDevices: endpoint({
    method: 'GET',
    path: '/api/devices',
    access: 'admin',
    response: z.array(s.deviceView),
  }),
  // Visitor tracking (D59): the computer's switch, and each app's numbers.
  getVisitors: endpoint({
    method: 'GET',
    path: '/api/visitors',
    access: 'admin',
    response: s.visitorsSettingsView,
  }),
  updateVisitors: endpoint({
    method: 'PATCH',
    path: '/api/visitors',
    access: 'admin',
    body: s.visitorsPatch,
    response: s.visitorsSettingsView,
  }),
  projectVisitors: endpoint({
    method: 'GET',
    path: '/api/projects/:id/visitors',
    access: 'session',
    params: s.idParams,
    query: s.visitorsQuery,
    response: s.projectVisitorsView,
  }),
  /** The app's widget reading (D74): asked of the app's own API with the owner's token. */
  appWidget: endpoint({
    method: 'GET',
    path: '/api/projects/:id/widget',
    access: 'session',
    params: s.idParams,
    response: w.appWidgetView,
  }),
  setAppWidget: endpoint({
    method: 'PUT',
    path: '/api/projects/:id/widget',
    access: 'session',
    params: s.idParams,
    body: w.appWidgetSetup,
    response: w.appWidgetView,
  }),
  clearAppWidget: endpoint({
    method: 'DELETE',
    path: '/api/projects/:id/widget',
    access: 'session',
    params: s.idParams,
    response: w.appWidgetView,
  }),
  /** How the app has been doing: its container, CPU and memory, addresses, and deploys. */
  projectInsight: endpoint({
    method: 'GET',
    path: '/api/projects/:id/insight',
    access: 'session',
    params: s.idParams,
    response: s.projectInsight,
  }),
  listPorts: endpoint({
    method: 'GET',
    path: '/api/ports',
    access: 'admin',
    response: z.array(s.publishedPortView),
  }),
  listLibraries: endpoint({
    method: 'GET',
    path: '/api/libraries',
    access: 'admin',
    response: z.array(s.libraryView),
  }),
  createLibrary: endpoint({
    method: 'POST',
    path: '/api/libraries',
    access: 'admin',
    body: s.libraryInput,
    response: s.libraryView,
  }),
  updateLibrary: endpoint({
    method: 'PATCH',
    path: '/api/libraries/:id',
    access: 'admin',
    params: s.idParams,
    body: s.libraryPatch,
    response: s.libraryView,
  }),
  deleteLibrary: endpoint({
    method: 'DELETE',
    path: '/api/libraries/:id',
    access: 'admin',
    params: s.idParams,
    response: s.ok,
  }),

  /** Every volume Hangar keeps, including the kept data of deleted apps. */
  listVolumes: endpoint({
    method: 'GET',
    path: '/api/storage',
    access: 'admin',
    response: s.volumeListView,
  }),
  deleteVolume: endpoint({
    method: 'DELETE',
    path: '/api/storage/:name',
    access: 'admin',
    params: s.volumeParams,
    response: s.ok,
  }),
  startProject: endpoint({
    method: 'POST',
    path: '/api/projects/:id/start',
    access: 'session',
    params: s.idParams,
    response: s.projectView,
  }),
  stopProject: endpoint({
    method: 'POST',
    path: '/api/projects/:id/stop',
    access: 'session',
    params: s.idParams,
    response: s.projectView,
  }),
  restartProject: endpoint({
    method: 'POST',
    path: '/api/projects/:id/restart',
    access: 'session',
    params: s.idParams,
    response: s.projectView,
  }),
  deployProject: endpoint({
    method: 'POST',
    path: '/api/projects/:id/deploy',
    access: 'session',
    params: s.idParams,
    response: s.deploymentView,
  }),
  checkProjectAddresses: endpoint({
    method: 'POST',
    path: '/api/projects/:id/addresses/check',
    access: 'session',
    params: s.idParams,
    response: s.projectView,
  }),
  addAddon: endpoint({
    method: 'POST',
    path: '/api/projects/:id/addons',
    access: 'session',
    params: s.idParams,
    body: s.addonInput,
    response: s.addonResult,
  }),
  removeAddon: endpoint({
    method: 'DELETE',
    path: '/api/projects/:id/addons/:kind',
    access: 'session',
    params: s.addonParams,
    query: s.addonRemoveQuery,
    response: s.ok,
  }),
  listJobs: endpoint({
    method: 'GET',
    path: '/api/projects/:id/jobs',
    access: 'session',
    params: s.idParams,
    response: z.array(s.jobView),
  }),
  createJob: endpoint({
    method: 'POST',
    path: '/api/projects/:id/jobs',
    access: 'session',
    params: s.idParams,
    body: s.jobInput,
    response: s.jobView,
  }),
  updateJob: endpoint({
    method: 'PATCH',
    path: '/api/projects/:id/jobs/:jobId',
    access: 'session',
    params: s.jobParams,
    body: s.jobPatch,
    response: s.jobView,
  }),
  deleteJob: endpoint({
    method: 'DELETE',
    path: '/api/projects/:id/jobs/:jobId',
    access: 'session',
    params: s.jobParams,
    response: s.ok,
  }),
  runJob: endpoint({
    method: 'POST',
    path: '/api/projects/:id/jobs/:jobId/run',
    access: 'session',
    params: s.jobParams,
    response: s.jobRunView,
  }),
  listJobRuns: endpoint({
    method: 'GET',
    path: '/api/projects/:id/runs',
    access: 'session',
    params: s.idParams,
    response: z.array(s.jobRunView),
  }),
  getJobRun: endpoint({
    method: 'GET',
    path: '/api/projects/:id/runs/:runId',
    access: 'session',
    params: s.runParams,
    response: s.jobRunDetail,
  }),
  stopJobRun: endpoint({
    method: 'POST',
    path: '/api/projects/:id/runs/:runId/stop',
    access: 'session',
    params: s.runParams,
    response: s.ok,
  }),
  runCommand: endpoint({
    method: 'POST',
    path: '/api/projects/:id/console',
    access: 'session',
    params: s.idParams,
    body: s.consoleInput,
    response: s.jobRunView,
  }),
  projectServices: endpoint({
    method: 'GET',
    path: '/api/projects/:id/services',
    access: 'session',
    params: s.idParams,
    response: z.array(s.serviceView),
  }),
  projectVersion: endpoint({
    method: 'GET',
    path: '/api/projects/:id/version',
    access: 'session',
    params: s.idParams,
    response: s.appVersionView,
  }),
  createStarter: endpoint({
    method: 'POST',
    path: '/api/starters',
    access: 'session',
    body: st.createStarterInput,
    response: s.projectView,
  }),
  exportApp: endpoint({
    method: 'POST',
    path: '/api/projects/:id/export',
    access: 'session',
    params: s.idParams,
    body: mv.exportAppInput,
    response: mv.exportAppResult,
  }),
  projectWebhook: endpoint({
    method: 'GET',
    path: '/api/projects/:id/webhook',
    access: 'session',
    params: s.idParams,
    response: s.webhookView,
  }),

  listDeployments: endpoint({
    method: 'GET',
    path: '/api/projects/:id/deployments',
    access: 'session',
    params: s.idParams,
    query: s.deploymentListQuery,
    response: z.array(s.deploymentView),
  }),
  getDeployment: endpoint({
    method: 'GET',
    path: '/api/deployments/:id',
    access: 'session',
    params: s.idParams,
    response: s.deploymentView,
  }),
  deploymentLogs: endpoint({
    method: 'GET',
    path: '/api/deployments/:id/logs',
    access: 'session',
    params: s.idParams,
    query: s.logsQuery,
    response: z.array(s.logLine),
  }),
  cancelDeployment: endpoint({
    method: 'POST',
    path: '/api/deployments/:id/cancel',
    access: 'session',
    params: s.idParams,
    response: s.ok,
  }),
  rollbackDeployment: endpoint({
    method: 'POST',
    path: '/api/deployments/:id/rollback',
    access: 'session',
    params: s.idParams,
    response: s.deploymentView,
  }),

  listEnv: endpoint({
    method: 'GET',
    path: '/api/projects/:id/env',
    access: 'session',
    params: s.idParams,
    response: s.envList,
  }),
  revealEnv: endpoint({
    method: 'GET',
    path: '/api/projects/:id/env/:key/reveal',
    access: 'session',
    params: s.envKeyParams,
    response: s.envValue,
  }),
  replaceEnv: endpoint({
    method: 'PUT',
    path: '/api/projects/:id/env',
    access: 'session',
    params: s.idParams,
    body: s.envReplace,
    response: s.envList,
  }),
  /** A known log line's fix (D96): only from LOG_ADVICE, by its id. Sets its variables and deploys. */
  applyLogFix: endpoint({
    method: 'POST',
    path: '/api/projects/:id/log-fixes/:advice',
    access: 'session',
    params: s.logFixParams,
    response: s.deploymentView,
  }),

  flightStats: endpoint({
    method: 'GET',
    path: '/api/stats',
    access: 'session',
    response: s.flightStats,
  }),
  systemInfo: endpoint({
    method: 'GET',
    path: '/api/system/info',
    access: 'admin',
    response: s.systemInfo,
  }),
  // Backups (D68): the computer's, set up by an admin; each app's own, restored by its owner.
  getMailSettings: endpoint({
    method: 'GET',
    path: '/api/system/mail',
    access: 'admin',
    response: m.mailSettingsView,
  }),
  updateMailSettings: endpoint({
    method: 'PUT',
    path: '/api/system/mail',
    access: 'admin',
    body: z.object({ settings: m.mailSettingsInput.nullable() }),
    response: m.mailSettingsView,
  }),
  getBackups: endpoint({
    method: 'GET',
    path: '/api/system/backups',
    access: 'admin',
    response: b.backupsView,
  }),
  updateBackups: endpoint({
    method: 'PUT',
    path: '/api/system/backups',
    access: 'admin',
    body: b.backupSettingsInput,
    response: b.backupsView,
  }),
  runBackup: endpoint({
    method: 'POST',
    path: '/api/system/backups/run',
    access: 'admin',
    response: s.ok,
  }),
  /** The repository's password, to read the backups from anywhere else. */
  revealBackupPassword: endpoint({
    method: 'POST',
    path: '/api/system/backups/password',
    access: 'admin',
    response: z.object({ password: z.string(), repository: z.string() }),
  }),
  appBackups: endpoint({
    method: 'GET',
    path: '/api/projects/:id/backups',
    access: 'session',
    params: s.idParams,
    response: b.appBackupsView,
  }),
  restoreApp: endpoint({
    method: 'POST',
    path: '/api/projects/:id/backups/restore',
    access: 'session',
    params: s.idParams,
    body: b.restoreInput,
    response: s.ok,
  }),
  storageOverview: endpoint({
    method: 'GET',
    path: '/api/system/storage',
    access: 'admin',
    response: s.storageOverview,
  }),
  otherContainers: endpoint({
    method: 'GET',
    path: '/api/system/containers',
    access: 'admin',
    response: z.array(s.otherContainer),
  }),
  listAlerts: endpoint({
    method: 'GET',
    path: '/api/alerts',
    access: 'session',
    response: s.alertList,
  }),
  readAlerts: endpoint({
    method: 'POST',
    path: '/api/alerts/read',
    access: 'session',
    body: s.alertsRead,
    response: s.ok,
  }),
  listModules: endpoint({
    method: 'GET',
    path: '/api/modules',
    access: 'session',
    response: mod.moduleList,
  }),
  instrumentsOverview: endpoint({
    method: 'GET',
    path: '/api/m/instruments/overview',
    access: 'session',
    query: ins.instrumentsQuery,
    response: ins.instrumentsOverview,
  }),
  radarOverview: endpoint({
    method: 'GET',
    path: '/api/m/radar/overview',
    access: 'session',
    response: rad.radarOverview,
  }),
  radarSweep: endpoint({
    method: 'POST',
    path: '/api/m/radar/sweep',
    access: 'admin',
    response: rad.radarOverview,
  }),
  radarFix: endpoint({
    method: 'POST',
    path: '/api/m/radar/findings/:key/fix',
    access: 'session',
    params: rad.radarFindingParams,
    response: rad.radarOverview,
  }),
  radarIgnore: endpoint({
    method: 'PUT',
    path: '/api/m/radar/findings/:key/ignored',
    access: 'session',
    params: rad.radarFindingParams,
    body: rad.radarIgnoreBody,
    response: rad.radarOverview,
  }),
  radarExplain: endpoint({
    method: 'POST',
    path: '/api/m/radar/findings/:key/explain',
    access: 'session',
    params: rad.radarFindingParams,
    response: rad.radarExplanation,
  }),
  radarExplainerKey: endpoint({
    method: 'PUT',
    path: '/api/m/radar/explainer-key',
    access: 'admin',
    body: rad.radarExplainerKeyBody,
    response: s.ok,
  }),
  watchOverview: endpoint({
    method: 'GET',
    path: '/api/m/radar/watch',
    access: 'admin',
    query: watch.watchQuery,
    response: watch.watchOverview,
  }),
  watchLive: endpoint({
    method: 'GET',
    path: '/api/m/radar/watch/live',
    access: 'admin',
    query: watch.watchLiveQuery,
    response: watch.watchLive,
  }),
  watchAddresses: endpoint({
    method: 'GET',
    path: '/api/m/radar/watch/addresses',
    access: 'admin',
    query: watch.watchAddressesQuery,
    response: watch.watchAddresses,
  }),
  watchAddress: endpoint({
    method: 'GET',
    path: '/api/m/radar/watch/addresses/:address',
    access: 'admin',
    params: watch.watchAddressParams,
    response: watch.watchAddressDetail,
  }),
  watchBlocks: endpoint({
    method: 'GET',
    path: '/api/m/radar/watch/blocks',
    access: 'admin',
    response: watch.watchBlocks,
  }),
  blockAddress: endpoint({
    method: 'POST',
    path: '/api/m/radar/watch/blocks',
    access: 'admin',
    body: watch.watchBlockBody,
    response: watch.watchBlocks,
  }),
  unblockAddress: endpoint({
    method: 'DELETE',
    path: '/api/m/radar/watch/blocks/:id',
    access: 'admin',
    params: watch.watchBlockParams,
    response: watch.watchBlocks,
  }),
  setAutoBlock: endpoint({
    method: 'PUT',
    path: '/api/m/radar/watch/auto-block',
    access: 'admin',
    body: watch.watchAutoBlockBody,
    response: watch.watchBlocks,
  }),
  watchConnections: endpoint({
    method: 'GET',
    path: '/api/m/radar/watch/connections',
    access: 'admin',
    response: watch.watchConnections,
  }),
  checkConnections: endpoint({
    method: 'POST',
    path: '/api/m/radar/watch/connections',
    access: 'admin',
    response: watch.watchConnections,
  }),
  watchActivity: endpoint({
    method: 'GET',
    path: '/api/m/radar/watch/activity',
    access: 'admin',
    response: watch.watchActivity,
  }),
  endSession: endpoint({
    method: 'DELETE',
    path: '/api/m/radar/watch/sessions/:id',
    access: 'admin',
    params: watch.watchSessionParams,
    response: watch.watchActivity,
  }),
  clusterOverview: endpoint({
    method: 'GET',
    path: '/api/m/cluster/overview',
    access: 'admin',
    response: clu.clusterOverview,
  }),
  addComputer: endpoint({
    method: 'POST',
    path: '/api/m/cluster/computers',
    access: 'admin',
    body: clu.computerCreate,
    response: clu.computerCreated,
  }),
  updateComputer: endpoint({
    method: 'PATCH',
    path: '/api/m/cluster/computers/:id',
    access: 'admin',
    params: clu.clusterIdParams,
    body: clu.computerUpdate,
    response: clu.clusterOverview,
  }),
  removeComputer: endpoint({
    method: 'DELETE',
    path: '/api/m/cluster/computers/:id',
    access: 'admin',
    params: clu.clusterIdParams,
    response: clu.clusterOverview,
  }),
  endTerminalSession: endpoint({
    method: 'DELETE',
    path: '/api/m/cluster/computers/:id/sessions/:name',
    access: 'admin',
    params: clu.terminalSessionParams,
    response: clu.clusterOverview,
  }),
  queueJob: endpoint({
    method: 'POST',
    path: '/api/m/cluster/jobs',
    access: 'admin',
    body: clu.queueJobCreate,
    response: clu.clusterOverview,
  }),
  cancelQueueJob: endpoint({
    method: 'POST',
    path: '/api/m/cluster/jobs/:id/cancel',
    access: 'admin',
    params: clu.clusterIdParams,
    response: clu.clusterOverview,
  }),
  retryQueueJob: endpoint({
    method: 'POST',
    path: '/api/m/cluster/jobs/:id/retry',
    access: 'admin',
    params: clu.clusterIdParams,
    response: clu.clusterOverview,
  }),
  removeQueueJob: endpoint({
    method: 'DELETE',
    path: '/api/m/cluster/jobs/:id',
    access: 'admin',
    params: clu.clusterIdParams,
    response: clu.clusterOverview,
  }),
  agentReport: endpoint({
    method: 'POST',
    path: '/api/m/cluster/agent/report',
    access: 'public',
    body: clu.agentReport,
    response: clu.agentReply,
  }),
  agentJoin: endpoint({
    method: 'GET',
    path: '/api/m/cluster/agent/join',
    access: 'public',
    response: clu.agentJoin,
  }),
  mcpOverview: endpoint({
    method: 'GET',
    path: '/api/m/mcp/overview',
    access: 'admin',
    response: mcp.mcpOverview,
  }),
  createMcpKey: endpoint({
    method: 'POST',
    path: '/api/m/mcp/keys',
    access: 'admin',
    body: mcp.mcpKeyCreate,
    response: mcp.mcpKeyCreated,
  }),
  updateMcpKey: endpoint({
    method: 'PUT',
    path: '/api/m/mcp/keys/:id',
    access: 'admin',
    params: mcp.mcpKeyParams,
    body: mcp.mcpKeyUpdate,
    response: mcp.mcpOverview,
  }),
  revokeMcpKey: endpoint({
    method: 'DELETE',
    path: '/api/m/mcp/keys/:id',
    access: 'admin',
    params: mcp.mcpKeyParams,
    response: mcp.mcpOverview,
  }),
  getConfigFile: endpoint({
    method: 'GET',
    path: '/api/config',
    access: 'admin',
    response: cfg.configFile,
  }),
  checkConfig: endpoint({
    method: 'POST',
    path: '/api/config/check',
    access: 'admin',
    body: cfg.configText,
    response: cfg.configCheck,
  }),
  saveConfig: endpoint({
    method: 'PUT',
    path: '/api/config',
    access: 'admin',
    body: cfg.configSave,
    response: cfg.configApplied,
  }),
  configHistory: endpoint({
    method: 'GET',
    path: '/api/config/history',
    access: 'admin',
    response: cfg.configHistory,
  }),
  setModuleEnabled: endpoint({
    method: 'PUT',
    path: '/api/modules/:id',
    access: 'admin',
    params: mod.moduleParams,
    body: mod.moduleToggle,
    response: mod.moduleView,
  }),
  getAlertSettings: endpoint({
    method: 'GET',
    path: '/api/me/alerts',
    access: 'session',
    response: s.alertSettings,
  }),
  updateAlertSettings: endpoint({
    method: 'PUT',
    path: '/api/me/alerts',
    access: 'session',
    body: s.alertSettings,
    response: s.alertSettings,
  }),
  testAlertChannel: endpoint({
    method: 'POST',
    path: '/api/me/alerts/test',
    access: 'session',
    body: s.alertTestInput,
    response: s.alertTestResult,
  }),
} as const

export type Contract = typeof contract
export type EndpointName = keyof Contract

export * from './streams.ts'
