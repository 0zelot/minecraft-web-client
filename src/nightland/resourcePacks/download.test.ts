import { describe, expect, it } from 'vitest'
import { buildProxyUrl, downloadPack, PackDownloadError } from './download'

const packUrl = new URL('https://cdn.example.com/packs/night.zip?v=2')

/** a fetch that records requests; `routes` answers by URL prefix, a thrown TypeError is what the browser gives for CORS */
const fakeFetch = (routes: Record<string, (url: string) => Response | Promise<Response>>) => {
  const requests: string[] = []
  const fetchImpl = (async (input: string) => {
    requests.push(input)
    const route = Object.keys(routes).find(prefix => input.startsWith(prefix))
    if (!route) throw new TypeError('Failed to fetch')
    return routes[route]!(input)
  }) as unknown as typeof fetch
  return { fetchImpl, requests }
}

const zipBytes = (size: number) => new Uint8Array(size).fill(7)

const expectDownloadError = async (promise: Promise<unknown>, message: RegExp) => {
  const err = await promise.then(() => null, (err: unknown) => err)
  expect(err).toBeInstanceOf(PackDownloadError)
  expect((err as Error).message).toMatch(message)
  return err as PackDownloadError
}

describe('downloadPack', () => {
  it('downloads directly when the host allows it, with progress', async () => {
    const { fetchImpl, requests } = fakeFetch({
      'https://cdn.example.com/': () => new Response(zipBytes(10), { headers: { 'content-length': '10' } }),
    })
    const progress: Array<[number, number]> = []
    const result = await downloadPack(packUrl, { fetchImpl, proxyUrl: '/rp', onProgress: (loaded, total) => progress.push([loaded, total]) })
    expect(result.via).toBe('direct')
    expect(result.data.byteLength).toBe(10)
    expect(requests).toEqual([packUrl.href])
    expect(progress[0]).toEqual([0, 10])
    expect(progress.at(-1)).toEqual([10, 10])
  })

  it('falls back to the proxy when the direct download is blocked (no CORS)', async () => {
    const { fetchImpl, requests } = fakeFetch({
      '/rp?url=': () => new Response(zipBytes(5)),
    })
    const result = await downloadPack(packUrl, { fetchImpl, proxyUrl: '/rp' })
    expect(result.via).toBe('proxy')
    expect(requests).toEqual([packUrl.href, `/rp?url=${encodeURIComponent(packUrl.href)}`])
  })

  it('without a proxy says what is wrong (CORS) in Polish', async () => {
    const { fetchImpl } = fakeFetch({})
    const err = await expectDownloadError(downloadPack(packUrl, { fetchImpl }), /CORS/)
    expect(err.detail).toContain(packUrl.href)
  })

  it('an http:// pack on an https:// page goes straight to the proxy (the browser would block it)', async () => {
    const httpUrl = new URL('http://cdn.example.com/night.zip')
    const { fetchImpl, requests } = fakeFetch({ '/rp?url=': () => new Response(zipBytes(3)) })
    await downloadPack(httpUrl, { fetchImpl, proxyUrl: '/rp', pageProtocol: 'https:' })
    expect(requests).toEqual([buildProxyUrl('/rp', httpUrl)])
    await expectDownloadError(downloadPack(httpUrl, { fetchImpl, pageProtocol: 'https:' }), /http:\/\//)
  })

  it('an HTTP error from the pack host is reported, not retried through the proxy', async () => {
    const { fetchImpl, requests } = fakeFetch({ 'https://cdn.example.com/': () => new Response('gone', { status: 404 }) })
    await expectDownloadError(downloadPack(packUrl, { fetchImpl, proxyUrl: '/rp' }), /HTTP 404/)
    expect(requests).toHaveLength(1)
  })

  it('turns the proxy refusals into messages for the player, keeping what the proxy said', async () => {
    const cases: Array<[number, RegExp]> = [
      [403, /cdn\.example\.com.*nie jest dozwolony/],
      [404, /wyłączone/],
      [413, /za duża/],
      [429, /Za dużo pobrań/],
      [502, /HTTP 502/],
    ]
    for (const [status, message] of cases) {
      const { fetchImpl } = fakeFetch({ '/rp?url=': () => new Response(`proxy says ${status}`, { status }) })
      const err = await expectDownloadError(downloadPack(packUrl, { fetchImpl, proxyUrl: '/rp' }), message)
      expect(err.detail).toBe(`proxy says ${status}`)
    }
  })

  it('stops at the size limit, by Content-Length or while reading', async () => {
    const declared = fakeFetch({ 'https://cdn.example.com/': () => new Response(zipBytes(4), { headers: { 'content-length': '999' } }) })
    await expectDownloadError(downloadPack(packUrl, { fetchImpl: declared.fetchImpl, maxBytes: 100 }), /za duża/)
    const undeclared = fakeFetch({
      'https://cdn.example.com/': () => new Response(new ReadableStream({
        start (controller) {
          for (let i = 0; i < 5; i++) controller.enqueue(zipBytes(40))
          controller.close()
        },
      })),
    })
    await expectDownloadError(downloadPack(packUrl, { fetchImpl: undeclared.fetchImpl, maxBytes: 100 }), /za duża/)
  })

  it('an abort is passed on as is', async () => {
    const abort = new AbortController()
    abort.abort()
    const fetchImpl = (async () => {
      throw Object.assign(new Error('aborted'), { name: 'AbortError' })
    }) as unknown as typeof fetch
    const err = await downloadPack(packUrl, { fetchImpl, proxyUrl: '/rp', signal: abort.signal }).catch((err: Error) => err)
    expect((err as Error).name).toBe('AbortError')
  })

  it('builds the proxy URL with or without an existing query', () => {
    expect(buildProxyUrl('/rp', packUrl)).toBe(`/rp?url=${encodeURIComponent(packUrl.href)}`)
    expect(buildProxyUrl('https://graj.nightland.pl/rp?x=1', packUrl)).toBe(`https://graj.nightland.pl/rp?x=1&url=${encodeURIComponent(packUrl.href)}`)
  })
})
