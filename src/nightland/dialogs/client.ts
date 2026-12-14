// Server dialogs on the connection: show_dialog / clear_dialog (configuration and play), the dialog registry and tags, server
// links, and what dialog buttons send back (custom_click_action, commands). The screen is src/react/nightland/DialogScreen.tsx.
//
// A dialog the client cannot read is not dropped: the player gets a dialog that says so, with the reason (the server's admin
// needs it), and the error goes to the console.

import type { Client } from 'minecraft-protocol'
import { proxy, ref } from 'valtio'
import { hideModal, showModal } from '../../globalState'
import { showNotification } from '../../react/NotificationProvider'
import { chatInputValueGlobal } from '../../react/Chat'
import { DialogActionError, DialogEffects, DialogLookup } from './engine'
import { Dialog, parseDialog, TextComponent } from './model'
import { CUSTOM_CLICK_ACTION_PACKETS, customClickActionFields, NbtTag } from './nbtWire'
import { createDialogRegistry, describeDialogError, DialogRegistry, PAUSE_SCREEN_ADDITIONS_TAG, QUICK_ACTIONS_TAG } from './registry'

export const DIALOG_MODAL = 'nl-dialog'

export interface DialogController {
  effects: DialogEffects
  lookup: DialogLookup
}

export const dialogState = proxy({
  /** the dialog on screen; `key` changes with every dialog, so the screen starts over (inputs, waiting) */
  current: null as null | { key: number, dialog: Dialog, controller: DialogController },
  /** what the pause menu offers (updated with the registry, tags and links) */
  pauseEntries: { additions: [] as Dialog[], hasServerLinks: false },
})

let nextKey = 1

export const openDialog = (dialog: Dialog, controller: DialogController) => {
  dialogState.current = { key: nextKey++, dialog: ref(dialog), controller: ref(controller) }
  showModal({ reactType: DIALOG_MODAL })
}

export const closeDialog = () => {
  dialogState.current = null
  hideModal({ reactType: DIALOG_MODAL }, undefined, { force: true })
}

/** a dialog that explains why the server's dialog cannot be shown (the player sees the reason, not nothing) */
export const errorDialog = (title: string, detail: string): Dialog => ({
  type: 'notice',
  title,
  body: [{ type: 'plain_message', contents: { text: detail, color: 'red' }, width: 300 }],
  inputs: [],
  canCloseWithEscape: true,
  pause: false,
  afterAction: 'close',
  action: { label: { translate: 'gui.ok' }, width: 150 },
})

/** customPackets for minecraft-protocol: custom_click_action as the server reads it (see nbtWire.ts) */
export const dialogCustomPackets = (version: string) => CUSTOM_CLICK_ACTION_PACKETS(version.split('.').slice(0, 2).join('.'))

type ShowDialogPacket = { dialog: NbtTag | { dialog?: number, data?: NbtTag } }

/** the dialog of show_dialog: inline NBT in the configuration state, a registry index or inline NBT in play */
export const dialogFromPacket = (packet: ShowDialogPacket, registry: DialogRegistry): Dialog => {
  const holder = packet.dialog as Record<string, any>
  if (typeof holder?.dialog === 'number') return registry.byIndex(holder.dialog)
  if (holder && 'data' in holder && holder.data && typeof holder.data === 'object' && 'type' in holder.data) return parseDialog(holder.data as NbtTag)
  return parseDialog(holder as NbtTag)
}

let activeRegistry: DialogRegistry | null = null
let activeController: DialogController | null = null

const listDialog = (title: TextComponent, tag: string): Dialog => ({
  type: 'dialog_list',
  title,
  body: [],
  inputs: [],
  canCloseWithEscape: true,
  pause: true,
  afterAction: 'close',
  dialogs: { kind: 'tag', tag },
  columns: 1,
  buttonWidth: 310,
  exitAction: { label: { translate: 'gui.back' }, width: 200 },
})

/** the server's own dialog of that id when it has one of the expected type (the game's data pack sends them), else `fallback` */
const builtInDialog = (registry: DialogRegistry, id: string, type: Dialog['type'], fallback: Dialog): Dialog => {
  try {
    const own = registry.byId(id)
    if (own.type === type) return own
  } catch {}
  return fallback
}

/** a tag's dialogs: the only one, or the list of them (the game's own list dialog when the server sent it) */
const tagEntryDialog = (registry: DialogRegistry, dialogs: readonly Dialog[], listId: string, title: TextComponent, tag: string) => (dialogs.length === 1
  ? dialogs[0]!
  : builtInDialog(registry, listId, 'dialog_list', listDialog(title, tag)))

