import { describe, expect, it } from 'vitest'
import { parseDf } from './host.ts'

describe('parseDf', () => {
  it('reads the total and used blocks of df -kP', () => {
    const output = `Filesystem     1024-blocks      Used Available Capacity Mounted on
/dev/sdb1        976284640 512000000 464284640      53% /drive`
    expect(parseDf(output)).toEqual({ usedBytes: 512000000 * 1024, totalBytes: 976284640 * 1024 })
  })
  it('gives null for anything else', () => {
    expect(parseDf('')).toBeNull()
    expect(parseDf('df: /drive: No such file or directory')).toBeNull()
  })
})
