// Env values in hangar.yml are sealed with the instance key (decision 2 in plan.md), so the file
// can sit in a backup or a git repository. The AAD names the app and the variable, so a value
// copied to another variable or another app fails to open instead of leaking under a new name.
import { isSealed, SEALED_PREFIX } from '@hangar/shared/config'
import type { Crypto } from '../../platform/crypto.ts'

const aad = (app: string, key: string) => `config:${app}:${key}`

export function sealValue(crypto: Crypto, app: string, key: string, value: string): string {
  return SEALED_PREFIX + crypto.seal(value, aad(app, key))
}

export class SealedValueError extends Error {
  constructor(
    readonly app: string,
    readonly key: string,
  ) {
    super(
      `apps.${app}.env.${key} was sealed by another server or for another variable, so it cannot be opened here. Type the value again in plain text; Hangar seals it on the next apply.`,
    )
  }
}

/** The plain value of an env entry from the file: sealed values are opened, plain ones kept. */
export function openValue(crypto: Crypto, app: string, key: string, value: string): string {
  if (!isSealed(value)) return value
  try {
    return crypto.open(value.slice(SEALED_PREFIX.length), aad(app, key))
  } catch {
    throw new SealedValueError(app, key)
  }
}

/** Opens every value of an app's env map. */
export function openEnv(
  crypto: Crypto,
  app: string,
  env: Record<string, string> | undefined,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(env ?? {}).map(([key, value]) => [key, openValue(crypto, app, key, value)]),
  )
}

/**
 * Seals `env` for the file. A value whose sealed form is already in `previous` and opens to the
 * same text keeps that form, so re-writing the file does not churn every line on each save.
 */
export function sealEnv(
  crypto: Crypto,
  app: string,
  env: Record<string, string>,
  previous: Record<string, string> = {},
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(env).map(([key, value]) => {
      const before = previous[key]
      if (before !== undefined && isSealed(before)) {
        try {
          if (openValue(crypto, app, key, before) === value) return [key, before]
        } catch {
          // Sealed elsewhere: seal it again here.
        }
      }
      return [key, sealValue(crypto, app, key, value)]
    }),
  )
}
