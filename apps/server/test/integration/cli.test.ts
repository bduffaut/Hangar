// The hangar CLI (src/hangar.ts) as it runs on a server: inside hangar-core, against a real app.
import { execFileSync } from 'node:child_process'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness } from './harness.ts'

const h = createHarness()

/** Runs `hangar …` inside hangar-core; returns its output and exit code. */
function hangar(...args: string[]): { code: number; out: string } {
  try {
    const out = execFileSync(
      'docker',
      ['exec', 'hangar-core', 'pnpm', '--silent', '--filter', '@hangar/server', 'cli', ...args],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 300_000 },
    )
    return { code: 0, out }
  } catch (error) {
    const e = error as { status: number; stdout: string; stderr: string }
    return { code: e.status, out: `${e.stdout}${e.stderr}` }
  }
}

beforeAll(() => h.start())
afterAll(() => h.close())

describe('hangar', () => {
  it('deploys an app, shows it running, prints its logs and runs a command in it', async () => {
    const project = await h.createProject('cli', {
      repoUrl: '',
      branch: '',
      kind: 'image',
      image: 'nginx:1.27-alpine',
      port: 80,
    })
    const deploy = hangar('deploy', project.name)
    expect(deploy.out).toContain('ready')
    expect(deploy.code).toBe(0)

    const status = hangar('status')
    expect(status.code).toBe(0)
    expect(status.out).toMatch(new RegExp(`${project.name}\\s+running\\s+#1`))

    const exec = hangar('exec', project.name, '--', 'cat', '/etc/os-release')
    expect(exec.code).toBe(0)
    expect(exec.out).toContain('Alpine')

    expect(hangar('logs', project.name, '--build').out).toContain('#1  ready')
    expect(hangar('history', project.name).out).toContain('← live')
  })

  it('says what is wrong, with a non-zero exit code', () => {
    const missing = hangar('logs', 'no-such-app')
    expect(missing.code).not.toBe(0)
    expect(missing.out).toContain('There is no app named no-such-app')
    expect(hangar('no-such-command').code).not.toBe(0)
  })
})
