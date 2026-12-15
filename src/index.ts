/* eslint-disable import/order */
import './importsWorkaround'
import './styles.css'
import './nightland/theme.css'
import './nightland/brand'
import { registerGameFonts } from './nightland/fonts'
import './nightland/lang'
import './testCrasher'
import './globals'
import './devtools'
import './entities'
import './mineflayer/scoreboardCompat'
import customChannels from './customChannels'
import './globalDomListeners'
import './displayRotation'
import './mineflayer/maps'
import './mineflayer/cameraShake'
import './shims/patchShims'
import './external'
import './appConfig'
import './mineflayer/timers'
import './mineflayer/plugins'
import './mineflayer/mc-protocol'
import './app/progressControllers'
import './app/gamepadCursor'
import { onGameLoad } from './inventoryWindows'
import initCollisionShapes from './getCollisionInteractionShapes'
import { Duplex } from 'stream'

import './scaleInterface'

import { options } from './optionsStorage'
import './reactUi'
import { lockUrl, onBotCreate } from './controls'

import mineflayer from 'mineflayer'

import debug from 'debug'

import {
  activeModalStack,
  activeModalStacks,
  hideModal,
  insertActiveModalStack,
  isGameActive,
  miscUiState,
  showModal,
  gameAdditionalState,
  maybeCleanupAfterDisconnect,
} from './globalState'

import { setLoadingScreenStatus, lastConnectOptions, showDisconnectScreen, showErrorScreen } from './appStatus'
import { beginLoadingStage, onConnectionStateChanged, reportLoadingStage, startServerLoadingProgress } from './loadingProgress'
import { isCypress } from './standaloneUtils'

import { resourcepackReload, resourcePackState } from './resourcePack'
import { attachServerResourcePacks, resourcePackProblem } from './nightland/resourcePacks/client'
import { attachServerDialogs, dialogCustomPackets } from './nightland/dialogs/client'
import { registerServiceWorker } from './serviceWorker'
import { appStatusState } from './react/AppStatusProvider'

import './devReload'
import './water'
import { ConnectOptions, downloadOtherGameData, downloadAllMinecraftData, loadMinecraftData } from './connect'
import { subscribe } from 'valtio'
import { mainMenuState } from './react/MainMenuRenderApp'
import './mobileShim'
import { parseFormattedMessagePacket } from './botUtils'
import { describeProxyClose, getWebsocketStream } from './mineflayer/websocket-core'
import { appQueryParams } from './appParams'
import { playerState } from './mineflayer/playerState'
import { states } from 'minecraft-protocol'
import { initMotionTracking } from './react/uiMotion'
import { preloadMesherWorkerScript } from './core/mesherWorkerPreload'
import { createFullScreenProgressReporter, ProgressReporter } from './core/progressReporter'
import { showNotification } from './react/NotificationProvider'
import { loadingTimerState } from './react/LoadingTimer'
import { isPlayground } from './playgroundIntegration'
import { appLoadBackend } from './appViewerLoad'
import { getCameraMovementMode, shouldSnapCameraOnMount } from './cameraMovementMode'
import { getServerTarget, resolveWsProxyUrl } from './nightland/serverConfig'

registerGameFonts()

window.debug = debug

// ACTUAL CODE

if (!isPlayground) {
  void appLoadBackend()
}
if (isPlayground) {
  void import('minecraft-renderer/src/playground/playground')
}

void registerServiceWorker().then(() => {
  mainMenuState.serviceWorkerLoaded = true
})
initCollisionShapes()
customChannels()

if (appQueryParams.testCrashApp === '2') throw new Error('test')

function hideCurrentScreens () {
  const appStatus = activeModalStack.find(x => x.reactType === 'app-status')
  const keepOpen = activeModalStack.filter(x => x === appStatus || x.reactType === 'voice-chat-consent')
  activeModalStacks['main-menu'] = activeModalStack.filter(x => !keepOpen.includes(x))
  insertActiveModalStack('', keepOpen)
}

function listenGlobalEvents () {
  window.addEventListener('connect', e => {
    const options = (e as CustomEvent).detail
    void connect(options)
  })
}

const CHUNKS_STALL_TIMEOUT_MS = 20_000

/** the loading screen stays until the chunks around the player are loaded */
const shouldWaitForChunks = () => options.waitForChunksRender

