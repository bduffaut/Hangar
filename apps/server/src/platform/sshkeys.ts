import { createHash, generateKeyPairSync, randomBytes } from 'node:crypto'

// SSH keys for SFTP backups (D70). Hangar makes its own ed25519 key for the destination, so the
// admin only adds one line to the other computer, and nothing of theirs is ever pasted in. The
// private key is written in OpenSSH's own format, which every ssh client reads.

const sshString = (value: Buffer | string) => {
  const bytes = typeof value === 'string' ? Buffer.from(value) : value
  const length = Buffer.alloc(4)
  length.writeUInt32BE(bytes.length)
  return Buffer.concat([length, bytes])
}
const uint32 = (n: number) => {
  const b = Buffer.alloc(4)
  b.writeUInt32BE(n >>> 0)
  return b
}

export interface SshKeyPair {
  /** `-----BEGIN OPENSSH PRIVATE KEY-----` … */
  privateKey: string
  /** `ssh-ed25519 AAAA… comment`, for authorized_keys. */
  publicKey: string
}

export function generateSshKey(comment = 'hangar-backups'): SshKeyPair {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const pub = Buffer.from(publicKey.export({ format: 'jwk' }).x!, 'base64url')
  const seed = Buffer.from(privateKey.export({ format: 'jwk' }).d!, 'base64url')
  const blob = Buffer.concat([sshString('ssh-ed25519'), sshString(pub)])
  const check = randomBytes(4).readUInt32BE()
  let secret = Buffer.concat([
    uint32(check),
    uint32(check),
    sshString('ssh-ed25519'),
    sshString(pub),
    sshString(Buffer.concat([seed, pub])),
    sshString(comment),
  ])
  // Padded to the cipher's block size (8 for "none") with 1, 2, 3, …
  const pad = (8 - (secret.length % 8)) % 8
  secret = Buffer.concat([secret, Buffer.from(Array.from({ length: pad }, (_, i) => i + 1))])
  const body = Buffer.concat([
    Buffer.from('openssh-key-v1\0'),
    sshString('none'),
    sshString('none'),
    sshString(''),
    uint32(1),
    sshString(blob),
    sshString(secret),
  ])
  const lines = body.toString('base64').match(/.{1,70}/g)!
  return {
    privateKey: [
      '-----BEGIN OPENSSH PRIVATE KEY-----',
      ...lines,
      '-----END OPENSSH PRIVATE KEY-----',
      '',
    ].join('\n'),
    publicKey: `ssh-ed25519 ${blob.toString('base64')} ${comment}`,
  }
}

/**
 * The host keys in `ssh-keyscan` output, as known_hosts lines. Comments and keys of other hosts
 * are dropped, so a scan can only ever add keys for the host that was asked.
 */
export function parseKeyscan(output: string, host: string, port: number): string[] {
  const name = port === 22 ? host : `[${host}]:${port}`
  const keys: string[] = []
  for (const line of output.split('\n')) {
    const parts = line.trim().split(/\s+/)
    if (parts.length < 3 || line.trim().startsWith('#')) continue
    const [who, type, key] = parts as [string, string, string]
    if (who !== name || !/^(ssh-ed25519|ecdsa-sha2-nistp\d+|ssh-rsa)$/.test(type)) continue
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(key)) continue
    keys.push(`${name} ${type} ${key}`)
  }
  return [...new Set(keys)]
}

/** `SHA256:…`, the way `ssh-keygen -lf` prints a key's fingerprint. */
export function fingerprint(knownHostsLine: string): string {
  const [, type, key] = knownHostsLine.split(' ')
  const digest = createHash('sha256')
    .update(Buffer.from(key ?? '', 'base64'))
    .digest('base64')
    .replace(/=+$/, '')
  return `${type} SHA256:${digest}`
}
