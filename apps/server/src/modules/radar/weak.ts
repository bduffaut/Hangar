// Weak passwords in an app's env vars (D82). Radar reads the values in memory, decides, and keeps
// only the variable's name: a value is never stored, logged or shown.

/** Names that hold a password or a key, not a file, a user name or an address of one. */
const SECRET_NAME = /(PASS(WORD)?|PWD|SECRET|TOKEN|API_?KEY|PRIVATE_?KEY|AUTH_?KEY)/i
const NOT_SECRET = /(_FILE|_PATH|_URL|_HOST|_USER(NAME)?|_NAME|_LENGTH|_MIN|_MAX)$/i

/** Passwords that are tried first, by people and by scripts. */
const COMMON = new Set([
  'password',
  'passw0rd',
  'changeme',
  'change_me',
  'changethis',
  'admin',
  'administrator',
  'root',
  'toor',
  'secret',
  'default',
  'example',
  'test',
  'testing',
  'qwerty',
  'letmein',
  'welcome',
  'postgres',
  'mysql',
  'mariadb',
  'redis',
  'mongo',
  'guest',
  'user',
  'pass',
  'hunter2',
  'iloveyou',
])

const SEQUENCES = ['0123456789', '1234567890', 'abcdefghijklmnopqrstuvwxyz', 'qwertyuiop']

export function isSecretName(name: string): boolean {
  return SECRET_NAME.test(name) && !NOT_SECRET.test(name)
}

/** Short, common, one character repeated, a run like 12345678, or the variable's own name. */
export function isWeakValue(name: string, value: string): boolean {
  const v = value.trim().toLowerCase()
  if (!v) return false // empty: the app's own default, which the app decides
  if (v.length < 8) return true
  if (COMMON.has(v) || COMMON.has(v.replace(/[0-9!]+$/, ''))) return true
  if (/^(.)\1+$/.test(v)) return true
  if (SEQUENCES.some((s) => s.includes(v))) return true
  return v === name.toLowerCase()
}

/** The password in a connection address like postgres://app:secret@db/app, if it has one. */
function addressPassword(value: string): string | null {
  const match = /^[a-z][a-z0-9+.-]*:\/\/[^:/@\s]+:([^@\s]+)@/i.exec(value.trim())
  if (!match) return null
  try {
    return decodeURIComponent(match[1]!)
  } catch {
    return match[1]!
  }
}

/** The names of an app's env vars that hold a weak password, sorted. */
export function weakSecrets(env: Record<string, string>): string[] {
  const weak: string[] = []
  for (const [name, value] of Object.entries(env)) {
    const inAddress = addressPassword(value)
    if (
      inAddress !== null
        ? isWeakValue('', inAddress)
        : isSecretName(name) && isWeakValue(name, value)
    ) {
      weak.push(name)
    }
  }
  return weak.sort()
}
