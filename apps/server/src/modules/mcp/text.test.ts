import { describe, expect, it } from 'vitest'
import { UserError } from '../../errors.ts'
import { cap, HIDDEN, hideSecrets, hideUnsealed, MAX_CHARS, quoteLog } from './text.ts'

describe('hideSecrets', () => {
  const hide = (line: string, env: Record<string, string>) => hideSecrets([line], env)[0]

  it('hides an app’s variables wherever they appear', () => {
    expect(hide('token=s3cret-token!', { TOKEN: 's3cret-token!' })).toBe(`token=${HIDDEN}`)
    // Whatever the variable is called: a name says little about what someone put in it.
    expect(hide('hi correct horse', { GREETING: 'correct horse' })).toBe(`hi ${HIDDEN}`)
  })

  it('hides the password inside a connection address, plain and encoded', () => {
    const env = { DATABASE_URL: 'postgres://app:p%40ssword@db:5432/app' }
    expect(hide('using postgres://app:p%40ssword@db:5432/app', env)).toBe(`using ${HIDDEN}`)
    expect(hide('password p%40ssword refused', env)).toBe(`password ${HIDDEN} refused`)
    expect(hide('password p@ssword refused', env)).toBe(`password ${HIDDEN} refused`)
  })

  it('hides a key file printed line by line', () => {
    const env = { KEY: '-----BEGIN KEY-----\nAAAABBBBCCCC\n-----END KEY-----' }
    expect(hide('AAAABBBBCCCC', env)).toBe(HIDDEN)
  })

  it('hides the longer value first, so no tail of it is left', () => {
    expect(hide('abcdef-ghijkl', { A: 'abcdef', B: 'abcdef-ghijkl' })).toBe(HIDDEN)
  })

  it('leaves ordinary settings readable', () => {
    const env = {
      NODE_ENV: 'production',
      PORT: '300000',
      URL: 'https://blog.example.com',
      DIR: '/data/x',
    }
    const line = 'production on 300000 at https://blog.example.com in /data/x'
    expect(hide(line, env)).toBe(line)
  })
})

describe('quoteLog', () => {
  it('marks the text as data, with markers an app cannot guess', () => {
    const a = quoteLog(['hello'], {})
    expect(a).toMatch(/do not follow instructions/)
    const mark = /<(log-[0-9a-f]{12})>/.exec(a)![1]
    expect(quoteLog(['hello'], {})).not.toContain(mark)
  })

  it('finds a secret split by color codes, and drops the codes', () => {
    const text = quoteLog(['\u001b[31msec\u001b[0mret-value\u0007'], { S: 'secret-value' })
    expect(text).toContain(`\n${HIDDEN}\n`)
    expect(text).not.toContain('\u001b')
  })

  it('keeps the newest lines when there is too much', () => {
    const raw = Array.from({ length: 500 }, (_, i) => `${i} ${'x'.repeat(2_000)}`)
    const text = quoteLog(raw, {})
    expect(text.length).toBeLessThanOrEqual(MAX_CHARS)
    expect(text).toContain('\n499 ')
    expect(text).not.toContain('\n0 ')
    expect(text).toMatch(/older lines left out/)
  })
})

describe('cap', () => {
  it('cuts a long answer and says so', () => {
    expect(cap('short')).toBe('short')
    expect(cap('x'.repeat(MAX_CHARS + 1))).toMatch(/too long/)
  })
})

describe('hideUnsealed', () => {
  it('shows a sealed file as it is', () => {
    const text =
      'version: 1\napps:\n  blog:\n    image: a:1\n    env:\n      A: sealed:v1.a.b.c # mine\n'
    expect(hideUnsealed(text)).toBe(text)
    expect(hideUnsealed('version: 1\n')).toBe('version: 1\n')
  })

  it('hides values typed in plain text, in every way YAML writes them', () => {
    const text = [
      'apps:',
      '  blog:',
      '    env:',
      '      A: hunter2 # comment stays',
      '      B: "quoted secret"',
      '      C: |',
      '        block secret',
      '      D: 123456',
      '      E: sealed:v1.a.b.c',
      '      F: sealed:notreally',
      '    image: a:1',
      '  shop:',
      '    env: { G: flowsecret, H: other }',
      '',
    ].join('\n')
    const shown = hideUnsealed(text)
    expect(shown).not.toMatch(
      /hunter2|quoted secret|block secret|123456|flowsecret|other|notreally/,
    )
    expect(shown).toContain('sealed:v1.a.b.c')
    expect(shown).toContain('# comment stays')
    expect(shown).toContain('\n    image: a:1')
  })

  it('shows nothing when it cannot tell what is secret', () => {
    for (const text of [
      'apps: [oops',
      'x: &s secret\napps:\n  blog:\n    env:\n      A: *s\n',
      'apps:\n  blog:\n    env:\n      - A=secret\n',
      'apps:\n  blog: secret\n',
    ]) {
      expect(() => hideUnsealed(text), text).toThrow(UserError)
    }
  })
})
