// What Radar reads about the computer itself (D82), as plain text from the host probe, and the
// pure parsers that turn it into facts. The probe has no network and reads only; see platform/host.

/** A TCP socket waiting for connections on the computer. */
export interface ListeningSocket {
  address: string
  port: number
  /** Reachable from other machines: bound to every address, not only to this computer. */
  everywhere: boolean
}

const TCP_LISTEN = '0A'

export function ipv4(hex: string): string {
  // /proc/net/tcp writes the address as one little-endian 32-bit number.
  const bytes = hex.match(/../g)!.map((b) => Number.parseInt(b, 16))
  return bytes.reverse().join('.')
}

export function ipv6(hex: string): string {
  // Four little-endian 32-bit words.
  const words = hex.match(/.{8}/g)!.map((w) => w.match(/../g)!.reverse().join(''))
  const groups = words
    .join('')
    .match(/.{4}/g)!
    .map((g) => g.replace(/^0+(?=.)/, ''))
  // An IPv4 address on an IPv6 socket (::ffff:a.b.c.d) is that IPv4 address.
  if (words.join('').slice(0, 24).toLowerCase() === '00000000000000000000ffff') {
    return ipv4(hex.slice(24))
  }
  return groups.join(':').replace(/(^|:)0(:0)+(:|$)/, '::')
}

/** The listening sockets in the text of /proc/net/tcp and /proc/net/tcp6 (either or both). */
export function parseProcNet(text: string): ListeningSocket[] {
  const found = new Map<string, ListeningSocket>()
  for (const line of text.split('\n')) {
    const fields = line.trim().split(/\s+/)
    // sl local_address rem_address st ...
    if (fields.length < 4 || fields[3] !== TCP_LISTEN) continue
    const [addressHex, portHex] = fields[1]!.split(':')
    if (!addressHex || !portHex) continue
    const port = Number.parseInt(portHex, 16)
    const address = addressHex.length === 8 ? ipv4(addressHex) : ipv6(addressHex)
    const everywhere = address === '0.0.0.0' || address === '::'
    const loopback = address.startsWith('127.') || address === '::1'
    if (loopback) continue
    const key = `${address}:${port}`
    found.set(key, { address, port, everywhere })
  }
  return [...found.values()].sort((a, b) => a.port - b.port || a.address.localeCompare(b.address))
}

export interface SshSettings {
  /** yes, no, prohibit-password (keys only) or forced-commands-only. */
  permitRootLogin: string
  passwordAuthentication: boolean
  keyboardInteractive: boolean
}

/** The marker the probe puts before each file it prints. */
export const SSH_FILE_MARKER = '#@hangar-file '

/**
 * What sshd would use, from its files as the probe prints them: the main file first, then each
 * file in sshd_config.d. Like sshd, the first value of a keyword wins, an `Include` of
 * sshd_config.d reads those files where it stands, and anything after a `Match` applies only to
 * some connections, so it is left out. Returns null when there is no main file.
 */
export function parseSshConfig(output: string): SshSettings | null {
  const files = new Map<string, string[]>()
  let current: string[] | null = null
  for (const line of output.split('\n')) {
    if (line.startsWith(SSH_FILE_MARKER)) {
      current = []
      files.set(line.slice(SSH_FILE_MARKER.length).trim(), current)
    } else current?.push(line)
  }
  const main = [...files.entries()].find(([name]) => name.endsWith('/sshd_config'))
  if (!main) return null
  const dropIns = [...files.entries()]
    .filter(([name]) => name.includes('/sshd_config.d/'))
    .sort(([a], [b]) => a.localeCompare(b))
  const values = new Map<string, string>()
  let included = false
  const read = (lines: string[]): boolean => {
    for (const raw of lines) {
      const line = raw.replace(/#.*/, '').trim()
      if (!line) continue
      const [keyword = '', ...rest] = line.split(/\s+|=/).filter(Boolean)
      const key = keyword.toLowerCase()
      const value = rest.join(' ').toLowerCase()
      if (key === 'match') return false
      if (key === 'include') {
        if (!included && value.includes('sshd_config.d')) {
          included = true
          for (const [, lines] of dropIns) if (!read(lines)) return false
        }
        continue
      }
      if (!values.has(key)) values.set(key, value)
    }
    return true
  }
  read(main[1])
  const yes = (key: string, fallback: boolean) =>
    values.has(key) ? values.get(key) === 'yes' : fallback
  return {
    permitRootLogin: values.get('permitrootlogin') ?? 'prohibit-password',
    passwordAuthentication: yes('passwordauthentication', true),
    keyboardInteractive: yes(
      'kbdinteractiveauthentication',
      yes('challengeresponseauthentication', true),
    ),
  }
}

/** Ports with a well-known database or cache behind them, which should never face a network. */
export const DATABASE_PORTS: Record<number, string> = {
  3306: 'MySQL or MariaDB',
  5432: 'PostgreSQL',
  6379: 'Redis',
  11211: 'Memcached',
  27017: 'MongoDB',
  9200: 'Elasticsearch',
  5984: 'CouchDB',
  8086: 'InfluxDB',
}
/** Docker's own API without TLS, and with it. Either open to a network is a full takeover. */
export const DOCKER_API_PORTS = [2375, 2376]
