import { createCipheriv, createDecipheriv, randomBytes, scrypt } from 'node:crypto'
import { once } from 'node:events'
import { createReadStream, createWriteStream } from 'node:fs'
import { open, stat } from 'node:fs/promises'
import type { Readable } from 'node:stream'

// The file an app moves in (D71). It starts with a plain header, then everything else is one
// AES-256-GCM stream under a key made from the passphrase with scrypt, ending with GCM's tag:
//
//   "HANGARAPP1" | salt (16) | iv (12) | ciphertext ... | tag (16)
//
// Inside, entries follow each other: a name (u16 length, then UTF-8), then its data in chunks (u32
// length, then bytes), ending with a chunk of length 0. A name of length 0 ends the file. The
// first entry is always `manifest.json`. A reader checks the whole file's tag before it trusts a
// byte of it, so a wrong passphrase or a damaged file changes nothing.

export const ARCHIVE_MAGIC = Buffer.from('HANGARAPP1', 'ascii')
const SALT_BYTES = 16
const IV_BYTES = 12
const TAG_BYTES = 16
const HEADER_BYTES = ARCHIVE_MAGIC.length + SALT_BYTES + IV_BYTES
const CHUNK_MAX = 1024 * 1024
const NAME_MAX = 1024
/** The work scrypt does for each try at a passphrase: about a tenth of a second, and 32 MB. */
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }

export class ArchiveError extends Error {
  constructor(
    message: string,
    readonly hint?: string,
  ) {
    super(message)
  }
}

function deriveKey(passphrase: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(passphrase.normalize('NFC'), salt, 32, SCRYPT, (error, key) =>
      error ? reject(error) : resolve(key),
    ),
  )
}

function u16(value: number): Buffer {
  const buffer = Buffer.alloc(2)
  buffer.writeUInt16BE(value)
  return buffer
}

function u32(value: number): Buffer {
  const buffer = Buffer.alloc(4)
  buffer.writeUInt32BE(value)
  return buffer
}

export interface ArchiveWriter {
  /** Adds an entry. Entries are written one after another, never at the same time. */
  put(name: string, data: Buffer | Readable): Promise<void>
}

/** Writes an archive to `file`. `fill` adds the entries; the file is complete when it returns. */
export async function writeArchive(
  file: string,
  passphrase: string,
  fill: (writer: ArchiveWriter) => Promise<void>,
): Promise<{ bytes: number }> {
  const salt = randomBytes(SALT_BYTES)
  const iv = randomBytes(IV_BYTES)
  const key = await deriveKey(passphrase, salt)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const out = createWriteStream(file, { mode: 0o600 })
  const failed = new Promise<never>((_, reject) => out.once('error', reject))
  failed.catch(() => {})
  let bytes = 0
  const raw = async (buffer: Buffer) => {
    if (!buffer.length) return
    bytes += buffer.length
    if (!out.write(buffer)) await Promise.race([once(out, 'drain'), failed])
  }
  const sealed = (buffer: Buffer) => raw(cipher.update(buffer))

  try {
    await raw(Buffer.concat([ARCHIVE_MAGIC, salt, iv]))
    await fill({
      async put(name, data) {
        const encoded = Buffer.from(name, 'utf8')
        if (!encoded.length || encoded.length > NAME_MAX) {
          throw new ArchiveError(`"${name}" cannot be an entry's name.`)
        }
        await sealed(Buffer.concat([u16(encoded.length), encoded]))
        const chunks: Iterable<Buffer> | AsyncIterable<Buffer | string> = Buffer.isBuffer(data)
          ? [data]
          : data
        for await (const piece of chunks) {
          const chunk = Buffer.isBuffer(piece) ? piece : Buffer.from(piece)
          for (let at = 0; at < chunk.length; at += CHUNK_MAX) {
            const part = chunk.subarray(at, at + CHUNK_MAX)
            await sealed(Buffer.concat([u32(part.length), part]))
          }
        }
        await sealed(u32(0))
      },
    })
    await sealed(u16(0))
    await raw(cipher.final())
    await raw(cipher.getAuthTag())
    out.end()
    await Promise.race([once(out, 'finish'), failed])
    return { bytes }
  } catch (error) {
    out.destroy()
    throw error
  }
}

/** The decrypted bytes of an archive, in order. The tag is only checked at the very end. */
async function* plaintext(file: string, passphrase: string): AsyncGenerator<Buffer> {
  const { size } = await stat(file)
  if (size < HEADER_BYTES + TAG_BYTES) throw new ArchiveError('This is not a Hangar app file.')
  const handle = await open(file, 'r')
  const header = Buffer.alloc(HEADER_BYTES)
  const tag = Buffer.alloc(TAG_BYTES)
  try {
    await handle.read(header, 0, HEADER_BYTES, 0)
    await handle.read(tag, 0, TAG_BYTES, size - TAG_BYTES)
  } finally {
    await handle.close()
  }
  if (!header.subarray(0, ARCHIVE_MAGIC.length).equals(ARCHIVE_MAGIC)) {
    throw new ArchiveError('This is not a Hangar app file.')
  }
  const salt = header.subarray(ARCHIVE_MAGIC.length, ARCHIVE_MAGIC.length + SALT_BYTES)
  const iv = header.subarray(ARCHIVE_MAGIC.length + SALT_BYTES)
  const decipher = createDecipheriv('aes-256-gcm', await deriveKey(passphrase, salt), iv)
  decipher.setAuthTag(tag)
  if (size === HEADER_BYTES + TAG_BYTES) throw new ArchiveError('This Hangar app file is empty.')
  const stream = createReadStream(file, { start: HEADER_BYTES, end: size - TAG_BYTES - 1 })
  for await (const chunk of stream as AsyncIterable<Buffer>) {
    const clear = decipher.update(chunk)
    if (clear.length) yield clear
  }
  try {
    const last = decipher.final()
    if (last.length) yield last
  } catch {
    throw new ArchiveError(
      'This file could not be opened with that passphrase.',
      'Check the passphrase. If it is right, the file was changed or cut short after it was made.',
    )
  }
}

