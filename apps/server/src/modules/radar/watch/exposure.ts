// Does an app hand out files it never should (D101)? The first thing attack scripts ask for is
// /.env and /.git, so Hangar asks every public app the same, from inside, and looks at what comes
// back. An app that answers every address with its home page is not a leak: only content that
// really is a list of secrets or a git folder counts.
import type { Ctx } from '../../../context.ts'
import { appUpstreamUrl } from '../../../platform/proxy.ts'
import { upstreamHost } from '../../../worker/app-container.ts'
import { listCurrentDeployments } from '../../projects/repo.ts'
import type { Draft } from '../finding.ts'

const TIMEOUT_MS = 4000
const READ_BYTES = 4096

const ENV_LINE = /^\s*(?:export\s+)?[A-Z][A-Z0-9_]{2,}\s*=\s*\S/m
const looksLikeHtml = (text: string) => /<!doctype|<html|<head|<body/i.test(text)

export const LEAKS: { path: string; is: (text: string) => boolean }[] = [
  { path: '/.env', is: (t) => !looksLikeHtml(t) && !/^\s*[{[]/.test(t) && ENV_LINE.test(t) },
  { path: '/.git/HEAD', is: (t) => /^(?:ref: refs\/|[0-9a-f]{40}\s*$)/.test(t) },
  { path: '/.git/config', is: (t) => /^\s*\[core\]/.test(t) },
]

/** The start of an answer, or null when it is not a plain 200. Never more than a few KB. */
async function peek(url: string, host: string): Promise<string | null> {
  try {
    const response = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'User-Agent': 'Hangar-Security-Check', 'X-Forwarded-Host': host },
    })
    if (response.status !== 200 || !response.body) {
      await response.body?.cancel()
      return null
    }
    const reader = response.body.getReader()
    const parts: Uint8Array[] = []
    let size = 0
    while (size < READ_BYTES) {
      const { done, value } = await reader.read()
      if (done) break
      parts.push(value)
      size += value.length
    }
    await reader.cancel().catch(() => {})
    return Buffer.concat(parts).toString('utf8', 0, READ_BYTES)
  } catch {
    return null
  }
}

export async function leaksAt(origin: string, host: string): Promise<string[]> {
  const found: string[] = []
  for (const leak of LEAKS) {
    const text = await peek(`${origin}${leak.path}`, host)
    if (text !== null && leak.is(text)) found.push(leak.path)
  }
  return found
}

export async function exposureFindings(ctx: Ctx): Promise<Draft[]> {
  const rows = (await listCurrentDeployments(ctx.db)).filter(
    ({ project, deployment }) =>
      project.web &&
      project.hostnames.length > 0 &&
      project.desiredState === 'running' &&
      deployment.port !== null,
  )
  const found = await Promise.all(
    rows.map(async ({ project, deployment }): Promise<Draft | null> => {
      const host = await upstreamHost(ctx, project, deployment.number).catch(() => null)
      if (!host) return null
      const origin = appUpstreamUrl({ host, port: deployment.port! })
      const leaks = await leaksAt(origin, project.hostnames[0]!)
      if (!leaks.length) return null
      return {
        check: 'secrets-served',
        subject: `app:${project.id}`,
        severity: 'high',
        title: `${project.name} hands out private files`,
        detail: `Anyone can open ${leaks.map((l) => `\`https://${project.hostnames[0]}${l}\``).join(' and ')}. ${leaks.includes('/.env') ? 'That file holds passwords and keys.' : 'With it, anyone can download the whole source code and its history.'} Scripts look for exactly this all day long.`,
        steps: [
          'Change the app so it only serves its public folder, or leave these files out of the image with a `.dockerignore`, and deploy.',
          'Treat every password and key in them as known to strangers: replace each one.',
          'Until then, remove its public address under its Settings.',
        ],
        projectId: project.id,
        fix: null,
      }
    }),
  )
  return found.filter((d): d is Draft => d !== null)
}
