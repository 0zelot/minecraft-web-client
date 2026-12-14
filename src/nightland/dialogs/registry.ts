// What the server tells the client about dialogs outside show_dialog: the minecraft:dialog registry (registry_data, in network
// order: show_dialog in the play state refers to a dialog by its index), its tags (update_tags: #minecraft:pause_screen_additions,
// #minecraft:quick_actions, tags used by dialog_list) and the server links (server_links, shown by the server_links dialog).

import { Dialog, DialogFormatError, DialogRef, normalizeId, parseDialog, TextComponent } from './model'
import { NbtTag, nbtToJson } from './nbtWire'

export const DIALOG_REGISTRY = 'minecraft:dialog'
export const PAUSE_SCREEN_ADDITIONS_TAG = 'minecraft:pause_screen_additions'
export const QUICK_ACTIONS_TAG = 'minecraft:quick_actions'

export interface RegistryDataPacket {
  id: string
  entries: Array<{ key: string, value?: NbtTag | null }>
}

export interface TagsPacket {
  tags: Array<{ tagType: string, tags: Array<{ tagName: string, entries: number[] }> }>
}

export const KNOWN_SERVER_LINK_TYPES = ['bug_report', 'community_guidelines', 'support', 'status', 'feedback', 'community', 'website', 'forums', 'news', 'announcements'] as const

export interface ServerLinksPacket {
  links: Array<{ hasKnownType: boolean, knownType?: string | number, unknownType?: NbtTag, link: string }>
}

export interface ServerLink {
  label: TextComponent
  url: string
}

export const parseServerLinks = (packet: ServerLinksPacket): ServerLink[] => packet.links.map(link => {
  if (link.hasKnownType) {
    const known = typeof link.knownType === 'number' ? KNOWN_SERVER_LINK_TYPES[link.knownType] : link.knownType
    return { label: { translate: `known_server_link.${known ?? 'website'}` }, url: link.link }
  }
  const label = nbtToJson(link.unknownType)
  return { label: (typeof label === 'string' || (label && typeof label === 'object') ? label : String(label ?? link.link)) as TextComponent, url: link.link }
})

export class DialogLookupError extends Error {
  constructor (message: string) {
    super(message)
    this.name = 'DialogLookupError'
  }
}

export interface DialogRegistry {
  onRegistryData (packet: RegistryDataPacket): void
  onTags (packet: TagsPacket): void
  onServerLinks (packet: ServerLinksPacket): void
  /** show_dialog in the play state: the dialog at `index` of the registry */
  byIndex (index: number): Dialog
  byId (id: string): Dialog
  /** a reference from an action or a list: a registry id or an inline dialog */
  resolve (ref: DialogRef): Dialog
  /** the dialogs of a tag, in the tag's order; entries that are not valid dialogs go to onProblem (or onEntryError) */
  tagDialogs (tag: string, onProblem?: (message: string) => void): Dialog[]
  ids (): string[]
  serverLinks (): ServerLink[]
  /** the client left the server: forget everything */
  clear (): void
}

export const createDialogRegistry = ({ onEntryError }: { onEntryError?: (id: string, error: Error) => void } = {}): DialogRegistry => {
  let entries: Array<{ id: string, data?: NbtTag | null }> = []
  const parsed = new Map<string, Dialog | Error>()
  let tags = new Map<string, number[]>()
  let links: ServerLink[] = []

  const parseEntry = (index: number): Dialog => {
    const entry = entries[index]
    if (!entry) throw new DialogLookupError(`Serwer odwołał się do okna nr ${index}, a zna ich tylko ${entries.length}.`)
    const cached = parsed.get(entry.id)
    if (cached instanceof Error) throw cached
    if (cached) return cached
    if (!entry.data) {
      // the client tells the server it knows no data packs (select_known_packs), so every entry should come with its data
      const error = new DialogLookupError(`Serwer nie przysłał treści okna ${entry.id}.`)
      parsed.set(entry.id, error)
      throw error
    }
    try {
      const dialog = parseDialog(entry.data, {}, entry.id)
      parsed.set(entry.id, dialog)
      return dialog
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err))
      parsed.set(entry.id, error)
      throw error
    }
  }

  const indexOf = (id: string) => entries.findIndex(entry => entry.id === id)

  return {
    onRegistryData (packet) {
      if (normalizeId(packet.id) !== DIALOG_REGISTRY) return
      // a registry is sent whole: the new one replaces the old (e.g. after the server reconfigures the client)
      entries = packet.entries.map(entry => ({ id: normalizeId(entry.key), data: entry.value }))
      parsed.clear()
    },
    onTags (packet) {
      const dialogTags = packet.tags.find(group => normalizeId(group.tagType) === DIALOG_REGISTRY)
      if (!dialogTags) return
      tags = new Map(dialogTags.tags.map(tag => [normalizeId(tag.tagName.replace(/^#/, '')), tag.entries]))
    },
    onServerLinks (packet) {
      links = parseServerLinks(packet)
    },
    byIndex: parseEntry,
    byId (id) {
      const index = indexOf(normalizeId(id))
      if (index === -1) throw new DialogLookupError(`Serwer nie ma okna ${normalizeId(id)}.`)
      return parseEntry(index)
    },
    resolve (ref) {
      return ref.kind === 'inline' ? ref.dialog : this.byId(ref.id)
    },
    tagDialogs (tag, onProblem) {
      const indexes = tags.get(normalizeId(tag.replace(/^#/, ''))) ?? []
      const dialogs: Dialog[] = []
      for (const index of indexes) {
        try {
          dialogs.push(parseEntry(index))
        } catch (err) {
          const id = entries[index]?.id ?? `#${index}`
          if (onProblem) onProblem(`${id}: ${describeDialogError(err)}`)
          else onEntryError?.(id, err as Error)
        }
      }
      return dialogs
    },
    ids: () => entries.map(entry => entry.id),
    serverLinks: () => links,
    clear () {
      entries = []
      parsed.clear()
      tags = new Map()
      links = []
    },
  }
}

/** the text of an error for the player: format errors point at the field */
export const describeDialogError = (error: unknown) => {
  if (error instanceof DialogFormatError) return `Błędny format okna (${error.path}): ${error.message.slice(error.path.length + 2)}`
  return error instanceof Error ? error.message : String(error)
}
