// Downloaded server packs kept in IndexedDB by their SHA-1, like the vanilla client's downloads/ folder: a pack the server sends
// again with the same hash is not downloaded again. Only packs whose hash the server sent (and that matched it) are stored.
// Least recently used packs go first when the cache is over its size or count limit.

import { sha1Hex } from './sha1'

export interface CachedPackMeta {
  /** SHA-1, lower case hex: the key */
  hash: string
  size: number
  /** where it came from, for the settings screen and debugging */
  url: string
  storedAt: number
  lastUsed: number
}

/** where the bytes live: IndexedDB in the browser, a Map in tests */
export interface PackStorage {
  list (): Promise<CachedPackMeta[]>
  getData (hash: string): Promise<ArrayBuffer | undefined>
  put (meta: CachedPackMeta, data: ArrayBuffer): Promise<void>
  touch (hash: string, lastUsed: number): Promise<void>
  delete (hash: string): Promise<void>
}

export interface PackCacheOptions {
  maxBytes?: number
  maxEntries?: number
  now?: () => number
  log?: (message: string, err?: unknown) => void
}

export const DEFAULT_CACHE_MAX_BYTES = 512 * 1024 * 1024
export const DEFAULT_CACHE_MAX_ENTRIES = 8

export const createPackCache = (storage: PackStorage | null, {
  maxBytes = DEFAULT_CACHE_MAX_BYTES,
  maxEntries = DEFAULT_CACHE_MAX_ENTRIES,
  now = Date.now,
  log = (message, err) => console.warn(`[resource packs] ${message}`, err ?? ''),
}: PackCacheOptions = {}) => {
  // every failure of the storage (quota, private mode, a broken database) only means no cache: the pack is downloaded
  const safe = async <T> (what: string, action: () => Promise<T>, fallback: T): Promise<T> => {
    try {
      return await action()
    } catch (err) {
      log(`cache: ${what} failed`, err)
      return fallback
    }
  }

  return {
    available: !!storage,

    /** the pack with this SHA-1, checked again (a damaged entry is dropped), or undefined */
    async get (hash: string): Promise<ArrayBuffer | undefined> {
      if (!storage) return undefined
      const data = await safe('read', async () => storage.getData(hash), undefined)
      if (!data) return undefined
      if (await sha1Hex(data) !== hash) {
        log(`cache: entry ${hash} is damaged, dropping it`)
        await safe('delete', async () => storage.delete(hash), undefined)
        return undefined
      }
      await safe('touch', async () => storage.touch(hash, now()), undefined)
      return data
    },

    /** stores a pack whose SHA-1 was checked; makes room first. false: not stored (too big, storage error) */
    async put (hash: string, url: string, data: ArrayBuffer): Promise<boolean> {
      if (!storage || data.byteLength > maxBytes) return false
      return safe('write', async () => {
        const entries = (await storage.list()).filter(entry => entry.hash !== hash)
        entries.sort((a, b) => a.lastUsed - b.lastUsed)
        let total = entries.reduce((sum, entry) => sum + entry.size, 0)
        while (entries.length > 0 && (total + data.byteLength > maxBytes || entries.length + 1 > maxEntries)) {
          const oldest = entries.shift()!
          total -= oldest.size
          await storage.delete(oldest.hash)
        }
        const time = now()
        await storage.put({ hash, size: data.byteLength, url, storedAt: time, lastUsed: time }, data)
        return true
      }, false)
    },

    async list (): Promise<CachedPackMeta[]> {
      if (!storage) return []
      return safe('list', async () => storage.list(), [])
    },

    async clear (): Promise<void> {
      if (!storage) return
      for (const entry of await this.list()) {
        await safe('delete', async () => storage.delete(entry.hash), undefined)
      }
    },
  }
}

export type PackCache = ReturnType<typeof createPackCache>

export const createMemoryPackStorage = (): PackStorage & { entries: Map<string, { meta: CachedPackMeta, data: ArrayBuffer }> } => {
  const entries = new Map<string, { meta: CachedPackMeta, data: ArrayBuffer }>()
  return {
    entries,
    async list () {
      return [...entries.values()].map(entry => ({ ...entry.meta }))
    },
    async getData (hash) {
      return entries.get(hash)?.data
    },
    async put (meta, data) {
      entries.set(meta.hash, { meta: { ...meta }, data })
    },
    async touch (hash, lastUsed) {
      const entry = entries.get(hash)
      if (entry) entry.meta.lastUsed = lastUsed
    },
    async delete (hash) {
      entries.delete(hash)
    },
  }
}

// #region IndexedDB

const DB_NAME = 'nightland-resource-packs'
const META_STORE = 'meta'
const DATA_STORE = 'data'

const request = async <T> (req: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  req.onsuccess = () => resolve(req.result)
  req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'))
})

const transactionDone = async (tx: IDBTransaction) => new Promise<void>((resolve, reject) => {
  tx.oncomplete = () => resolve()
  tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'))
  tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'))
})

/** null where IndexedDB cannot be used (some private modes, blocked storage): packs are then always downloaded */
export const openIndexedDbPackStorage = async (): Promise<PackStorage | null> => {
  if (typeof indexedDB === 'undefined') return null
  let db: IDBDatabase
  try {
    const open = indexedDB.open(DB_NAME, 1)
    open.onupgradeneeded = () => {
      open.result.createObjectStore(META_STORE, { keyPath: 'hash' })
      open.result.createObjectStore(DATA_STORE)
    }
    db = await request(open)
  } catch (err) {
    console.warn('[resource packs] IndexedDB unavailable, packs will not be cached', err)
    return null
  }

  return {
    async list () {
      return request(db.transaction(META_STORE).objectStore(META_STORE).getAll() as IDBRequest<CachedPackMeta[]>)
    },
    async getData (hash) {
      return request(db.transaction(DATA_STORE).objectStore(DATA_STORE).get(hash) as IDBRequest<ArrayBuffer | undefined>)
    },
    async put (meta, data) {
      const tx = db.transaction([META_STORE, DATA_STORE], 'readwrite')
      tx.objectStore(DATA_STORE).put(data, meta.hash)
      tx.objectStore(META_STORE).put(meta)
      await transactionDone(tx)
    },
    async touch (hash, lastUsed) {
      const tx = db.transaction(META_STORE, 'readwrite')
      const store = tx.objectStore(META_STORE)
      const meta = await request(store.get(hash) as IDBRequest<CachedPackMeta | undefined>)
      if (meta) store.put({ ...meta, lastUsed })
      await transactionDone(tx)
    },
    async delete (hash) {
      const tx = db.transaction([META_STORE, DATA_STORE], 'readwrite')
      tx.objectStore(DATA_STORE).delete(hash)
      tx.objectStore(META_STORE).delete(hash)
      await transactionDone(tx)
    },
  }
}

// #endregion

let browserCache: Promise<PackCache> | undefined
/** the cache of this browser (IndexedDB), opened once */
export const getPackCache = async () => {
  browserCache ??= openIndexedDbPackStorage().then(storage => createPackCache(storage))
  return browserCache
}
