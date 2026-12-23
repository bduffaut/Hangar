// Every piece of user-facing text in the dashboard lives here, so the voice stays consistent
// and any wording (or the whole brand) can change in one place. Code never uses these words as
// identifiers: statuses are `queued`, `building`, … everywhere else.
//
// Voice rules: one pun at most per element, none in errors, warnings, destructive confirmations,
// or setup instructions. Buttons and form labels stay plain. Sentence case throughout.
import type { AddressStatus } from './enums.ts'
import type { FailureCode } from './failures.ts'
import type { DeploymentStatus } from './statuses.ts'

export const brand = {
  name: 'Hangar',
  tagline: 'Your own place to deploy apps',
  dashboardName: 'Dashboard',
  /** Shown in the browser tab after the page name, e.g. "Projects – Hangar". */
  titleSuffix: 'Hangar',
}

export interface StatusCopy {
  /** The status word (glossary, D94), shown on badges. */
  label: string
  /** What it actually means, shown as a tooltip or subtitle. */
  meaning: string
}

export const statusCopy: Record<DeploymentStatus, StatusCopy> = {
  queued: { label: 'Queued', meaning: 'Waiting for its turn to build' },
  building: { label: 'Building', meaning: 'Building your app' },
  deploying: { label: 'Starting', meaning: 'Starting the new version and checking it responds' },
  ready: { label: 'Live', meaning: 'Built and serving visitors' },
  failed: { label: 'Failed', meaning: 'The build or the health check failed' },
  cancelled: { label: 'Cancelled', meaning: 'Stopped before it finished' },
}

/** An app someone stopped by hand: not a deployment status, but what a row should say instead. */
export const parkedCopy: StatusCopy = {
  label: 'Stopped',
  meaning: 'Stopped by hand. Start it again from its page.',
}

export interface FailureCopy {
  /** What went wrong, in plain words. */
  explanation: string
  /** What to do about it. */
  fix: string
}

export const failureCopy: Record<FailureCode, FailureCopy> = {
  clone_failed: {
    explanation: 'Hangar could not download this commit from the repository.',
    fix: 'Check that the repository still exists. If it is private, connect a GitHub token in Account.',
  },
  pull_failed: {
    explanation: 'Hangar could not download the image.',
    fix: 'Check the image name and version on its registry page, and that this computer is online.',
  },
  not_permitted: {
    explanation:
      'This app uses something only an admin can grant (a library, the graphics chip, or a published image), and its owner is no longer an admin.',
    fix: 'Ask an admin to update the app, or remove those settings.',
  },
  build_failed: {
    explanation: 'The build stopped with an error.',
    fix: 'Read the last lines of the build log below; they usually name the problem.',
  },
  build_timeout: {
    explanation: "The build took longer than the app's build time limit and was stopped.",
    fix: 'Look for a step that hangs, such as one waiting for input. If the build is simply big, raise the build time limit in Settings.',
  },
  image_missing: {
    explanation: 'The image for this version was cleaned up, so it cannot be started again.',
    fix: 'Deploy the commit again to rebuild it. Hangar keeps the five most recent successful images.',
  },
  container_start_failed: {
    explanation: 'Docker could not start the app.',
    fix: 'Check the memory limit in Settings and the build log for details.',
  },
  health_check_failed: {
    explanation:
      'The app started but did not answer on its port, so the previous version kept serving.',
    fix: 'Make sure the app listens on 0.0.0.0 and on the port in the PORT variable (or set the port in Settings).',
  },
  interrupted: {
    explanation: 'Hangar restarted while this deploy was running.',
    fix: 'Deploy again. Nothing else is needed.',
  },
  superseded: {
    explanation: 'A newer deploy of this app took its place.',
    fix: 'No action needed.',
  },
  cancelled_by_user: {
    explanation: 'Someone cancelled this deploy.',
    fix: 'Deploy again when you are ready.',
  },
  internal: {
    explanation: 'Something unexpected went wrong inside Hangar.',
    fix: 'Try again. If it keeps happening, check the hangar-core container logs.',
  },
}

export const triggerCopy = {
  push: 'GitHub push',
  poll: 'New commit found',
  manual: 'Deployed by hand',
  rollback: 'Rollback',
} as const

export const triggerModeCopy = {
  poll: {
    label: 'Check for new commits',
    meaning: 'Hangar looks at the branch every minute and deploys new commits.',
  },
  webhook: {
    label: 'GitHub webhook',
    meaning: 'GitHub tells Hangar about each push. Needs public access to be set up.',
  },
  manual: { label: 'Only by hand', meaning: 'Nothing deploys until you press Deploy.' },
} as const

/** The summary beside the new project form: what will be created, as it is filled in. */
export const flightPlanCopy = {
  title: 'Summary',
  description: 'What Hangar will set up, as you fill in the form.',
  repository: 'Repository',
  branch: 'Branch',
  defaultBranch: "The repository's default",
  name: 'Name',
  network: 'On your network',
  internet: 'On the internet',
  networkOnly: 'Network only',
  variables: 'Variables',
  none: 'None',
  notYet: 'Not chosen yet',
  deploys: 'Builds and goes live as soon as you create it.',
  waits: 'Waits for you to deploy it from its page.',
} as const

export const navCopy = {
  overview: 'Overview',
  homeLabel: 'Hangar home',
  publish: 'Deploy from GitHub',
  apps: 'App catalog',
  projects: 'Your apps',
  projectCount: (n: number) => `${n} ${n === 1 ? 'app' : 'apps'}`,
  /** Groups of the side nav (D94). */
  groups: { apps: 'Apps', server: 'Server', team: 'Team', help: 'Help' },
  metrics: 'Metrics',
  security: 'Security',
  computers: 'Computers',
  backups: 'Backups',
  settings: 'Settings',
  users: 'People',
  account: 'Account',
  guide: 'Guide',
  signOut: 'Sign out',
  newProject: 'Set up by hand',
  addApp: 'Add an app',
  thisServer: 'This server',
  getStarted: 'Get started',
  switchServer: 'Switch server',
  offline: 'Offline',
  online: 'Online',
  live: 'Live',
  reconnecting: 'Reconnecting',
  liveLong: 'Live updates connected',
  reconnectingLong: 'Reconnecting to live updates',
  themeDark: 'Dark theme',
  themeLight: 'Light theme',
  themeSystem: 'Theme matches system',
  notPaired: 'Waiting to connect',
} as const

/**
 * The glossary (D94): one word for each thing, everywhere people read. The code keeps its own names
 * (project, deployment); only what people read uses these. A test checks that the retired words and
 * the synonyms no longer appear in the dashboard, the copy or the manual.
 */
export const glossary = {
  terms: {
    app: 'app',
    deploy: 'deploy',
    dashboard: 'dashboard',
    metrics: 'Metrics',
    security: 'Security',
    logs: 'Logs',
    buildLog: 'Build log',
    commit: 'Commit',
    quickOpen: 'Quick open',
    schedule: 'Schedule',
    deploysInProgress: 'Deploys in progress',
    recentDeploys: 'Recent deploys',
  },
  /** The old theme words, retired as labels. */
  retired: [
    'Control Tower',
    'Instruments',
    'Radar',
    'Radio',
    'Preflight',
    'Taking off',
    'Airborne',
    'Grounded',
    'Scrubbed',
    'Parked',
    'Holding',
    'Flight Recorder',
    'Tail number',
    'Flight plan',
    'Departures',
    'Launcher',
    'Traffic',
    'Publish',
  ],
  /** Words with a glossary term of their own: project is an app, a deployment is a deploy. */
  synonyms: ['project', 'projects', 'deployment', 'deployments'],
} as const

/** Add an app (D94): the one way in, with three choices. */
export const addCopy = {
  title: 'Add an app',
  subtitle: 'Run your own code, a ready-made app, or anything else that comes as a container.',
  choices: {
    github: {
      title: 'Deploy from GitHub',
      body: 'Pick one of your repositories. Hangar builds it and keeps it up to date when you push.',
      action: 'Choose a repository',
    },
    catalog: {
      title: 'Install a ready-made app',
      body: 'Jellyfin, Immich, Vaultwarden and more, set up in a couple of clicks.',
      action: 'Browse the catalog',
    },
  },
  advanced: 'Advanced',
  advancedBody: 'For apps that already come as a container, or that live somewhere else.',
  more: {
    image: { title: 'Run any image', body: 'Any public container image, like nginx:alpine.' },
    compose: {
      title: 'Import a compose file',
      body: 'Paste a docker-compose.yml and get one app per service.',
    },
    move: { title: 'Bring in an app', body: 'Move an app from another Hangar server.' },
    manual: {
      title: 'Set up by hand',
      body: 'Fill in every setting yourself: repository, branch, build and address.',
    },
  },
} as const

