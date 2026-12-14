// Server resource packs on a live connection: the packets go to the pack manager (manager.ts), its answers go back to the server,
// the question goes to the NightLand prompt, downloads go through download.ts with the IndexedDB cache, and the settled stack of
// packs is applied by src/resourcePack.ts. Replaces mineflayer's resource_pack plugin, which answered "loaded" to every pack
// without downloading anything.

import { activeModalStack, miscUiState } from '../../globalState'
import { options } from '../../optionsStorage'
import { applyServerResourcePacks, resourcePackState } from '../../resourcePack'
import { reportResourcePackDownload } from '../../loadingProgress'
import { setLoadingScreenStatus } from '../../appStatus'
import { hideNotification, showNotification } from '../../react/NotificationProvider'
import { closeResourcePackPrompt, showResourcePackPrompt, updateResourcePackPrompt } from '../../react/nightland/ResourcePackPrompt'
import { getServerTarget } from '../serverConfig'
import { createPackManager, PackEvent, PackManager, PackPolicy, PackSha1MismatchError } from './manager'
import { getPackCache } from './packCache'
import { downloadPack, PackDownloadError } from './download'
import { sha1Hex } from './sha1'
import { AddResourcePackPacket, PackStatus, RemoveResourcePackPacket } from './protocol'

const NOTIFICATION_ID = 'server-resource-pack'
/** after declining a required pack: how long to wait for the server's own kick (its reason is what the player should read) */
const REQUIRED_DECLINE_GRACE_MS = 1500

/**
 * The last thing that went wrong with a server pack in this session, for the disconnect screen: a server that requires its pack
 * kicks with its own reason, which does not say why the download failed on our side.
 */
export const resourcePackProblem = { value: '' }

export const describePackError = (error: unknown) => {
  if (error instanceof PackSha1MismatchError) return { message: error.message, detail: `oczekiwano ${error.expected}, otrzymano ${error.actual}` }
  if (error instanceof PackDownloadError) return { message: error.message, detail: error.detail }
  return { message: error instanceof Error ? error.message : String(error), detail: '' }
}

const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`

/** the loading screen is what the player looks at (not the world, not another window over it) */
const loadingScreenOnTop = () => !miscUiState.gameLoaded && activeModalStack.at(-1)?.reactType === 'app-status'

const isPolicy = (value: unknown): value is PackPolicy => value === 'prompt' || value === 'always' || value === 'never'

export const attachServerResourcePacks = (bot: { _client: any, once: (event: 'end', listener: () => void) => void }): PackManager => {
  const target = getServerTarget()
  let ended = false
  let lastProgressAt = 0

  const notify = (event: PackEvent) => {
    switch (event.type) {
      case 'auto-declined':
        showNotification('Paczka zasobów serwera nie została pobrana', 'Ustawienie „Paczki zasobów serwera: Nigdy”. Zmienisz je w Ustawieniach.')
        break
      case 'download-failed': {
        const { message, detail } = describePackError(event.error)
        resourcePackProblem.value = `Nie udało się pobrać paczki zasobów serwera: ${message}${detail ? `\n${detail}` : ''}`
        console.error('[resource packs] download failed', event.url, event.error)
        showNotification('Nie udało się pobrać paczki zasobów serwera', message, true, '', undefined, true, NOTIFICATION_ID)
        break
      }
      case 'reload-failed': {
        const { message } = describePackError(event.error)
        resourcePackProblem.value = `Nie udało się nałożyć paczki zasobów serwera: ${message}`
        console.error('[resource packs] cannot be applied', event.url, event.error)
        showNotification('Nie udało się nałożyć paczki zasobów serwera', message, true, '', undefined, true, NOTIFICATION_ID)
        break
      }
      case 'loaded':
        showNotification(
          event.count > 1 ? `Wczytano paczki zasobów serwera (${event.count})` : 'Wczytano paczkę zasobów serwera',
          event.fromCache === event.count ? 'Z pamięci przeglądarki, bez pobierania.' : '',
          false,
          '',
          undefined,
          true,
          NOTIFICATION_ID
        )
        break
    }
  }

  const manager = createPackManager({
    send (uuid, result) {
      if (ended) return
      try {
        bot._client.write('resource_pack_receive', { uuid, result })
      } catch (err) {
        console.warn('[resource packs] cannot answer the server', PackStatus[result], err)
      }
    },
    policy: () => (isPolicy(options.serverResourcePacks) ? options.serverResourcePacks : 'prompt'),
    setPolicy (policy) {
      options.serverResourcePacks = policy
    },
    prompt: showResourcePackPrompt,
    updatePrompt: updateResourcePackPrompt,
    closePrompt: closeResourcePackPrompt,
    async download (url, { signal, onProgress }) {
      return downloadPack(url, { proxyUrl: target.resourcePackProxyUrl, signal, onProgress })
    },
    sha1: sha1Hex,
    cache: {
      get: async (hash) => (await getPackCache()).get(hash),
      put: async (hash, url, data) => (await getPackCache()).put(hash, url, data),
    },
    async apply (packs) {
      if (loadingScreenOnTop()) {
        setLoadingScreenStatus(packs.length ? 'Nakładanie paczki zasobów serwera' : 'Przywracanie tekstur')
      } else {
        showNotification(packs.length ? 'Nakładanie paczki zasobów serwera…' : 'Przywracanie tekstur…', '', false, '', undefined, false, NOTIFICATION_ID)
      }
      try {
        return await applyServerResourcePacks(packs)
      } finally {
        if (!loadingScreenOnTop() && !packs.length) hideNotification(NOTIFICATION_ID)
      }
    },
    disconnect (message) {
      resourcePackProblem.value = message
      setTimeout(() => {
        if (!ended) bot._client.end(message)
      }, REQUIRED_DECLINE_GRACE_MS)
    },
    onBusyChange (busy) {
      resourcePackState.isServerInstalling = busy
    },
    onProgress ({ loaded, total }) {
      if (loadingScreenOnTop()) {
        reportResourcePackDownload(loaded, total)
        return
      }
      const now = Date.now()
      if (now - lastProgressAt < 250 && loaded < total) return
      lastProgressAt = now
      showNotification('Pobieranie paczki zasobów serwera…', total ? `${mb(loaded)} / ${mb(total)}` : mb(loaded), false, '', undefined, false, NOTIFICATION_ID)
    },
    notify,
    log: message => console.debug(`[resource packs] ${message}`),
  })

  bot._client.on('add_resource_pack', (packet: AddResourcePackPacket) => {
    console.log('[resource packs] server sent a pack', packet.uuid, packet.url, packet.hash ? `sha1 ${packet.hash}` : 'without sha1', packet.forced ? '(required)' : '')
    manager.onAdd(packet)
  })
  bot._client.on('remove_resource_pack', (packet: RemoveResourcePackPacket) => {
    console.log('[resource packs] server removed', packet.uuid ?? 'all packs')
    manager.onRemove(packet)
  })
  bot.once('end', () => {
    ended = true
    manager.close()
    resourcePackState.isServerInstalling = false
  })
  globalThis.serverResourcePacks = manager
  return manager
}