/** the pause menu: the server's additions (#minecraft:pause_screen_additions) or its links */
export const openPauseScreenEntry = (which: 'additions' | 'links') => {
  if (!activeRegistry || !activeController) return
  const dialog = which === 'links'
    ? builtInDialog(activeRegistry, 'minecraft:server_links', 'server_links', {
      type: 'server_links',
      title: { translate: 'menu.server_links.title' },
      body: [],
      inputs: [],
      canCloseWithEscape: true,
      pause: true,
      afterAction: 'close',
      columns: 1,
      buttonWidth: 310,
      exitAction: { label: { translate: 'gui.back' }, width: 200 },
    })
    : tagEntryDialog(activeRegistry, dialogState.pauseEntries.additions, 'minecraft:custom_options', { translate: 'menu.custom_options.title' }, PAUSE_SCREEN_ADDITIONS_TAG)
  openDialog(dialog, activeController)
}

/** the quick actions key (G): the server's #minecraft:quick_actions; nothing when it has none */
export const openQuickActions = () => {
  if (!activeRegistry || !activeController) return false
  const dialogs = activeRegistry.tagDialogs(QUICK_ACTIONS_TAG)
  if (dialogs.length === 0) return false
  openDialog(tagEntryDialog(activeRegistry, dialogs, 'minecraft:quick_actions', { translate: 'menu.quick_actions.title' }, QUICK_ACTIONS_TAG), activeController)
  return true
}

export const attachServerDialogs = (bot: { _client: any, chat (message: string): void }) => {
  const client = bot._client as Client
  const registry = createDialogRegistry({
    onEntryError (id, error) {
      console.error(`Dialog ${id}:`, error)
    },
  })

  const inPlay = () => String(client.state) === 'play'

  const controller: DialogController = {
    lookup: registry,
    effects: {
      sendCustom (id, payload) {
        client.write('custom_click_action', customClickActionFields(id, payload))
      },
      runCommand (command) {
        if (!inPlay()) throw new DialogActionError('Polecenia można wykonywać dopiero po wejściu do gry.')
        bot.chat(`/${command}`)
      },
      suggestCommand (command) {
        if (!inPlay()) throw new DialogActionError('Czat jest dostępny dopiero po wejściu do gry.')
        // after the dialog has closed: the chat goes on top of the game
        setTimeout(() => {
          chatInputValueGlobal.value = command
          showModal({ reactType: 'chat' })
        })
      },
      copyToClipboard (value) {
        navigator.clipboard.writeText(value).then(
          () => showNotification('Skopiowano do schowka', value.length > 60 ? `${value.slice(0, 60)}…` : value),
          (err) => showNotification('Nie udało się skopiować do schowka', String(err?.message ?? err), true),
        )
      },
      resolveDialog: ref => registry.resolve(ref),
    },
  }
  activeRegistry = registry
  activeController = controller

  const updatePauseEntries = () => {
    dialogState.pauseEntries = {
      additions: registry.tagDialogs(PAUSE_SCREEN_ADDITIONS_TAG).map(dialog => ref(dialog)),
      hasServerLinks: registry.serverLinks().length > 0,
    }
  }

  const show = (packet: ShowDialogPacket) => {
    let dialog: Dialog
    try {
      dialog = dialogFromPacket(packet, registry)
    } catch (err) {
      console.error('show_dialog', packet, err)
      dialog = errorDialog('Nie można wyświetlić okna serwera', describeDialogError(err))
    }
    openDialog(dialog, controller)
  }

  client.on('registry_data', (packet) => {
    registry.onRegistryData(packet)
    updatePauseEntries()
  })
  client.on('tags', (packet) => {
    registry.onTags(packet)
    updatePauseEntries()
  })
  client.on('server_links', (packet) => {
    registry.onServerLinks(packet)
    updatePauseEntries()
  })
  client.on('show_dialog', show)
  client.on('clear_dialog', () => {
    if (dialogState.current?.controller === controller) closeDialog()
  })
  client.on('state', (state) => {
    // a dialog of the configuration phase does not stay into the game (the game closes it too)
    if (String(state) === 'play' && dialogState.current?.controller === controller) closeDialog()
  })
  client.on('end', () => {
    if (dialogState.current?.controller === controller) closeDialog()
    if (activeRegistry === registry) {
      activeRegistry = null
      activeController = null
      dialogState.pauseEntries = { additions: [], hasServerLinks: false }
    }
    registry.clear()
  })

  return { registry, controller }
}
