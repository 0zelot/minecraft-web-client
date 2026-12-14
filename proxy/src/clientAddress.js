import { isLoopback, parseIp } from './ip.js'

/**
 * The player's address for one incoming HTTP / WebSocket request.
 *
 * X-Real-IP is trusted only when the request itself came from 127.0.0.1 or ::1, i.e. from nginx on the same machine, which must
 * overwrite the header with `proxy_set_header X-Real-IP $remote_addr;`. From any other peer the header is ignored and the peer address
 * is used, so a player who sends their own X-Real-IP straight to the proxy cannot pretend to be someone else. X-Forwarded-For is
 * never read.
 *
 * @param {import('node:http').IncomingMessage} req
 * @param {{ allowLoopbackWithoutHeader?: boolean }} [options] allowLoopbackWithoutHeader: local development without nginx
 * @returns {{ ok: true, ip: string, family: 4 | 6, port: number, viaHeader: boolean } | { ok: false, reason: string }}
 */
export const getClientAddress = (req, { allowLoopbackWithoutHeader = false } = {}) => {
  const peerAddress = req.socket.remoteAddress
  const peer = parseIp(peerAddress)
  if (!peer) return { ok: false, reason: `unparsable peer address ${String(peerAddress)}` }

  if (!isLoopback(peer.address)) {
    return { ok: true, ip: peer.address, family: peer.family, port: req.socket.remotePort ?? 0, viaHeader: false }
  }

  const header = req.headers['x-real-ip']
  if (header === undefined) {
    if (allowLoopbackWithoutHeader) return { ok: true, ip: peer.address, family: peer.family, port: req.socket.remotePort ?? 0, viaHeader: false }
    return { ok: false, reason: 'request from localhost without X-Real-IP (nginx must set: proxy_set_header X-Real-IP $remote_addr;)' }
  }
  // several X-Real-IP headers are joined with ", " by Node: not one address, refused
  const real = parseIp(Array.isArray(header) ? header.join(',') : header)
  if (!real) return { ok: false, reason: `X-Real-IP is not one IP address: ${JSON.stringify(header)}` }

  const portHeader = req.headers['x-real-port']
  const port = typeof portHeader === 'string' && /^\d{1,5}$/.test(portHeader) && Number(portHeader) <= 65_535 ? Number(portHeader) : 0
  return { ok: true, ip: real.address, family: real.family, port, viaHeader: true }
}
