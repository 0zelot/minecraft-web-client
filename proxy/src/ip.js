import net from 'node:net'

/**
 * @typedef {{ family: 4 | 6, address: string, bytes: Buffer }} ParsedIp
 */

const parseIpv4Bytes = (address) => {
  const parts = address.split('.')
  if (parts.length !== 4) return null
  const bytes = Buffer.alloc(4)
  for (const [i, part] of parts.entries()) {
    if (!/^\d{1,3}$/.test(part)) return null
    const value = Number(part)
    if (value > 255) return null
    bytes[i] = value
  }
  return bytes
}

const parseIpv6Bytes = (address) => {
  let text = address
  /** @type {number[]} */
  let tailIpv4 = []
  // embedded IPv4 in the last 32 bits, e.g. ::ffff:192.0.2.1
  const lastColon = text.lastIndexOf(':')
  if (text.slice(lastColon + 1).includes('.')) {
    const v4 = parseIpv4Bytes(text.slice(lastColon + 1))
    if (!v4) return null
    tailIpv4 = [...v4]
    text = `${text.slice(0, lastColon + 1)}0:0`
  }
  const halves = text.split('::')
  if (halves.length > 2) return null
  const toGroups = (part) => (part === '' ? [] : part.split(':'))
  const head = toGroups(halves[0])
  const tail = halves.length === 2 ? toGroups(halves[1]) : []
  const missing = 8 - head.length - tail.length
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null
  const groups = [...head, ...Array.from({ length: halves.length === 2 ? missing : 0 }, () => '0'), ...tail]
  const bytes = Buffer.alloc(16)
  for (const [i, group] of groups.entries()) {
    if (!/^[\da-f]{1,4}$/i.test(group)) return null
    bytes.writeUInt16BE(Number.parseInt(group, 16), i * 2)
  }
  if (tailIpv4.length) Buffer.from(tailIpv4).copy(bytes, 12)
  return bytes
}

const IPV4_MAPPED_PREFIX = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xFF, 0xFF])

/**
 * Parses an IP address as Node or a header gives it. IPv4-mapped IPv6 (::ffff:203.0.113.7, what a dual-stack socket reports for an
 * IPv4 peer) becomes plain IPv4, so the game server sees the address the player really has. Zone ids (fe80::1%eth0) are dropped.
 * Returns null for anything that is not exactly one IP address.
 * @param {unknown} value
 * @returns {ParsedIp | null}
 */
export const parseIp = (value) => {
  if (typeof value !== 'string') return null
  let text = value.trim()
  if (text.startsWith('[') && text.endsWith(']')) text = text.slice(1, -1)
  const zoneIndex = text.indexOf('%')
  if (zoneIndex !== -1) text = text.slice(0, zoneIndex)
  const kind = net.isIP(text)
  if (kind === 4) {
    const bytes = parseIpv4Bytes(text)
    return bytes ? { family: 4, address: [...bytes].join('.'), bytes } : null
  }
  if (kind === 6) {
    const bytes = parseIpv6Bytes(text)
    if (!bytes) return null
    if (bytes.subarray(0, 12).equals(IPV4_MAPPED_PREFIX)) {
      const v4 = Buffer.from(bytes.subarray(12))
      return { family: 4, address: [...v4].join('.'), bytes: v4 }
    }
    return { family: 6, address: formatIpv6(bytes), bytes }
  }
  return null
}

/** RFC 5952 text form (lowercase, longest zero run shortened) */
const formatIpv6 = (bytes) => {
  const groups = Array.from({ length: 8 }, (_, i) => bytes.readUInt16BE(i * 2))
  let bestStart = -1
  let bestLength = 0
  for (let i = 0; i < 8;) {
    if (groups[i] !== 0) {
      i++
      continue
    }
    let j = i
    while (j < 8 && groups[j] === 0) j++
    if (j - i > bestLength && j - i > 1) {
      bestStart = i
      bestLength = j - i
    }
    i = j
  }
  const hex = groups.map(g => g.toString(16))
  if (bestStart === -1) return hex.join(':')
  return `${hex.slice(0, bestStart).join(':')}::${hex.slice(bestStart + bestLength).join(':')}`
}

/** 127.0.0.0/8 and ::1 (also as ::ffff:127.x.x.x) */
export const isLoopback = (value) => {
  const ip = parseIp(value)
  if (!ip) return false
  if (ip.family === 4) return ip.bytes[0] === 127
  return ip.bytes.subarray(0, 15).every(b => b === 0) && ip.bytes[15] === 1
}
