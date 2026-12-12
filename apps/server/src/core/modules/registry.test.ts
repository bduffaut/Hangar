import Fastify from 'fastify'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import type { Ctx } from '../../context.ts'
import { UserError } from '../../errors.ts'
import type { Http } from '../../http/server.ts'
import { createModuleRegistry, resolveModuleState } from './registry.ts'
import { defineModule, type ModuleService } from './types.ts'

const stored: { modules: Record<string, Record<string, unknown>> } = { modules: {} }
vi.mock('../../modules/settings/repo.ts', () => ({
  getSettings: async () => ({ modules: structuredClone(stored.modules) }),
}))

const ctx = { db: {}, log: { warn: vi.fn(), info: vi.fn() } } as unknown as Ctx

function fakeService(name = 'collector') {
  const calls: string[] = []
  let up = false
  const service: ModuleService<{ retention: string }> & { calls: string[]; fail: boolean } = {
    name,
    calls,
    fail: false,
    async ensure(_ctx, settings) {
      if (this.fail) throw new Error('no')
      calls.push(`ensure ${settings.retention}`)
      up = true
    },
    async stop() {
      calls.push('stop')
      up = false
    },
    async running() {
      return up
    },
  }
  return service
}

function gauges(service = fakeService(), defaultEnabled = false) {
  return defineModule({
    id: 'gauges',
    name: 'Gauges',
    description: 'Dials',
    settings: z.object({ retention: z.string().default('15d') }),
    defaultEnabled,
    services: [service],
    pages: [{ path: '/m/gauges', title: 'Gauges', icon: 'chart' }],
    routes(http) {
      http.app.get('/api/m/gauges/reading', async () => ({ value: 42 }))
    },
  })
}

beforeEach(() => {
  stored.modules = {}
})

describe('resolveModuleState', () => {
  const module = gauges()
  it('uses the default when hangar.yml does not mention the module', () => {
    expect(resolveModuleState(module, undefined)).toEqual({
      enabled: false,
      settings: { retention: '15d' },
    })
    expect(resolveModuleState(gauges(fakeService(), true), undefined).enabled).toBe(true)
  })
  it('treats a listed module with no enabled as on', () => {
    expect(resolveModuleState(module, { retention: '30d' })).toEqual({
      enabled: true,
      settings: { retention: '30d' },
    })
  })
  it('falls back to defaults for settings that no longer validate', () => {
    const warn = vi.fn()
    expect(resolveModuleState(module, { enabled: true, retention: 7 }, warn).settings).toEqual({
      retention: '15d',
    })
    expect(warn).toHaveBeenCalled()
  })
})

describe('reconcile', () => {
  it('starts services when turned on, stops them when off, and does nothing in between', async () => {
    const service = fakeService()
    const registry = createModuleRegistry(ctx, [gauges(service)])
    await registry.reconcile()
    expect(service.calls).toEqual(['stop'])
    stored.modules = { gauges: { enabled: true } }
    await registry.reconcile()
    await registry.reconcile()
    expect(service.calls).toEqual(['stop', 'ensure 15d'])
    stored.modules = { gauges: { enabled: true, retention: '30d' } }
    await registry.reconcile()
    expect(service.calls.at(-1)).toBe('ensure 30d')
    stored.modules = { gauges: { enabled: false, retention: '30d' } }
    await registry.reconcile()
    expect(service.calls.at(-1)).toBe('stop')
  })

  it('tries a failed service again on the next pass', async () => {
    const service = fakeService()
    service.fail = true
    stored.modules = { gauges: {} }
    const registry = createModuleRegistry(ctx, [gauges(service)])
    await registry.reconcile()
    expect(service.calls).toEqual([])
    service.fail = false
    await registry.reconcile()
    expect(service.calls).toEqual(['ensure 15d'])
  })
})

