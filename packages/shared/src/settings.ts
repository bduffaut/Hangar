import { z } from 'zod'
import { backupSettingsShape } from './backups.ts'
import { HTTPS_MODES } from './config/schema.ts'
import { mailSettingsShape } from './mail.ts'
import { DEFAULT_MEMBER_QUOTA, quotaShape } from './quotas.ts'

// Values marked "encrypted" hold a sealed envelope, never plaintext.
export const settingsSchema = {
  lanIp: z.ipv4().nullable(),
  lanDomain: z.string().nullable(),
  /** The owner's domains for public access. The first is the default (see `defaultDomain`). */
  publicDomains: z.array(z.string()),
  githubToken: z.string().nullable(), // encrypted
  cloudflareTunnelToken: z.string().nullable(), // encrypted
  setupCodeHash: z.string().nullable(),
  /** The GitHub App people sign in with, created from the Control Tower (decision D37). */
  githubApp: z
    .object({
      id: z.number(),
      slug: z.string(),
      clientId: z.string(),
      clientSecret: z.string(), // encrypted
      owner: z.string(),
      htmlUrl: z.string(),
    })
    .nullable(),
  /** The Umami app that counts visits to every public site (D59); null when none is installed. */
  visitorsApp: z.uuid().nullable(),
  /** An admin's switch for visitor tracking on the whole computer. */
  visitorsOn: z.boolean(),
  /**
   * The Umami whose starting password Hangar has replaced (D59). Until then it has no route at
   * all, so nobody can sign in with the well-known `admin` / `umami` before Hangar does.
   */
  visitorsSecuredApp: z.uuid().nullable(),
  /** What a member account may use unless an admin set its own quota (D64). */
  memberQuota: quotaShape,
  /** Nightly backups (D68); null until an admin sets them up. */
  backups: backupSettingsShape,
  /** The mail server alert emails go through (D69); null until an admin sets it. */
  mail: mailSettingsShape,
  /** How public addresses get HTTPS (hangar.yml's proxy.https). */
  https: z.object({
    mode: z.enum(HTTPS_MODES),
    email: z.string().nullable(),
    staging: z.boolean(),
  }),
  /** Each module's section of hangar.yml, as last applied: `enabled` and its own settings. */
  modules: z.record(z.string(), z.looseObject({ enabled: z.boolean().optional() })),
}

export type SettingKey = keyof typeof settingsSchema
export type Settings = { [K in SettingKey]: z.infer<(typeof settingsSchema)[K]> }

export const SETTING_DEFAULTS: Settings = {
  lanIp: null,
  lanDomain: null,
  publicDomains: [],
  githubToken: null,
  cloudflareTunnelToken: null,
  setupCodeHash: null,
  githubApp: null,
  visitorsApp: null,
  visitorsOn: true,
  visitorsSecuredApp: null,
  memberQuota: DEFAULT_MEMBER_QUOTA,
  backups: null,
  mail: null,
  https: { mode: 'tailscale', email: null, staging: false },
  modules: {},
}

export const SETTING_KEYS = Object.keys(settingsSchema) as SettingKey[]

/**
 * The default public domain: suggested for new projects, and home of the webhook address
 * (hooks.<domain>).
 */
export const defaultDomain = (settings: Pick<Settings, 'publicDomains'>): string | null =>
  settings.publicDomains[0] ?? null
