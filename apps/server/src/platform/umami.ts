import { z } from 'zod'

// Umami's API (D59), as of 3.5: sign in for a token, then manage websites and read their numbers.
// Core reaches Umami on the app network, never through its public address.

export class UmamiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
    this.name = 'UmamiError'
  }
}

/** The password was right, but Umami wants a code Hangar cannot give. */
export class UmamiTwoFactorError extends Error {}

/** The password every new Umami starts with; Hangar replaces it before anyone else can use it. */
export const UMAMI_START_USER = 'admin'
export const UMAMI_START_PASSWORD = 'umami'

const count = z.coerce.number().catch(0)
const totals = z.object({
  pageviews: count,
  visitors: count,
  visits: count,
  bounces: count,
  totaltime: count,
})
export type UmamiTotals = z.infer<typeof totals>

const stats = totals.extend({ comparison: totals.optional() })
const point = z.object({ x: z.string(), y: count })
const series = z.object({ pageviews: z.array(point), sessions: z.array(point) })
const rows = z.array(z.object({ x: z.string().nullable(), y: count }))

export interface UmamiRange {
  startAt: number
  endAt: number
}

const TIMEOUT_MS = 8000

export function createUmami(origin: string) {
  async function call(
    path: string,
    init: { method?: string; token?: string; body?: unknown } = {},
  ): Promise<unknown> {
    const response = await fetch(`${origin}${path}`, {
      method: init.method ?? 'GET',
      headers: {
        accept: 'application/json',
        ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }).catch((error: unknown) => {
      throw new UmamiError(0, `Umami did not answer: ${(error as Error).message}`)
    })
    const text = await response.text()
    if (!response.ok) {
      throw new UmamiError(response.status, `Umami answered ${response.status} to ${path}`)
    }
    return text ? (JSON.parse(text) as unknown) : null
  }

  const range = (r: UmamiRange) => `startAt=${r.startAt}&endAt=${r.endAt}`

  return {
    /** A token, or null when the name and password are wrong. */
    async login(username: string, password: string): Promise<string | null> {
      try {
        const body = z
          .object({ token: z.string().optional(), requiresTwoFactor: z.boolean().optional() })
          .parse(await call('/api/auth/login', { method: 'POST', body: { username, password } }))
        if (!body.token && body.requiresTwoFactor) throw new UmamiTwoFactorError()
        return body.token ?? null
      } catch (error) {
        if (error instanceof UmamiError && error.status === 401) return null
        throw error
      }
    },

    /** Changes the signed-in user's password; returns the new token (the old one stops working). */
    async changePassword(token: string, currentPassword: string, newPassword: string) {
      const body = z.object({ token: z.string() }).parse(
        await call('/api/me/password', {
          method: 'POST',
          token,
          body: { currentPassword, newPassword },
        }),
      )
      return body.token
    },

    /** Whether a website exists, and its name and domain. Umami answers `null` for a missing one. */
    async website(
      token: string,
      id: string,
    ): Promise<{ name: string | null; domain: string | null } | null> {
      try {
        const body = z
          .object({
            name: z.string().nullable().optional(),
            domain: z.string().nullable().optional(),
          })
          .nullable()
          .parse(await call(`/api/websites/${id}`, { token }))
        return body ? { name: body.name ?? null, domain: body.domain ?? null } : null
      } catch (error) {
        if (error instanceof UmamiError && error.status === 404) return null
        throw error
      }
    },

    /** Creates a website with an id Hangar chose, so a retry finds it rather than a duplicate. */
    async createWebsite(token: string, site: { id: string; name: string; domain: string }) {
      await call('/api/websites', { method: 'POST', token, body: site })
    },

    async updateWebsite(token: string, id: string, site: { name: string; domain: string }) {
      await call(`/api/websites/${id}`, { method: 'POST', token, body: site })
    },

    /** People on the site in the last five minutes. */
    async active(token: string, id: string): Promise<number> {
      const body = z
        .object({ visitors: count })
        .catch({ visitors: 0 })
        .parse(await call(`/api/websites/${id}/active`, { token }))
      return body.visitors
    },

    async stats(token: string, id: string, r: UmamiRange) {
      return stats.parse(await call(`/api/websites/${id}/stats?${range(r)}`, { token }))
    },

    /** Views and visitors per hour or day, in UTC. */
    async series(token: string, id: string, r: UmamiRange, unit: 'hour' | 'day') {
      return series.parse(
        await call(`/api/websites/${id}/pageviews?${range(r)}&unit=${unit}&timezone=UTC`, {
          token,
        }),
      )
    },

    /** The top values of one dimension: `path`, `referrer`, `country`. */
    async top(token: string, id: string, r: UmamiRange, type: string, limit: number) {
      return rows.parse(
        await call(`/api/websites/${id}/metrics?${range(r)}&type=${type}&limit=${limit}`, {
          token,
        }),
      )
    },
  }
}

export type Umami = ReturnType<typeof createUmami>
