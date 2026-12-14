// Server resource packs on the wire (1.20.3+, the same packets in the configuration and play states):
//   add_resource_pack    { uuid, url, hash, forced, promptMessage? }  server -> client
//   remove_resource_pack { uuid? }  (no uuid: all packs)               server -> client
//   resource_pack_receive { uuid, result }                             client -> server
// The results are what the vanilla client reports, in the order it reports them.

export enum PackStatus {
  /** downloaded and applied: the last status of a pack that works */
  SUCCESSFULLY_LOADED = 0,
  DECLINED = 1,
  FAILED_DOWNLOAD = 2,
  /** the player agreed, the download starts */
  ACCEPTED = 3,
  /** downloaded and its SHA-1 checked */
  DOWNLOADED = 4,
  INVALID_URL = 5,
  /** downloaded, but the textures could not be rebuilt with it */
  FAILED_RELOAD = 6,
  /** removed by the server (or replaced) before it was applied */
  DISCARDED = 7,
}

export const packStatusName = (status: PackStatus) => PackStatus[status]?.toLowerCase() ?? String(status)

/** a final answer: the server (and its configuration phase) waits for one of these per pack */
export const isTerminalStatus = (status: PackStatus) => status !== PackStatus.ACCEPTED && status !== PackStatus.DOWNLOADED

export interface AddResourcePackPacket {
  uuid: string
  url: string
  hash: string
  forced: boolean
  /** a text component, shown on the prompt */
  promptMessage?: unknown
}

export interface RemoveResourcePackPacket {
  uuid?: string
}

/** the vanilla client only takes http(s) URLs, anything else is INVALID_URL */
export const parsePackUrl = (url: string): URL | null => {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed : null
  } catch {
    return null
  }
}

/** the SHA-1 the server sent (40 hex digits), lower case; anything else means the server sent none and the pack is not checked */
export const normalizeSha1 = (hash: string | undefined | null): string | null => {
  if (typeof hash !== 'string') return null
  const trimmed = hash.trim().toLowerCase()
  return /^[\da-f]{40}$/.test(trimmed) ? trimmed : null
}

/** the vanilla client's limit for one server pack */
export const MAX_PACK_BYTES = 250 * 1024 * 1024
