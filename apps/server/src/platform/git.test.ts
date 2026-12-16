import { describe, expect, it } from 'vitest'
import { gitEnv, withTokenFallback } from './git.ts'

describe('gitEnv', () => {
  const plain = { GIT_TERMINAL_PROMPT: '0', GIT_ALLOW_PROTOCOL: 'https:file' }

  it('sends the GitHub token to github.com only', () => {
    expect(gitEnv('https://github.com/me/app', 'tok').GIT_CONFIG_VALUE_0).toMatch(
      /^Authorization: Basic /,
    )
    for (const url of [
      'https://gitlab.com/me/app',
      'https://codeberg.org/me/app',
      'https://github.com.evil.example/me/app',
      'https://evil.example/github.com/me/app',
      'https://github.com:8443/me/app',
      'http://github.com/me/app',
      'file:///repo/x.git',
    ]) {
      expect(gitEnv(url, 'tok'), url).toEqual(plain)
    }
  })

  it('sends nothing without a token', () => {
    expect(gitEnv('https://github.com/me/app', null)).toEqual(plain)
  })
})

describe('withTokenFallback', () => {
  const refused = new Error(
    "git ls-remote exited with code 128:\nfatal: could not read Username for 'https://github.com': terminal prompts disabled",
  )

  it('tries again without a token GitHub refused, so public repositories keep deploying', async () => {
    const seen: (string | null)[] = []
    const result = await withTokenFallback('expired', async (t) => {
      seen.push(t)
      if (t) throw refused
      return 'abc'
    })
    expect(result).toBe('abc')
    expect(seen).toEqual(['expired', null])
  })

  it('does not retry other failures, or when there was no token', async () => {
    const other = new Error('fatal: unable to access: Could not resolve host: github.com')
    await expect(withTokenFallback('t', () => Promise.reject(other))).rejects.toBe(other)
    await expect(withTokenFallback(null, () => Promise.reject(refused))).rejects.toBe(refused)
  })
})