export async function connect (connectOptions: ConnectOptions) {
  if (miscUiState.gameLoaded) return

  maybeCleanupAfterDisconnect()

  appStatusState.showReconnect = false
  loadingTimerState.loading = true
  loadingTimerState.start = Date.now()
  miscUiState.hasErrors = false
  miscUiState.hadConnected = false
  lastConnectOptions.value = connectOptions
  lastConnectOptions.hadWorldLoaded = false

  const { renderDistance } = options
  const { username } = connectOptions

  const progress = createFullScreenProgressReporter()
  progress.beginStage('connect', 'Łączenie z serwerem')
  startServerLoadingProgress({
    waitForChunks: shouldWaitForChunks()
  })

  let ended = false
  let bot!: typeof __type_bot
  const handleSessionEnd = () => {
    if (ended) return
    loadingTimerState.loading = false
    errorAbortController.abort()
    ended = true
    progress.end()
    // bot doesn't exist yet when connection setup fails early (e.g. mesher preload error)
    bot?.end()
    // ensure mineflayer plugins receive this event for cleanup
    bot?.emit('end', '')

    miscUiState.disconnectedCleanup = {
      callback () {
        appViewer.resetBackend(true)
        gameAdditionalState.viewerConnection = false

        if (bot) {
          bot.removeAllListeners()
          bot._client.removeAllListeners()
          bot._client = {
            //@ts-expect-error
            write (packetName) {
              console.warn('Tried to write packet', packetName, 'after bot was destroyed')
            }
          }
          //@ts-expect-error
          window.bot = bot = undefined
        }
      },
      date: Date.now(),
      wasConnected: miscUiState.hadConnected
    }
  }
  let lastPacket = undefined as string | undefined
  const onPossibleErrorDisconnect = () => {
    if (lastPacket && bot?._client && bot._client.state !== states.PLAY) {
      appStatusState.descriptionHint = `Ostatni pakiet od serwera: ${lastPacket}`
    }
  }
  const errorTitles: Record<string, string> = {
    'Connection setup error': 'Nie udało się połączyć z serwerem',
    'Mineflayer error': 'Błąd połączenia z serwerem',
    'World load error': 'Nie udało się wczytać świata',
  }
  const handleError = (err: unknown, source: string) => {
    console.error(`[${source}]`, err)
    if (err === 'ResizeObserver loop completed with undelivered notifications.') {
      return
    }
    if (String(err).includes('sourceMappingURL')) {
      return
    }
    if (isCypress()) throw err
    miscUiState.hasErrors = true
    if (miscUiState.gameLoaded) return
    // close all modals after loading status
    const appStatusIndex = activeModalStack.findIndex(x => x.reactType === 'app-status')
    for (const modal of activeModalStack.slice(appStatusIndex)) {
      hideModal(modal)
    }

    showErrorScreen(errorTitles[source] ?? 'Wystąpił błąd', err)
    appStatusState.showReconnect = true
    onPossibleErrorDisconnect()
    handleSessionEnd()
  }

  // todo(hard): remove it!
  const errorAbortController = new AbortController()
  window.addEventListener('unhandledrejection', (e) => {
    if (e.reason?.stack?.includes('chrome-extension://')) {
      // ignore issues caused by chrome extension
      return
    }
    handleError(e.reason, 'Unhandled promise rejection')
  }, {
    signal: errorAbortController.signal
  })
  window.addEventListener('error', (e) => {
    const statusAtError = appStatusState.status
    setTimeout(() => {
      if (appStatusState.status !== statusAtError || miscUiState.gameLoaded) return
      handleError(e.error ?? e.message, 'Uncaught window error')
    }, 10_000)
  }, {
    signal: errorAbortController.signal
  })

  let clientDataStream: Duplex | undefined
  try {
    const target = getServerTarget()
    console.log(`connecting to ${target.host}:${target.port} (${target.version}) through ${target.wsProxyUrl}`)

    await progress.executeWithMessage('Przygotowywanie silnika', 'preload-mesher', preloadMesherWorkerScript)

    await progress.executeWithMessage('Pobieranie danych gry', 'download-mcdata', async () => {
      loadingTimerState.networkOnlyStart = Date.now()

      let downloadingAssets = [] as string[]
      const reportAssetDownload = (asset: string, isDone: boolean) => {
        if (isDone) {
          downloadingAssets = downloadingAssets.filter(a => a !== asset)
        } else {
          downloadingAssets.push(asset)
        }
        progress.setSubStage('download-mcdata', `(${downloadingAssets.join(', ')})`)
      }

      await Promise.all([
        downloadAllMinecraftData(reportAssetDownload),
        downloadOtherGameData(reportAssetDownload)
      ])
      loadingTimerState.networkOnlyStart = 0
    })

    appViewer.resourcesManager.currentConfig = { version: target.version, texturesVersion: options.useVersionsTextures || undefined }
    beginLoadingStage('textures')
    await progress.executeWithMessage(
      'Przetwarzanie danych gry',
      async () => {
        await loadMinecraftData(target.version)
        await appViewer.resourcesManager.loadSourceData(target.version)
      }
    )
    await progress.executeWithMessage(
      'Nakładanie paczki zasobów',
      async () => {
        try {
          await resourcepackReload(true)
        } catch (err) {
          // the base textures are still usable: report it and go on
          console.error(err)
          showNotification('Nie udało się nałożyć paczki zasobów', String((err as Error)?.message ?? err), true)
        }
      }
    )
    await progress.executeWithMessage(
      'Przygotowywanie tekstur',
      async () => {
        await appViewer.resourcesManager.updateAssetsData({})
      }
    )

    progress.setMessage(`Łączenie z serwerem ${target.host}`)
    loadingTimerState.networkOnlyStart = Date.now()
    clientDataStream = (await getWebsocketStream(resolveWsProxyUrl(target.wsProxyUrl))).mineflayerStream

    beginLoadingStage('connect')
    bot = mineflayer.createBot({
      host: target.host,
      port: target.port,
      brand: 'nightland-web',
      version: target.version,
      stream: clientDataStream as any,
      auth: 'offline',
      username,
      viewDistance: renderDistance,
      checkTimeoutInterval: 240 * 1000,
      closeTimeout: 240 * 1000,
      respawn: options.autoRespawn,
      maxCatchupTicks: 0,
      'mapDownloader-saveToFile': false,
      // server resource packs: src/nightland/resourcePacks (mineflayer's plugin reports every pack as loaded without downloading it)
      plugins: { resource_pack: false },
      // custom_click_action (dialog buttons) as the server reads it: src/nightland/dialogs/nbtWire.ts
      customPackets: dialogCustomPackets(target.version),
    }) as unknown as typeof __type_bot
    window.bot = bot
    attachServerResourcePacks(bot)
    attachServerDialogs(bot)
    // Keep synchronous — no await before emit
    customEvents.emit('mineflayerBotCreated')
    // no manual bot._client.emit('connect'): with `stream` minecraft-protocol emits it itself (deferred), a second one would send the handshake twice
  } catch (err) {
    handleError(err, 'Connection setup error')
  }
  if (!bot) return

  bot.on('error', (err) => handleError(err, 'Mineflayer error'))

  bot.on('kicked', (kickReason) => {
    console.log('You were kicked!', kickReason)
    const { formatted: kickReasonFormatted, plain: kickReasonString } = parseFormattedMessagePacket(kickReason)
    // the whole reason as the server sent it, with its colors
    // close all modals
    for (const modal of activeModalStack) {
      hideModal(modal)
    }
    showDisconnectScreen('Serwer rozłączył Cię', kickReasonFormatted ?? kickReasonString ?? '', resourcePackProblem.value)
    appStatusState.showReconnect = true
    handleSessionEnd()
  })

  const packetBeforePlay = (_, __, ___, fullBuffer) => {
    lastPacket = fullBuffer.toString()
  }
  bot._client.on('packet', packetBeforePlay as any)
  const playStateSwitch = (newState) => {
    onConnectionStateChanged(newState)
    if (newState === 'play') {
      bot._client.removeListener('packet', packetBeforePlay)
    }
  }
  bot._client.on('state', playStateSwitch)

  bot.on('end', (endReason) => {
    if (ended) return
    console.log('disconnected for', endReason)
    if (endReason === 'socketClosed') {
      // no disconnect packet from the game server: the proxy's own reason (limits, server down) or a lost connection
      endReason = describeProxyClose()
    }
    // close all modals
    for (const modal of activeModalStack) {
      hideModal(modal)
    }
    showDisconnectScreen('Rozłączono z serwerem', String(endReason), endReason === resourcePackProblem.value ? '' : resourcePackProblem.value)
    appStatusState.showReconnect = true
    onPossibleErrorDisconnect()
    handleSessionEnd()
    if (isCypress()) throw new Error(`disconnected: ${endReason}`)
  })

  onBotCreate()

  bot.once('login', () => {
    miscUiState.hadConnected = true
    errorAbortController.abort()
    loadingTimerState.networkOnlyStart = 0
    progress.setMessage('Wczytywanie świata')
    beginLoadingStage('join')
  })

  let worldWasReady = false
  const waitForChunksToLoad = async (progress?: ProgressReporter) => {
    await new Promise<void>(resolve => {
      const chunksReady = () => appViewer.rendererState.world.allChunksLoaded && appViewer.nonReactiveState.world.chunksTotalNumber
      if (worldWasReady || chunksReady()) {
        worldWasReady = true
        resolve()
        return
      }
      const unsub = subscribe(appViewer.rendererState, () => {
        if (chunksReady()) {
          worldWasReady = true
          resolve()
          unsub()
        } else {
          const loaded = Object.keys(appViewer.rendererState.world.chunksLoaded).length
          const total = appViewer.nonReactiveState.world.chunksTotalNumber
          const perc = Math.round(loaded / total * 100)
          progress?.reportProgress('chunks', perc / 100)
          reportLoadingStage('chunks', loaded / total, `${loaded} / ${total}`)
        }
      })
    })
  }

  const displayWorld = async () => {
    // a server resource pack being downloaded or applied: the world is shown with its textures, not before
    if (resourcePackState.isServerInstalling) {
      await new Promise<void>(resolve => {
        const unsubscribe = subscribe(resourcePackState, () => {
          if (!resourcePackState.isServerInstalling) {
            unsubscribe()
            resolve()
          }
        })
      })
    }
    if (appStatusState.isError) return

    if (!appViewer.resourcesManager.currentResources?.itemsRenderer) {
      await appViewer.resourcesManager.updateAssetsData({})
    }
    // The block and item icons (GUI atlas) start right after the textures, usually before connecting. Waiting for them here keeps that
    // work off the first seconds of play; it is normally done by now.
    await appViewer.resourcesManager.promiseAssetsReady.catch(err => {
      console.warn('GUI icons failed', err)
    })
    // the player may have disconnected while waiting
    if (ended || appStatusState.isError) return

    const loadWorldStart = Date.now()
    window.focus?.()
    void waitForChunksToLoad().then(() => {
      window.worldLoadTime = (Date.now() - loadWorldStart) / 1000
      console.log('All chunks done and ready! Time from renderer connect to ready', (Date.now() - loadWorldStart) / 1000, 's')
      document.dispatchEvent(new Event('cypress-world-ready'))
    })

    try {
      playerState.reactive.onlineMode = false

      progress.setMessage('Uruchamianie widoku świata')
      beginLoadingStage('viewer')
      connectOptions.onSuccessfulPlay?.()

      await appViewer.startWorld(bot.world, renderDistance)
      if (appViewer.backend) {
        void appViewer.worldView!.init(bot.entity.position, bot)
      }

      initMotionTracking()

      // Bot position callback
      const botPosition = (instant = false) => {
        appViewer.lastCamUpdate = Date.now()
        appViewer.backend?.updateCamera(
          bot.entity.position,
          bot.entity.yaw,
          bot.entity.pitch,
          { movementMode: getCameraMovementMode(bot), instant },
        )
        void appViewer.worldView?.updatePosition(bot.entity.position)
      }
      bot.on('move', () => botPosition())
      bot.on('forcedMove', () => botPosition(true))
      bot.on('mount', () => {
        if (shouldSnapCameraOnMount(bot.vehicle?.name)) botPosition(true)
      })
      botPosition()

      onGameLoad()

      if (appStatusState.isError) return

      const waitForChunks = async () => {
        if (!appViewer.backend || appViewer.rendererState.world.allChunksLoaded || !shouldWaitForChunks()) {
          return
        }

        beginLoadingStage('chunks')
        // a chunk that never arrives must not keep the loading screen forever: stop waiting when no chunk was added for a while
        let stallTimer: ReturnType<typeof setInterval> | undefined
        const stalled = new Promise<void>(resolve => {
          let lastCount = -1
          let lastChange = Date.now()
          stallTimer = setInterval(() => {
            const count = Object.keys(appViewer.rendererState.world.chunksLoaded).length
            if (count !== lastCount) {
              lastCount = count
              lastChange = Date.now()
            } else if (Date.now() - lastChange > CHUNKS_STALL_TIMEOUT_MS) {
              console.warn('No new chunk for', CHUNKS_STALL_TIMEOUT_MS / 1000, 's, showing the world anyway')
              resolve()
            }
          }, 1000)
        })
        await progress.executeWithMessage(
          'Wczytywanie chunków',
          'chunks',
          async () => {
            await Promise.race([waitForChunksToLoad(progress), stalled])
          }
        ).finally(() => { clearInterval(stallTimer) })
      }

      await waitForChunks()

      miscUiState.gameLoaded = true
      miscUiState.loadedServerIndex = ''
      customEvents.emit('gameLoaded')

      progress.end()
      setLoadingScreenStatus(undefined)
      hideCurrentScreens()
    } catch (err) {
      handleError(err, 'World load error')
    }
    lastConnectOptions.hadWorldLoaded = true
  }
  // don't use spawn event, player can be dead
  bot.once('forcedMove', displayWorld)
}

