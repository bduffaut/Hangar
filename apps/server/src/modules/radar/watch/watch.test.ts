import { nicknameOf } from '@hangar/shared'
import { describe, expect, it } from 'vitest'
import { classify } from './classify.ts'
import { appOfRouter, readLine, tally } from './ingest.ts'
import { alertnessOf, dangerScore, earnsBlock, pointsLost } from './score.ts'

const at = '2026-12-22T10:01:00.5Z'
const line = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    StartUTC: at,
    entryPointName: 'public',
    RouterName: 'public-blog@file',
    ClientHost: '172.18.0.5',
    RequestHost: 'blog.example.com',
    RequestMethod: 'GET',
    RequestPath: '/post?token=secret',
    DownstreamStatus: 200,
    DownstreamContentSize: 1200,
    Duration: 25_000_000,
    'request_Cf-Connecting-Ip': '203.0.113.7',
    'request_Cf-Ipcountry': 'NL',
    'request_User-Agent': 'Mozilla/5.0',
    ...over,
  })
const kind = (target: string, status = 404, agent: string | null = 'Mozilla/5.0') =>
  classify({ target, status, agent })

describe('what a request was after', () => {
  it.each([
    ['/.env', 'secrets'],
    ['/api/.env.production', 'secrets'],
    ['/.aws/credentials', 'secrets'],
    ['/.git/config', 'code'],
    ['/backup.sql', 'code'],
    ['/wp-login.php', 'wordpress'],
    ['/blog/wp-includes/wlwmanifest.xml', 'wordpress'],
    ['/phpmyadmin/', 'admin'],
    ['/cgi-bin/luci', 'exploit'],
    ['/vendor/phpunit/phpunit/src/Util/PHP/eval-stdin.php', 'exploit'],
    ['/a?id=1%20UNION%20SELECT%20password', 'injection'],
    ['/a?id=1+union+all+select+1', 'injection'],
    ['/?x=${jndi:ldap://x}', 'injection'],
    ['/x?f=..%2f..%2f..%2fetc%2fpasswd', 'traversal'],
    ['/x?f=%252e%252e%252f%252e%252e%252f', 'traversal'],
  ])('%s is %s', (target, expected) => {
    expect(kind(target)).toBe(expected)
  })

  it('leaves ordinary requests alone', () => {
    for (const ok of [
      '/',
      '/environment',
      '/docs/.env-files-explained',
      '/search?q=union+square+hotel',
      '/select?union=yes',
      '/gitea/user/repo.git/info/refs?service=git-upload-pack',
      '/owa-guide',
      '/shelling-peas',
      '/actuators',
      '/a/../b',
      '/robots.txt',
      '/files/database.png',
    ]) {
      expect(kind(ok), ok).toBeNull()
    }
  })

  it('does not call the owner of a real WordPress an attacker', () => {
    expect(kind('/wp-login.php', 200)).toBeNull()
    expect(kind('/wp-admin/', 302)).toBeNull()
    expect(kind('/phpmyadmin/', 200)).toBeNull()
  })

  it('knows scanning tools by name, but not curl', () => {
    expect(kind('/', 200, 'Mozilla/5.0 (compatible; Nuclei - Open-source)')).toBe('scanner')
    expect(kind('/', 200, 'curl/8.1')).toBeNull()
    expect(kind('/', 200, null)).toBeNull()
  })

  it('stays fast on a huge or hostile address', () => {
    const before = performance.now()
    for (const c of ['/', '.', "'", ' ', '../', '%25', '`', 'a/']) kind(c.repeat(50_000))
    expect(performance.now() - before).toBeLessThan(500)
  })
})