/** Your apps (D94): every app in one table. */
export const appsListCopy = {
  title: 'Your apps',
  subtitle: 'Every app on this server, its state and its address.',
  columns: { name: 'Name', status: 'Status', address: 'Address', deploy: 'Last deploy' },
  filter: 'Find an app',
  noMatch: 'No app matches that.',
  notLive: 'Not live yet',
  stopped: 'Stopped',
  noDeploys: 'No deploys yet',
} as const

/** The side navigation (D94): grouped, with a menu on phones. */
export const menuCopy = {
  open: 'Menu',
  close: 'Close the menu',
  title: 'Everything in Hangar',
  /** The last group of the phone menu: your account, help and signing out. */
  you: 'You',
} as const

/** Breadcrumbs above a detail page's title (D94). */
export const crumbCopy = {
  label: 'Breadcrumb',
} as const

/** The command palette (Ctrl K or ⌘K): every place and action by name. */
export const paletteCopy = {
  open: 'Search Hangar',
  /** The menu's button: short enough to sit beside its shortcut without being cut. */
  rail: 'Search',
  shortcut: (mac: boolean) => (mac ? '⌘K' : 'Ctrl K'),
  placeholder: 'Go to a page, an app, a setting or a guide…',
  nothing: (query: string) => `Nothing matches “${query}”.`,
  nothingHint: 'Try fewer words, or search the Guide.',
  searchGuide: (query: string) => `Search the Guide for “${query}”`,
  loadingGuide: 'Reading the Guide…',
  groups: {
    pages: 'Pages',
    actions: 'Actions',
    apps: 'Apps',
    settings: 'Settings',
    guide: 'Guide',
  },
  actions: {
    addApp: 'Add an app',
    installApp: 'Install an app from the catalog',
    alerts: 'Open alerts',
    theme: 'Switch theme',
    signOut: 'Sign out',
  },
  keys: { move: 'to move', open: 'to open', close: 'to close' },
} as const

export const instrumentsCopy = {
  title: 'Metrics',
  description: 'How hard this server is working: processor, memory, disk and temperature.',
  cpu: 'CPU',
  memory: 'Memory',
  disk: 'Disk',
  temperature: 'CPU temperature',
  noSensors: 'This machine reports no temperature sensors.',
  battery: 'Battery',
  uptime: 'Up for',
  load: (value: number) => `Load ${value.toFixed(2)}`,
  threads: (n: number) => `${n} threads`,
  images: (size: string) => `${size} of app images`,
  version: 'Version',
  waiting: 'Reading the server…',
  /** Battery states as the kernel names them. */
  batteryStatus: {
    Charging: 'Charging',
    Discharging: 'On battery',
    'Not charging': 'Plugged in, not charging',
    Full: 'Full, plugged in',
  } as Record<string, string>,
} as const

/** The home screen's widgets and its Customize mode. */
export const dashboardCopy = {
  customize: 'Customize',
  done: 'Done',
  undo: 'Undo',
  redo: 'Redo',
  reset: 'Reset layout',
  resetConfirm: {
    title: 'Reset the home screen?',
    body: 'Every widget goes back to where a new install puts it. Your apps are not affected.',
    action: 'Reset layout',
  },
  categories: { traffic: 'Deploys', instruments: 'Metrics', machine: 'Server', apps: 'Apps' },
  /** A widget that could not load, shown in its own spot on the board. */
  widgetError: {
    title: "This didn't load.",
    detail: 'It tries again when you come back to this tab.',
    retry: 'Try again',
    /** Hangar was updated while the tab was open and the page needs the new files. */
    updatedTitle: 'Hangar was updated.',
    updatedDetail: 'Reload the page to see this widget.',
    reload: 'Reload page',
  },
  launcher: {
    empty: 'Apps you install show up here, one tile each.',
    browse: 'Browse apps',
    lights: {
      live: 'Live: opens in a new tab',
      busy: 'Deploying now',
      failed: 'The last deploy failed: opens its page',
      stopped: 'Stopped: opens its page',
      none: 'Not live yet: opens its page',
    },
    /** An app that is not a web page (D51): its tile copies the address to connect to. */
    copyAddress: (address: string) => `Live: copies ${address}`,
    copied: (address: string) => `Copied ${address}`,
    /** Live, but reached only by other apps (Mosquitto): its tile opens its page. */
    liveHere: 'Live: opens its page',
  },
  visitors: {
    empty: 'No public site counts its visitors yet.',
    setUp: 'Count visitors',
    week: 'visitors in the last 7 days',
    change: 'Against the week before',
    now: 'On your sites now',
  },
  widgets: {
    departures: {
      title: 'Deploys in progress',
      description: 'Deploys under way, step by step.',
    },
    projects: {
      title: 'Your apps',
      description: 'Every app with its state, address and last deploy.',
    },
    launcher: {
      title: 'Quick open',
      description: 'Open any of your apps in one click, like a folder of bookmarks.',
    },
    activity: { title: 'Recent deploys', description: 'The newest deploy of each app.' },
    visitors: {
      title: 'Visitors',
      description: 'People opening your public sites this week, site by site.',
    },
    outcomes: {
      title: 'Deploy results',
      description: 'How recent deploys ended, per app.',
    },
    cpu: { title: 'CPU', description: 'Processor use and load, with its trend.' },
    memory: { title: 'Memory', description: 'Memory in use, with its trend.' },
    disk: { title: 'Disk', description: 'Disk space in use.' },
    temperature: { title: 'CPU temperature', description: 'How hot the processor runs.' },
    battery: { title: 'Battery', description: 'Charge left, for laptops.' },
    uptime: { title: 'Up for', description: 'Time since the server last started.' },
    machine: { title: 'Server', description: 'Processor, kernel, and Hangar version.' },
  },
} as const

export const projectTabsCopy = {
  overview: 'Overview',
  overviewMeaning: 'How the app has been doing over the last day',
  deployments: 'Deploys',
  radio: 'Logs',
  radioMeaning: 'Live output from the running app',
  environment: 'Environment',
  jobs: 'Schedule',
  jobsMeaning: 'Commands it runs on a schedule, and a box to run one now',
  visitors: 'Visitors',
  visitorsMeaning: 'Who opens its public addresses, counted by Umami',
  settings: 'Settings',
} as const

export const flightRecorderCopy = {
  title: 'Build log',
  meaning: 'The build log',
  waiting: 'Waiting for the first lines…',
  jumpToLatest: 'Jump to latest',
  copy: 'Copy log',
  copied: 'Log copied',
  download: 'Download',
  tailNumber: 'Commit',
  tailNumberMeaning: 'The short commit ID',
} as const

export const emptyCopy = {
  projects: {
    title: 'You have no apps yet',
    body: 'Install a ready-made app like Jellyfin or Immich in a couple of clicks, or deploy your own code from GitHub.',
    action: 'Add an app',
    secondary: 'Deploy from GitHub',
  },
  deployments: { title: 'No deploys yet', body: 'Press Deploy to build the latest commit.' },
  env: {
    title: 'No environment variables',
    body: 'Add settings your app reads at runtime, like API keys. Values are encrypted and also available during builds.',
  },
  radio: {
    notRunning: 'The app is not running, so there is no live output.',
    quiet: 'Connected. The app has not printed anything yet.',
    connecting: 'Connecting…',
    reconnecting: 'Connection lost. Reconnecting…',
    ended: 'The app stopped. Reconnect after it starts again.',
    partNotRunning:
      'This part is not running, so there is no live output. Deploying the app starts it again.',
    /** Apps made of several parts (D44): whose output to show, and how each part is doing. */
    parts: 'Parts of this app',
    app: 'The app',
    partStates: {
      running: 'Running',
      starting: 'Starting',
      unhealthy: 'Running, but its health check fails',
      stopped: 'Stopped',
      missing: 'Not created yet: deploy the app',
    },
  },
} as const

/** Loading lines: the one place a little of the theme stays (D94). */
export const loadingLines = ['Loading…', 'Taxiing to the runway…', 'Loading…'] as const

/** Update checks for image apps (D47). */
export const updateCopy = {
  available: (newest: string, current: string) =>
    `Version ${newest} is out. This app runs ${current}.`,
  action: (newest: string) => `Update to ${newest}`,
  askAdmin: 'Ask an admin to update it.',
  note: 'Hangar keeps the app’s storage. If the new version does not start, the current one keeps running.',
  dismiss: 'Not now',
} as const

export const toastCopy = {
  deployQueued: 'Deploy queued',
  firstLive: 'Your app is live.',
  live: (name: string) => `${name} is live`,
  failed: (name: string) => `${name} did not deploy`,
  saved: 'Saved',
  rollbackQueued: 'Rollback queued',
  cancelRequested: 'Cancel requested',
  projectDeleted: 'App deleted',
  started: 'App started',
  stopped: 'App stopped',
  restarted: 'App restarted',
  copied: 'Copied',
} as const

