// The server pack stack of one connection, following the vanilla client (1.20.3+):
// - each pack is identified by its UUID; a later pack is applied above the earlier ones, a pushed UUID replaces its pack;
// - a URL that is not http(s) gets INVALID_URL;
// - the setting "prompt" asks the player (packs arriving while the question is open join it), "always" accepts, "never"
//   declines unless the pack is required (then the player is asked anyway); the answer is remembered like the vanilla
//   client remembers it per server, and declining a required pack disconnects;
// - an accepted pack reports ACCEPTED, is taken from the cache by its SHA-1 or downloaded, checked against the SHA-1 the server
//   sent (FAILED_DOWNLOAD on any failure or mismatch), reports DOWNLOADED, and once every accepted pack is downloaded the
//   textures are rebuilt once with the whole stack: SUCCESSFULLY_LOADED, or FAILED_RELOAD for packs that could not be used;
// - a pack removed (or replaced) before it was applied reports DISCARDED.
// Nothing here touches the network, the UI or the renderer: those come in `deps`, so all of it is tested in manager.test.ts.

import { AddResourcePackPacket, normalizeSha1, PackStatus, parsePackUrl, RemoveResourcePackPacket } from './protocol'
import type { PackCache } from './packCache'
import type { DownloadResult } from './download'

export type PackPolicy = 'prompt' | 'always' | 'never'
export type PromptAnswer = 'accept' | 'decline'

export interface PromptRequest {
  packs: Array<{ uuid: string, url: string }>
  /** at least one of the packs is required: declining disconnects */
  required: boolean
  /** the server's text for the prompt (a text component), the latest one sent */
  message?: unknown
}

export interface PackToApply {
  uuid: string
  url: string
  data: ArrayBuffer
}

export interface ApplyResult {
  /** packs that could not be used (not a zip, no pack.mcmeta): applied without them */
  failed: Array<{ uuid: string, error: unknown }>
}

export type PackEvent =
  | { type: 'auto-declined', url: string }
  | { type: 'download-failed', url: string, required: boolean, error: unknown }
  | { type: 'reload-failed', url: string, error: unknown }
  | { type: 'loaded', count: number, fromCache: number }

export interface PackManagerDeps {
  send (uuid: string, status: PackStatus): void
  policy (): PackPolicy
  setPolicy (policy: PackPolicy): void
  /** shows the question; resolves with the player's answer, or undefined when it was closed because its packs were removed */
  prompt (request: PromptRequest): Promise<PromptAnswer | undefined>
  /** the open question changed (a pack joined or left it) */
  updatePrompt (request: PromptRequest): void
  closePrompt (): void
  download (url: URL, context: { signal: AbortSignal, onProgress: (loaded: number, total: number) => void }): Promise<DownloadResult>
  sha1 (data: ArrayBuffer): Promise<string>
  cache: Pick<PackCache, 'get' | 'put'>
  /** rebuilds the textures with these packs, lowest priority first (empty: none) */
  apply (packs: PackToApply[]): Promise<ApplyResult>
  disconnect (message: string): void
  onBusyChange? (busy: boolean): void
  onProgress? (progress: { url: string, loaded: number, total: number }): void
  notify? (event: PackEvent): void
  log? (message: string): void
}

type PackState = 'prompting' | 'downloading' | 'downloaded' | 'loaded'

interface PackEntry {
  uuid: string
  url: URL
  hash: string | null
  required: boolean
  message?: unknown
  state: PackState
  data?: ArrayBuffer
  fromCache?: boolean
  abort: AbortController
}

export class PackSha1MismatchError extends Error {
  override name = 'PackSha1MismatchError'

  constructor (readonly expected: string, readonly actual: string) {
    super('Suma kontrolna SHA-1 pobranej paczki nie zgadza się z tą, którą podał serwer.')
  }
}

export const REQUIRED_PACK_DECLINED_MESSAGE = 'Odrzucono paczkę zasobów, której wymaga serwer.'

