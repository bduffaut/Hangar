import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ArchiveError, readArchive, readEntry, verifyArchive, writeArchive } from './archive.ts'

let dir: string
beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hangar-archive-'))
})
afterAll(async () => {
  await rm(dir, { recursive: true, force: true })
})

const big = Buffer.alloc(3 * 1024 * 1024 + 17, 7)

async function sample(name: string, passphrase = 'correct horse battery') {
  const file = path.join(dir, name)
  await writeArchive(file, passphrase, async (w) => {
    await w.put('manifest.json', Buffer.from('{"app":"blog"}'))
    await w.put('volume:data', Readable.from([Buffer.from('hello '), Buffer.from('world')]))
    await w.put('volume:empty', Buffer.alloc(0))
    await w.put('volume:big', Readable.from([big]))
  })
  return file
}

describe('app archives', () => {
  it('reads back every entry in order', async () => {
    const file = await sample('a.hangar')
    const seen: [string, string | number][] = []
    for await (const entry of readArchive(file, 'correct horse battery')) {
      const data = await readEntry(entry, 10 * 1024 * 1024)
      seen.push([entry.name, entry.name === 'volume:big' ? data.length : data.toString()])
    }
    expect(seen).toEqual([
      ['manifest.json', '{"app":"blog"}'],
      ['volume:data', 'hello world'],
      ['volume:empty', ''],
      ['volume:big', big.length],
    ])
  })

  it('verifies the whole file and lists what is in it', async () => {
    const file = await sample('b.hangar')
    const result = await verifyArchive(file, 'correct horse battery', 1024)
    expect(result.manifest.toString()).toBe('{"app":"blog"}')
    expect(result.entries).toEqual([
      { name: 'volume:data', bytes: 11 },
      { name: 'volume:empty', bytes: 0 },
      { name: 'volume:big', bytes: big.length },
    ])
  })

  it('skips entries the reader does not read', async () => {
    const file = await sample('c.hangar')
    const names: string[] = []
    for await (const entry of readArchive(file, 'correct horse battery')) names.push(entry.name)
    expect(names).toEqual(['manifest.json', 'volume:data', 'volume:empty', 'volume:big'])
  })

  it('tells a wrong passphrase from damage even when the noise looks like an entry', async () => {
    const file = path.join(dir, 'noise.hangar')
    await writeArchive(file, 'correct horse battery', async (w) => {
      await w.put('not-the-manifest', Buffer.from('x'))
    })
    const verify = () => verifyArchive(file, 'correct horse battery', 1024)
    await expect(verify()).rejects.toThrow('is damaged')
    // What a wrong passphrase leaves: something readable whose tag does not match.
    const bytes = await readFile(file)
    bytes[bytes.length - 1]! ^= 1
    await writeFile(file, bytes)
    await expect(verify()).rejects.toThrow('could not be opened')
  })

  it('refuses a wrong passphrase', async () => {
    const file = await sample('d.hangar')
    await expect(verifyArchive(file, 'wrong horse battery', 1024)).rejects.toThrow(
      'could not be opened',
    )
  })

  it('refuses a file changed after it was written', async () => {
    const file = await sample('e.hangar')
    const bytes = await readFile(file)
    bytes[bytes.length - 100] = bytes[bytes.length - 100]! ^ 1
    await writeFile(file, bytes)
    await expect(verifyArchive(file, 'correct horse battery', 1024)).rejects.toThrow(
      'could not be opened',
    )
  })

  it('refuses a file cut short', async () => {
    const file = await sample('f.hangar')
    const bytes = await readFile(file)
    await writeFile(file, bytes.subarray(0, bytes.length - 40000))
    await expect(verifyArchive(file, 'correct horse battery', 1024)).rejects.toBeInstanceOf(
      ArchiveError,
    )
  })

  it('refuses something that is not an app file', async () => {
    const file = path.join(dir, 'g.hangar')
    await writeFile(file, 'PK\u0003\u0004 not ours at all, just some zip file bytes here')
    await expect(verifyArchive(file, 'correct horse battery', 1024)).rejects.toThrow(
      'not a Hangar app file',
    )
  })

  it('refuses a manifest larger than allowed', async () => {
    const file = await sample('h.hangar')
    await expect(verifyArchive(file, 'correct horse battery', 4)).rejects.toThrow('too large')
  })

  it('never writes the passphrase or the contents in the clear', async () => {
    const file = await sample('i.hangar')
    const bytes = await readFile(file)
    expect(bytes.subarray(0, 10).toString()).toBe('HANGARAPP1')
    expect(bytes.includes(Buffer.from('manifest.json'))).toBe(false)
    expect(bytes.includes(Buffer.from('hello world'))).toBe(false)
    expect(bytes.includes(Buffer.from('correct horse'))).toBe(false)
  })
})
