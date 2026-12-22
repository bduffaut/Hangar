// Internet addresses as the watch (D101) needs them: which ones are out on the internet, the block
// an address belongs to, and the proxy rule that turns a list of blocked ones away.
import { BlockList, isIP } from 'node:net'

const listOf = (ranges: string[]) => {
  const list = new BlockList()
  for (const range of ranges) {
    const [address = '', bits = ''] = range.split('/')
    list.addSubnet(address, Number(bits), isIP(address) === 6 ? 'ipv6' : 'ipv4')
  }
  return list
}

/** Private, loopback, Tailscale, link-local and reserved: never someone out on the internet. */
const NOT_INTERNET = listOf([
  '0.0.0.0/8',
  '10.0.0.0/8',
  '100.64.0.0/10',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '172.16.0.0/12',
  '192.0.0.0/24',
  '192.168.0.0/16',
  '198.18.0.0/15',
  '224.0.0.0/3',
  '::/127',
  'fc00::/7',
  'fe80::/10',
  'ff00::/8',
])

/**
 * Cloudflare's own ranges (cloudflare.com/ips). With its proxy in front of port 443, every visitor
 * arrives from one of these: blocking one would turn away everybody.
 */
const CLOUDFLARE = listOf([
  '173.245.48.0/20',
  '103.21.244.0/22',
  '103.22.200.0/22',
  '103.31.4.0/22',
  '141.101.64.0/18',
  '108.162.192.0/18',
  '190.93.240.0/20',
  '188.114.96.0/20',
  '197.234.240.0/22',
  '198.41.128.0/17',
  '162.158.0.0/15',
  '104.16.0.0/13',
  '104.24.0.0/14',
  '172.64.0.0/13',
  '131.0.72.0/22',
  '2400:cb00::/32',
  '2606:4700::/32',
  '2803:f800::/32',
  '2405:b500::/32',
  '2405:8100::/32',
  '2a06:98c0::/29',
  '2c0f:f248::/32',
])

const inList = (list: BlockList, address: string) =>
  list.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4')

/** An address in its one short form, without an IPv4-in-IPv6 wrapper; null when it is not one. */
export function canonicalAddress(text: string): string | null {
  const plain = text.trim().replace(/^::ffff:(?=\d+\.)/i, '')
  if (isIP(plain) === 4) return plain
  if (isIP(plain) !== 6 || plain.includes('%')) return null
  return new URL(`http://[${plain}]`).hostname.slice(1, -1)
}

/** The eight groups of an IPv6 address, without leading zeros. */
function groupsOf(address: string): string[] {
  const [head = '', tail] = address.split('::')
  const left = head ? head.split(':') : []
  if (tail === undefined) return left
  const right = tail ? tail.split(':') : []
  return [...left, ...Array<string>(8 - left.length - right.length).fill('0'), ...right]
}

/**
 * What to count an address as: itself for IPv4, its /64 for IPv6. One home or rented server has a
 * whole /64 and can use a new address for every request.
 */
export function visitorKey(text: string): string | null {
  const address = canonicalAddress(text)
  if (!address) return null
  if (isIP(address) === 4) return address
  const prefix = groupsOf(address).slice(0, 4).join(':')
  return `${canonicalAddress(`${prefix}:0:0:0:0`)}/64`
}

const networkOf = (key: string) => key.split('/')[0]!

/** Whether it is out on the internet, for an address or a `visitorKey`. */
export const isInternet = (key: string) =>
  isIP(networkOf(key)) !== 0 && !inList(NOT_INTERNET, networkOf(key))

/** Whether Hangar may block it: out on the internet, and not Cloudflare itself. */
export const isBlockable = (key: string) => isInternet(key) && !inList(CLOUDFLARE, networkOf(key))

/**
 * What someone typed to block, as Hangar keeps it: an IPv4 address, a /24 or /16 of them, or an
 * IPv6 /64 (a single IPv6 address becomes its /64). Null when it is none of these.
 */
export function parseBlock(text: string): string | null {
  const [address = '', bits, ...rest] = text.trim().split('/')
  if (rest.length) return null
  const key = visitorKey(address)
  if (!key) return null
  if (key.includes('/')) return bits === undefined || ['64', '128'].includes(bits) ? key : null
  if (bits === undefined || bits === '32') return key
  const parts = key.split('.')
  if (bits === '24') return `${parts.slice(0, 3).join('.')}.0/24`
  if (bits === '16') return `${parts.slice(0, 2).join('.')}.0.0/16`
  return null
}

/** Whether two blocks (as `parseBlock` gives them) share any address. */
export function overlaps(a: string, b: string): boolean {
  const range = (block: string) => {
    const [address = '', bits] = block.split('/')
    const list = new BlockList()
    const family = isIP(address) === 6 ? 'ipv6' : 'ipv4'
    list.addSubnet(address, Number(bits ?? 32), family)
    return { list, address, family } as const
  }
  const [x, y] = [range(a), range(b)]
  return (
    x.family === y.family &&
    (x.list.check(y.address, y.family) || y.list.check(x.address, x.family))
  )
}

const HEX = '[0-9a-f]{1,4}'

/**
 * A pattern for the text of every address in a block, for the header Cloudflare puts the visitor's
 * address in. An IPv6 /64 can be written three ways, by where its `::` falls: after the first four
 * groups, inside them, or starting in them and running on.
 */
export function addressPattern(block: string): string {
  const [address = '', bits] = block.split('/')
  if (isIP(address) === 4) {
    const parts = address.split('.')
    const kept = bits === '16' ? 2 : bits === '24' ? 3 : 4
    return `${parts.slice(0, kept).join('\\.')}${'\\.\\d{1,3}'.repeat(4 - kept)}`
  }
  const prefix = groupsOf(address).slice(0, 4)
  const forms = [`${prefix.join(':')}:[0-9a-f:]+`]
  for (let start = 0; start < 4; start++) {
    if (prefix[start] !== '0' || prefix[start - 1] === '0') continue
    let end = start
    while (end < 4 && prefix[end] === '0') end++
    const before = prefix.slice(0, start).join(':')
    if (end === 4) forms.push(`${before}::(?:${HEX}(?::${HEX}){0,3})?`)
    else if (end - start > 1) {
      forms.push(`${before}::${prefix.slice(end).join(':')}(?::${HEX}){4}`)
    }
  }
  return `(?:${forms.join('|')})`
}

/**
 * The proxy rule that matches requests from blocked addresses, or null with nothing to block.
 * Through the tunnel the visitor's address is Cloudflare's header; elsewhere it is the connection.
 */
export function blockedRules(blocks: string[]): { tunnel: string; direct: string } | null {
  // Never trust what is stored to be a safe part of a rule: only what parses again goes in.
  const safe = [...new Set(blocks.map(parseBlock).filter((b): b is string => b !== null))]
    .filter(isBlockable)
    .sort()
  if (!safe.length) return null
  return {
    tunnel: `HeaderRegexp(\`Cf-Connecting-Ip\`, \`(?i)^(?:${safe.map(addressPattern).join('|')})$\`)`,
    direct: safe.map((b) => `ClientIP(\`${b}\`)`).join(' || '),
  }
}
