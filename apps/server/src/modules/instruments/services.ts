// Instruments' background services (D81): Prometheus and node-exporter, run through the runtime on
// a network of their own that only core joins. Neither publishes a port; core is the only thing
// that asks Prometheus anything.
import { durationSeconds } from '@hangar/shared/config'
import { createHash } from 'node:crypto'
import { stringify } from 'yaml'
import type { Ctx } from '../../context.ts'
import type { WorkloadSpec } from '../../core/runtime/types.ts'
import type { ModuleService } from '../../core/modules/types.ts'
import { SCRAPE_PATH, scrapeToken } from './exporter.ts'
import type { InstrumentsSettings } from './settings.ts'

export const MODULE_ID = 'instruments'
export const NETWORK = 'hangar-instruments'
export const PROMETHEUS = 'hangar-instruments-prometheus'
export const NODE_EXPORTER = 'hangar-instruments-node'
export const PROMETHEUS_VOLUME = 'hangar-instruments-data'
export const PROMETHEUS_PORT = 9090
const NODE_EXPORTER_PORT = 9100

// Pinned by digest (the multi-architecture index), like every image Hangar runs.
export const PROMETHEUS_IMAGE =
  'prom/prometheus:v3.17.0@sha256:a6f2ddb4d32d78318cb4b13444db5bc15121785be19b74599ae1067a9a20761c'
export const NODE_EXPORTER_IMAGE =
  'prom/node-exporter:v1.13.1@sha256:7296504d4ada44b7d7ab4431e27e9f9900d8488f8d55842f4b12ae2704e16dfe'

export const prometheusUrl = () => `http://${PROMETHEUS}:${PROMETHEUS_PORT}`

/** Where Prometheus reaches core: its name and port on the module network. */
export function coreTarget(coreUrl: string) {
  const url = new URL(coreUrl)
  return { host: url.hostname, port: url.port || (url.protocol === 'https:' ? '443' : '80') }
}

/** Prometheus's whole configuration, written by core so nothing on disk can drift from it. */
export function prometheusConfig(
  settings: InstrumentsSettings,
  core: { host: string; port: string },
  token: string,
): string {
  return stringify({
    global: { scrape_interval: settings.scrapeInterval, evaluation_interval: '1m' },
    scrape_configs: [
      {
        job_name: 'node',
        static_configs: [{ targets: [`${NODE_EXPORTER}:${NODE_EXPORTER_PORT}`] }],
      },
      {
        job_name: 'hangar',
        metrics_path: SCRAPE_PATH,
        // Reading every app takes a moment; never more often than this.
        scrape_interval:
          durationSeconds(settings.scrapeInterval) < 15 ? '15s' : settings.scrapeInterval,
        authorization: { type: 'Bearer', credentials: token },
        static_configs: [{ targets: [`${core.host}:${core.port}`] }],
      },
    ],
  })
}

const fingerprintOf = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16)

export function prometheusSpec(
  settings: InstrumentsSettings,
  core: { host: string; port: string },
  token: string,
): WorkloadSpec {
  const config = prometheusConfig(settings, core, token)
  const spec: WorkloadSpec = {
    name: PROMETHEUS,
    kind: 'module',
    image: PROMETHEUS_IMAGE,
    // The image's shell writes the configuration from the environment, then becomes Prometheus.
    entrypoint: ['/bin/sh', '-c'],
    command: [
      'printf "%s" "$HANGAR_PROMETHEUS_CONFIG" > /prometheus/prometheus.yml && exec /bin/prometheus ' +
        '--config.file=/prometheus/prometheus.yml --storage.tsdb.path=/prometheus ' +
        `--storage.tsdb.retention.time=${settings.retention} --web.listen-address=:${PROMETHEUS_PORT}`,
    ],
    env: { HANGAR_PROMETHEUS_CONFIG: config },
    owner: { module: MODULE_ID, service: 'prometheus' },
    resources: { memoryMb: 512, cpus: 1 },
    restart: 'unless-stopped',
    network: NETWORK,
    mounts: [{ type: 'volume', source: PROMETHEUS_VOLUME, target: '/prometheus', readOnly: false }],
    healthCheck: {
      command: `wget -q -O /dev/null http://127.0.0.1:${PROMETHEUS_PORT}/-/ready`,
      intervalSeconds: 30,
      timeoutSeconds: 5,
      retries: 3,
      startSeconds: 60,
    },
  }
  return { ...spec, fingerprint: fingerprintOf(spec) }
}

export function nodeExporterSpec(): WorkloadSpec {
  const spec: WorkloadSpec = {
    name: NODE_EXPORTER,
    kind: 'module',
    image: NODE_EXPORTER_IMAGE,
    command: [
      '--path.procfs=/host/proc',
      '--path.sysfs=/host/sys',
      '--path.rootfs=/host/root',
      '--collector.filesystem.mount-points-exclude=^/(dev|proc|sys|run|var/lib/docker/.+)($|/)',
      `--web.listen-address=:${NODE_EXPORTER_PORT}`,
    ],
    env: {},
    owner: { module: MODULE_ID, service: 'node-exporter' },
    resources: { memoryMb: 64, cpus: 0.25 },
    restart: 'unless-stopped',
    network: NETWORK,
    // Read-only views of the computer, which node-exporter reads as its unprivileged user.
    mounts: [
      { type: 'bind', source: '/proc', target: '/host/proc', readOnly: true },
      { type: 'bind', source: '/sys', target: '/host/sys', readOnly: true },
      { type: 'bind', source: '/', target: '/host/root', readOnly: true },
    ],
  }
  return { ...spec, fingerprint: fingerprintOf(spec) }
}

/** Deploys `spec` unless the same one already runs. */
async function converge(ctx: Ctx, spec: WorkloadSpec): Promise<void> {
  const status = await ctx.runtime.inspect(spec.name)
  if (status?.running && status.fingerprint === spec.fingerprint) return
  await ctx.docker.ensureImage(spec.image)
  await ctx.runtime.deploy(spec)
}

async function ensureNetwork(ctx: Ctx): Promise<void> {
  await ctx.docker.ensureModuleNetwork(NETWORK, MODULE_ID, [coreTarget(ctx.config.coreUrl).host])
}

const running = async (ctx: Ctx, name: string) =>
  (await ctx.runtime.inspect(name))?.running ?? false

export const nodeExporterService: ModuleService<InstrumentsSettings> = {
  name: 'node-exporter',
  async ensure(ctx) {
    await ensureNetwork(ctx)
    await converge(ctx, nodeExporterSpec())
  },
  async stop(ctx) {
    await ctx.runtime.remove(NODE_EXPORTER, 10)
  },
  running: (ctx) => running(ctx, NODE_EXPORTER),
}

export const prometheusService: ModuleService<InstrumentsSettings> = {
  name: 'prometheus',
  async ensure(ctx, settings) {
    await ensureNetwork(ctx)
    const spec = prometheusSpec(
      settings,
      coreTarget(ctx.config.coreUrl),
      scrapeToken(ctx.config.instanceKey),
    )
    await converge(ctx, spec)
  },
  // The history volume stays: turning Instruments back on keeps the readings it had.
  async stop(ctx) {
    await ctx.runtime.remove(PROMETHEUS, 10)
  },
  running: (ctx) => running(ctx, PROMETHEUS),
}
