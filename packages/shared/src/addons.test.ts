import { describe, expect, it } from 'vitest'
import {
  ADDON_KINDS,
  ADDONS,
  addonEnv,
  addonEnvToAdd,
  addonEnvToRemove,
  findAddon,
} from './addons.ts'
import { DEFAULT_MEMBER_QUOTA, NO_QUOTA, quotaProblem } from './quotas.ts'

describe('add-ons', () => {
  it('has one add-on per kind, each pinned to a digest', () => {
    expect(ADDONS.map((a) => a.kind).sort()).toEqual([...ADDON_KINDS].sort())
    for (const addon of ADDONS) {
      expect(addon.service.image).toMatch(/@sha256:[0-9a-f]{64}$/)
      expect(addon.service.name).toMatch(/^[a-z][a-z0-9-]*$/)
    }
  })

  it('gives the app an address that points at the service by name', () => {
    const postgres = findAddon('postgres')!
    const env = postgres.env('s3cret')
    expect(env.DATABASE_URL).toBe('postgresql://app:s3cret@postgres:5432/app')
    expect(env.PGPASSWORD).toBe('s3cret')
    expect(findAddon('redis')!.env('').REDIS_URL).toBe('redis://redis:6379')
  })

  it('fills the service password from the app env it is stored in', () => {
    for (const addon of ADDONS.filter((a) => a.secret)) {
      const filled = JSON.stringify(addon.service.env ?? {})
      expect(filled).toContain(`\${${addon.secret}}`)
    }
  })

  it('keeps variables the owner already set', () => {
    const postgres = findAddon('postgres')!
    const { add, kept } = addonEnvToAdd(postgres, 'pw', {
      DATABASE_URL: 'postgresql://elsewhere',
      PGPORT: '5432',
    })
    expect(add.DATABASE_URL).toBeUndefined()
    expect(add.PGPORT).toBeUndefined()
    expect(add.PGPASSWORD).toBe('pw')
    expect(kept).toEqual(['DATABASE_URL'])
  })

  it('removes only the variables that still hold its own values', () => {
    const postgres = findAddon('postgres')!
    const env = { ...postgres.env('pw'), DATABASE_URL: 'postgresql://changed', OTHER: 'x' }
    const removed = addonEnvToRemove(postgres, env)
    expect(removed).toContain('PGHOST')
    expect(removed).toContain('PGPASSWORD')
    expect(removed).not.toContain('DATABASE_URL')
    expect(removed).not.toContain('OTHER')
    expect(addonEnv(postgres, env).PGPASSWORD).toBe('pw')
  })

  it('finds nothing for an unknown kind', () => {
    expect(findAddon('oracle')).toBeNull()
  })
})

describe('quotas', () => {
  const empty = { memoryMb: 0, apps: 0, storageBytes: 0 }

  it('lets anything through with no limits', () => {
    expect(
      quotaProblem(NO_QUOTA, { memoryMb: 1e6, apps: 1e3, storageBytes: 1e15 }, { addApps: 1 }),
    ).toBeNull()
  })

  it('stops a new app past the app limit', () => {
    const usage = { ...empty, apps: DEFAULT_MEMBER_QUOTA.apps! }
    expect(quotaProblem(DEFAULT_MEMBER_QUOTA, usage, { addApps: 1 })).toBe('apps')
  })

  it('stops more memory past the memory limit, but allows less', () => {
    const usage = { ...empty, memoryMb: 3800 }
    expect(quotaProblem(DEFAULT_MEMBER_QUOTA, usage, { addMemoryMb: 512 })).toBe('memory')
    expect(quotaProblem(DEFAULT_MEMBER_QUOTA, usage, { addMemoryMb: 256 })).toBeNull()
    expect(quotaProblem(DEFAULT_MEMBER_QUOTA, { ...usage, memoryMb: 9000 }, {})).toBeNull()
  })

  it('stops adding once storage is full', () => {
    const usage = { ...empty, storageBytes: 50 * 1024 ** 3 }
    expect(quotaProblem(DEFAULT_MEMBER_QUOTA, usage, { addApps: 1 })).toBe('storage')
    expect(quotaProblem(DEFAULT_MEMBER_QUOTA, usage, {})).toBeNull()
  })
})
