import { describe, expect, it } from 'vitest'
import { interpolate, parseMemory, planCompose } from './plan.ts'

const IMMICH_LIKE = `
services:
  server:
    image: ghcr.io/example/server:\${VERSION:-release}
    ports: ["2283:2283"]
    environment:
      DB_HOSTNAME: db
      DB_PASSWORD: \${DB_PASSWORD}
    volumes:
      - uploads:/usr/src/app/upload
    depends_on: [db, cache]
  cache:
    image: redis:7
    healthcheck:
      test: ["CMD-SHELL", "redis-cli ping"]
  db:
    image: postgres:16
    mem_limit: 1g
    environment:
      - POSTGRES_PASSWORD=secret
    volumes:
      - pgdata:/var/lib/postgresql/data
volumes:
  uploads:
  pgdata:
`

describe('planCompose', () => {
  it('turns the service with a port into the app and the rest into its stack', () => {
    const { plan, app, services, serviceSecrets } = planCompose(IMMICH_LIKE)
    expect(plan.canImport).toBe(true)
    expect(plan.appService).toBe('server')
    expect(plan.name).toBe('server')
    expect(app.image).toBe('ghcr.io/example/server:release')
    expect(app.port).toBe(2283)
    expect(app.volumes).toEqual([{ name: 'uploads', mountPath: '/usr/src/app/upload' }])
    // Dependencies start first, in the order the file gives them.
    expect(services.map((s) => s.name)).toEqual(['db', 'cache'])
    expect(services[0]!.memoryLimitMb).toBe(1024)
    expect(services[1]!.memoryLimitMb).toBe(512)
    expect(services[1]!.healthCommand).toBe('redis-cli ping')
    // Service values are kept as the app's encrypted variables, and read back by the service.
    expect(services[0]!.env).toEqual({ POSTGRES_PASSWORD: '${DB_POSTGRES_PASSWORD}' })
    expect(serviceSecrets).toEqual({ DB_POSTGRES_PASSWORD: 'secret' })
    expect(plan.notes).toContainEqual(
      expect.objectContaining({ service: 'server', severity: 'changed' }),
    )
  })

  it('uses the app service and name it is given', () => {
    const { plan } = planCompose(IMMICH_LIKE, { appService: 'db', name: 'Photos' })
    expect(plan.appService).toBe('db')
    expect(plan.name).toBe('photos')
  })

  it('refuses what Hangar does not run, with the reason', () => {
    const { plan } = planCompose(`
services:
  agent:
    image: portainer/agent
    privileged: true
    network_mode: host
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
      - ./media:/media
      - /srv/data:/data
  site:
    build: .
`)
    expect(plan.canImport).toBe(false)
    const refused = plan.notes.filter((n) => n.severity === 'refused').map((n) => n.message)
    expect(refused.some((m) => m.includes('privileged'))).toBe(true)
    expect(refused.some((m) => m.includes('network'))).toBe(true)
    expect(refused.some((m) => m.includes('Docker socket'))).toBe(true)
    expect(refused.filter((m) => m.includes('library')).length).toBe(2)
    expect(refused.some((m) => m.includes('built from source'))).toBe(true)
  })

  it('refuses a file that is not a compose file', () => {
    expect(planCompose('not: [valid').plan.canImport).toBe(false)
    expect(planCompose('hello: world').plan.notes[0]!.message).toContain('No services')
  })

  it('keeps volume names valid and unique across services', () => {
    const { app, services } = planCompose(`
services:
  web:
    image: nginx
    ports: ["8080:80"]
    volumes: ["data:/data"]
  worker:
    image: busybox
    volumes: ["data:/data", "/cache"]
`)
    expect(app.volumes[0]!.name).toBe('data')
    expect(services[0]!.volumes.map((v) => v.name)).toEqual(['worker-data', 'cache'])
  })
})

describe('compose helpers', () => {
  it('reads memory sizes', () => {
    expect(parseMemory('512m')).toBe(512)
    expect(parseMemory('1.5G')).toBe(1536)
    expect(parseMemory('2gb')).toBe(2048)
    expect(parseMemory(268435456)).toBe(256)
    expect(parseMemory('lots')).toBeNull()
  })

  it('fills defaults and lists variables with no value', () => {
    const missing = new Set<string>()
    expect(interpolate('${A:-x}-${B-y}-${C}-$D-$$', missing)).toBe('x-y---$')
    expect([...missing]).toEqual(['C', 'D'])
  })
})
