// Proxy settings, all from environment variables (see .env.example in the repository root).

const readInt = (env, name, fallback, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) => {
  const raw = env[name]
  if (raw === undefined || raw === '') return fallback
  const value = Number(raw)
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} musi być liczbą całkowitą z zakresu ${min}–${max}, jest: ${raw}`)
  }
  return value
}

const readList = (env, name) => (env[name] ?? '')
  .split(',')
  .map(item => item.trim())
  .filter(Boolean)

const readBool = (env, name, fallback) => {
  const raw = env[name]
  if (raw === undefined || raw === '') return fallback
  if (/^(1|true|yes|tak)$/i.test(raw)) return true
  if (/^(0|false|no|nie)$/i.test(raw)) return false
  throw new Error(`${name} musi być true albo false, jest: ${raw}`)
}

/**
 * @typedef {ReturnType<typeof loadConfig>} ProxyConfig
 */

/** @param {Record<string, string | undefined>} env */
export const loadConfig = (env = process.env) => {
  const serverHost = env.MC_SERVER_HOST?.trim()
  if (!serverHost) throw new Error('MC_SERVER_HOST nie jest ustawione')
  const serverPort = readInt(env, 'MC_SERVER_PORT', 25_565, { min: 1, max: 65_535 })

  // The one address the proxy dials. By default the same as MC_SERVER_HOST:MC_SERVER_PORT, which the client also writes into the
  // handshake. Set MC_BACKEND_* when the game server listens elsewhere for proxied players, e.g. Purpur on 127.0.0.1:25566 behind
  // HAProxy on the public 25565.
  const targetHost = env.MC_BACKEND_HOST?.trim() || serverHost
  const targetPort = readInt(env, 'MC_BACKEND_PORT', serverPort, { min: 1, max: 65_535 })

  const proxyProtocol = (env.PROXY_PROTOCOL?.trim() || 'v2').toLowerCase()
  if (!['v1', 'v2', 'none'].includes(proxyProtocol)) throw new Error(`PROXY_PROTOCOL musi być v2, v1 albo none, jest: ${proxyProtocol}`)

  const wsPath = env.WS_PATH?.trim() || '/ws'
  if (!wsPath.startsWith('/')) throw new Error(`WS_PATH musi zaczynać się od /, jest: ${wsPath}`)

  return {
    listenHost: env.LISTEN_HOST?.trim() || '127.0.0.1',
    listenPort: readInt(env, 'LISTEN_PORT', 8080, { min: 0, max: 65_535 }),
    wsPath,
    target: { host: targetHost, port: targetPort },
    proxyProtocol: /** @type {'v1' | 'v2' | 'none'} */ (proxyProtocol),
    /** local development without nginx: a connection from localhost without X-Real-IP counts as the player 127.0.0.1 */
    allowLoopbackWithoutRealIp: readBool(env, 'ALLOW_LOOPBACK_WITHOUT_REAL_IP', false),
    /** only these page origins may open the WebSocket (empty: any) */
    allowedOrigins: readList(env, 'ALLOWED_ORIGINS'),
    /** open connections from one player IP at a time */
    maxConnPerIp: readInt(env, 'MAX_CONN_PER_IP', 3, { min: 1 }),
    /** new connections from one player IP within a minute */
    connRatePerMin: readInt(env, 'CONN_RATE_PER_MIN', 10, { min: 1 }),
    /** open connections in total (0: no limit) */
    maxConnections: readInt(env, 'MAX_CONNECTIONS', 0),
    connectTimeoutMs: readInt(env, 'BACKEND_CONNECT_TIMEOUT_MS', 10_000, { min: 100 }),
    /** largest WebSocket message from a player; Minecraft packets from the client are far smaller */
    maxMessageBytes: readInt(env, 'MAX_MESSAGE_BYTES', 2 * 1024 * 1024, { min: 1024 }),
    resourcePacks: {
      /** hosts the /rp endpoint may download server resource packs from (empty: endpoint off) */
      allowedHosts: readList(env, 'RESOURCE_PACK_ALLOWED_HOSTS').map(host => host.toLowerCase()),
      allowHttp: readBool(env, 'RESOURCE_PACK_ALLOW_HTTP', false),
      maxBytes: readInt(env, 'RESOURCE_PACK_MAX_MB', 250, { min: 1 }) * 1024 * 1024,
      ratePerMin: readInt(env, 'RESOURCE_PACK_RATE_PER_MIN', 10, { min: 1 }),
      timeoutMs: readInt(env, 'RESOURCE_PACK_TIMEOUT_MS', 60_000, { min: 1000 }),
    },
  }
}