describe('reading the log', () => {
  it('takes the visitor from Cloudflare on the tunnel, and never keeps what follows the ?', () => {
    const seen = readLine(line())!
    expect(seen).toMatchObject({
      source: 'internet',
      address: '203.0.113.7',
      country: 'NL',
      app: 'blog',
      path: '/post',
      ms: 25,
      kind: null,
      blocked: false,
    })
    expect(JSON.stringify(seen)).not.toContain('secret')
  })

  it('does not believe those headers anywhere else', () => {
    expect(readLine(line({ entryPointName: 'web', ClientHost: '192.168.1.9' }))).toMatchObject({
      source: 'network',
      address: '192.168.1.9',
      country: null,
    })
    expect(
      readLine(line({ entryPointName: 'websecure', ClientHost: '198.51.100.4' })),
    ).toMatchObject({ source: 'internet', address: '198.51.100.4', country: null })
  })

  it('counts Tailscale without an address, and never as an attack', () => {
    expect(
      readLine(line({ entryPointName: 'https8401', RequestPath: '/.env', DownstreamStatus: 404 })),
    ).toMatchObject({ source: 'tailscale', address: null, kind: null })
  })

  it('skips health checks, half lines and nonsense', () => {
    expect(readLine(line({ entryPointName: 'traefik' }))).toBeNull()
    expect(readLine(line().slice(0, 80))).toBeNull()
    expect(readLine('')).toBeNull()
    expect(readLine(line({ StartUTC: 'x' }))).toBeNull()
  })

  it('knows the app from the route', () => {
    expect(appOfRouter('secure_public_blog@file')).toBe('blog')
    expect(appOfRouter('app-public-thing@file')).toBe('public-thing')
    expect(appOfRouter('tower-private@file')).toBe('Hangar')
    expect(appOfRouter('fallback@file')).toBe('')
    expect(appOfRouter('')).toBe('')
  })

  it('adds requests up per app and per address', () => {
    const seen = [
      line(),
      line({ RequestPath: '/.env', DownstreamStatus: 404 }),
      line({ DownstreamStatus: 401 }),
      line({ RouterName: 'hangar-blocked@file', RequestPath: '/.env', DownstreamStatus: 418 }),
    ].map((l) => readLine(l)!)
    const { buckets, addresses } = tally(seen)
    expect(buckets.find((b) => b.app === 'blog')).toMatchObject({
      at: new Date('2026-12-22T10:00:00Z'),
      requests: 3,
      errors: 1,
      refused: 1,
      attacks: 1,
      blocked: 0,
    })
    expect(buckets.find((b) => b.app === '')).toMatchObject({ requests: 1, blocked: 1, errors: 0 })
    expect(addresses).toHaveLength(1)
    expect(addresses[0]).toMatchObject({
      day: '2026-12-22',
      requests: 4,
      attacks: 1,
      blocked: 1,
      kinds: { secrets: 1 },
      app: 'blog',
    })
  })
})

describe('scores', () => {
  const none = { kinds: {}, attacks: 0, refused: 0, errors: 0 }
  it('grows with what an address tries, up to 100', () => {
    expect(dangerScore(none)).toBe(0)
    expect(dangerScore({ ...none, kinds: { wordpress: 1 }, attacks: 1 })).toBe(25)
    expect(dangerScore({ ...none, kinds: { secrets: 50, code: 50 }, attacks: 100 })).toBe(100)
  })

  it('never blocks for wrong passwords, broken links or one or two odd requests', () => {
    expect(earnsBlock({ ...none, refused: 5000, errors: 5000 })).toBe(false)
    expect(earnsBlock({ ...none, kinds: { injection: 2 }, attacks: 2 })).toBe(false)
    expect(earnsBlock({ ...none, kinds: { secrets: 3 }, attacks: 3 })).toBe(true)
  })

  it('says how the hour looks, and what findings cost', () => {
    expect(alertnessOf({ attacks: 0, attackers: 0 })).toBe('calm')
    expect(alertnessOf({ attacks: 5, attackers: 1 })).toBe('watchful')
    expect(alertnessOf({ attacks: 600, attackers: 1 })).toBe('attack')
    expect(pointsLost(['high', 'low'])).toBe(28)
    expect(pointsLost(Array(20).fill('high'))).toBe(70)
  })

  it('gives an address the same name every time', () => {
    expect(nicknameOf('203.0.113.7')).toBe(nicknameOf('203.0.113.7'))
    const names = new Set(Array.from({ length: 200 }, (_, i) => nicknameOf(`203.0.113.${i}`)))
    expect(names.size).toBeGreaterThan(150)
  })
})
