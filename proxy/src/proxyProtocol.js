import { parseIp } from './ip.js'

// PROXY protocol, https://www.haproxy.org/download/2.9/doc/proxy-protocol.txt
// The header goes first on the TCP connection to the game server, before any Minecraft byte. Paper / Purpur
// (proxies.proxy-protocol: true) read the player's address from it, so bans, alt checks and logs see the real IP.

const V2_SIGNATURE = Buffer.from([0x0D, 0x0A, 0x0D, 0x0A, 0x00, 0x0D, 0x0A, 0x51, 0x55, 0x49, 0x54, 0x0A])
const V2_VERSION_PROXY = 0x21 // version 2, command PROXY
const V2_TCP_OVER_IPV4 = 0x11
const V2_TCP_OVER_IPV6 = 0x21

const checkPort = (port, name) => {
  if (!Number.isInteger(port) || port < 0 || port > 65_535) throw new Error(`PROXY header: invalid ${name} ${port}`)
}

/**
 * Both addresses must be of one family. When the destination (our own address, informational for the server) is of the other one,
 * the zero address of the source's family stands in for it: the source, the player, is what the server needs.
 */
const resolvePair = ({ sourceIp, destinationIp }) => {
  const source = parseIp(sourceIp)
  if (!source) throw new Error(`PROXY header: not an IP address: ${String(sourceIp)}`)
  let destination = parseIp(destinationIp)
  if (!destination || destination.family !== source.family) {
    destination = source.family === 4
      ? { family: 4, address: '0.0.0.0', bytes: Buffer.alloc(4) }
      : { family: 6, address: '::', bytes: Buffer.alloc(16) }
  }
  return { source, destination }
}

/**
 * @param {{ sourceIp: string, sourcePort: number, destinationIp?: string, destinationPort: number }} connection
 * @returns {Buffer}
 */
export const buildProxyV2Header = ({ sourceIp, sourcePort, destinationIp, destinationPort }) => {
  checkPort(sourcePort, 'source port')
  checkPort(destinationPort, 'destination port')
  const { source, destination } = resolvePair({ sourceIp, destinationIp })
  const addressLength = source.family === 4 ? 12 : 36
  const header = Buffer.alloc(16 + addressLength)
  V2_SIGNATURE.copy(header, 0)
  header[12] = V2_VERSION_PROXY
  header[13] = source.family === 4 ? V2_TCP_OVER_IPV4 : V2_TCP_OVER_IPV6
  header.writeUInt16BE(addressLength, 14)
  let offset = 16
  source.bytes.copy(header, offset)
  offset += source.bytes.length
  destination.bytes.copy(header, offset)
  offset += destination.bytes.length
  header.writeUInt16BE(sourcePort, offset)
  header.writeUInt16BE(destinationPort, offset + 2)
  return header
}

/**
 * @param {{ sourceIp: string, sourcePort: number, destinationIp?: string, destinationPort: number }} connection
 * @returns {Buffer}
 */
export const buildProxyV1Header = ({ sourceIp, sourcePort, destinationIp, destinationPort }) => {
  checkPort(sourcePort, 'source port')
  checkPort(destinationPort, 'destination port')
  const { source, destination } = resolvePair({ sourceIp, destinationIp })
  const protocol = source.family === 4 ? 'TCP4' : 'TCP6'
  return Buffer.from(`PROXY ${protocol} ${source.address} ${destination.address} ${sourcePort} ${destinationPort}\r\n`, 'ascii')
}

/**
 * Reads a PROXY v1 or v2 header from the start of `data` (used by the tests' fake game server and the dev tools).
 * @param {Buffer} data
 * @returns {{ version: 1 | 2, family: 4 | 6, sourceIp: string, sourcePort: number, destinationIp: string, destinationPort: number, length: number } | null}
 *   null while `data` is too short to tell
 */
export const parseProxyHeader = (data) => {
  const signaturePart = Math.min(12, data.length)
  if (data.length < 16 && data.subarray(0, signaturePart).equals(V2_SIGNATURE.subarray(0, signaturePart)) && data.length > 0) return null
  if (data.length >= 16 && data.subarray(0, 12).equals(V2_SIGNATURE)) {
    const addressLength = data.readUInt16BE(14)
    if (data.length < 16 + addressLength) return null
    if (data[12] !== V2_VERSION_PROXY) throw new Error(`PROXY v2: unsupported version/command 0x${data[12].toString(16)}`)
    const family = data[13] === V2_TCP_OVER_IPV4 ? 4 : data[13] === V2_TCP_OVER_IPV6 ? 6 : null
    if (!family) throw new Error(`PROXY v2: unsupported family 0x${data[13].toString(16)}`)
    const size = family === 4 ? 4 : 16
    const body = data.subarray(16, 16 + addressLength)
    const toText = (bytes) => (family === 4 ? [...bytes].join('.') : parseIp(formatRaw(bytes))?.address ?? '')
    return {
      version: 2,
      family,
      sourceIp: toText(body.subarray(0, size)),
      destinationIp: toText(body.subarray(size, size * 2)),
      sourcePort: body.readUInt16BE(size * 2),
      destinationPort: body.readUInt16BE(size * 2 + 2),
      length: 16 + addressLength,
    }
  }
  if (data.subarray(0, Math.min(6, data.length)).toString('ascii') === 'PROXY '.slice(0, Math.min(6, data.length))) {
    const end = data.indexOf('\r\n')
    if (end === -1) {
      if (data.length > 107) throw new Error('PROXY v1: header too long')
      return null
    }
    const [, protocol, sourceIp, destinationIp, sourcePort, destinationPort] = data.subarray(0, end).toString('ascii').split(' ')
    if (protocol !== 'TCP4' && protocol !== 'TCP6') throw new Error(`PROXY v1: unsupported protocol ${protocol}`)
    return {
      version: 1,
      family: protocol === 'TCP4' ? 4 : 6,
      sourceIp,
      destinationIp,
      sourcePort: Number(sourcePort),
      destinationPort: Number(destinationPort),
      length: end + 2,
    }
  }
  throw new Error('no PROXY header at the start of the connection')
}

const formatRaw = (bytes) => Array.from({ length: 8 }, (_, i) => bytes.readUInt16BE(i * 2).toString(16)).join(':')
