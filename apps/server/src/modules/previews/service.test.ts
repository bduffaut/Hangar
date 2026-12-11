import { describe, expect, it } from 'vitest'
import { checkProjectName } from '@hangar/shared'
import { previewName, pullRequestEvent } from './service.ts'

describe('preview names (D73)', () => {
  it('ends with the pull request number', () => {
    expect(previewName('blog', 12)).toBe('blog-pr-12')
  })

  it('fits a long name and stays a valid name', () => {
    const name = previewName('a-very-long-application-name-that-fills-it', 1234)
    expect(name.endsWith('-pr-1234')).toBe(true)
    expect(checkProjectName(name)).toBeNull()
  })
})

describe('pull request events', () => {
  it('reads the fields previews need from a GitHub payload', () => {
    const event = pullRequestEvent.parse({
      action: 'opened',
      number: 7,
      pull_request: {
        head: { ref: 'feature/x', sha: 'a'.repeat(40), repo: { full_name: 'you/blog' } },
        title: 'ignored',
      },
      repository: { full_name: 'you/blog' },
      sender: { login: 'you' },
    })
    expect(event.pull_request.head.ref).toBe('feature/x')
  })

  it('accepts a pull request whose fork was deleted', () => {
    const event = pullRequestEvent.safeParse({
      action: 'closed',
      number: 7,
      pull_request: { head: { ref: 'x', sha: 'b'.repeat(40), repo: null } },
      repository: { full_name: 'you/blog' },
    })
    expect(event.success).toBe(true)
  })
})
