import { miscUiState } from '../globalState'

/** How the player signs in. Only `offline` (nickname only) is supported: the NightLand server runs in offline mode with its own login plugin. */
export type AuthMode = 'offline'

/** The one server this client connects to. Comes from `config.json` (generated from MC_* env variables, see scripts/writeConfig.mjs). */
export type ServerTarget = {
  /** protocol version the client speaks, e.g. 26.1 (MC_VERSION) */
  version: string
  /** written into the handshake packet (MC_SERVER_HOST) */
  host: string
  /** written into the handshake packet (MC_SERVER_PORT) */
  port: number
  /** our WebSocket proxy, the only way out of the browser (WS_PROXY_URL); a path starting with / is resolved against the page */
  wsProxyUrl: string
  authMode: AuthMode
  /**
   * the proxy's /rp endpoint (RESOURCE_PACK_PROXY_URL): server resource packs whose host sends no CORS headers are downloaded
   * through it. Empty: no fallback. Relative to the page when it starts with /
   */
  resourcePackProxyUrl: string
}

const isAuthMode = (value: unknown): value is AuthMode => value === 'offline'

/** Turns `/ws` into `wss://<this host>/ws` (ws:// on http pages), leaves full ws(s):// URLs alone */
export const resolveWsProxyUrl = (url: string, location: Pick<Location, 'protocol' | 'host'> = window.location) => {
  if (/^wss?:\/\//.test(url)) return url
  if (url.startsWith('/')) {
    return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${url}`
  }
  throw new Error(`WS_PROXY_URL must start with ws://, wss:// or /, got "${url}"`)
}

export const parseServerTarget = (config: { server?: unknown } | null | undefined): ServerTarget => {
  const server = config?.server as Record<string, unknown> | undefined
  if (!server || typeof server !== 'object') throw new Error('Brak sekcji "server" w config.json')
  const { version, host, port, wsProxyUrl, authMode, resourcePackProxyUrl = '' } = server
  if (typeof version !== 'string' || !version) throw new Error('config.json: brak server.version (MC_VERSION)')
  if (typeof host !== 'string' || !host) throw new Error('config.json: brak server.host (MC_SERVER_HOST)')
  const portNumber = Number(port)
  if (!Number.isInteger(portNumber) || portNumber < 1 || portNumber > 65_535) throw new Error(`config.json: niepoprawny server.port (MC_SERVER_PORT): ${String(port)}`)
  if (typeof wsProxyUrl !== 'string' || !wsProxyUrl) throw new Error('config.json: brak server.wsProxyUrl (WS_PROXY_URL)')
  if (!isAuthMode(authMode)) throw new Error(`config.json: nieobsługiwany server.authMode (AUTH_MODE): ${String(authMode)}. Dostępny tryb: offline`)
  if (typeof resourcePackProxyUrl !== 'string' || (resourcePackProxyUrl && !/^(https?:\/\/|\/)/.test(resourcePackProxyUrl))) {
    throw new Error(`config.json: niepoprawny server.resourcePackProxyUrl (RESOURCE_PACK_PROXY_URL): ${String(resourcePackProxyUrl)}`)
  }
  return { version, host, port: portNumber, wsProxyUrl, authMode, resourcePackProxyUrl }
}

export const getServerTarget = () => parseServerTarget(miscUiState.appConfig)

/** Stable key of the server for per-server data (minimap, chat history): `host:port`. Undefined before the config is loaded. */
export const getServerKey = () => {
  try {
    const { host, port } = getServerTarget()
    return `${host}:${port}`
  } catch {
    return undefined
  }
}
