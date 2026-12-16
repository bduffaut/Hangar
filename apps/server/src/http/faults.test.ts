import { describe, expect, it } from 'vitest'
import { describeFault } from './faults.ts'

const err = (fields: Record<string, unknown>) => Object.assign(new Error('x'), fields)

describe('describeFault', () => {
  it('names Docker when its socket does not answer', () => {
    const fault = describeFault(
      err({ code: 'ECONNREFUSED', syscall: 'connect', address: '/var/run/docker.sock' }),
    )
    expect(fault).toMatchObject({ status: 503, code: 'docker_unavailable' })
  })

  it('names the database when Postgres is restarting', () => {
    expect(describeFault(err({ code: '57P01' }))).toMatchObject({ code: 'database_unavailable' })
    expect(describeFault(err({ code: 'ECONNREFUSED', port: 5432 }))).toMatchObject({
      code: 'database_unavailable',
    })
  })

  it('names the database when its container is gone or the connection drops', () => {
    const gone = err({ code: 'ENOTFOUND', hostname: 'hangar-db' })
    expect(describeFault(gone)).toMatchObject({ code: 'database_unavailable' })
    const dropped = new Error('Connection terminated unexpectedly')
    expect(describeFault(dropped)).toMatchObject({ code: 'database_unavailable' })
  })

  it('says when something took too long', () => {
    expect(describeFault(err({ code: 'ETIMEDOUT' }))).toMatchObject({ status: 504 })
    expect(describeFault(Object.assign(new Error('t'), { name: 'TimeoutError' }))).toMatchObject({
      code: 'timed_out',
    })
  })

  it('looks inside a fetch failure', () => {
    const wrapped = new TypeError('fetch failed', { cause: err({ code: 'ENOTFOUND' }) })
    expect(describeFault(wrapped)).toMatchObject({ code: 'service_unavailable' })
  })

  it('leaves real bugs alone', () => {
    expect(describeFault(new TypeError('undefined is not a function'))).toBeNull()
    expect(describeFault(null)).toBeNull()
  })
})
