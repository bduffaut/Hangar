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
    expect(restoreCommand('abc', '/data/a/b')).toContain("find '/data/a/b' -mindepth 1 -delete")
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
