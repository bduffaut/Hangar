import { describe, expect, it } from 'vitest'
import { bindPropagation } from './docker.ts'

describe('bind mount propagation', () => {
  it('keeps ordinary folders private', () => {
    expect(bindPropagation('/srv/media')).toBe('rprivate')
    expect(bindPropagation('/proc')).toBe('rprivate')
    expect(bindPropagation('/var/lib/dockerish')).toBe('rprivate')
  })

  it('uses rslave for a folder that holds Docker’s data, which Docker 29 requires', () => {
    expect(bindPropagation('/')).toBe('rslave')
    expect(bindPropagation('/var')).toBe('rslave')
    expect(bindPropagation('/var/lib/')).toBe('rslave')
    expect(bindPropagation('/var/lib/docker/volumes/x')).toBe('rslave')
  })
})
