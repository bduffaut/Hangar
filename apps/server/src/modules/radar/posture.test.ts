import { describe, expect, it } from 'vitest'
import { type PostureSnapshot, postureFindings } from './posture.ts'

const base: PostureSnapshot = {
  sockets: [],
  ssh: null,
  published: [],
  apps: [],
  backupsOn: true,
  facesInternet: false,
}
const everywhere = (port: number) => ({ address: '0.0.0.0', port, everywhere: true })

describe('posture findings', () => {
  it('finds nothing on a tidy computer', () => {
    expect(
      postureFindings({
        ...base,
        sockets: [
          everywhere(22),
          everywhere(80),
          everywhere(443),
          { address: '192.168.1.5', port: 8080, everywhere: false },
        ],
        ssh: {
          permitRootLogin: 'prohibit-password',
          passwordAuthentication: false,
          keyboardInteractive: false,
        },
      }),
    ).toEqual([])
  })

  it('ranks open ports by what answers', () => {
    const found = postureFindings({
      ...base,
      sockets: [everywhere(2375), everywhere(5432), everywhere(9000)],
    })
    expect(found.map((f) => [f.check, f.subject, f.severity])).toEqual([
      ['docker-api-open', 'port:2375', 'high'],
      ['database-open', 'port:5432', 'medium'],
      ['port-open', 'port:9000', 'low'],
    ])
    expect(found[1]!.title).toContain('PostgreSQL')
  })

  it("reports a container's port once, by the container", () => {
    const found = postureFindings({
      ...base,
      sockets: [everywhere(6379), { address: '::', port: 6379, everywhere: true }],
      published: [
        { container: 'cache', image: 'redis:7', port: 6379, protocol: 'tcp', projectId: null },
      ],
    })
    expect(found).toHaveLength(1)
    expect(found[0]!.check).toBe('database-open')
    expect(found[0]!.detail).toContain('cache (redis:7)')
  })

  it('checks SSH, more strictly on a computer facing the internet', () => {
    const ssh = { permitRootLogin: 'yes', passwordAuthentication: true, keyboardInteractive: false }
    const home = postureFindings({ ...base, ssh })
    expect(home.map((f) => [f.check, f.severity])).toEqual([
      ['ssh-root-login', 'medium'],
      ['ssh-password', 'low'],
    ])
    const exposed = postureFindings({ ...base, ssh, facesInternet: true })
    expect(exposed.map((f) => f.severity)).toEqual(['high', 'high'])
  })

  it('names weak variables, offers updates and wants backups', () => {
    const found = postureFindings({
      ...base,
      backupsOn: false,
      apps: [
        {
          id: 'p1',
          name: 'Wiki',
          weakSecrets: ['DB_PASSWORD'],
          update: { current: '1.0', newest: '1.2' },
          keepsData: true,
        },
        { id: 'p2', name: 'Site', weakSecrets: [], update: null, keepsData: false },
      ],
    })
    expect(found.map((f) => [f.check, f.projectId])).toEqual([
      ['weak-secret', 'p1'],
      ['outdated-image', 'p1'],
      ['no-backups', null],
    ])
    expect(found[0]!.detail).toContain('`DB_PASSWORD`')
    expect(found[1]!.fix).toMatchObject({ id: 'update-image', label: 'Update to 1.2' })
    expect(found[2]!.detail).toContain('1 app keeps')
  })
})
