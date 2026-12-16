// How Hangar reaches its cluster: a file `sudo hangar-cluster` writes beside hangar.yml.
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'

const connection = z.object({
  /** The cluster's API, on the server's private address. */
  server: z.url(),
  /** Hangar's own key: nodes, and jobs in one namespace. */
  token: z.string().min(1),
  ca: z.string().min(1),
  /** What another computer needs to join. */
  joinToken: z.string().min(1),
  version: z.string().min(1),
})
export type ClusterConnection = z.infer<typeof connection>

export const connectionFile = (configDir: string) =>
  path.join(configDir, 'cluster', 'connection.json')

export async function readConnection(configDir: string): Promise<ClusterConnection | null> {
  try {
    return connection.parse(JSON.parse(await readFile(connectionFile(configDir), 'utf8')))
  } catch {
    return null
  }
}
