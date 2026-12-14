import http from 'node:http'
import net from 'node:net'
import { WebSocketServer } from 'ws'
import { getClientAddress } from './clientAddress.js'
import { ConnectionLimiter } from './limits.js'
import { buildProxyV1Header, buildProxyV2Header } from './proxyProtocol.js'
import { createResourcePackHandler } from './resourcePack.js'

/**
 * Close codes and reasons the browser client shows to the player (a WebSocket close reason is at most 123 bytes of UTF-8).
 * The client maps 4xxx codes to these texts too, see src/mineflayer/websocket-core.ts.
 */
export const CLOSE = {
  badAddress: { code: 4400, reason: 'Nie udało się ustalić Twojego adresu IP.' },
  rateLimited: { code: 4429, reason: 'Za dużo prób połączenia z Twojego adresu IP. Spróbuj ponownie za minutę.' },
  perIpLimited: { code: 4430, reason: 'Za dużo otwartych połączeń z Twojego adresu IP.' },
  full: { code: 4503, reason: 'Proxy jest przepełnione. Spróbuj ponownie za chwilę.' },
  backendDown: { code: 4502, reason: 'Serwer gry jest niedostępny. Spróbuj ponownie później.' },
  backendTimeout: { code: 4504, reason: 'Serwer gry nie odpowiada. Spróbuj ponownie później.' },
  textFrame: { code: 1003, reason: 'Tylko dane binarne.' },
}

const HEARTBEAT_MS = 30_000
/** stop reading from the game server while this much is waiting to go out to a slow player */
const WS_HIGH_WATER_BYTES = 4 * 1024 * 1024
/** what a player may send before the game server connection is up */
const MAX_PENDING_BYTES = 1024 * 1024

const defaultLog = (event, fields) => {
  const text = Object.entries(fields)
    .filter(([, value]) => value !== undefined && value !== '')
    .map(([key, value]) => `${key}=${typeof value === 'string' && /\s/.test(value) ? JSON.stringify(value) : value}`)
    .join(' ')
  console.log(`${new Date().toISOString()} ${event} ${text}`)
}

/**
 * The WebSocket → TCP proxy. It dials only `config.target`: nothing a client sends (path, query, headers, data) picks another
 * address, so it cannot be used as an open relay.
 *
 * @param {import('./config.js').ProxyConfig} config
 * @param {{ log?: (event: string, fields: Record<string, unknown>) => void }} [options]
 */