export const confirmCopy = {
  deleteProject: {
    title: 'Delete this app?',
    body: 'This stops the app and deletes its containers, images, deploys, logs, and environment variables. It cannot be undone.',
    typeToConfirm: (name: string) => `Type ${name} to confirm`,
    action: 'Delete app',
  },
  rollback: {
    title: 'Roll back to this version?',
    body: 'Hangar starts this version again from its saved image, checks it responds, then switches traffic to it.',
    action: 'Roll back',
  },
  stop: {
    title: 'Stop this app?',
    body: 'Visitors will see a "not running" page until you start it again.',
    action: 'Stop app',
  },
} as const

/** What the last real request to a public address found. Plain words: this is a diagnosis. */
export const addressCopy: Record<AddressStatus | 'checking', StatusCopy> = {
  checking: { label: 'Checking', meaning: 'Hangar is checking this address now' },
  live: { label: 'Live', meaning: 'The app answered over the internet' },
  app_down: { label: 'App not answering', meaning: 'The address works, but the app did not reply' },
  not_running: { label: 'Not running', meaning: 'There is no running app behind this address' },
  elsewhere: { label: 'Points elsewhere', meaning: 'Another server answered at this address' },
  unreachable: { label: 'Not reachable', meaning: 'This address did not reach Hangar' },
  no_tunnel: { label: 'No tunnel', meaning: 'Hangar has no tunnel to the internet yet' },
}

export const accountCopy = {
  appearanceTitle: 'Appearance',
  themeLabel: 'Color theme',
  densityLabel: 'Density',
  densityHelp: 'Compact fits more on the screen. Text stays the same size.',
  densityComfortable: 'Comfortable',
  densityCompact: 'Compact',
  title: 'Account',
  passwordTitle: 'Password',
  passwordBody: 'Changing it signs you out everywhere else.',
  currentPassword: 'Current password',
  newPassword: 'New password',
  changePassword: 'Change password',
  githubDescription:
    'Your own GitHub connection, used only for your apps. Needed for private repositories and for picking repositories from a list.',
  githubAppDescription:
    'Connect once, then sign in with GitHub and pick repositories from a list. Hangar sees only the repositories you choose, and can read them but not change them.',
  connectGithub: 'Connect with GitHub',
  reconnectGithub: 'Connect again',
  connectedAs: (login: string) => `Connected as ${login}. You can sign in with GitHub.`,
  connectedToken: 'Connected with a token.',
  chooseRepos: 'Choose repositories',
  chooseReposHelp:
    'Pick which of your repositories, or your organizations’, Hangar can see. Include the repositories of apps you already have.',
  useToken: 'Use a token instead',
  installedToast: 'GitHub is updated. Your repositories are ready to pick.',
  linkedToast: 'GitHub is connected.',
  firstPasswordTitle: 'Password',
  firstPasswordBody:
    'You sign in with GitHub. Add a password to also sign in without it. This signs you out everywhere else.',
  setPassword: 'Set password',
  sessionsTitle: 'Sessions',
  sessionsBody:
    'Lost a device or signed in somewhere shared? This ends every session, this one too.',
  signOutEverywhere: 'Sign out everywhere',
  signOutConfirm: {
    title: 'Sign out everywhere?',
    body: 'Every browser signed in to this account, including this one, will need to sign in again.',
    action: 'Sign out everywhere',
  },
  deleteTitle: 'Delete account',
  deleteBody:
    'Deletes your account and everything this site keeps about you. Your servers are disconnected and forget this site; the apps on them keep running until you remove Hangar there with sudo hangar-uninstall.',
  deleteLabel: (username: string) => `Type ${username} to confirm`,
  deleteMismatch: 'Type your username exactly as shown to confirm.',
  deleteAction: 'Delete my account',
  deleteConfirm: {
    title: 'Delete your account?',
    body: 'This cannot be undone. You will be signed out, and your servers will stop taking requests from this site.',
    action: 'Delete my account',
  },
} as const

/** Settings: the GitHub App behind "Sign in with GitHub". */
export const githubAppCopy = {
  title: 'Sign in with GitHub',
  description:
    'Lets people sign in with their GitHub account and pick repositories without making tokens. Only people with an account or an invite can get in.',
  setUp: 'Set up on GitHub',
  setUpHelp:
    'GitHub asks you to confirm a new app for your account. It can only read the repositories each person chooses, and add webhooks to them.',
  connected: (slug: string, owner: string) => `Using the GitHub App ${slug}, owned by ${owner}.`,
  manage: 'Manage on GitHub',
  remove: 'Turn off',
  removeConfirm: {
    title: 'Turn off Sign in with GitHub?',
    body: 'People who joined with GitHub need a password, or a reset link from you, to sign in. The app stays on GitHub until you delete it there.',
    action: 'Turn off',
  },
  newAddressHint:
    'Added a new address for the dashboard later? Add it, ending in /auth/github, as a callback URL in the app on GitHub.',
  created: 'Sign in with GitHub is ready.',
  finishing: 'Finishing the setup with GitHub…',
} as const

export const usersCopy = {
  title: 'People',
  subtitle:
    'Everyone here signs in with their own account and sees their own apps, plus any their team shares with them. Each account can run code on this server, so invite only people you trust.',
  accounts: 'Accounts',
  invites: 'Invites',
  inviteDescription: 'There is no public sign-up. An invite link works once, for 7 days.',
  inviteLabel: 'Who is it for? (optional)',
  invite: 'Create invite link',
  inviteReady: 'Send this link to them. It is shown only once.',
  resetReady: (name: string) =>
    `Send this link to ${name}. It works once, for 7 days, and is shown only once.`,
  linkHint: 'They need to be able to reach this address.',
  roles: { admin: 'Admin', member: 'Member' },
  roleHelp:
    'Admins also manage accounts, teams and server settings. Nobody sees anyone else’s apps unless they are shared with a team, admins included.',
  resetPassword: 'Reset link',
  noInvites: 'No open invites.',
  projects: (n: number) => `${n} ${n === 1 ? 'app' : 'apps'}`,
  deleteConfirm: (name: string, projects: number) => ({
    title: `Delete ${name}?`,
    body:
      projects > 0
        ? `This deletes the account and its ${projects === 1 ? 'app' : `${projects} apps`}, with their containers, images, logs, and environment variables. It cannot be undone.`
        : 'This deletes the account. It cannot be undone.',
    action: 'Delete account',
  }),
} as const

