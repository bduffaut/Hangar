import { z } from 'zod'

// Sending email (D69): an admin points Hangar at a mail server once, and then anyone can add an
// email address as an alert channel. The password is sealed like every other secret.

export const MAIL_SECURITY = ['tls', 'starttls', 'none'] as const
export type MailSecurity = (typeof MAIL_SECURITY)[number]

/** The usual port for each kind of connection, filled in when an admin picks one. */
export const MAIL_PORTS: Record<MailSecurity, number> = { tls: 465, starttls: 587, none: 25 }

const mailFields = {
  host: z
    .string()
    .trim()
    .min(1, { error: 'Enter the mail server, like smtp.fastmail.com.' })
    .max(253)
    .regex(/^[A-Za-z0-9.-]+$/, { error: 'Enter only the server’s name, like smtp.fastmail.com.' }),
  port: z.number().int().min(1).max(65535),
  security: z.enum(MAIL_SECURITY),
  username: z.string().trim().max(320),
  /** Who the alerts come from: an address, or `Name <address>`. */
  from: z
    .string()
    .trim()
    .max(320)
    .regex(/^([^<>\r\n]*<)?[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+>?$/, {
      error: 'Enter the address alerts come from, like hangar@example.com.',
    }),
}

/** The mail setting as stored; the password is encrypted. */
export const mailSettingsShape = z
  .object({ ...mailFields, password: z.string().nullable() })
  .nullable()
export type StoredMailSettings = NonNullable<z.infer<typeof mailSettingsShape>>

/** What an admin sends. A password left out keeps the saved one; an empty one removes it. */
export const mailSettingsInput = z
  .object({
    ...mailFields,
    password: z.string().max(1000).optional(),
  })
  .refine((input) => input.security !== 'none' || !input.username, {
    path: ['security'],
    error:
      'Signing in needs TLS or STARTTLS, so the password never crosses the network in the clear. Leave the user name empty for a relay that needs no sign-in.',
  })
export type MailSettingsInput = z.infer<typeof mailSettingsInput>

export const mailSettingsView = z.object({
  settings: z.object({ ...mailFields, hasPassword: z.boolean() }).nullable(),
})
export type MailSettingsView = z.infer<typeof mailSettingsView>
