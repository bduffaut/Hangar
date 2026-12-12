// Instruments (D81): the metrics module. Prometheus keeps the history; core asks it and answers
// the dashboard with these shapes, so the dashboard never talks to Prometheus.
import { z } from 'zod'

export const INSTRUMENTS_MODULE_ID = 'instruments'

/** The windows the Instruments page offers, and the step between points for each. */
export const INSTRUMENT_RANGES = {
  '1h': { seconds: 3600, stepSeconds: 30 },
  '24h': { seconds: 86_400, stepSeconds: 600 },
  '7d': { seconds: 604_800, stepSeconds: 3600 },
} as const
export type InstrumentRange = keyof typeof INSTRUMENT_RANGES
export const INSTRUMENT_RANGE_IDS = Object.keys(INSTRUMENT_RANGES) as InstrumentRange[]

/** A point: seconds since 1970 and the value, or null where Prometheus had nothing. */
export const instrumentPoint = z.tuple([z.number(), z.number().nullable()])
export type InstrumentPoint = z.infer<typeof instrumentPoint>
const series = z.array(instrumentPoint)

export const instrumentsQuery = z.object({
  range: z.enum(INSTRUMENT_RANGE_IDS as [InstrumentRange, ...InstrumentRange[]]).default('1h'),
})

export const instrumentsOverview = z.object({
  range: z.enum(INSTRUMENT_RANGE_IDS as [InstrumentRange, ...InstrumentRange[]]),
  /** False while Prometheus is starting or cannot be reached; `problem` says why. */
  ready: z.boolean(),
  problem: z.string().nullable(),
  /** The computer's own readings, in percent and degrees Celsius. Admins only; null for members. */
  host: z
    .object({
      cpu: series,
      memory: series,
      disk: series,
      /** Empty when the computer reports no temperature sensor. */
      temperature: series,
    })
    .nullable(),
  /** Each app's CPU (percent of one core) and memory (bytes). Members see their own apps only. */
  apps: z.array(
    z.object({
      projectId: z.string(),
      name: z.string(),
      cpu: series,
      memory: series,
    }),
  ),
})
export type InstrumentsOverview = z.infer<typeof instrumentsOverview>