export const createPackManager = (deps: PackManagerDeps) => {
  const packs = new Map<string, PackEntry>()
  let prompt: { request: PromptRequest, entries: PackEntry[] } | null = null
  let applying: Promise<void> | null = null
  let applyAgain = false
  let appliedKey = ''
  let busy = false
  let closed = false
  const log = (message: string) => deps.log?.(message)

  const isCurrent = (entry: PackEntry) => !closed && packs.get(entry.uuid) === entry

  const updateBusy = () => {
    const next = !!applying || [...packs.values()].some(entry => entry.state === 'downloading')
    if (next === busy) return
    busy = next
    deps.onBusyChange?.(busy)
  }

  const send = (entry: PackEntry, status: PackStatus) => {
    if (closed) return
    log(`${entry.uuid} ${PackStatus[status]}`)
    deps.send(entry.uuid, status)
  }

  // #region applying

  const stackKey = (entries: PackEntry[]) => entries.map(entry => `${entry.uuid}:${entry.hash ?? entry.url.href}`).join('|')

  const applyStack = async () => {
    do {
      applyAgain = false
      if ([...packs.values()].some(entry => entry.state === 'downloading')) return
      const stack = [...packs.values()].filter(entry => entry.state === 'downloaded' || entry.state === 'loaded')
      const fresh = stack.filter(entry => entry.state === 'downloaded')
      const key = stackKey(stack)
      if (fresh.length === 0 && key === appliedKey) continue
      try {
        // eslint-disable-next-line no-await-in-loop
        const { failed } = await deps.apply(stack.map(entry => ({ uuid: entry.uuid, url: entry.url.href, data: entry.data! })))
        const failedUuids = new Set(failed.map(({ uuid }) => uuid))
        appliedKey = stackKey(stack.filter(entry => !failedUuids.has(entry.uuid)))
        for (const { uuid, error } of failed) {
          const entry = stack.find(entry => entry.uuid === uuid)
          if (!entry || !isCurrent(entry)) continue
          packs.delete(uuid)
          send(entry, PackStatus.FAILED_RELOAD)
          deps.notify?.({ type: 'reload-failed', url: entry.url.href, error })
        }
        const loaded = fresh.filter(entry => isCurrent(entry))
        for (const entry of loaded) {
          entry.state = 'loaded'
          send(entry, PackStatus.SUCCESSFULLY_LOADED)
        }
        if (loaded.length) deps.notify?.({ type: 'loaded', count: loaded.length, fromCache: loaded.filter(entry => entry.fromCache).length })
      } catch (error) {
        // the textures could not be rebuilt with the new packs: report them and go back to the packs that worked
        for (const entry of fresh) {
          if (!isCurrent(entry)) continue
          packs.delete(entry.uuid)
          send(entry, PackStatus.FAILED_RELOAD)
          deps.notify?.({ type: 'reload-failed', url: entry.url.href, error })
        }
        const previous = [...packs.values()].filter(entry => entry.state === 'loaded')
        try {
          // eslint-disable-next-line no-await-in-loop
          await deps.apply(previous.map(entry => ({ uuid: entry.uuid, url: entry.url.href, data: entry.data! })))
          appliedKey = stackKey(previous)
        } catch (err) {
          log(`restoring the previous packs failed: ${String(err)}`)
          appliedKey = ''
        }
      }
      // eslint-disable-next-line no-unmodified-loop-condition -- both change during the awaits above (scheduleApply, close)
    } while (applyAgain && !closed)
  }

  /** rebuilds the textures once nothing is downloading; serialized, a change during a rebuild is applied right after it */
  const scheduleApply = () => {
    if (closed) return
    if (applying) {
      applyAgain = true
      return
    }
    applying = applyStack().finally(() => {
      applying = null
      updateBusy()
    })
    updateBusy()
  }

  // #endregion

  const download = async (entry: PackEntry) => {
    try {
      let data = entry.hash ? await deps.cache.get(entry.hash) : undefined
      entry.fromCache = !!data
      if (!data) {
        const result = await deps.download(entry.url, {
          signal: entry.abort.signal,
          onProgress: (loaded, total) => deps.onProgress?.({ url: entry.url.href, loaded, total }),
        })
        data = result.data
        log(`${entry.uuid} downloaded ${data.byteLength} bytes (${result.via})`)
        const actual = await deps.sha1(data)
        if (entry.hash && actual !== entry.hash) throw new PackSha1MismatchError(entry.hash, actual)
        if (!entry.hash) log(`${entry.uuid}: the server sent no SHA-1, the pack is not checked nor cached`)
        if (entry.hash && isCurrent(entry)) await deps.cache.put(entry.hash, entry.url.href, data)
      }
      if (isCurrent(entry)) {
        entry.data = data
        entry.state = 'downloaded'
        send(entry, PackStatus.DOWNLOADED)
      }
    } catch (error) {
      if (isCurrent(entry) && !entry.abort.signal.aborted) {
        packs.delete(entry.uuid)
        send(entry, PackStatus.FAILED_DOWNLOAD)
        deps.notify?.({ type: 'download-failed', url: entry.url.href, required: entry.required, error })
      }
    }
    // the rebuild starts before `busy` is recomputed, so it does not drop to false between the download and the rebuild
    scheduleApply()
    updateBusy()
  }

  const accept = (entry: PackEntry) => {
    entry.state = 'downloading'
    send(entry, PackStatus.ACCEPTED)
    updateBusy()
    void download(entry)
  }

  const askPlayer = (entry: PackEntry) => {
    if (prompt) {
      prompt.entries.push(entry)
      prompt.request = {
        packs: prompt.entries.map(other => ({ uuid: other.uuid, url: other.url.href })),
        required: prompt.entries.some(other => other.required),
        message: entry.message ?? prompt.request.message,
      }
      deps.updatePrompt(prompt.request)
      return
    }
    const current = {
      request: { packs: [{ uuid: entry.uuid, url: entry.url.href }], required: entry.required, message: entry.message },
      entries: [entry],
    }
    prompt = current
    void deps.prompt(current.request).then(answer => {
      if (prompt === current) prompt = null
      if (closed || answer === undefined) return
      const entries = current.entries.filter(other => isCurrent(other))
      if (answer === 'accept') {
        deps.setPolicy('always')
        for (const other of entries) accept(other)
        return
      }
      const required = entries.some(other => other.required)
      for (const other of entries) {
        packs.delete(other.uuid)
        send(other, PackStatus.DECLINED)
      }
      if (required) {
        deps.disconnect(REQUIRED_PACK_DECLINED_MESSAGE)
      } else {
        deps.setPolicy('never')
      }
    })
  }

  /** drops a pack: DISCARDED unless it was applied already (then the textures are rebuilt without it) */
  const drop = (entry: PackEntry) => {
    packs.delete(entry.uuid)
    entry.abort.abort()
    if (prompt?.entries.includes(entry)) {
      prompt.entries = prompt.entries.filter(other => other !== entry)
      if (prompt.entries.length === 0) {
        prompt = null
        deps.closePrompt()
      } else {
        prompt.request = { ...prompt.request, packs: prompt.entries.map(other => ({ uuid: other.uuid, url: other.url.href })), required: prompt.entries.some(other => other.required) }
        deps.updatePrompt(prompt.request)
      }
    }
    if (entry.state !== 'loaded') send(entry, PackStatus.DISCARDED)
    updateBusy()
  }

  return {
    onAdd (packet: AddResourcePackPacket) {
      if (closed) return
      const url = parsePackUrl(packet.url)
      const hash = normalizeSha1(packet.hash)
      const previous = packs.get(packet.uuid)
      if (!url) {
        log(`${packet.uuid}: invalid url ${packet.url}`)
        deps.send(packet.uuid, PackStatus.INVALID_URL)
        return
      }
      if (previous?.state === 'loaded' && hash && previous.hash === hash && previous.url.href === url.href) {
        // the same pack again (a plugin sending it on every world change): it is in use, only the answers are repeated
        for (const status of [PackStatus.ACCEPTED, PackStatus.DOWNLOADED, PackStatus.SUCCESSFULLY_LOADED]) send(previous, status)
        return
      }
      if (previous) drop(previous)
      const entry: PackEntry = { uuid: packet.uuid, url, hash, required: !!packet.forced, message: packet.promptMessage, state: 'prompting', abort: new AbortController() }
      packs.set(entry.uuid, entry)

      const policy = deps.policy()
      if (policy === 'always') {
        accept(entry)
      } else if (policy === 'never' && !entry.required) {
        packs.delete(entry.uuid)
        send(entry, PackStatus.DECLINED)
        deps.notify?.({ type: 'auto-declined', url: url.href })
        if (previous?.state === 'loaded') scheduleApply()
      } else {
        askPlayer(entry)
      }
      // the replaced pack was in use: rebuild without it once the new one is settled (or now, if it is not coming)
      if (previous?.state === 'loaded' && entry.state === 'prompting') scheduleApply()
    },

    onRemove (packet: RemoveResourcePackPacket) {
      if (closed) return
      const targets = packet.uuid === undefined || packet.uuid === null ? [...packs.values()] : [packs.get(packet.uuid)].filter(Boolean) as PackEntry[]
      for (const entry of targets) drop(entry)
      // an applied pack is gone, or the download the stack waited for: rebuild (a no-op when nothing changed)
      if (targets.length) scheduleApply()
    },

    /** the connection ended: forget everything without answering */
    close () {
      closed = true
      for (const entry of packs.values()) entry.abort.abort()
      packs.clear()
      if (prompt) {
        prompt = null
        deps.closePrompt()
      }
      if (busy) {
        busy = false
        deps.onBusyChange?.(false)
      }
    },

    get busy () {
      return busy
    },

    /** for the debug overlay and tests */
    snapshot () {
      return [...packs.values()].map(entry => ({ uuid: entry.uuid, url: entry.url.href, state: entry.state, required: entry.required, fromCache: !!entry.fromCache }))
    },

    /** resolves when nothing is downloading or being applied */
    async idle () {
      for (;;) {
        if (applying) {
          // eslint-disable-next-line no-await-in-loop
          await applying
          continue
        }
        if (![...packs.values()].some(entry => entry.state === 'downloading')) return
        // eslint-disable-next-line no-await-in-loop
        await new Promise(resolve => {
          setTimeout(resolve, 5)
        })
      }
    },
  }
}

export type PackManager = ReturnType<typeof createPackManager>
