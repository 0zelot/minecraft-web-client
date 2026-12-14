import { Readable } from 'node:stream'
import { getClientAddress } from './clientAddress.js'
import { ConnectionLimiter } from './limits.js'

const MAX_REDIRECTS = 3

/**
 * GET /rp?url=<pack URL>: downloads a server resource pack for a browser that cannot fetch it directly (the pack host sends no CORS
 * headers). Only https (http with RESOURCE_PACK_ALLOW_HTTP) URLs on a host listed in RESOURCE_PACK_ALLOWED_HOSTS, redirects included,
 * so the endpoint cannot be used to reach anything else. The client still checks the SHA-1 the server sent.
 * Off (null) when no host is allowed.
 *
 * @param {import('./config.js').ProxyConfig} config
 * @param {{ log: (event: string, fields: Record<string, unknown>) => void, fetchImpl?: typeof fetch }} options
 */
export const createResourcePackHandler = (config, { log, fetchImpl = fetch }) => {
  const { allowedHosts, allowHttp, maxBytes, ratePerMin, timeoutMs } = config.resourcePacks
  if (!allowedHosts.length) return null
  // one download at a time per player IP
  const limiter = new ConnectionLimiter({ maxPerIp: 1, ratePerMin })
  const sweepTimer = setInterval(() => limiter.sweep(), 60_000)
  sweepTimer.unref()

  /** @param {string} raw */
  const checkUrl = (raw) => {
    let url
    try {
      url = new URL(raw)
    } catch {
      return { ok: false, status: 400, message: 'invalid url' }
    }
    if (url.protocol !== 'https:' && !(allowHttp && url.protocol === 'http:')) return { ok: false, status: 400, message: `protocol ${url.protocol} not allowed` }
    if (url.username || url.password) return { ok: false, status: 400, message: 'credentials in url not allowed' }
    if (!allowedHosts.includes(url.hostname.toLowerCase())) return { ok: false, status: 403, message: `host ${url.hostname} not allowed` }
    return { ok: true, url }
  }

  const corsHeaders = (req) => {
    const origin = req.headers.origin
    if (!config.allowedOrigins.length) return { 'access-control-allow-origin': '*' }
    if (origin && config.allowedOrigins.includes(origin)) return { 'access-control-allow-origin': origin, vary: 'Origin' }
    return {}
  }

  /**
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   */
  return async (req, res) => {
    const fail = (status, message) => {
      if (!res.headersSent) res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', ...corsHeaders(req) })
      res.end(message)
    }
    if (req.method !== 'GET') return fail(405, 'method not allowed')
    const address = getClientAddress(req, { allowLoopbackWithoutHeader: config.allowLoopbackWithoutRealIp })
    if (!address.ok) {
      log('rp-refused', { reason: address.reason })
      return fail(400, 'unknown client address')
    }
    const { ip } = address
    const requested = new URL(req.url ?? '/', 'http://proxy').searchParams.get('url') ?? ''
    let checked = checkUrl(requested)
    if (!checked.ok) {
      log('rp-refused', { ip, url: requested.slice(0, 200), reason: checked.message })
      return fail(checked.status, checked.message)
    }
    const acquired = limiter.tryAcquire(ip)
    if (!acquired.ok) {
      log('rp-refused', { ip, reason: `limit-${acquired.reason}` })
      return fail(429, 'too many resource pack downloads')
    }

    const abort = new AbortController()
    const timer = setTimeout(() => abort.abort(new Error('timeout')), timeoutMs)
    req.on('close', () => {
      if (!res.writableFinished) abort.abort(new Error('client went away'))
    })
    let bytes = 0
    try {
      let response
      let { url } = checked
      for (let redirects = 0; ; redirects++) {
        response = await fetchImpl(url, { redirect: 'manual', signal: abort.signal, headers: { 'user-agent': 'NightLand-web-resource-pack-proxy' } })
        if (![301, 302, 303, 307, 308].includes(response.status)) break
        if (redirects >= MAX_REDIRECTS) throw Object.assign(new Error('too many redirects'), { status: 502 })
        const next = checkUrl(new URL(response.headers.get('location') ?? '', url).href)
        if (!next.ok) throw Object.assign(new Error(`redirect refused: ${next.message}`), { status: 502 })
        url = next.url
      }
      if (!response.ok || !response.body) throw Object.assign(new Error(`upstream status ${response.status}`), { status: 502 })
      const length = Number(response.headers.get('content-length') ?? 0)
      if (length > maxBytes) throw Object.assign(new Error(`pack too large: ${length} bytes`), { status: 413 })

      res.writeHead(200, {
        'content-type': response.headers.get('content-type') ?? 'application/zip',
        ...(length ? { 'content-length': String(length) } : {}),
        'cache-control': 'no-store',
        ...corsHeaders(req),
      })
      for await (const chunk of Readable.fromWeb(/** @type {any} */ (response.body))) {
        bytes += chunk.length
        if (bytes > maxBytes) throw Object.assign(new Error(`pack too large: over ${maxBytes} bytes`), { status: 413 })
        if (!res.write(chunk)) await new Promise(resolve => res.once('drain', resolve))
      }
      res.end()
      log('rp-ok', { ip, host: url.hostname, bytes })
    } catch (err) {
      const error = /** @type {Error & { status?: number }} */ (err)
      log('rp-failed', { ip, url: requested.slice(0, 200), reason: error.message, bytes })
      if (res.headersSent) res.destroy()
      else fail(error.status ?? 502, `download failed: ${error.message}`)
    } finally {
      clearTimeout(timer)
      limiter.release(ip)
    }
  }
}
