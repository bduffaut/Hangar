import { mkdir } from 'node:fs/promises'
import { type LineHandler, runChecked } from './process.ts'

export interface CommitInfo {
  sha: string
  author: string
  message: string
}

const SHA_PATTERN = /^[0-9a-f]{40}$/

function isCommitSha(value: string): boolean {
  return SHA_PATTERN.test(value)
}

/** The stored token is a GitHub token: it may only ever be sent to github.com. */
function isGithubHttpsUrl(repoUrl: string): boolean {
  try {
    const url = new URL(repoUrl)
    return url.protocol === 'https:' && url.hostname === 'github.com' && url.port === ''
  } catch {
    return false
  }
}

/**
 * Credentials travel as an HTTP header set through GIT_CONFIG_* variables, so the token never
 * appears in a URL, on a command line, in .git/config, or in logs.
 */
export function gitEnv(repoUrl: string, token: string | null): Record<string, string> {
  const env: Record<string, string> = {
    GIT_TERMINAL_PROMPT: '0',
    // Also what a redirect may lead to. Local repositories are for development and tests.
    GIT_ALLOW_PROTOCOL: process.env.NODE_ENV === 'production' ? 'https' : 'https:file',
  }
  if (token && isGithubHttpsUrl(repoUrl)) {
    const basic = Buffer.from(`x-access-token:${token}`).toString('base64')
    env.GIT_CONFIG_COUNT = '1'
    env.GIT_CONFIG_KEY_0 = 'http.extraHeader'
    env.GIT_CONFIG_VALUE_0 = `Authorization: Basic ${basic}`
  }
  return env
}

/** Git's words when GitHub refused the credentials it was given (or wanted some). */
function isAuthFailure(error: unknown): boolean {
  return /could not read Username|Authentication failed|returned error: 40[13]|invalid credentials/i.test(
    (error as Error).message ?? '',
  )
}

/**
 * Runs `work` with the owner's token, and once more without it when GitHub refused that token: an
 * expired or revoked token must not stop a public repository from deploying. A private one still
 * fails, with GitHub's own refusal.
 */
export async function withTokenFallback<T>(
  token: string | null,
  work: (token: string | null) => Promise<T>,
): Promise<T> {
  try {
    return await work(token)
  } catch (error) {
    if (!token || !isAuthFailure(error)) throw error
    return work(null)
  }
}

export function createGit() {
  return {
    /** The commit SHA at the tip of `branch`, or null if the branch does not exist. */
    async headOf(
      repoUrl: string,
      branch: string,
      token: string | null,
      signal?: AbortSignal,
    ): Promise<string | null> {
      const { stdout } = await withTokenFallback(token, (t) =>
        runChecked('git', ['ls-remote', '--', repoUrl, `refs/heads/${branch}`], {
          env: gitEnv(repoUrl, t),
          signal,
          captureStdout: true,
        }),
      )
      const sha = stdout.split('\t')[0]?.trim()
      return sha && isCommitSha(sha) ? sha : null
    },

    /** The branch the remote's HEAD points at (its default branch), or null. */
    async defaultBranch(
      repoUrl: string,
      token: string | null,
      signal?: AbortSignal,
    ): Promise<string | null> {
      const { stdout } = await withTokenFallback(token, (t) =>
        runChecked('git', ['ls-remote', '--symref', '--', repoUrl, 'HEAD'], {
          env: gitEnv(repoUrl, t),
          signal,
          captureStdout: true,
        }),
      )
      const match = /^ref: refs\/heads\/(\S+)\tHEAD$/m.exec(stdout)
      return match?.[1] ?? null
    },

    /** Shallow-fetches exactly `sha` into `dir` (which must not exist yet) and checks it out. */
    async cloneAt(options: {
      repoUrl: string
      sha: string
      token: string | null
      dir: string
      signal?: AbortSignal
      onLine?: LineHandler
    }): Promise<CommitInfo> {
      const { repoUrl, sha, dir, signal, onLine } = options
      if (!isCommitSha(sha)) throw new Error(`Not a full commit SHA: ${sha}`)
      const git = (env: Record<string, string>, ...args: string[]) =>
        runChecked('git', args, { cwd: dir, env, signal, onLine })
      const plain = gitEnv(repoUrl, null)

      await mkdir(dir, { recursive: true })
      await git(plain, 'init', '--quiet')
      await git(plain, 'remote', 'add', 'origin', repoUrl)
      await withTokenFallback(options.token, (t) =>
        git(gitEnv(repoUrl, t), 'fetch', '--depth', '1', '--no-tags', 'origin', sha),
      )
      await git(plain, '-c', 'advice.detachedHead=false', 'checkout', '--quiet', 'FETCH_HEAD')

      const { stdout } = await runChecked('git', ['log', '-1', '--format=%H%x00%an%x00%s'], {
        cwd: dir,
        signal,
        captureStdout: true,
      })
      const [head = '', author = '', message = ''] = stdout.trim().split('\0')
      if (head !== sha) throw new Error(`Checked out ${head} instead of ${sha}`)
      return { sha, author, message }
    },
  }
}

export type Git = ReturnType<typeof createGit>
