import { eq, isNotNull } from 'drizzle-orm'
import type { Db } from '../../db/client.ts'
import { projects } from '../../db/schema.ts'

/** Every private HTTPS port in use (D57), with its app. */
export async function listHttpsPorts(db: Db): Promise<{ name: string; httpsPort: number }[]> {
  const rows = await db
    .select({ name: projects.name, httpsPort: projects.httpsPort })
    .from(projects)
    .where(isNotNull(projects.httpsPort))
    .orderBy(projects.httpsPort)
  return rows.map((r) => ({ name: r.name, httpsPort: r.httpsPort! }))
}

export async function setHttpsPort(db: Db, projectId: string, port: number | null): Promise<void> {
  await db.update(projects).set({ httpsPort: port }).where(eq(projects.id, projectId))
}
