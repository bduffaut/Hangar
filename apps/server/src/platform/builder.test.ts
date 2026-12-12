import { describe, expect, it } from 'vitest'
import { railpackCommands, railpackEnv, secretsHash } from './builder.ts'

describe('Railpack overrides', () => {
  it('passes the advanced build and start commands as the variables Railpack reads', () => {
    expect(railpackCommands({})).toEqual({})
    expect(
      railpackCommands({ commands: { build: 'npm run build:prod', start: 'node out.js' } }),
    ).toEqual({
      RAILPACK_BUILD_CMD: 'npm run build:prod',
      RAILPACK_START_CMD: 'node out.js',
    })
  })

  it('changes the cache fingerprint when a command changes', () => {
    const a = secretsHash({ A: '1', ...railpackCommands({ commands: { start: 'node a.js' } }) })
    const b = secretsHash({ A: '1', ...railpackCommands({ commands: { start: 'node b.js' } }) })
    expect(a).not.toBe(b)
  })

  it('keeps env vars that would steer the build tools away from Railpack', () => {
    expect(railpackEnv({ LD_PRELOAD: 'x', GIT_DIR: 'y', API_URL: 'z' })).toEqual({ API_URL: 'z' })
  })
})