export const createProxyServer = (config, { log = defaultLog } = {}) => {
  const limiter = new ConnectionLimiter({ maxPerIp: config.maxConnPerIp, ratePerMin: config.connRatePerMin, maxTotal: config.maxConnections })
  const sweepTimer = setInterval(() => limiter.sweep(), 60_000)
  sweepTimer.unref()

  const resourcePackHandler = createResourcePackHandler(config, { log })

  const server = http.createServer((req, res) => {
    const { pathname } = new URL(req.url ?? '/', 'http://proxy')
    if (pathname === '/healthz') {
      res.writeHead(200, { 'content-type': 'text/plain' }).end('ok')
      return
    }
    if (pathname === '/rp' && resourcePackHandler) {
      resourcePackHandler(req, res)
      return
    }
    res.writeHead(404, { 'content-type': 'text/plain' }).end('not found')
  })

  const wss = new WebSocketServer({ noServer: true, maxPayload: config.maxMessageBytes, perMessageDeflate: false })

  server.on('upgrade', (req, socket, head) => {
    const { pathname } = new URL(req.url ?? '/', 'http://proxy')
    if (pathname !== config.wsPath) {
      socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n')
      return
    }
    const origin = req.headers.origin
    if (config.allowedOrigins.length && !config.allowedOrigins.includes(origin ?? '')) {
      log('ws-refused', { reason: 'origin', origin, peer: req.socket.remoteAddress })
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
      return
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      onConnection(ws, req)
    })
  })

  /** @type {Set<import('ws').WebSocket>} */
  const sockets = new Set()

  /**
   * @param {import('ws').WebSocket} ws
   * @param {import('node:http').IncomingMessage} req
   */
  const onConnection = (ws, req) => {
    const origin = req.headers.origin
    const address = getClientAddress(req, { allowLoopbackWithoutHeader: config.allowLoopbackWithoutRealIp })
    if (!address.ok) {
      log('ws-refused', { reason: address.reason, peer: req.socket.remoteAddress, origin })
      ws.close(CLOSE.badAddress.code, CLOSE.badAddress.reason)
      return
    }
    const { ip } = address
    const acquired = limiter.tryAcquire(ip)
    if (!acquired.ok) {
      const close = acquired.reason === 'rate' ? CLOSE.rateLimited : acquired.reason === 'per-ip' ? CLOSE.perIpLimited : CLOSE.full
      log('ws-refused', { reason: `limit-${acquired.reason}`, ip, origin })
      ws.close(close.code, close.reason)
      return
    }

    sockets.add(ws)
    const startedAt = Date.now()
    let bytesUp = 0
    let bytesDown = 0
    let released = false
    let closeReason = ''
    const release = () => {
      if (released) return
      released = true
      limiter.release(ip)
      sockets.delete(ws)
    }

    log('ws-open', { ip, port: address.port || undefined, origin, target: `${config.target.host}:${config.target.port}` })

    const backend = net.connect({ host: config.target.host, port: config.target.port })
    backend.setNoDelay(true)
    let backendConnected = false
    /** @type {Buffer[]} */
    let pending = []
    let pendingBytes = 0

    const connectTimer = setTimeout(() => {
      if (backendConnected) return
      closeReason = 'backend-timeout'
      ws.close(CLOSE.backendTimeout.code, CLOSE.backendTimeout.reason)
      backend.destroy()
    }, config.connectTimeoutMs)

    backend.on('connect', () => {
      backendConnected = true
      clearTimeout(connectTimer)
      if (config.proxyProtocol !== 'none') {
        const connection = {
          sourceIp: ip,
          sourcePort: address.port,
          destinationIp: backend.remoteAddress,
          destinationPort: config.target.port,
        }
        // the header first, before any Minecraft byte
        backend.write(config.proxyProtocol === 'v1' ? buildProxyV1Header(connection) : buildProxyV2Header(connection))
      }
      for (const chunk of pending) backend.write(chunk)
      pending = []
      pendingBytes = 0
    })

    backend.on('data', (chunk) => {
      bytesDown += chunk.length
      if (ws.readyState !== ws.OPEN) return
      ws.send(chunk, { binary: true }, () => {
        if (backend.isPaused() && ws.bufferedAmount < WS_HIGH_WATER_BYTES / 2) backend.resume()
      })
      if (ws.bufferedAmount > WS_HIGH_WATER_BYTES) backend.pause()
    })

    backend.on('drain', () => {
      if (ws.isPaused) ws.resume()
    })

    backend.on('error', (err) => {
      closeReason ||= `backend-error ${/** @type {NodeJS.ErrnoException} */ (err).code ?? err.message}`
      if (!backendConnected) {
        ws.close(CLOSE.backendDown.code, CLOSE.backendDown.reason)
      }
    })

    backend.on('close', () => {
      clearTimeout(connectTimer)
      closeReason ||= 'backend-closed'
      // the game server closed the connection: its kick / disconnect message already went to the player as a Minecraft packet
      if (ws.readyState === ws.OPEN || ws.readyState === ws.CONNECTING) ws.close(1000)
    })

    ws.on('message', (data, isBinary) => {
      if (!isBinary) {
        closeReason ||= 'text-frame'
        ws.close(CLOSE.textFrame.code, CLOSE.textFrame.reason)
        return
      }
      const chunk = Array.isArray(data) ? Buffer.concat(data) : Buffer.from(/** @type {Buffer} */ (data))
      bytesUp += chunk.length
      if (!backendConnected) {
        pendingBytes += chunk.length
        if (pendingBytes > MAX_PENDING_BYTES) {
          closeReason ||= 'too-much-before-connect'
          ws.close(1009)
          backend.destroy()
          return
        }
        pending.push(chunk)
        return
      }
      if (!backend.write(chunk)) ws.pause()
    })

    let alive = true
    ws.on('pong', () => {
      alive = true
    })
    const heartbeat = setInterval(() => {
      if (!alive) {
        closeReason ||= 'ws-timeout'
        ws.terminate()
        return
      }
      alive = false
      ws.ping()
    }, HEARTBEAT_MS)

    ws.on('error', (err) => {
      closeReason ||= `ws-error ${err.message}`
    })

    ws.on('close', (code) => {
      clearInterval(heartbeat)
      clearTimeout(connectTimer)
      closeReason ||= `client-closed ${code}`
      backend.destroy()
      release()
      log('ws-close', {
        ip,
        seconds: ((Date.now() - startedAt) / 1000).toFixed(1),
        up: bytesUp,
        down: bytesDown,
        reason: closeReason,
      })
    })
  }

  return {
    server,
    limiter,
    /** @returns {Promise<{ host: string, port: number }>} */
    listen: () => new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(config.listenPort, config.listenHost, () => {
        server.off('error', reject)
        const addressInfo = /** @type {import('node:net').AddressInfo} */ (server.address())
        resolve({ host: addressInfo.address, port: addressInfo.port })
      })
    }),
    close: () => new Promise((resolve) => {
      clearInterval(sweepTimer)
      for (const ws of sockets) ws.close(1001, 'Proxy jest restartowane.')
      wss.close()
      server.close(() => resolve(undefined))
      server.closeAllConnections?.()
    }),
  }
}
