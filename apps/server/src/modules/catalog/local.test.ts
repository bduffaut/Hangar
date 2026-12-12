import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { catalogApp } from '@hangar/shared'
import { describe, expect, it } from 'vitest'
import { stringify } from 'yaml'
import { readLocalCatalog } from './local.ts'

const manifest = (overrides: Record<string, unknown> = {}) =>
  stringify({ ...catalogApp('uptime-kuma'), id: 'my-tool', name: 'My tool', ...overrides })

describe('catalog.d (D79)', () => {
  it('reads valid manifests and says why the others were left out', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'catalog-d-'))
    await writeFile(join(dir, 'my-tool.yml'), manifest())
    await writeFile(join(dir, 'kuma.yml'), manifest({ id: 'uptime-kuma' }))
    await writeFile(join(dir, 'bad.yml'), manifest({ id: 'bad-one', image: 'nginx:latest' }))
    await writeFile(join(dir, 'twice.yaml'), manifest())
    await writeFile(join(dir, 'notes.txt'), 'not a manifest')
    const { apps, problems } = readLocalCatalog(dir)
    expect(apps.map((a) => a.id)).toEqual(['my-tool'])
    expect(problems.map((p) => p.file).sort()).toEqual(['bad.yml', 'kuma.yml', 'twice.yaml'])
    expect(problems.find((p) => p.file === 'kuma.yml')?.message).toMatch(/Hangar's own/)
  })

  it('treats a missing folder as empty', () => {
    expect(readLocalCatalog('/nonexistent/catalog.d')).toEqual({ apps: [], problems: [], key: '' })
  })
})
