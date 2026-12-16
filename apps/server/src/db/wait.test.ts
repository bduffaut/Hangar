import { describe, expect, it, vi } from 'vitest'
import { waitForDatabase } from './wait.ts'

const log = () => ({ info: vi.fn(), warn: vi.fn() })
const noSleep = () => Promise.resolve()

describe('waiting for the database', () => {
  it('goes on at once when the database answers', async () => {
    const pool = { query: vi.fn().mockResolvedValue({ rows: [] }) }
    const logger = log()
    await waitForDatabase(pool as never, logger, { sleep: noSleep })
    expect(pool.query).toHaveBeenCalledTimes(1)
    expect(logger.warn).not.toHaveBeenCalled()
  })

  it('tries again while the database is starting', async () => {
    const refused = Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' })
    const pool = {
      query: vi
        .fn()
        .mockRejectedValueOnce(refused)
        .mockRejectedValueOnce(refused)
        .mockResolvedValue({}),
    }
    const logger = log()
    await waitForDatabase(pool as never, logger, { sleep: noSleep })
    expect(pool.query).toHaveBeenCalledTimes(3)
    expect(logger.warn).toHaveBeenCalledTimes(1)
    expect(logger.info).toHaveBeenCalledWith({ attempt: 3 }, 'The database is ready')
  })

  it('gives up after its tries, so Docker can restart Hangar', async () => {
    const pool = { query: vi.fn().mockRejectedValue(new Error('down')) }
    await expect(
      waitForDatabase(pool as never, log(), { tries: 3, sleep: noSleep }),
    ).rejects.toThrow('down')
    expect(pool.query).toHaveBeenCalledTimes(3)
  })
})
