import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { sha1Hex, sha1HexFallback } from './sha1'
import { createMemoryPackStorage, createPackCache } from './packCache'
import { isTerminalStatus, normalizeSha1, PackStatus, packStatusName, parsePackUrl } from './protocol'

const bytes = (text: string) => new TextEncoder().encode(text)
const buffer = (text: string) => bytes(text).buffer as ArrayBuffer
const nodeSha1 = (data: Uint8Array) => createHash('sha1').update(data).digest('hex')

describe('sha1', () => {
  it('matches the FIPS test vectors (Web Crypto and the fallback)', async () => {
    const vectors: Array<[string, string]> = [
      ['', 'da39a3ee5e6b4b0d3255bfef95601890afd80709'],
      ['abc', 'a9993e364706816aba3e25717850c26c9cd0d89d'],
      ['abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq', '84983e441c3bd26ebaae4aa1f95129e5e54670f1'],
    ]
    for (const [input, expected] of vectors) {
      expect(sha1HexFallback(bytes(input))).toBe(expected)
      expect(await sha1Hex(buffer(input))).toBe(expected)
    }
  })

  it('the fallback agrees with node:crypto on lengths around the block padding', () => {
    for (const length of [55, 56, 57, 63, 64, 65, 119, 120, 1000]) {
      const data = new Uint8Array(length).map((_, i) => (i * 31 + length) & 0xFF)
      expect(sha1HexFallback(data), `length ${length}`).toBe(nodeSha1(data))
    }
  })
})

describe('protocol helpers', () => {
  it('accepts only http(s) pack URLs, like the vanilla client', () => {
    expect(parsePackUrl('https://cdn.example.com/pack.zip')?.hostname).toBe('cdn.example.com')
    expect(parsePackUrl('http://cdn.example.com/pack.zip')).not.toBeNull()
    expect(parsePackUrl('ftp://cdn.example.com/pack.zip')).toBeNull()
    expect(parsePackUrl('file:///etc/passwd')).toBeNull()
    expect(parsePackUrl(`${'javascript'}:alert(1)`)).toBeNull()
    expect(parsePackUrl('not a url')).toBeNull()
    expect(parsePackUrl('')).toBeNull()
  })

  it('takes a 40 hex digit SHA-1 (any case) and nothing else', () => {
    expect(normalizeSha1('A9993E364706816ABA3E25717850C26C9CD0D89D')).toBe('a9993e364706816aba3e25717850c26c9cd0d89d')
    expect(normalizeSha1(' a9993e364706816aba3e25717850c26c9cd0d89d ')).toBe('a9993e364706816aba3e25717850c26c9cd0d89d')
    expect(normalizeSha1('')).toBeNull()
    expect(normalizeSha1('a9993e')).toBeNull()
    expect(normalizeSha1('z9993e364706816aba3e25717850c26c9cd0d89d')).toBeNull()
    expect(normalizeSha1(undefined)).toBeNull()
  })

  it('status numbers are the protocol ones', () => {
    expect([PackStatus.SUCCESSFULLY_LOADED, PackStatus.DECLINED, PackStatus.FAILED_DOWNLOAD, PackStatus.ACCEPTED, PackStatus.DOWNLOADED, PackStatus.INVALID_URL, PackStatus.FAILED_RELOAD, PackStatus.DISCARDED])
      .toEqual([0, 1, 2, 3, 4, 5, 6, 7])
    expect(isTerminalStatus(PackStatus.ACCEPTED)).toBe(false)
    expect(isTerminalStatus(PackStatus.DOWNLOADED)).toBe(false)
    expect(isTerminalStatus(PackStatus.SUCCESSFULLY_LOADED)).toBe(true)
    expect(isTerminalStatus(PackStatus.DISCARDED)).toBe(true)
    expect(packStatusName(PackStatus.FAILED_DOWNLOAD)).toBe('failed_download')
  })
})

describe('pack cache', () => {
  const pack = (text: string) => {
    const data = buffer(text)
    return { data, hash: nodeSha1(new Uint8Array(data)) }
  }

  it('stores by SHA-1 and gives the pack back', async () => {
    const storage = createMemoryPackStorage()
    const cache = createPackCache(storage)
    const { data, hash } = pack('pack one')
    expect(await cache.get(hash)).toBeUndefined()
    expect(await cache.put(hash, 'https://cdn.example.com/1.zip', data)).toBe(true)
    expect(new TextDecoder().decode(await cache.get(hash))).toBe('pack one')
    expect((await cache.list()).map(entry => entry.url)).toEqual(['https://cdn.example.com/1.zip'])
  })

  it('drops an entry whose bytes no longer match its hash', async () => {
    const storage = createMemoryPackStorage()
    const cache = createPackCache(storage, { log () {} })
    const { data, hash } = pack('pack one')
    await cache.put(hash, 'u', data)
    storage.entries.get(hash)!.data = buffer('damaged')
    expect(await cache.get(hash)).toBeUndefined()
    expect(storage.entries.has(hash)).toBe(false)
  })

  it('evicts the least recently used packs over the size limit', async () => {
    let time = 0
    const storage = createMemoryPackStorage()
    const cache = createPackCache(storage, { maxBytes: 20, now: () => ++time })
    const a = pack('aaaaaaaa') // 8 bytes
    const b = pack('bbbbbbbb')
    const c = pack('cccccccc')
    await cache.put(a.hash, 'a', a.data)
    await cache.put(b.hash, 'b', b.data)
    await cache.get(a.hash) // a is now more recent than b
    await cache.put(c.hash, 'c', c.data)
    expect(storage.entries.has(a.hash)).toBe(true)
    expect(storage.entries.has(b.hash)).toBe(false)
    expect(storage.entries.has(c.hash)).toBe(true)
  })

  it('keeps at most maxEntries packs and never stores one bigger than the whole cache', async () => {
    let time = 0
    const storage = createMemoryPackStorage()
    const cache = createPackCache(storage, { maxBytes: 100, maxEntries: 2, now: () => ++time })
    for (const text of ['one', 'two', 'three']) {
      const { data, hash } = pack(text)
      await cache.put(hash, text, data)
    }
    expect([...storage.entries.values()].map(entry => entry.meta.url).sort()).toEqual(['three', 'two'])
    const big = pack('x'.repeat(101))
    expect(await cache.put(big.hash, 'big', big.data)).toBe(false)
  })

  it('a broken storage only means no cache', async () => {
    const failing = {
      ...createMemoryPackStorage(),
      async getData (): Promise<ArrayBuffer | undefined> {
        throw new Error('QuotaExceededError')
      },
      async list (): Promise<never[]> {
        throw new Error('QuotaExceededError')
      },
    }
    const cache = createPackCache(failing, { log () {} })
    const { data, hash } = pack('pack')
    expect(await cache.get(hash)).toBeUndefined()
    expect(await cache.put(hash, 'u', data)).toBe(false)
    expect(await createPackCache(null).get(hash)).toBeUndefined()
  })
})
