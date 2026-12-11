import type { MailSettingsInput, MailSettingsView, StoredMailSettings } from '@hangar/shared'
import type { Ctx } from '../../context.ts'
import { UserError } from '../../errors.ts'
import type { SmtpConfig } from '../../platform/smtp.ts'
import { getSettings, setSettings } from '../settings/repo.ts'

// The mail server alert emails go through (D69). One per computer, set by an admin.

const PASSWORD_AAD = 'setting:mail:password'

function view(stored: StoredMailSettings | null): MailSettingsView {
  if (!stored) return { settings: null }
  const { password, ...rest } = stored
  return { settings: { ...rest, hasPassword: Boolean(password) } }
}

export async function mailSettingsView(ctx: Ctx): Promise<MailSettingsView> {
  return view((await getSettings(ctx.db)).mail)
}

export async function saveMailSettings(
  ctx: Ctx,
  input: MailSettingsInput | null,
): Promise<MailSettingsView> {
  if (!input) {
    await setSettings(ctx.db, { mail: null })
    return view(null)
  }
  const { mail: current } = await getSettings(ctx.db)
  const { password, ...rest } = input
  if (rest.security === 'none' && rest.username && !isPrivateHost(rest.host)) {
    throw new UserError(
      400,
      'mail_plain_password',
      'Pick TLS or STARTTLS to sign in to a mail server on the internet, so the password is not sent in the clear.',
    )
  }
  const stored: StoredMailSettings = {
    ...rest,
    password:
      password === undefined
        ? (current?.password ?? null)
        : password
          ? ctx.crypto.seal(password, PASSWORD_AAD)
          : null,
  }
  await setSettings(ctx.db, { mail: stored })
  return view(stored)
}

/** The mail server, ready to send through, or null when none is set. */
export async function mailConfig(ctx: Ctx): Promise<SmtpConfig | null> {
  const { mail } = await getSettings(ctx.db)
  if (!mail) return null
  return {
    host: mail.host,
    port: mail.port,
    security: mail.security,
    username: mail.username || null,
    password: mail.password ? ctx.crypto.open(mail.password, PASSWORD_AAD) : null,
    from: mail.from,
  }
}

/** A relay on the home network, where a plain connection is the usual setup. */
export function isPrivateHost(host: string): boolean {
  return (
    host === 'localhost' ||
    !host.includes('.') ||
    /\.(local|lan|home|internal|home\.arpa)$/i.test(host) ||
    /^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)
  )
}
