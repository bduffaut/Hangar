// The file itself: read, write atomically, keep a short history. Nothing here knows what the file
// means; see sync.ts for that.
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import {
  access,
  chmod,
  copyFile,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises'
import path from 'node:path'

export const CONFIG_FILE = 'hangar.yml'
const HISTORY_DIR = 'history'
/** How many earlier versions are kept beside the file. */
export const HISTORY_KEEP = 20

export const hashText = (text: string) => createHash('sha256').update(text).digest('hex')

export interface ConfigFile {
  text: string
  hash: string
}

export function createConfigStore(dir: string) {
  const file = path.join(dir, CONFIG_FILE)
  const historyDir = path.join(dir, HISTORY_DIR)

  return {
    dir,
    file,

    /** Whether the folder is there and Hangar may write to it. */
    async usable(): Promise<boolean> {
      try {
        await access(dir, constants.W_OK)
        return true
      } catch {
        return false
      }
    },

    async read(): Promise<ConfigFile | null> {
      try {
        const text = await readFile(file, 'utf8')
        return { text, hash: hashText(text) }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
        throw error
      }
    },

    /**
     * Replaces the file in one step (a reader never sees half of it), readable by its owner only,
     * and keeps the version it replaced in history/, unless that one holds values not sealed yet.
     */
    async write(
      text: string,
      { now = new Date(), keepPrevious = true }: { now?: Date; keepPrevious?: boolean } = {},
    ): Promise<ConfigFile> {
      await mkdir(dir, { recursive: true })
      const previous = await this.read()
      if (previous?.text === text) return previous
      if (previous && keepPrevious) {
        await mkdir(historyDir, { recursive: true, mode: 0o700 })
        const stamp = now.toISOString().replace(/[:.]/g, '-')
        await copyFile(file, path.join(historyDir, `${stamp}.yml`))
        await chmod(path.join(historyDir, `${stamp}.yml`), 0o600)
        await this.prune()
      }
      const temporary = `${file}.${process.pid}.tmp`
      await writeFile(temporary, text, { mode: 0o600 })
      await rename(temporary, file)
      return { text, hash: hashText(text) }
    },

    /** Earlier versions, newest first. */
    async history(): Promise<string[]> {
      const names = await readdir(historyDir).catch(() => [] as string[])
      return names
        .filter((n) => n.endsWith('.yml'))
        .sort()
        .reverse()
    },

    async readHistory(name: string): Promise<string> {
      if (!/^[\w-]+\.yml$/.test(name)) throw new Error('Not a history file')
      return readFile(path.join(historyDir, name), 'utf8')
    },

    async prune(): Promise<void> {
      for (const name of (await this.history()).slice(HISTORY_KEEP)) {
        await rm(path.join(historyDir, name), { force: true })
      }
    },
  }
}

export type ConfigStore = ReturnType<typeof createConfigStore>