/** Reads exact numbers of bytes from a stream of chunks. */
class ByteReader {
  private source: AsyncIterator<Buffer>
  private buffered: Buffer = Buffer.alloc(0)

  constructor(source: AsyncIterator<Buffer>) {
    this.source = source
  }

  async take(count: number): Promise<Buffer> {
    while (this.buffered.length < count) {
      const next = await this.source.next()
      if (next.done) throw new ArchiveError('This Hangar app file is incomplete.')
      this.buffered = this.buffered.length ? Buffer.concat([this.buffered, next.value]) : next.value
    }
    const out = this.buffered.subarray(0, count)
    this.buffered = this.buffered.subarray(count)
    return out
  }

  /** Reads to the end, which also checks the tag. */
  async finish(): Promise<void> {
    if (this.buffered.length) throw new ArchiveError('This Hangar app file has extra data.')
    const next = await this.source.next()
    if (!next.done) throw new ArchiveError('This Hangar app file has extra data.')
  }
}

export interface ArchiveEntry {
  name: string
  /** The entry's data. Read it to the end (or call `skip`) before asking for the next entry. */
  chunks: AsyncGenerator<Buffer>
}

/**
 * The entries of an archive, in order. Its tag is checked only after the last one, so read an
 * archive through once with `verifyArchive` before acting on what it says.
 */
export async function* readArchive(file: string, passphrase: string): AsyncGenerator<ArchiveEntry> {
  const source = plaintext(file, passphrase)[Symbol.asyncIterator]()
  const reader = new ByteReader(source)
  try {
    yield* entries(reader)
  } catch (error) {
    // A wrong passphrase decrypts to noise, which breaks the layout long before the tag at the end
    // is checked. Read on to the tag, so the person hears about the passphrase, not damage.
    if (error instanceof ArchiveError) while (!(await source.next()).done);
    throw error
  }
}

async function* entries(reader: ByteReader): AsyncGenerator<ArchiveEntry> {
  for (;;) {
    const nameLength = (await reader.take(2)).readUInt16BE()
    if (nameLength === 0) break
    if (nameLength > NAME_MAX) throw new ArchiveError('This Hangar app file is damaged.')
    const name = (await reader.take(nameLength)).toString('utf8')
    let done = false
    const chunks = (async function* () {
      for (;;) {
        const length = (await reader.take(4)).readUInt32BE()
        if (length === 0) break
        if (length > CHUNK_MAX) throw new ArchiveError('This Hangar app file is damaged.')
        yield await reader.take(length)
      }
      done = true
    })()
    yield { name, chunks }
    // What the caller did not read.
    if (!done) while (!(await chunks.next()).done);
  }
  await reader.finish()
}

/** Reads a whole entry into memory, refusing one larger than `max` bytes. */
export async function readEntry(entry: ArchiveEntry, max: number): Promise<Buffer> {
  const parts: Buffer[] = []
  let total = 0
  for await (const chunk of entry.chunks) {
    total += chunk.length
    if (total > max) throw new ArchiveError(`${entry.name} in this file is too large.`)
    parts.push(chunk)
  }
  return Buffer.concat(parts)
}

/**
 * Reads an archive through, checking its tag, and returns its first entry (the manifest) and the
 * names and sizes of the rest. Nothing in the file is trusted until this returns.
 */
export async function verifyArchive(
  file: string,
  passphrase: string,
  manifestMax: number,
): Promise<{ manifest: Buffer; entries: { name: string; bytes: number }[] }> {
  try {
    return await readThrough(file, passphrase, manifestMax)
  } catch (error) {
    // Noise from a wrong passphrase can by chance look like an entry with another name. Reading to
    // the tag tells the two apart: it throws about the passphrase, or this really is damage.
    if (error instanceof ArchiveError) {
      const source = plaintext(file, passphrase)
      while (!(await source.next()).done);
    }
    throw error
  }
}

async function readThrough(
  file: string,
  passphrase: string,
  manifestMax: number,
): Promise<{ manifest: Buffer; entries: { name: string; bytes: number }[] }> {
  let manifest: Buffer | null = null
  const entries: { name: string; bytes: number }[] = []
  for await (const entry of readArchive(file, passphrase)) {
    if (!manifest) {
      if (entry.name !== 'manifest.json') throw new ArchiveError('This Hangar app file is damaged.')
      manifest = await readEntry(entry, manifestMax)
      continue
    }
    let bytes = 0
    for await (const chunk of entry.chunks) bytes += chunk.length
    entries.push({ name: entry.name, bytes })
  }
  if (!manifest) throw new ArchiveError('This Hangar app file is empty.')
  return { manifest, entries }
}
