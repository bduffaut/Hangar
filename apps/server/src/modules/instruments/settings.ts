import { DURATION_PATTERN } from '@hangar/shared/config'
import { z } from 'zod'

const duration = z.string().regex(DURATION_PATTERN, { message: 'must be like 30s, 5m, 12h or 15d' })

/** `modules.instruments` in hangar.yml. Each setting has a default, so `enabled: true` is enough. */
export const instrumentsSettings = z.object({
  /** How long Prometheus keeps readings. Prometheus reads the same units. */
  retention: duration.default('15d'),
  /** How often Prometheus reads the computer and the apps. */
  scrapeInterval: duration.default('15s'),
})
export type InstrumentsSettings = z.output<typeof instrumentsSettings>