/** Teams that share apps (D85). */
export const teamsCopy = {
  title: 'Teams',
  meaning:
    'People on a team can use the apps shared with it as if they were their own: deploy, change settings, read logs and see secrets. Only an app’s owner can delete it, move it or choose its team.',
  none: 'No teams yet.',
  name: 'Team name',
  members: 'Members',
  create: 'Make team',
  save: 'Save team',
  edit: 'Edit',
  apps: (n: number) => `${n} shared ${n === 1 ? 'app' : 'apps'}`,
  people: (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`,
  deleteConfirm: (name: string, apps: number) => ({
    title: `Delete the team ${name}?`,
    body:
      apps > 0
        ? `Its ${apps === 1 ? 'shared app goes' : `${apps} shared apps go`} back to being only their owners’. Nothing is deleted from the apps.`
        : 'Nobody loses any apps.',
    action: 'Delete team',
  }),
  shareTitle: 'Team',
  shareMeaning:
    'Share this app with a team you are on. Its members can use it as you do, but only you can delete it, move it or change this.',
  notShared: 'Only me',
  noTeams: 'You are not on a team. An admin can add you to one on the People page.',
  sharedBy: (owner: string, team: string) => `${owner}’s app, shared with ${team}`,
  saved: (team: string | null) => (team ? `Shared with ${team}.` : 'No longer shared.'),
  ownerOnly: (owner: string) => `Only ${owner} can delete this app, move it or choose its team.`,
} as const

/** Jobs and the command box on an app's page (D65). */
export const jobsCopy = {
  consoleTitle: 'Run a command',
  consoleMeaning:
    'Runs once in a fresh copy of the live app, with its variables, storage and databases. Good for migrations and one-off tasks.',
  consolePlaceholder: 'npm run migrate',
  run: 'Run',
  stop: 'Stop',
  title: 'Scheduled commands',
  meaning:
    'Commands this app runs on a schedule, each in a fresh copy of the live app that goes away when it finishes. A stopped app skips them.',
  noneTitle: 'Nothing scheduled yet',
  none: 'Add a nightly cleanup, a report, or anything else that runs on a timer.',
  add: 'Add a scheduled command',
  edit: 'Edit',
  save: 'Save',
  delete: 'Delete',
  runNow: 'Run now',
  name: 'Name',
  nameHelp: 'Lowercase letters, numbers and dashes.',
  command: 'Command',
  commandHelp: 'Run with sh -c in the app’s image, so pipes and && work.',
  schedule: 'When',
  custom: 'Custom',
  cronHelp: 'Five fields: minute hour day month weekday, like 30 3 * * * for 03:30 every day.',
  timezone: (zone: string) => `Times are in ${zone}.`,
  timeout: 'Stop it after (minutes)',
  enabled: 'On',
  paused: 'Paused',
  next: 'Next',
  never: 'Not scheduled',
  history: 'Recent runs',
  noRuns: 'Nothing has run yet.',
  waiting: 'Starting…',
  noOutput: 'It printed nothing.',
  truncated: 'Only the end of the output is kept.',
  deleteConfirm: (name: string) => ({
    title: `Delete ${name}?`,
    body: 'It stops running, and its past runs are deleted.',
    action: 'Delete',
  }),
  statuses: {
    running: 'Running',
    succeeded: 'Finished',
    failed: 'Failed',
    cancelled: 'Stopped',
  },
  triggers: { schedule: 'On schedule', manual: 'Run by hand', console: 'Command box' },
  exit: (code: number) => `exit code ${code}`,
  presets: [
    { label: 'Every 15 minutes', value: '*/15 * * * *' },
    { label: 'Every hour', value: '0 * * * *' },
    { label: 'Every day at 03:00', value: '0 3 * * *' },
    { label: 'Every Monday at 09:00', value: '0 9 * * 1' },
    { label: 'On the 1st of each month', value: '0 2 1 * *' },
  ],
} as const

/** Databases beside an app (D63). */
export const addonsCopy = {
  title: 'Databases',
  meaning:
    'Run a database next to this app. Only this app can reach it, its data is kept across deploys, and the app gets the address it needs.',
  gives: 'The app gets',
  note: 'Passwords are made for you and stored with the app’s environment variables. Variables you already set keep their values.',
  remove: 'Remove',
  removeTitle: (name: string) => `Remove ${name}?`,
  removeBody: 'The database stops, and its variables are taken off the app.',
  dataLabel: 'Its data',
  keepData: 'Keep the data',
  deleteData: 'Delete the data',
  keepMeaning: 'Add it again later and it starts with everything it had, password included.',
  deleteMeaning: 'Every table and record in it is deleted. This cannot be undone.',
  added: (name: string) => `${name} is added. It starts on the next deploy.`,
  addedDeploying: (name: string) => `${name} is added. The app is redeploying with it now.`,
  kept: (keys: string[]) =>
    `${keys.join(', ')} already had ${keys.length === 1 ? 'a value' : 'values'}, so ${keys.length === 1 ? 'it was' : 'they were'} left as set.`,
  removed: (name: string) => `${name} is removed.`,
} as const

/** Limits on what an account can run, and the class view for a teacher (D64). */
export const quotaCopy = {
  title: 'Limits',
  yours: 'What your account can use',
  none: 'No limits',
  memory: 'Memory',
  apps: 'Apps',
  storage: 'Storage',
  of: (used: string, limit: string | null) => (limit ? `${used} of ${limit}` : used),
  defaultTitle: 'Limits for new members',
  defaultMeaning:
    'Each member account can use up to this much. Admins have no limits. You can change one person’s limits from their row.',
  edit: 'Limits',
  editTitle: (name: string) => `Limits for ${name}`,
  useDefault: 'Use the default limits',
  custom: 'Set limits for this person',
  unlimited: 'No limit',
  emptyMeans: 'Leave a box empty for no limit on it.',
  saved: 'Limits saved.',
  classTitle: 'Invite a class',
  classMeaning:
    'Paste one name per line. Each person gets their own invite link, made with the limits below. Links work once, for 7 days.',
  classNames: 'Names, one per line',
  classMake: (n: number) => (n === 0 ? 'Make links' : `Make ${n} ${n === 1 ? 'link' : 'links'}`),
  classReady: 'Send each person their own link. They are shown only once.',
  copyAll: 'Copy all',
  everyone: 'Everyone’s apps',
  everyoneMeaning:
    'Every account and its apps, with what each uses. Names and states only: nobody’s code, logs or variables.',
  noApps: 'No apps yet.',
  appStates: {
    running: 'Running',
    stopped: 'Stopped',
    failed: 'Failed',
    deploying: 'Deploying',
    new: 'Not deployed yet',
  },
} as const

/** The page behind an invite or password reset link. */
export const linkCopy = {
  inviteTitle: 'Create your account',
  inviteBody: 'Choose a username and a password for this Hangar.',
  resetTitle: (name: string) => `Set a new password for ${name}`,
  resetBody: 'This signs the account out everywhere.',
  invalidTitle: 'This link does not work',
  invalidBody: 'It has expired or was already used. Ask your admin for a new one.',
  create: 'Create account',
  save: 'Set password',
  toSignIn: 'Go to sign in',
  withGithub: 'Continue with GitHub',
  githubBody: 'Your account is made from your GitHub account, and GitHub is connected for deploys.',
  usernameOptional: 'Username (optional with GitHub)',
  orPassword: 'or choose a password',
} as const

export const authCopy = {
  signInTitle: 'Sign in to Hangar',
  username: 'Username',
  password: 'Password',
  signIn: 'Sign in',
  sessionExpired: 'Your session ended. Sign in again.',
  withGithub: 'Sign in with GitHub',
  or: 'or',
  githubWorking: 'Talking to GitHub…',
  githubCancelled: 'GitHub sign-in was cancelled.',
  backToSignIn: 'Back to sign in',
  backToAccount: 'Back to Account',
  unreachableTitle: 'Hangar is not responding',
} as const

/** First-run setup. Plain words only in instructions. */
export const setupCopy = {
  title: 'Set up Hangar',
  intro: 'Four short steps to get Hangar ready. You can change everything later in Settings.',
  steps: {
    account: {
      title: 'Create your account',
      body: 'Enter the setup code the installer printed. It is a one-time code that proves you own this server.',
      codeLabel: 'Setup code',
      codeHelp: 'Lost it? On the server, run: sudo hangar-admin issue-setup-code',
      usernameHelp: '3 to 32 characters: lowercase letters, digits, dots, dashes, underscores',
      passwordHelp: 'At least 10 characters',
      action: 'Create account',
    },
    address: {
      title: 'Confirm the address',
      body: 'Apps get their own address on this network. Hangar uses a free service, sslip.io, that turns any name ending in your server address into that address, so nothing needs configuring.',
      ipLabel: 'Server address',
      ipHelp: 'The address other devices use to reach this server.',
      preview: 'Your apps will be at',
      exampleApp: 'An app called blog',
      publicNote:
        'This address works on your network only. To reach apps from anywhere on your own domain, set up public access later in Settings.',
      action: 'Continue',
    },
    github: {
      title: 'Connect GitHub (optional)',
      body: 'Public repositories work without this. For private ones, create a fine-grained token with read access to Contents and Metadata.',
      tokenLabel: 'GitHub token',
      connectedAs: (login: string) => `Connected to GitHub as ${login}.`,
      createLink: 'Create a token on GitHub',
      action: 'Connect',
      skip: 'Skip for now',
    },
    testFlight: {
      title: 'Try a first deploy',
      body: 'Deploy a small sample site to see the whole process: build, health check, and going live.',
      action: 'Deploy the sample',
      watchLog: 'Watch the build log',
      openIt: 'Open it:',
      skip: 'Skip',
      done: 'Go to the dashboard',
    },
  },
} as const

/** The guide page and the first-visit tour. */
export const guideCopy = {
  title: 'Guide',
  intro: 'How to do everything in Hangar, step by step. Search it, or read it chapter by chapter.',
  showTour: 'Show the tour again',
  searchLabel: 'Search the guide',
  searchPlaceholder: 'Search, like backups or domain',
  resultCount: (n: number) =>
    n === 0 ? 'Nothing found' : `${n}${n === 20 ? '+' : ''} ${n === 1 ? 'place' : 'places'} found`,
  noResults: 'Try fewer words, or another word for the same thing.',
  tourNext: 'Next',
  tourDone: 'Done',
  tourSkip: 'Skip tour',
} as const

export const notFoundCopy = {
  title: 'Page not found',
  body: 'The page you asked for does not exist. It may have moved.',
  action: 'Back to the overview',
} as const

export const errorCopy = {
  port: 'Enter a port from 1 to 65535, or leave it empty.',
  memory: 'Enter a whole number of megabytes from 64 to 65536.',
  network: 'Hangar did not respond. Check that the server is running and reachable.',
  unexpected: 'Hangar could not do that just now. Try again in a moment.',
  timeout: 'Hangar is taking longer than usual to answer.',
  timeoutHint: 'It may still finish. Look again in a moment before trying it a second time.',
  restarting: 'Hangar is restarting or updating. Try again in a few seconds.',
  offline: 'You are offline. Hangar will catch up when your connection is back.',
  reconnecting: 'Lost touch with Hangar. Reconnecting…',
  backOnline: 'Back in touch with Hangar.',
  pageBroke: 'This page ran into a problem',
  pageBrokeHint:
    'Nothing was lost. Reload the page, or go back to the overview. If it keeps happening, the details are in your browser’s console.',
  reload: 'Reload page',
  goHome: 'Go to the overview',
} as const

/** The public site's front page (hangar.benduffaut.com). */
export const landingCopy = {
  title: 'Deploy from GitHub to a computer you own',
  lede: 'Hangar turns a spare laptop, mini PC, or Raspberry Pi into your own Vercel. Push to GitHub and your app builds and goes live on your domain. Install ready-made apps like Jellyfin or Immich next to it. The dashboard stays private to your own devices.',
  install: 'Install Hangar',
  tour: 'Take the tour',
  tourNote: 'Free and open source. The tour runs in your browser with a sample hangar.',
  commandLabel: 'Run this on the computer that will host your apps (Ubuntu or Debian):',
  commandNote: 'It downloads the latest release from GitHub and checks it before anything runs.',
  commandGuide: 'Read the install guide',
  /** The hero: one deploy after another, as the dashboard shows them. */
  demo: {
    label: 'A deploy, from push to live',
    pushed: 'pushed',
    replay: 'Watch again',
    pause: 'Pause',
    play: 'Play',
    legs: ['Download', 'Build', 'Start', 'Check', 'Switch'],
    flights: [
      {
        app: 'portfolio',
        repo: 'you/portfolio',
        commit: 'Add the new case study',
        sha: 'a41c9e2',
        address: 'example.com',
        log: [
          'Fetching a41c9e2 from you/portfolio',
          'Vite detected. npm ci, then npm run build',
          'Starting the new version next to the old one',
          'Answered on port 4173 in 1.2 s',
          'example.com now points to deploy #48',
        ],
      },
      {
        app: 'recipes-api',
        repo: 'you/recipes-api',
        commit: 'Cache search results for a minute',
        sha: '7f03b1d',
        address: 'api.example.com',
        log: [
          'Fetching 7f03b1d from you/recipes-api',
          'Dockerfile found. Building the image',
          'Starting the new version next to the old one',
          'Answered on port 3000 in 0.8 s',
          'api.example.com now points to deploy #112',
        ],
      },
      {
        app: 'blog',
        repo: 'you/blog',
        commit: 'Write up the Lisbon trip',
        sha: 'c58e40a',
        address: 'blog.example.com',
        log: [
          'Fetching c58e40a from you/blog',
          'Astro detected. pnpm install, then pnpm build',
          'Starting the new version next to the old one',
          'Answered on port 4321 in 0.6 s',
          'blog.example.com now points to deploy #31',
        ],
      },
    ],
  },
  features: {
    push: {
      title: 'Push to GitHub, and it goes live',
      body: 'Hangar watches your branch. Each new commit is built on your computer, started next to the running version, checked, and only then switched in. If anything fails, the old version keeps serving and nobody notices.',
      points: [
        'Any repository with a Dockerfile, or Node.js, Vite, Next.js, Astro, Python, Go, and static sites detected for you',
        'Build logs as they happen, and the app’s own output live',
        'Roll back to an earlier version in seconds, without rebuilding',
      ],
      history: 'Recent deploys of portfolio',
    },
    catalog: {
      title: 'Install ready-made apps',
      body: 'A catalog of open-source apps that run well on a home server. Pick one, choose where it keeps its files, and press Install. Hangar tells you when a new version is out.',
      more: (n: number) => `${n} apps in the catalog, and any Docker image if you are the admin.`,
    },
    storage: {
      title: 'Your files stay on your drives',
      body: 'Point apps at folders you already have, like the movies on an external drive. What each app keeps lives on this computer, survives updates and restarts, and is listed so you know what to back up.',
      folders: [
        { name: 'Movies', path: '/srv/media/movies', note: 'Jellyfin reads it' },
        { name: 'Photos', path: '/mnt/hdd/photos', note: 'Immich keeps uploads here' },
        { name: 'Documents', path: '/mnt/hdd/paperless', note: 'Paperless stores scans here' },
      ],
    },
    reach: {
      title: 'Private by default, public when you choose',
      body: 'The dashboard and your apps answer only on your Tailscale network: your phone, your laptop, nobody else. When an app should be on the internet, a free Cloudflare Tunnel carries visitors to it on your own domain, with HTTPS. Your home address stays hidden and no router ports are opened.',
      you: 'Your phone and laptop',
      computer: 'Your Hangar computer',
      world: 'Anyone on the internet',
      tailscale: 'Tailscale',
      tailscaleNote: 'Only your devices',
      cloudflare: 'Cloudflare Tunnel',
      cloudflareNote: 'Only the apps you publish',
      privateAddress: 'hangar.tail1234.ts.net',
      publicAddress: 'portfolio.example.com',
    },
    visitors: {
      title: 'See who visits',
      body: 'Install Umami from the catalog and every public site on your computer is counted: visitors, top pages, and where they came from. It uses no cookies, and the numbers stay with you.',
      reading: 'Visitors to portfolio, last 14 days',
      total: '2,318',
      pages: [
        { path: '/', count: '1,402' },
        { path: '/work/lighthouse', count: '611' },
        { path: '/about', count: '305' },
      ],
      from: 'Most came from news.ycombinator.com',
    },
  },
  stepsTitle: 'From a spare computer to a live app',
  stepsIntro: 'About ten minutes, start to finish.',
  steps: [
    {
      title: 'Get Tailscale',
      body: 'Install the free Tailscale app on your phone or laptop. It is how you, and only you, reach your dashboard from anywhere.',
    },
    {
      title: 'Run one command',
      body: 'On the spare computer, paste the command below. It sets up Docker, Hangar, and Tailscale, and prints your private address.',
    },
    {
      title: 'Open your dashboard',
      body: 'On any of your devices, open that address. Create your account, then connect GitHub.',
    },
    {
      title: 'Deploy a repository',
      body: 'Pick a repository and press Deploy. Every push after that deploys by itself.',
    },
  ],
  needsTitle: 'What your computer needs',
  needs: [
    { label: 'System', value: 'Ubuntu 22.04, 24.04 or 26.04, or Debian 12 or 13' },
    { label: 'Processor', value: '64-bit Intel, AMD, or ARM (a Raspberry Pi 4 or 5 works)' },
    { label: 'Memory', value: '2 GB, more for apps like Immich' },
    { label: 'Disk', value: '10 GB free, plus room for what your apps keep' },
    {
      label: 'Network',
      value: 'An internet connection. Docker and Tailscale are installed for you.',
    },
  ],
  source: 'Source on GitHub',
  docs: 'Guides',
  privacy: 'Privacy',
  license: 'MIT license',
  faqTitle: 'Questions',
  faqMore: 'Something else? The guides cover every step, from installing to sharing with family.',
  faqGuides: 'Open the guides',
  faq: [
    {
      q: 'What does it cost?',
      a: 'Nothing. Hangar is free and open source under the MIT license. Tailscale is free for personal use, and so is a Cloudflare Tunnel. You need a computer that stays on, and a domain if you want public addresses.',
    },
    {
      q: 'Is my dashboard on the internet?',
      a: 'No. It answers only on your Tailscale network, so it is reachable from your own devices and nobody else’s. Only the apps you choose to publish are public.',
    },
    {
      q: 'Do I need an account on this site?',
      a: 'No. This site is the guides and the tour. There are no accounts here, and it never connects to your computer. Your Hangar is entirely yours.',
    },
    {
      q: 'Do I need to open ports on my router?',
      a: 'No. Tailscale and Cloudflare both connect out from your computer, so nothing on your home network is opened.',
    },
    {
      q: 'What can I deploy?',
      a: 'Any repository with a Dockerfile, or a common framework Hangar can detect: Node.js, Vite, Next.js, Astro, Python, Go, static sites, and more. Or an app from the catalog. One computer can run many apps.',
    },
    {
      q: 'Can my family or team use it?',
      a: 'Yes. Invite people from the dashboard. Each person sees only their own apps, and reaches the dashboard through your Tailscale network once you share it with them.',
    },
    {
      q: 'What if my computer is off?',
      a: 'Your apps go offline until it is back: they run on it. Hangar starts them again by itself after a restart. A mini PC or an old laptop on a shelf is ideal.',
    },
    {
      q: 'Why not rent a server instead?',
      a: 'You can, and for a busy site you probably should. Hangar is for the computer you already have: no monthly bill, your photos and files stay at home, and apps like Jellyfin can read the drives plugged into it. Your apps are only as available as that computer and your home internet.',
    },
  ],
  closer: 'Your computer, your apps, your data.',
  closerNote: 'Free and open source.',
} as const

/** The tour on the public site: the real dashboard with a sample hangar, in the browser only. */
export const demoCopy = {
  start: 'Take the tour',
  startHint: 'No install needed',
  banner:
    'This is a sample hangar running in your browser. Nothing here is real, and nothing is saved.',
  bannerShort: 'Sample hangar',
  bannerAction: 'Install Hangar',
  bannerLeave: 'Leave the tour',
  promptTitle: 'Ready to run your own?',
  promptAction: (what: string) =>
    `To ${what}, install Hangar on a computer of your own. It is free, and takes about 10 minutes.`,
  promptTourDone:
    'That is the whole tour. Install Hangar on a spare computer and this dashboard is yours: private to your devices, with your apps on your own domain.',
  promptSteps: [
    'Install Tailscale on your phone or laptop, so you can reach your dashboard from anywhere.',
    'Run one command on a spare computer with Ubuntu or Debian.',
    'Open your private dashboard and deploy a repository.',
  ],
  promptInstall: 'Read the install guide',
  promptHow: 'How it works',
  promptKeepLooking: 'Keep exploring',
  /**
   * The guided tour of the sample hangar, page by page. `route` is where the step happens (a
   * dashboard route name and its params); `target` is a `data-tour` mark on that page to light up.
   * Without a target the card sits at the side and leaves the page in view.
   */
  tour: [
    {
      route: { name: 'home' },
      target: 'deck',
      title: 'Server at a glance',
      body: 'This is the dashboard of a sample Hangar on a laptop called thinkpad: live readings from the computer, and how its deploys went over the last two weeks.',
    },
    {
      route: { name: 'home' },
      target: 'departures',
      title: 'Deploys in progress',
      body: 'Deploys under way move along this route, from waiting to building to live. In this sample a new one takes off every minute or so.',
    },
    {
      route: { name: 'home' },
      target: 'projects',
      title: 'Your apps',
      body: 'One row per app: its status, its address and when it last deployed. Apps that need you come first. Open an app to see its commit and recent deploys.',
    },
    {
      route: { name: 'project', params: { name: 'portfolio', tab: 'visitors' } },
      title: 'One app up close',
      body: 'Every app has its own page: its deploys and build logs, its live output, its settings, and for a public site, who visits. These numbers come from Umami, installed from the catalog.',
    },
    {
      route: { name: 'apps' },
      title: 'Ready-made apps',
      body: 'Jellyfin, Immich, Vaultwarden, Home Assistant, and more, set up to run well at home. Pick one, choose where it keeps its files, and press Install.',
    },
    {
      route: { name: 'settings', params: { section: 'public' } },
      title: 'Public addresses',
      body: 'Connect a free Cloudflare Tunnel and add your domain here. Every app stays private to your devices until you give it a public address.',
    },
    {
      route: { name: 'home' },
      target: 'publish',
      title: 'Deploy a repository',
      body: 'Pick any of your GitHub repositories and Hangar builds it on this computer and gives it an address. That is the tour. Look around as much as you like.',
    },
  ],
  tourBack: 'Back',
  tourProgress: (n: number, total: number) => `Step ${n} of ${total}`,
  tourResume: (n: number, total: number) => `Resume the tour (${n} of ${total})`,
  tourRestart: 'Start the tour',
  tourKeys: 'Arrow keys move between steps. Escape closes the tour.',
  /** What a visitor tried to do, by endpoint; anything else is "do that". */
  actions: {
    createProject: 'deploy an app',
    deployProject: 'deploy',
    rollbackDeployment: 'roll back',
    cancelDeployment: 'cancel a deploy',
    startProject: 'start an app',
    stopProject: 'stop an app',
    restartProject: 'restart an app',
    deleteProject: 'delete an app',
    updateProject: 'change an app',
    replaceEnv: 'save environment variables',
    updateSettings: 'change settings',
    setTunnelToken: 'put your apps on the internet',
    setGithubToken: 'connect GitHub',
    githubStart: 'connect GitHub',
    githubAppManifest: 'set up sign in with GitHub',
    createInvite: 'invite someone',
    changePassword: 'change your password',
    setFirstPassword: 'set a password',
    signOutEverywhere: 'manage your sessions',
    deleteAccount: 'delete an account',
  } as Record<string, string>,
  fallbackAction: 'do that',
} as const

/** The dashboard's private address on the owner's Tailscale network (D40). */
export const privateCopy = {
  title: 'Your private address',
  description:
    'Open the dashboard from any of your devices with Tailscale: your phone, laptop, or tablet. Nobody else can reach it.',
  label: 'private address',
  devices:
    'On another device: install Tailscale, sign in with the same account, then open this address. Bookmark it, or add it to your home screen.',
  missing:
    'Hangar was installed without Tailscale, so the dashboard answers only on your local network. To reach it from anywhere, run sudo hangar-tailscale on the server.',
} as const

/** First steps after signing in. */
export const startCopy = {
  title: 'Get set up',
  subtitle: 'A few short steps to your first app. Each one checks itself off as you go.',
  done: 'Done',
  next: 'Up next',
  optional: 'Optional',
  allDone: 'All set. Your hangar is ready.',
  publishNext: 'Add another app',
  progress: (total: number) => `of ${total} steps done`,
  steps: {
    devices: {
      title: 'Open Hangar on your other devices',
      body: 'This dashboard is private: it answers only on your own Tailscale network, from anywhere. Nobody else can reach it, not even the sign-in page.',
      label: 'private address',
      how: [
        'Install Tailscale on your phone or laptop (tailscale.com/download).',
        'Sign in with the same Tailscale account you used for this server.',
        'Open the address above. Bookmark it, or add it to your home screen.',
      ],
      noTailscale:
        'Hangar was installed without Tailscale, so this dashboard answers only on your local network. Run sudo hangar-tailscale on the server to reach it from anywhere.',
    },
    firstApp: {
      title: 'Install your first app',
      body: 'Pick a ready-made app, like Jellyfin for films or Immich for photos. Hangar downloads it, sets it up, and gives it an address on your network.',
      action: 'Browse apps',
      orPublish: 'Or deploy your own code',
      ok: 'Your first app is on this server.',
    },
    internet: {
      title: 'Put apps on the internet',
      body: 'Apps already work on your home network. To reach them from anywhere, connect a free Cloudflare Tunnel and add a domain on your Cloudflare account.',
      action: 'Open Public access',
      skip: 'Apps still answer on your network without it.',
    },
    github: {
      title: 'Connect GitHub',
      body: 'Only needed to deploy your own code. Hangar uses the connection to list your repositories and download the ones you deploy.',
      action: 'Connect with GitHub',
      tokenInstead: 'GitHub sign-in is not set up here. Add a token under Account instead.',
      toAccount: 'Open Account',
    },
    repos: {
      title: 'Choose repositories',
      body: 'Pick which of your repositories Hangar may see. You can change this at any time on GitHub.',
      action: 'Choose on GitHub',
      check: 'Check again',
      needsGithub: 'Connect GitHub first, then come back here.',
      found: (n: number) => `${n} ${n === 1 ? 'repository' : 'repositories'} ready to deploy.`,
    },
  },
} as const

export const publishCopy = {
  title: 'Deploy from GitHub',
  subtitle: (server: string) => `Pick a repository to build and run on ${server}.`,
  search: 'Find a repository',
  publish: 'Deploy',
  publishing: 'Deploying…',
  open: 'Open',
  private: 'Private',
  updated: (when: string) => `Pushed ${when}`,
  empty: 'No repositories yet. Choose which ones Hangar may see on GitHub.',
  noMatch: 'No repository matches that.',
  chooseRepos: 'Choose repositories on GitHub',
  notConnected: 'Connect GitHub first to see your repositories.',
  connect: 'Connect GitHub',
  advanced: 'More options',
  published: (name: string) => `Deploying ${name}. Watch it build.`,
  ready: 'Ready to deploy',
  running: 'Already on this server',
  how: {
    title: 'What deploying does',
    steps: [
      'Hangar reads the repository and works out how to build it, like a Node, Python, or static site.',
      'It builds the default branch on this server and starts it. You watch the build as it runs.',
      'The app gets its own address, and every push to the branch deploys again.',
    ],
  },
  byHand: 'Set up an app by hand',
  byHandBody: 'Any Git address, another branch, or a ready-made image.',
} as const

export const settingsCopy = {
  title: 'Settings',
  subtitle: (server: string) =>
    `For ${server}: its address, public access, and the machine itself.`,
  sections: {
    network: { label: 'Network', description: 'How devices at home reach this server.' },
    public: { label: 'Public access', description: 'Your domains, through a Cloudflare Tunnel.' },
    storage: { label: 'Storage', description: 'Folders apps may use, and the data they keep.' },
    backups: {
      label: 'Backups',
      description: 'Nightly copies of every app’s data, off-site if you like.',
    },
    visitors: { label: 'Visitors', description: 'Who opens your public sites, counted by Umami.' },
    system: { label: 'System', description: 'The machine and the Hangar running on it.' },
    config: {
      label: 'Configuration',
      description: 'hangar.yml: the whole server as one file you can read, edit and apply.',
    },
    claude: {
      label: 'Claude Code',
      description:
        'Let Claude Code on your computers look at this server, and manage it if you allow it.',
    },
  },
} as const

/** Settings → Claude Code: access keys and what they were used for (D100). */
export const mcpCopy = {
  offTitle: 'Connect Claude Code',
  offBody:
    'Claude Code on your Mac or PC can look at your apps, their logs and deploys, metrics and hangar.yml, over Tailscale, and manage them if you let it. It is off until you turn it on.',
  turnOn: 'Turn it on',
  keysTitle: 'Access keys',
  keysBody:
    'Each computer signs in with a key of its own, and sees the apps you see. A new key can only read, until you let it do more.',
  name: 'Name',
  lasts: 'Lasts',
  days: (days: number) => `${days} days`,
  make: 'Make a key',
  madeTitle: (name: string) => `The key ${name} is ready`,
  command: 'the command with the key',
  madeBody:
    'Run this command once in a terminal on that computer. It holds the key, and Hangar cannot show it again.',
  noKeys: 'No keys yet.',
  permissions: {
    read: 'Reads',
    manage: 'Manages apps and settings',
    terminal: 'Uses terminals',
    desktop: 'Uses the desktop',
  },
  grants: {
    manage: {
      give: 'Let it manage apps',
      take: 'Stop managing apps',
      title: (name: string) => `Let ${name} manage apps and settings?`,
      body: 'Claude Code can then deploy, start, stop, restart, roll back and install apps, queue and cancel jobs on your computers, ignore security findings, and change hangar.yml. That includes code that runs with your apps’ secrets. It cannot delete apps or storage, restore backups, or touch accounts and keys.',
    },
    terminal: {
      give: 'Let it use terminals',
      take: 'Stop using terminals',
      title: (name: string) => `Let ${name} use the terminals on your computers?`,
      body: 'Claude Code can then run any command on every computer whose terminal is on, as your own account there: read, change and delete your files, and use whatever is signed in. If this server has a terminal under Computers, that includes the server. Hangar does not ask again each time.',
    },
  },
  reconnect: (name: string) =>
    `Saved. In Claude Code on ${name}, type /mcp and reconnect hangar to see the change.`,
  actsAs: (username: string) => `Acts as ${username}`,
  expires: (date: string) => `until ${date}`,
  expired: 'expired',
  used: (when: string) => `used ${when}`,
  neverUsed: 'never used',
  revoke: 'Revoke',
  revokeTitle: (name: string) => `Revoke ${name}?`,
  revokeBody: 'Claude Code on that computer loses its connection to Hangar at once.',
  callsTitle: 'What Claude Code did',
  callsBody: 'The last 100 things it asked for, kept for 30 days. The answers are not kept.',
  noCalls: 'Nothing yet.',
  callStatuses: { running: 'Not finished', ok: 'Done', failed: 'Failed' },
} as const

/** Settings → Configuration: hangar.yml in the browser. */
export const newProjectCopy = {
  envNotSaved: 'The app was created, but its variables were not saved. Add them here.',
} as const

export const unsavedCopy = {
  env: {
    title: 'Leave without saving?',
    body: 'Your changes to the variables are not saved yet.',
    action: 'Leave without saving',
    danger: true,
  },
} as const

export const configEditorCopy = {
  intro:
    'Everything on this page and the rest of Settings is also written here, in one file. Edit it, look at what would change, then apply it. Anything you change elsewhere in Hangar shows up here within a second.',
  where: (path: string) => `On the server: ${path}`,
  unavailable:
    'Hangar cannot write hangar.yml on this server, so editing it is off. The folder is missing or read-only.',
  unavailableHint: 'Running Hangar’s installer again creates it.',
  none: 'Hangar writes the first hangar.yml within a few seconds of starting. Reload this page in a moment.',
  pending:
    'The file on the server has an edit that is not applied yet, or was not applied in full. What you see is that edit; saving here applies it.',
  editorLabel: 'hangar.yml',
  checking: 'Checking…',
  valid: 'The file is valid.',
  unchanged: 'Nothing has changed yet.',
  noChanges: 'Valid. Saving would change nothing on the server.',
  willChange: (n: number) => `Saving would make ${n} ${n === 1 ? 'change' : 'changes'}:`,
  problems: (n: number) => `${n} ${n === 1 ? 'problem' : 'problems'} to fix before saving:`,
  line: (n: number) => `Line ${n}`,
  goToLine: (n: number) => `Go to line ${n}`,
  warnings: 'Saving is allowed, but look at these first:',
  save: 'Save and apply',
  saved: 'Applied',
  savedToast: 'hangar.yml applied',
  savedNothing: 'Saved. Nothing needed to change.',
  failures: 'Saved, but some steps did not finish:',
  refused: 'These edits cannot be made here, so the file was put back for them:',
  savedInPart: 'Not everything was applied',
  undo: 'Undo my edits',
  download: 'Download',
  reload: 'Load the latest',
  conflict:
    'Someone (or something) changed hangar.yml while you were editing. Your edit is still here: copy it, load the latest, and make it again.',
  historyTitle: 'What was applied',
  historyDescription:
    'The last 20 changes to hangar.yml, from here, the file, the command line or the rest of Hangar.',
  historyEmpty: 'Nothing has been applied from hangar.yml yet.',
  noChangeLines: 'No changes',
  notApplied: 'Not applied in full',
  sources: {
    file: 'Edited on the server',
    dashboard: 'Changed in Hangar',
    cli: 'hangar config apply',
    export: 'Written by Hangar',
    editor: 'Saved here',
    mcp: 'Changed by Claude Code',
  },
  leave: {
    title: 'Leave without saving?',
    body: 'Your edits to hangar.yml are not saved yet.',
    action: 'Leave without saving',
    danger: true,
  },
  guide: 'What each setting does',
} as const

/** The home screen's top: the chosen server's live readings and the week's numbers. */
export const deckCopy = {
  readings: { cpu: 'CPU', memory: 'Memory', disk: 'Disk', uptime: 'Up for' },
  waiting: 'Reading…',
  stats: {
    live: 'Apps live',
    deploys: 'Deploys, 7 days',
    success: 'Success rate',
    median: 'Typical deploy',
    noData: 'No deploys yet',
  },
  history: 'Deploys per day, last 14 days',
  offline: 'This server is offline. What you see may be out of date.',
} as const

/** The public site's privacy page. Plain words, no puns. */
export const legalCopy = {
  updated: 'Last updated November 17, 2026',
  back: 'Back to Hangar',
  privacy: {
    title: 'Privacy',
    sections: [
      {
        heading: 'This site',
        body: 'hangar.benduffaut.com is a static website: the guides and the tour. It is hosted with Hangar itself. It has no accounts, no cookies, no analytics, and no database. The tour runs entirely in your browser with sample data.',
      },
      {
        heading: 'Your Hangar',
        body: 'Hangar runs on your own computer. Your account, code, builds, apps, logs, and settings stay there. Nothing is sent to this site or to its author, ever.',
      },
      {
        heading: 'Other services',
        body: 'Cloudflare carries traffic to this site and keeps its own logs. The install command and the installer download Hangar from GitHub, Docker from Docker, and Tailscale from Tailscale. GitHub, Tailscale, and Cloudflare handle what you connect to them under their own privacy policies.',
      },
      {
        heading: 'Questions',
        body: 'Open an issue at github.com/bduffaut/Hangar.',
      },
    ],
  },
} as const

/** Alerts (D66): the bell, the list, and where they are sent. */
export const alertsCopy = {
  title: 'Alerts',
  /** Read after the count and Alerts on the button, so its name starts with what it shows. */
  unreadSuffix: ', new',
  none: 'Nothing to report. Failed deploys, failed jobs, apps that go down, and a filling disk show up here.',
  markRead: 'Mark all read',
  openApp: 'Open app',
  kinds: {
    deploy_failed: 'A deploy failed',
    job_failed: 'A scheduled job failed',
    app_down: 'An app went down',
    app_recovered: 'An app is back up',
    disk_nearly_full: 'The disk is nearly full',
    temperature_high: 'The computer is running hot',
    backup_failed: 'A backup did not finish',
    config_invalid: 'hangar.yml could not be applied',
    security_finding: 'Security found something',
  },
  adminOnly: 'Admins only',
  settingsTitle: 'Where alerts go',
  settingsMeaning:
    'Alerts always show under the bell. Add a link to also get them on your phone or in a chat.',
  channelsNone: 'Only in the dashboard for now.',
  add: 'Add a channel',
  link: 'Link or email',
  linkHelp:
    'An email address, an ntfy topic (like https://ntfy.sh/your-topic), a Discord or Slack webhook, or any address that takes a JSON post.',
  emailNotReady: 'Email needs a mail server first. An admin can add one in Settings, under System.',
  name: 'Name',
  kind: {
    ntfy: 'ntfy',
    discord: 'Discord',
    slack: 'Slack',
    webhook: 'Webhook',
    email: 'Email',
  },
  sends: 'Send these',
  test: 'Send a test',
  testSent: 'Sent. Check that it arrived.',
  save: 'Save',
  saved: 'Alert settings saved',
  remove: 'Remove',
  on: 'On',
  quietTitle: 'Quiet hours',
  quietMeaning:
    'Alerts wait during these hours and arrive together when they end. They still show under the bell.',
  quietFrom: 'From',
  quietTo: 'Until',
  quietZone: (zone: string) => `In ${zone}.`,
} as const

/** The mail server alert emails go through (D69). */
export const mailCopy = {
  title: 'Email',
  meaning:
    'The mail server Hangar sends alert emails through. Once it is set, anyone can add an email address under Account, in Where alerts go.',
  none: 'No mail server yet. Alerts still reach the dashboard and any links people added.',
  add: 'Add a mail server',
  host: 'Mail server',
  hostHelp: 'Your provider’s SMTP server, like smtp.fastmail.com or smtp.gmail.com.',
  port: 'Port',
  security: 'Connection',
  securities: { tls: 'TLS', starttls: 'STARTTLS', none: 'Plain' },
  securityHelp:
    'TLS on 465 and STARTTLS on 587 are both encrypted. Plain is only for a relay on your own network.',
  username: 'User name',
  password: 'Password',
  passwordKept: 'Leave empty to keep the saved password.',
  passwordHelp: 'Most providers want an app password here, not the one you sign in with.',
  from: 'Send from',
  fromHelp: 'The address alerts come from, like Hangar <hangar@example.com>.',
  save: 'Save',
  saved: 'Mail server saved',
  remove: 'Remove',
  removed: 'Mail server removed',
  testHint: 'To check it, add your email under Account, in Where alerts go, and send a test.',
} as const

/** The computer's storage and its other containers (phase 5). */
export const computerCopy = {
  storageTitle: 'Where the disk goes',
  storageMeaning: 'The disk Hangar runs on, and what fills it.',
  disk: 'Disk',
  free: (bytes: string) => `${bytes} free`,
  nearlyFull: 'The disk is nearly full. Remove old data or app images, or add a drive.',
  images: 'App images',
  apps: 'App data',
  appsNone: 'No app keeps data yet.',
  measuring: 'Measuring…',
  volumes: (n: number) => `${n} ${n === 1 ? 'volume' : 'volumes'}`,
  libraries: 'Libraries',
  librariesMeaning: 'How full the drive under each library is.',
  unreadable: 'Could not read',
  othersTitle: 'Other containers',
  othersMeaning:
    'Containers on this computer that Hangar did not start. Hangar only shows them; manage them where they came from.',
  othersNone: 'None. Everything running in Docker here is Hangar’s.',
  running: 'Running',
  stopped: 'Stopped',
} as const

/** Moving an app to another Hangar (D71). */
export const moveCopy = {
  exportTitle: 'Move to another Hangar',
  exportMeaning:
    'Hangar puts this app’s settings, env vars, jobs, and kept folders into one file, locked with a passphrase you choose. Bring that file into the other Hangar under Apps.',
  passphrase: 'Passphrase',
  passphraseHelp:
    'You type it again on the other Hangar. Hangar cannot open the file without it, so keep it somewhere safe.',
  pauseNote: 'The app pauses for a moment while each folder is copied.',
  make: 'Make the file',
  making: 'Copying the app into one file…',
  ready: (size: string) => `The file is ready (${size}). It downloads once, within 30 minutes.`,
  download: 'Download',
  importTitle: 'Bring in an app',
  importMeaning:
    'Pick a .hangar file made on another Hangar. This Hangar checks the whole file first, then makes the app with its kept folders and starts it.',
  file: 'App file',
  name: 'Name here',
  nameHelp: 'Leave empty to keep the name it had.',
  bringIn: 'Bring it in',
  bringing: 'Checking the file and making the app…',
  done: (name: string) => `${name} is here and starting.`,
} as const

/** Starter templates (D72). */
export const starterCopy = {
  title: 'Start something new',
  meaning: 'Hangar makes a repository in your GitHub with a small working app, and deploys it.',
  dialogTitle: (name: string) => `New ${name} app`,
  repoName: 'Repository name',
  repoHelp: 'Made in your own GitHub account. The app on Hangar takes the same name.',
  private: 'Private repository',
  privateHelp: 'Only you can see the code. The app itself is reachable as usual.',
  make: 'Make and deploy',
  making: 'Making the repository…',
  cancel: 'Cancel',
  made: (name: string) => `${name} is on GitHub and building now.`,
} as const

/** The help panel beside each page (D94): the page's own short help, and the tutorials. */
export const helpCopy = {
  info: 'Info',
  infoLabel: (page: string) => `Info about ${page}`,
  open: 'Help',
  close: 'Close help',
  readMore: 'Read more in the Guide',
  noTopic: 'This page has no help of its own. The Guide covers everything.',
  tutorials: 'Tutorials',
  tutorialsIntro: 'Short walkthroughs of common tasks. Tick each step as you go.',
  allTutorials: 'All tutorials',
  pageHelp: 'Help for this page',
  go: 'Go there',
  progress: (done: number, total: number) => `${done} of ${total} done`,
  finished: 'Done. Nice work.',
  startOver: 'Start over',
} as const

export interface TutorialStep {
  text: string
  /** A route name, and its params, where this step happens. */
  to?: { name: string; params?: Record<string, string> }
}

export interface Tutorial {
  id: string
  title: string
  body: string
  admin?: boolean
  steps: TutorialStep[]
}

/** Short walkthroughs in the help panel. They replace the first-visit tour on a real server. */
export const tutorials: Tutorial[] = [
  {
    id: 'first-app',
    title: 'Deploy your first app',
    body: 'Build one of your GitHub repositories here and give it an address.',
    steps: [
      { text: 'Connect GitHub in your account.', to: { name: 'account' } },
      { text: 'Open Add an app and choose Deploy from GitHub.', to: { name: 'add' } },
      { text: 'Pick a repository and press Deploy.', to: { name: 'publish' } },
      { text: 'Watch the build log until the status says Live.' },
      { text: 'Open the app at its address.', to: { name: 'projects' } },
    ],
  },
  {
    id: 'install-app',
    title: 'Install a ready-made app',
    body: 'Set up an app like Jellyfin or Immich in one step.',
    steps: [
      { text: 'Open the App catalog.', to: { name: 'apps' } },
      { text: 'Choose an app and read what it needs.' },
      { text: 'Press Install, and wait for Live.' },
      { text: 'Open it from Your apps.', to: { name: 'projects' } },
    ],
  },
  {
    id: 'failed-deploy',
    title: 'Find out why a deploy failed',
    body: 'Read the build log and the app’s own output.',
    steps: [
      { text: 'Open Your apps and select the app marked Failed.', to: { name: 'projects' } },
      { text: 'Open the Deploys tab and select the failed deploy.' },
      { text: 'Read the last lines of the build log. They usually say why.' },
      { text: 'If it built but stopped, open the Logs tab for what the app printed.' },
      { text: 'Fix the cause, then press Deploy now.' },
    ],
  },
  {
    id: 'backups',
    title: 'Turn on nightly backups',
    body: 'Copy every app’s data somewhere safe each night.',
    admin: true,
    steps: [
      {
        text: 'Open Settings, then Backups.',
        to: { name: 'settings', params: { section: 'backups' } },
      },
      { text: 'Set the time, and how many copies to keep.' },
      { text: 'Under Where they go, pick a drive, S3 or another computer.' },
      { text: 'Press Save, then Back up now to check it works.' },
      { text: 'Press Show the recovery password and keep it somewhere safe.' },
    ],
  },
  {
    id: 'invite',
    title: 'Invite someone',
    body: 'Give a friend or teammate their own account.',
    admin: true,
    steps: [
      { text: 'Open People.', to: { name: 'users' } },
      { text: 'Type who it is for and press Create invite link.' },
      { text: 'Send them the link. It works once, for 7 days.' },
    ],
  },
  {
    id: 'add-computer',
    title: 'Add a computer',
    body: 'Let a PC run work for the server while nobody is using it.',
    admin: true,
    steps: [
      { text: 'Open Computers.', to: { name: 'cluster' } },
      { text: 'Press Add a computer and follow its steps on the PC.' },
      { text: 'Wait until the computer says it is ready.' },
    ],
  },
]
