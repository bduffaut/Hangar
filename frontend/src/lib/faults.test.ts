import { describe, expect, it } from 'vitest'
import { breaksPage, isApiError } from './faults.ts'

describe('breaksPage', () => {
  it('takes down a page that could not be drawn', () => {
    expect(breaksPage('render function')).toBe(true)
    expect(breaksPage('setup function')).toBe(true)
    expect(breaksPage('https://vuejs.org/error-reference/#runtime-1')).toBe(true)
  })
  it('leaves the page for a failed click or watcher', () => {
    expect(breaksPage('component event handler')).toBe(false)
    expect(breaksPage('https://vuejs.org/error-reference/#runtime-5')).toBe(false)
    expect(breaksPage('watcher callback')).toBe(false)
  })
})

describe('isApiError', () => {
  it('knows a refusal from a fault', () => {
    expect(isApiError({ status: 400, message: 'No' })).toBe(true)
    expect(isApiError(new Error('boom'))).toBe(false)
    expect(isApiError(null)).toBe(false)
  })
})

describe('reportFault', () => {
  it('says a fault once, with the API’s own words when there are some', async () => {
    const { reportFault, setFaultReporter } = await import('./faults.ts')
    const said: string[] = []
    setFaultReporter((summary) => said.push(summary))
    expect(reportFault({ status: 409, message: 'Name taken' }, 'Oops', 1000)).toBe(true)
    expect(reportFault({ status: 409, message: 'Name taken' }, 'Oops', 2000)).toBe(false)
    expect(reportFault(new Error('x'), 'Oops', 3000)).toBe(true)
    expect(reportFault({ status: 409, message: 'Name taken' }, 'Oops', 9000)).toBe(true)
    expect(said).toEqual(['Name taken', 'Oops', 'Name taken'])
    setFaultReporter(null)
  })
})
