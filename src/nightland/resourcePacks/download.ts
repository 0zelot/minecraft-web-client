// Downloading a server pack in the browser. The pack host must send CORS headers (Access-Control-Allow-Origin) for the page to
// read it, which the vanilla client does not need, so many hosts do not. When the direct download fails that way, and the
// deployment has the proxy's /rp endpoint (RESOURCE_PACK_ALLOWED_HOSTS), the pack is downloaded through it instead. Either way
// the caller checks the SHA-1 the game server sent.

import { MAX_PACK_BYTES } from './protocol'

/** a download that failed: `message` is for the player (Polish), `detail` is what the browser or the proxy said */
export class PackDownloadError extends Error {
  override name = 'PackDownloadError'

  constructor (message: string, readonly detail = '') {
    super(message)
  }
}

export interface DownloadOptions {
  /** the proxy's /rp endpoint (relative to the page or absolute); empty: no fallback */
  proxyUrl?: string
  maxBytes?: number
  onProgress?: (loaded: number, total: number) => void
  signal?: AbortSignal
  fetchImpl?: typeof fetch
  /** location.protocol of the page: an http:// pack cannot be fetched directly from an https:// page (mixed content) */
  pageProtocol?: string
}

export interface DownloadResult {
  data: ArrayBuffer
  via: 'direct' | 'proxy'
}

const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`

const readBody = async (response: Response, maxBytes: number, onProgress?: (loaded: number, total: number) => void) => {
  const total = Number(response.headers.get('content-length') ?? 0) || 0
  if (total > maxBytes) throw new PackDownloadError(`Paczka zasobów jest za duża (${mb(total)}, limit ${mb(maxBytes)}).`)
  onProgress?.(0, total)
  if (!response.body) {
    const data = await response.arrayBuffer()
    if (data.byteLength > maxBytes) throw new PackDownloadError(`Paczka zasobów jest za duża (ponad ${mb(maxBytes)}).`)
    onProgress?.(data.byteLength, total)
    return data
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let loaded = 0
  for (;;) {
    // eslint-disable-next-line no-await-in-loop
    const { done, value } = await reader.read()
    if (done) break
    loaded += value.byteLength
    if (loaded > maxBytes) {
      void reader.cancel()
      throw new PackDownloadError(`Paczka zasobów jest za duża (ponad ${mb(maxBytes)}).`)
    }
    chunks.push(value)
    onProgress?.(loaded, total)
  }
  const out = new Uint8Array(loaded)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out.buffer
}

const isAbort = (err: unknown, signal?: AbortSignal) => signal?.aborted || (err instanceof Error && err.name === 'AbortError')

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err))

const proxyFailure = async (response: Response, url: URL) => {
  const said = (await response.text().catch(() => '')).slice(0, 300)
  switch (response.status) {
    case 404:
      return new PackDownloadError('Pobieranie paczek przez serwer NightLand jest wyłączone, a host paczki nie pozwala na pobranie jej bezpośrednio z przeglądarki (brak nagłówków CORS).', said)
    case 403:
      return new PackDownloadError(`Host paczki zasobów (${url.hostname}) nie jest dozwolony do pobierania przez serwer NightLand.`, said)
    case 413:
      return new PackDownloadError('Paczka zasobów jest za duża.', said)
    case 429:
      return new PackDownloadError('Za dużo pobrań paczek zasobów naraz. Spróbuj ponownie za chwilę.', said)
    case 400:
      return new PackDownloadError('Adres paczki zasobów został odrzucony.', said)
    default:
      return new PackDownloadError(`Serwer NightLand nie mógł pobrać paczki zasobów (HTTP ${response.status}).`, said)
  }
}

export const buildProxyUrl = (proxyUrl: string, url: URL) => `${proxyUrl}${proxyUrl.includes('?') ? '&' : '?'}url=${encodeURIComponent(url.href)}`

export const downloadPack = async (url: URL, {
  proxyUrl = '',
  maxBytes = MAX_PACK_BYTES,
  onProgress,
  signal,
  fetchImpl = globalThis.fetch.bind(globalThis),
  pageProtocol = globalThis.location?.protocol ?? 'https:',
}: DownloadOptions = {}): Promise<DownloadResult> => {
  const blockedAsMixedContent = pageProtocol === 'https:' && url.protocol === 'http:'
  let directError = ''

  if (!blockedAsMixedContent) {
    let response: Response | undefined
    try {
      response = await fetchImpl(url.href, { signal, credentials: 'omit', redirect: 'follow' })
    } catch (err) {
      if (isAbort(err, signal)) throw err
      // a TypeError without details: no CORS headers, a blocked redirect or no connection. The browser does not say which.
      directError = errorText(err)
    }
    if (response) {
      if (!response.ok) throw new PackDownloadError(`Serwer paczki zasobów odpowiedział błędem HTTP ${response.status}.`, url.href)
      return { data: await readBody(response, maxBytes, onProgress), via: 'direct' }
    }
  }

  if (!proxyUrl) {
    if (blockedAsMixedContent) {
      throw new PackDownloadError('Paczka zasobów ma adres http://, a strona działa przez https:// – przeglądarka nie pozwala jej pobrać. Serwer powinien podawać adres https://.', url.href)
    }
    throw new PackDownloadError('Nie udało się pobrać paczki zasobów. Jej host nie pozwala na pobieranie z przeglądarki (brak nagłówków CORS) albo jest nieosiągalny.', `${url.href}\n${directError}`)
  }

  let response: Response
  try {
    response = await fetchImpl(buildProxyUrl(proxyUrl, url), { signal, credentials: 'omit' })
  } catch (err) {
    if (isAbort(err, signal)) throw err
    throw new PackDownloadError('Nie udało się pobrać paczki zasobów ani bezpośrednio, ani przez serwer NightLand.', `${url.href}\n${errorText(err)}`)
  }
  if (!response.ok) throw await proxyFailure(response, url)
  return { data: await readBody(response, maxBytes, onProgress), via: 'proxy' }
}
