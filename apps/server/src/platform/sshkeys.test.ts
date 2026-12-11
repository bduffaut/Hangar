import { describe, expect, it } from 'vitest'
import { fingerprint, generateSshKey, parseKeyscan } from './sshkeys.ts'

describe('ssh keys', () => {
  it('makes an OpenSSH ed25519 key pair', () => {
    const { privateKey, publicKey } = generateSshKey('hangar-backups')
    expect(privateKey).toMatch(/^-----BEGIN OPENSSH PRIVATE KEY-----\n/)
    expect(privateKey.trim()).toMatch(/-----END OPENSSH PRIVATE KEY-----$/)
    expect(publicKey).toMatch(
      /^ssh-ed25519 AAAAC3NzaC1lZDI1NTE5[A-Za-z0-9+/]+={0,2} hangar-backups$/,
    )
    const body = Buffer.from(privateKey.split('\n').slice(1, -2).join(''), 'base64')
    expect(body.subarray(0, 15).toString()).toBe('openssh-key-v1\0')
  })

  it('keeps only the asked host’s keys from a scan', () => {
    const output = [
      '# nas.lan:2222 SSH-2.0-OpenSSH_9.6',
      '[nas.lan]:2222 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl',
      '[evil]:2222 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl',
      '[nas.lan]:2222 ssh-dss AAAAB3',
    ].join('\n')
    const keys = parseKeyscan(output, 'nas.lan', 2222)
    expect(keys).toHaveLength(1)
    expect(fingerprint(keys[0]!)).toMatch(/^ssh-ed25519 SHA256:[A-Za-z0-9+/]+$/)
    expect(parseKeyscan('nas.lan ssh-rsa AAAAB3NzaC1yc2E=', 'nas.lan', 22)).toEqual([
      'nas.lan ssh-rsa AAAAB3NzaC1yc2E=',
    ])
  })
})