describe('views', () => {
  it('shows admins every module with its services, and members only the ones that are on', async () => {
    const registry = createModuleRegistry(ctx, [gauges()])
    expect(await registry.views(false)).toEqual([])
    const [view] = await registry.views(true)
    expect(view).toMatchObject({ id: 'gauges', enabled: false, services: [{ running: false }] })
    stored.modules = { gauges: { enabled: true } }
    registry.forget()
    expect((await registry.views(false)).map((m) => [m.id, m.services])).toEqual([['gauges', []]])
  })

  it('refuses two modules with one id and says when a module does not exist', () => {
    expect(() => createModuleRegistry(ctx, [gauges(), gauges()])).toThrow(/two modules/i)
    expect(() => createModuleRegistry(ctx, [gauges()]).get('radar')).toThrow(UserError)
  })
})

describe('routes', () => {
  async function server(modules = [gauges()]) {
    const app = Fastify()
    app.setErrorHandler((error, _request, reply) => {
      if (error instanceof UserError) return reply.code(error.status).send({ code: error.code })
      return reply.code(500).send({ message: String(error) })
    })
    const registry = createModuleRegistry(ctx, modules)
    registry.registerRoutes({ app, ctx } as unknown as Http)
    await app.ready()
    return { app, registry }
  }

  it('answers 404 while the module is off and serves it once on', async () => {
    const { app, registry } = await server()
    const off = await app.inject({ url: '/api/m/gauges/reading' })
    expect(off.statusCode).toBe(404)
    expect(off.json()).toEqual({ code: 'module_off' })
    stored.modules = { gauges: { enabled: true } }
    registry.forget()
    const on = await app.inject({ url: '/api/m/gauges/reading' })
    expect(on.json()).toEqual({ value: 42 })
  })

  it('refuses a module route outside /api/m/<id>/', async () => {
    const stray = defineModule({
      ...gauges(),
      routes(http) {
        http.app.get('/api/projects/sneaky', async () => ({}))
      },
    })
    await expect(server([stray])).rejects.toThrow(/outside \/api\/m\/gauges\//)
  })
})

describe('module tasks', () => {
  function sweeper(log: string[], everyMinutes = 5, fail = false) {
    return defineModule({
      id: 'sweeper',
      name: 'Sweeper',
      description: 'Checks things',
      settings: z.object({ level: z.string().default('low') }),
      defaultEnabled: true,
      tasks: [
        {
          name: 'sweep',
          everyMinutes,
          async run(_ctx, settings, now) {
            log.push(`${settings.level} ${now.toISOString().slice(11, 16)}`)
            if (fail) throw new Error('broke')
          },
        },
      ],
    })
  }
  const at = (hhmm: string) => new Date(`2026-12-12T${hhmm}:00Z`)

  it('runs a task on its minute, with the module settings, and only while the module is on', async () => {
    const log: string[] = []
    const registry = createModuleRegistry(ctx, [sweeper(log)])
    await registry.runTasks(at('10:00'))
    await registry.runTasks(at('10:03'))
    stored.modules = { sweeper: { enabled: true, level: 'high' } }
    await registry.runTasks(at('10:05'))
    stored.modules = { sweeper: { enabled: false } }
    await registry.runTasks(at('10:10'))
    expect(log).toEqual(['low 10:00', 'high 10:05'])
  })

  it('logs a failing task and runs it again next time', async () => {
    const log: string[] = []
    const registry = createModuleRegistry(ctx, [sweeper(log, 1, true)])
    await registry.runTasks(at('10:00'))
    await registry.runTasks(at('10:01'))
    expect(log).toHaveLength(2)
    expect(ctx.log.warn).toHaveBeenCalled()
  })

  it('does not start a task that is still running', async () => {
    let release!: () => void
    let runs = 0
    const slow = defineModule({
      id: 'slow',
      name: 'Slow',
      description: '',
      settings: z.object({}),
      defaultEnabled: true,
      tasks: [
        {
          name: 'wait',
          everyMinutes: 1,
          run: () => {
            runs++
            return new Promise<void>((resolve) => (release = resolve))
          },
        },
      ],
    })
    const registry = createModuleRegistry(ctx, [slow])
    const first = registry.runTasks(at('10:00'))
    await registry.runTasks(at('10:01'))
    release()
    await first
    expect(runs).toBe(1)
  })
})
