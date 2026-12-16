// Errors that are not Hangar's own refusals but its surroundings failing: Docker not answering,
// the database restarting, a network call that timed out. They get a 503 with words a person can
// act on, instead of "an error it did not expect".

export interface Fault {
  status: number
  code: string
  message: string
  hint: string
}

const UNREACHABLE = new Set(['ECONNREFUSED', 'ECONNRESET', 'EPIPE', 'EHOSTUNREACH', 'ENOTFOUND'])
const SLOW = new Set(['ETIMEDOUT', 'ESOCKETTIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT', 'ABORT_ERR'])
/** Postgres: the server is shutting down, starting up, or out of connections. */
const DATABASE_DOWN = new Set(['57P01', '57P02', '57P03', '53300', '08006', '08001', '08004'])

interface Raw {
  code?: unknown
  syscall?: unknown
  address?: unknown
  port?: unknown
  cause?: unknown
  hostname?: unknown
  message?: unknown
}

const DATABASE_PORT = 5432
/** The database's container, as installer/docker-compose.yml names it. */
const DATABASE_HOST = 'hangar-db'

export function describeFault(error: unknown): Fault | null {
  if (!error || typeof error !== 'object') return null
  const raw = error as Raw
  const code = typeof raw.code === 'string' ? raw.code : ''
  const address = typeof raw.address === 'string' ? raw.address : ''

  if (
    DATABASE_DOWN.has(code) ||
    (UNREACHABLE.has(code) && (raw.port === DATABASE_PORT || raw.hostname === DATABASE_HOST)) ||
    // pg's own words, without a code, when the connection drops under a query.
    raw.message === 'Connection terminated unexpectedly'
  ) {
    return {
      status: 503,
      code: 'database_unavailable',
      message: 'Hangar’s database is not answering right now.',
      hint: 'It is usually restarting. Try again in a few seconds; if it lasts, run sudo hangar-doctor on the server.',
    }
  }
  if ((UNREACHABLE.has(code) || code === 'EACCES') && address.includes('docker.sock')) {
    return {
      status: 503,
      code: 'docker_unavailable',
      message: 'Docker is not answering on this computer.',
      hint: 'Check that Docker is running (on Linux: sudo systemctl start docker), then try again.',
    }
  }
  if (UNREACHABLE.has(code)) {
    return {
      status: 503,
      code: 'service_unavailable',
      message: 'A service Hangar needs did not answer.',
      hint: 'It may be restarting. Try again in a moment.',
    }
  }
  if (SLOW.has(code) || (error as Error).name === 'TimeoutError') {
    return {
      status: 504,
      code: 'timed_out',
      message: 'Something Hangar asked took too long to answer.',
      hint: 'Try again in a moment. A slow network or a busy computer can cause this.',
    }
  }
  // fetch() wraps the network error it met.
  return raw.cause && raw.cause !== error ? describeFault(raw.cause) : null
}