listenGlobalEvents()

// #region fire click event on touch as we disable default behaviors
let activeTouch: { touch: Touch, elem: HTMLElement, start: number } | undefined
document.body.addEventListener('touchend', (e) => {
  if (!isGameActive(true)) return
  if (activeTouch?.touch.identifier !== e.changedTouches[0].identifier) return
  if (Date.now() - activeTouch.start > 500) {
    activeTouch.elem.dispatchEvent(new Event('longtouch', { bubbles: true }))
  } else {
    activeTouch.elem.click()
  }
  activeTouch = undefined
})
document.body.addEventListener('touchstart', (e) => {
  const targetElement = (e.target as HTMLElement).closest('#ui-root')
  if (!isGameActive(true) || !targetElement) return
  // we always prevent default behavior to disable magnifier on ios, but by doing so we also disable click events
  e.preventDefault()
  let firstClickable // todo remove composedPath and this workaround when lit-element is fully dropped
  const path = e.composedPath() as Array<{ click?: () => void }>
  for (const elem of path) {
    if (elem.click) {
      firstClickable = elem
      break
    }
  }
  if (!firstClickable) return
  activeTouch = {
    touch: e.touches[0],
    elem: firstClickable,
    start: Date.now(),
  }
}, { passive: false })
// #endregion

