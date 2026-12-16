import { mkdtemp, readdir, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { createCrypto } from '../../platform/crypto.ts'
import { openEnv, sealEnv, SealedValueError, sealValue } from './seal.ts'
import { createConfigStore, HISTORY_KEEP } from './store.ts'

const tempDir = () => mkdtemp(path.join(tmpdir(), 'hangar-config-'))

describe('config store', () => {
  it('reads nothing before the first write', async () => {
    expect(await createConfigStore(await tempDir()).read()).toBeNull()
  })

  it('writes the file for its owner only and keeps what it replaced', async () => {
    const store = createConfigStore(await tempDir())
    await store.write('version: 1\n')
    const written = await store.write('version: 1\napps: {}\n')
    expect((await store.read())?.hash).toBe(written.hash)
    expect((await stat(store.file)).mode & 0o777).toBe(0o600)
    const history = await store.history()
    expect(history).toHaveLength(1)
    expect(await store.readHistory(history[0]!)).toBe('version: 1\n')
  })

  it('does not add history when the text is unchanged', async () => {
    const store = createConfigStore(await tempDir())
    await store.write('version: 1\n')
    await store.write('version: 1\n')
    expect(await store.history()).toHaveLength(0)
  })

  it(`keeps ${HISTORY_KEEP} earlier versions`, async () => {
    const store = createConfigStore(await tempDir())
    for (let i = 0; i < HISTORY_KEEP + 5; i++) {
      await store.write(`version: 1 # ${i}\n`, {
        now: new Date(Date.UTC(2026, 0, 1, 0, 0, i)),
      })
    }
    expect(await store.history()).toHaveLength(HISTORY_KEEP)
    expect(await store.readHistory((await store.history())[0]!)).toContain(`# ${HISTORY_KEEP + 3}`)
    expect((await readdir(store.dir)).filter((n) => n.endsWith('.tmp'))).toEqual([])
  })

  it('refuses a history name with a path in it', async () => {
    await expect(createConfigStore(await tempDir()).readHistory('../hangar.yml')).rejects.toThrow()
  })
})

describe('sealed values', () => {
  const crypto = createCrypto(Buffer.alloc(32, 7))

  it('opens what it sealed, for that app and variable only', () => {
    const sealed = sealValue(crypto, 'blog', 'TOKEN', 'hunter2')
    expect(sealed).toMatch(/^sealed:v1\./)
    expect(openEnv(crypto, 'blog', { TOKEN: sealed, PLAIN: 'x' })).toEqual({
      TOKEN: 'hunter2',
      PLAIN: 'x',
    })
    expect(() => openEnv(crypto, 'blog', { OTHER: sealed })).toThrow(SealedValueError)
    expect(() => openEnv(crypto, 'wiki', { TOKEN: sealed })).toThrow(SealedValueError)
  })

  it('keeps an earlier sealed form when the value is unchanged', () => {
    const before = sealEnv(crypto, 'blog', { A: '1', B: '2' })
    const after = sealEnv(crypto, 'blog', { A: '1', B: '3' }, before)
    expect(after.A).toBe(before.A)
    expect(after.B).not.toBe(before.B)
    expect(openEnv(crypto, 'blog', after)).toEqual({ A: '1', B: '3' })
  })

  it('never writes a plain value', () => {
    expect(Object.values(sealEnv(crypto, 'blog', { A: 'secret' }))[0]).not.toContain('secret')
  })
})
