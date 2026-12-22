import { RADAR_EXPLAINER_PROVIDERS } from '@hangar/shared'
import { z } from 'zod'

/** `modules.radar` in hangar.yml. Each setting has a default, so `enabled: true` is enough. */
export const radarSettings = z.object({
  /** The least serious finding that sends an alert when it first appears; off sends none. */
  alerts: z.enum(['high', 'medium', 'low', 'off']).default('high'),
  /** Read the SSH server's settings (/etc/ssh, read-only). */
  ssh: z.boolean().default(true),
  /** Block an address by itself once it is clearly attacking (D101): a day, a week, a month. */
  autoBlock: z.boolean().default(false),
  /** Addresses and ranges never to block, like an office or a monitoring service. */
  neverBlock: z.array(z.string().max(64)).max(100).default([]),
  /**
   * Explain (D82): a language model that explains a finding in plain words. It never changes
   * anything. The API key is not in hangar.yml: Settings keeps it sealed in the database.
   */
  explainer: z
    .object({
      provider: z.enum(RADAR_EXPLAINER_PROVIDERS).default('off'),
      /** The model's name at that provider, which you choose. */
      model: z.string().min(1).max(200).optional(),
      /** Where it answers: needed for ollama (like http://ollama:11434), optional for openai. */
      url: z.url().optional(),
    })
    .default({ provider: 'off' }),
})
export type RadarSettings = z.output<typeof radarSettings>