// immediate game enter actions: reconnect after the "Połącz ponownie" button reloaded the page
const maybeEnterGame = () => {
  const waitForConfigLoad = (fn: () => void) => {
    let unsubscribe: () => void | undefined
    const checkDone = () => {
      if (miscUiState.fsReady && miscUiState.appConfig) {
        fn()
        unsubscribe?.()
        return true
      }
      return false
    }

    if (!checkDone()) {
      setLoadingScreenStatus(miscUiState.appConfig ? 'Wczytywanie' : 'Wczytywanie konfiguracji')
      unsubscribe = subscribe(miscUiState, checkDone)
    }
  }

  let reconnectOptions: { timestamp: number, value: ConnectOptions } | undefined
  try {
    const raw = sessionStorage.getItem('reconnectOptions')
    if (raw) reconnectOptions = JSON.parse(raw)
    sessionStorage.removeItem('reconnectOptions')
  } catch (err) {
    console.warn('Could not read reconnect options', err)
  }

  if (reconnectOptions && Date.now() - reconnectOptions.timestamp < 1000 * 60 * 2) {
    const { value } = reconnectOptions
    return waitForConfigLoad(() => {
      void connect(value)
    })
  }

  if (appQueryParams.modal && process.env.NODE_ENV === 'development') {
    for (const modal of appQueryParams.modal.split(',')) {
      showModal({ reactType: modal })
    }
  }
}

// Skip game connection logic in playground mode
if (!isPlayground) {
  try {
    maybeEnterGame()
  } catch (err) {
    console.error(err)
    alert(`Coś poszło nie tak: ${err}`)
  }
}

// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
const initialLoader = document.querySelector('.initial-loader') as HTMLElement | null
if (initialLoader) {
  initialLoader.style.opacity = '0'
  initialLoader.style.pointerEvents = 'none'
  // index.html removes it on `transitionend`, which does not always fire (it stayed in the page on an Android phone). While it is in the
  // page, the load error handler in index.html treats any later uncaught error as a load error (and on phones switches to #dev, which
  // parses the bundle source maps on the main thread: a 4-5 s freeze in the middle of the game)
  setTimeout(() => {
    if (!initialLoader.dataset.error) initialLoader.remove()
  }, 1000)
}
window.pageLoaded = true
