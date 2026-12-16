import { lookup } from 'node:dns/promises'
import { BlockList, isIP } from 'node:net'
import { networkInterfaces } from 'node:os'

// Which addresses a person's own links may lead to. Core sits beside Hangar's database, its proxy
// and every app, so a link someone types must not be a way to reach those.

/** `::ffff:127.0.0.1`, also written `::ffff:7f00:1`, is the IPv4 address it wraps. */
export function plainAddress(address: string): string {
  const a = address.toLowerCase().replace(/%.*$/, '')
  const dotted = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(a)
  if (dotted) return dotted[1]!
  const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(a)
  if (!hex) return a
  const high = parseInt(hex[1]!, 16)
  const low = parseInt(hex[2]!, 16)
  return [high >> 8, high & 255, low >> 8, low & 255].join('.')
}

const listOf = (subnets: [string, number][]) => {
  const list = new BlockList()
  for (const [net, bits] of subnets) list.addSubnet(net, bits, isIP(net) === 6 ? 'ipv6' : 'ipv4')
  return list
}
const has = (list: BlockList, address: string) => {
  const plain = plainAddress(address)
  return list.check(plain, isIP(plain) === 6 ? 'ipv6' : 'ipv4')
}

const SELF = listOf([
  ['0.0.0.0', 8],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['::', 128],
  ['::1', 128],
  ['fe80::', 10],
])
const PRIVATE = listOf([
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['fc00::', 7],
])

/** Core's own networks, where its database, the proxy and the apps are. */
function ownNetworks(): BlockList {
  const list = new BlockList()
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries ?? []) {
      const bits = Number(entry.cidr?.split('/')[1])
      if (entry.internal || !Number.isInteger(bits)) continue
      list.addSubnet(entry.address, bits, entry.family === 'IPv6' ? 'ipv6' : 'ipv4')
    }
  }
  return list
}

/** Core itself, the cloud's metadata address, or (in production) a container beside core. */
export const isInsideHangar = (address: string, containers = true) =>
  has(SELF, address) || (containers && has(ownNetworks(), address))

/** Not on the internet: this computer, the home network, or Tailscale. */
export const isPrivateAddress = (address: string) => has(SELF, address) || has(PRIVATE, address)

/** Every address a host name leads to; itself when it is one, none when it does not resolve. */
export const addressesOf = (host: string): Promise<string[]> =>
  isIP(host)
    ? Promise.resolve([host])
    : lookup(host, { all: true })
        .then((found) => found.map((f) => f.address))
        .catch(() => [])
