import { describe, expect, it } from 'vitest'
import { CATALOG, catalogApp, catalogApps, type CatalogApp, setLocalCatalog } from './apps.ts'
import { catalogAppSchema } from './catalog-schema.ts'

const base = (): CatalogApp => JSON.parse(JSON.stringify(catalogApp('uptime-kuma'))) as CatalogApp
const problems = (app: unknown) => {
  const result = catalogAppSchema.safeParse(app)
  return result.success ? [] : result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`)
}

describe('catalog manifests (D79)', () => {
  it('accepts every app in Hangar’s own catalog', () => {
    for (const app of CATALOG) expect(problems(app), app.id).toEqual([])
  })

  it('refuses an image without a pinned version', () => {
    expect(problems({ ...base(), image: 'louislam/uptime-kuma:latest' }).join()).toMatch(/image/)
  })

  it('refuses a password written into the manifest', () => {
    const app = { ...base(), env: { ADMIN_PASSWORD: 'hunter2' } }
    expect(problems(app).join()).toMatch(/ADMIN_PASSWORD/)
  })

  it('accepts a password that comes from a generated secret', () => {
    const app = {
      ...base(),
      env: { ADMIN_PASSWORD: '${ADMIN_PASSWORD_SECRET}' },
      secrets: ['ADMIN_PASSWORD_SECRET'],
    }
    expect(problems(app)).toEqual([])
  })

  it('needs an admin tier for a library or hardware', () => {
    const app = { ...base(), device: { label: 'Stick', hint: 'Any.', mountPath: '/dev/stick' } }
    expect(problems(app).join()).toMatch(/tier/)
    expect(problems({ ...app, tier: 'elevated' })).toEqual([])
  })

  it('refuses a setting it does not know', () => {
    expect(problems({ ...base(), privileged: true }).join()).toMatch(/privileged/)
  })

  it('refuses a reference to an env var nobody sets', () => {
    expect(problems({ ...base(), env: { URL: '${NOWHERE}' } }).join()).toMatch(/NOWHERE/)
  })
})

describe('local catalog', () => {
  it('adds this server’s apps after Hangar’s own, never over one of them', () => {
    const mine = { ...base(), id: 'my-tool', name: 'My tool' }
    const clash = { ...base(), name: 'Not Uptime Kuma' }
    setLocalCatalog([mine, clash])
    try {
      expect(catalogApp('my-tool')?.name).toBe('My tool')
      expect(catalogApp('uptime-kuma')?.name).toBe('Uptime Kuma')
      expect(catalogApps().map((a) => a.id)).toEqual([...CATALOG.map((a) => a.id), 'my-tool'])
    } finally {
      setLocalCatalog([])
    }
  })
})
