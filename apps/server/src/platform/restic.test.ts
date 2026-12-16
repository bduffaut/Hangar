import { describe, expect, it } from 'vitest'
import {
  backupCommand,
  parseBackupSummary,
  parseSnapshotIds,
  quote,
  repositoryFor,
  resticError,
  restoreCommand,
} from './restic.ts'

describe('restic', () => {
  it('places the repository on the main disk, a library, or S3', () => {
    expect(repositoryFor({ kind: 'disk' }, 'pw').env.RESTIC_REPOSITORY).toBe('/repo')
    const library = repositoryFor({ kind: 'library', path: '/mnt/backup' }, 'pw')
    expect(library.mounts).toContainEqual(
      expect.objectContaining({ type: 'bind', source: '/mnt/backup', target: '/target' }),
    )
    expect(library.network).toBeNull()
    const s3 = repositoryFor(
      {
        kind: 's3',
        endpoint: 'https://s3.example.com/',
        bucket: 'home',
        prefix: '/hangar/',
        region: '',
        accessKeyId: 'id',
        secretAccessKey: 'secret',
      },
      'pw',
    )
    expect(s3.url).toBe('s3:https://s3.example.com/home/hangar')
    expect(s3.env.AWS_SECRET_ACCESS_KEY).toBe('secret')
    expect(s3.env.AWS_DEFAULT_REGION).toBeUndefined()
    expect(s3.network).toBe('bridge')
  })

  it('quotes what goes into a command', () => {
    expect(quote("it's")).toBe(`'it'\\''s'`)
    expect(backupCommand('/data/a/b', ['app:a'])).toContain("--tag 'app:a' '/data/a/b'")
    const restore = restoreCommand('abc', '/data/a/b')
    // Nothing is deleted until the whole snapshot has been read, and nothing makes a repository.
    expect(restore.indexOf('restic restore')).toBeLessThan(restore.indexOf('-exec rm -rf'))
    expect(restore).not.toContain('init')
  })

  it('reads the backup summary and the snapshot list', () => {
    const output = [
      '{"message_type":"status","percent_done":0.5}',
      'warning: something',
      '{"message_type":"summary","snapshot_id":"f00d","data_added":10,"total_bytes_processed":99}',
    ].join('\n')
    expect(parseBackupSummary(output)).toEqual({
      snapshotId: 'f00d',
      bytesAdded: 10,
      bytesTotal: 99,
    })
    expect(parseBackupSummary('nothing')).toBeNull()
    expect(parseSnapshotIds('[{"id":"a"},{"id":"b"}]')).toEqual(new Set(['a', 'b']))
    expect(parseSnapshotIds('Fatal: no repo')).toBeNull()
  })

  it('reports the last thing restic said', () => {
    expect(resticError('{"x":1}\nFatal: wrong password or no key found\n')).toBe(
      'wrong password or no key found',
    )
  })
})

describe('sftp repositories', () => {
  const sftp = {
    kind: 'sftp' as const,
    host: 'nas.lan',
    port: 2222,
    user: 'hangar',
    path: 'backups/hangar',
    privateKey: 'SECRET-KEY-BODY',
    hostKeys: ['[nas.lan]:2222 ssh-ed25519 AAAA'],
  }

  it('keeps the key and host keys in the environment and routes restic through ssh', () => {
    const repo = repositoryFor(sftp, 'pw')
    expect(repo.url).toBe('sftp:hangar@nas.lan:backups/hangar')
    expect(repo.env.HANGAR_SSH_KEY).toBe('SECRET-KEY-BODY')
    expect(repo.env.HANGAR_KNOWN_HOSTS).toBe('[nas.lan]:2222 ssh-ed25519 AAAA')
    expect(repo.prelude).toContain('StrictHostKeyChecking=yes')
    expect(repo.prelude).toContain('-p 2222 hangar@nas.lan -s sftp')
    expect(repo.prelude).not.toContain('SECRET-KEY-BODY')
  })

  it('explains a changed host key and a refused key', () => {
    expect(resticError('Host key verification failed.\nFatal: unable to open')).toMatch(
      /different host key/,
    )
    expect(resticError('hangar@nas: Permission denied (publickey).')).toMatch(/authorized_keys/)
  })
})
