import { CATALOG, catalogApp, reservedInstallEnv } from '@hangar/shared'
import { describe, expect, it } from 'vitest'
import {
  CATEGORIES,
  CATEGORY_ORDER,
  checkEnvRows,
  envOf,
  fieldOfError,
  matchesQuery,
  needsNothing,
  needsOf,
  parseEnvText,
  RECOMMENDED,
} from './catalog.ts'
import { APP_GLYPHS, glyphOf } from './glyphs.ts'

describe('the catalog pages', () => {
  it('list every category of the catalog, and recommend apps that exist', () => {
    for (const app of CATALOG) expect(CATEGORY_ORDER).toContain(app.category)
    expect(new Set(CATEGORY_ORDER).size).toBe(Object.keys(CATEGORIES).length)
    for (const id of RECOMMENDED) expect(catalogApp(id)).not.toBeNull()
  })

  it('gives every catalog app its own glyph, and no glyph to an app that is gone', () => {
    const ids = new Set(CATALOG.map((app) => app.id))
    for (const app of CATALOG) expect(APP_GLYPHS[app.id], app.id).toBeTruthy()
    for (const id of Object.keys(APP_GLYPHS)) expect(ids.has(id), id).toBe(true)
    for (const app of CATALOG) expect(glyphOf(app)).toMatch(/^M[\d.]/)
  })

  it('says what an app needs', () => {
    const minecraft = catalogApp('minecraft')!
    expect(needsOf(minecraft).map((n) => n.id)).toContain('ports')
    expect(needsOf(catalogApp('immich')!).find((n) => n.id === 'stack')?.short).toBe('4 parts')
    expect(needsNothing(catalogApp('mealie')!)).toBe(true)
    expect(needsNothing(catalogApp('jellyfin')!)).toBe(false)
  })

  it('searches every word across name, summary, and category', () => {
    const immich = catalogApp('immich')!
    expect(matchesQuery(immich, 'photos phone')).toBe(true)
    expect(matchesQuery(immich, 'photos recipes')).toBe(false)
    expect(matchesQuery(immich, '  ')).toBe(true)
  })

  it('places server errors at their field', () => {
    expect(fieldOfError('name_taken', 'An app named "x" already exists.')).toBe('name')
    expect(fieldOfError('invalid_input', 'DB_PASSWORD is set by Hangar for Immich, so…')).toBe(
      'env',
    )
    expect(fieldOfError('invalid_input', 'A version is a tag like 1.2.3: letters…')).toBe('version')
    expect(fieldOfError('invalid_input', 'Accept the Minecraft EULA first.')).toBe('questions')
    expect(fieldOfError('unexpected', 'Something went wrong.')).toBeNull()
  })
})

describe('env vars added at install', () => {
  const immich = catalogApp('immich')!
  const reserved = new Map([...reservedInstallEnv(immich)].map((k) => [k, `${k} is reserved`]))

  it('accepts plain variables and ignores empty rows', () => {
    const rows = [
      { key: 'TZ', value: 'Europe/Paris' },
      { key: '', value: '' },
    ]
    expect(checkEnvRows(rows, reserved, 50)).toEqual({ rows: [null, null], list: null })
    expect(envOf(rows)).toEqual({ TZ: 'Europe/Paris' })
  })

  it('refuses reserved, malformed, repeated, and unnamed variables', () => {
    const { rows } = checkEnvRows(
      [
        { key: 'DB_PASSWORD', value: 'x' },
        { key: '1BAD', value: 'x' },
        { key: 'TZ', value: 'a' },
        { key: 'TZ', value: 'b' },
        { key: '', value: 'orphan' },
      ],
      reserved,
      50,
    )
    expect(rows[0]).toBe('DB_PASSWORD is reserved')
    expect(rows[1]).toMatch(/letters, digits/)
    expect(rows[2]).toBeNull()
    expect(rows[3]).toMatch(/already in the list/)
    expect(rows[4]).toMatch(/name/)
  })

  it('limits how many can be added', () => {
    const many = Array.from({ length: 3 }, (_, i) => ({ key: `K${i}`, value: '' }))
    expect(checkEnvRows(many, new Map(), 2).list).toMatch(/At most 2/)
  })

  it('reads a pasted .env file', () => {
    expect(
      parseEnvText('# comment\nexport TZ="Europe/Paris"\nEMPTY=\n\nnot a line\nA=b=c'),
    ).toEqual([
      { key: 'TZ', value: 'Europe/Paris' },
      { key: 'EMPTY', value: '' },
      { key: 'A', value: 'b=c' },
    ])
  })
})
