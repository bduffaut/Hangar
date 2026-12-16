import { describe, expect, it, vi } from 'vitest'
import { READ_TIMEOUT_MS, request, RequestFailed } from './request.ts'

const ok = (status = 200) => new Response('{}', { status })
const noWait = () => Promise.resolve()

describe('request', () => {
  it('returns the first answer of a read that worked', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(ok())
    const response = await request('/x', {}, { method: 'GET', fetchImpl, wait: noWait })
    expect(response.status).toBe(200)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('tries a read once more when Hangar is restarting', async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(ok(502)).mockResolvedValueOnce(ok(200))
    const response = await request('/x', {}, { method: 'GET', fetchImpl, wait: noWait })
    expect(response.status).toBe(200)
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('tries a read once more when it could not connect', async () => {
    const fetchImpl = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(ok())
    await request('/x', {}, { method: 'GET', fetchImpl, wait: noWait })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('gives up after the second try', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(
      request('/x', {}, { method: 'GET', fetchImpl, wait: noWait }),
    ).rejects.toMatchObject({ reason: 'network' })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('never repeats a change', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(ok(503))
    const response = await request('/x', {}, { method: 'POST', fetchImpl, wait: noWait })
    expect(response.status).toBe(503)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('does not retry a refusal', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(ok(400))
    await request('/x', {}, { method: 'GET', fetchImpl, wait: noWait })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('gives up on a request that hangs', async () => {
    vi.useFakeTimers()
    const fetchImpl = vi.fn(
      (_url: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_, reject) =>
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))),
        ),
    )
    const pending = request('/x', {}, { method: 'GET', fetchImpl, wait: noWait })
    const settled = expect(pending).rejects.toBeInstanceOf(RequestFailed)
    await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS + 1)
    await settled
    await expect(pending).rejects.toMatchObject({ reason: 'timeout' })
    // A read that timed out is not tried again: the server may be busy, not down.
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })
})
