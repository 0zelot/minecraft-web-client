import { proxy, useSnapshot } from 'valtio'
import { useEffect } from 'react'
import { activeModalStack } from '../globalState'
import { guessProblem } from '../errorLoadingScreenHelpers'
import type { ConnectOptions } from '../connect'
import { appQueryParams } from '../appParams'
import { lastConnectOptions } from '../appStatus'
import { loadingProgressState } from '../loadingProgress'
import { useLoadingStall } from './useLoadingStall'
import AppStatus from './AppStatus'
import { useDidUpdateEffect } from './utils'
import { useIsModalActive } from './utilsApp'
import { withInjectableUi } from './extendableSystem'

const initialState = {
  status: '',
  lastStatus: '',
  maybeRecoverable: true,
  descriptionHint: '',
  /** technical details of an error (message, first stack frame), shown small and selectable */
  details: '',
  isError: false,
  hideDots: false,
  isDisplaying: false,
  minecraftJsonMessage: null as null | Record<string, any> | string,
  showReconnect: false
}
export const appStatusState = proxy(initialState)
export const resetAppStatusState = () => {
  Object.assign(appStatusState, initialState)
}

const saveReconnectOptions = (options: ConnectOptions) => {
  sessionStorage.setItem('reconnectOptions', JSON.stringify({
    value: options,
    timestamp: Date.now()
  }))
}

export const reconnectReload = () => {
  if (lastConnectOptions.value) {
    saveReconnectOptions(lastConnectOptions.value)
  }
  window.location.reload()
}

export const quickDevReconnect = () => {
  if (!lastConnectOptions.value) {
    return
  }

  resetAppStatusState()
  window.dispatchEvent(new window.CustomEvent('connect', {
    detail: lastConnectOptions.value
  }))
}

const AppStatusProviderBase = () => {
  const currentState = useSnapshot(appStatusState)
  const loadingProgress = useSnapshot(loadingProgressState)

  const isOnTop = useIsModalActive('app-status')
  const modalStack = useSnapshot(activeModalStack)
  // a NightLand window over the loading screen (the server's resource pack question, a server dialog) keeps it visible underneath
  const isOpen = isOnTop || (modalStack.at(-1)?.reactType.startsWith('nl-') === true && modalStack.some(modal => modal.reactType === 'app-status'))

  const { isError, lastStatus, status, descriptionHint, details, minecraftJsonMessage, showReconnect } = currentState
  // the step reporter's message (e.g. "Pobieranie danych gry") is more precise than the bar's stage label
  const progressStep = loadingProgress.active && status && status !== loadingProgress.label ? status : undefined
  // not while a window over it waits for the player
  const stalledSeconds = useLoadingStall(`${loadingProgress.label}|${loadingProgress.detail}|${status}`, isOnTop && !isError && loadingProgress.active)

  useDidUpdateEffect(() => {
    // the world appears: a short zoom of the canvas
    if (!isOpen) {
      const startDiveAnimation = (divingElem: HTMLElement) => {
        divingElem.style.animationName = 'dive-animation'
        divingElem.parentElement!.style.perspective = '1200px'
        divingElem.onanimationend = () => {
          divingElem.parentElement!.style.perspective = ''
          divingElem.onanimationend = null
        }
      }

      const divingElem = document.querySelector('#viewer-canvas')
      let observer: MutationObserver | null = null
      if (divingElem) {
        startDiveAnimation(divingElem as HTMLElement)
      } else {
        observer = new MutationObserver((mutations) => {
          const divingElem = document.querySelector('#viewer-canvas')
          if (divingElem) {
            startDiveAnimation(divingElem as HTMLElement)
            observer!.disconnect()
          }
        })
        observer.observe(document.body, {
          childList: true,
          subtree: true
        })
      }
      return () => {
        if (observer) {
          observer.disconnect()
        }
      }
    }
  }, [isOpen])

  useEffect(() => {
    const controller = new AbortController()
    window.addEventListener('keyup', (e) => {
      if ('input textarea select'.split(' ').includes((e.target as HTMLElement).tagName?.toLowerCase() ?? '')) return
      if (activeModalStack.at(-1)?.reactType !== 'app-status') return
      if (e.code !== 'KeyR' || !lastConnectOptions.value || !appStatusState.showReconnect) return
      reconnectReload()
    }, {
      signal: controller.signal
    })
    return () => controller.abort()
  }, [])

  if (!isOpen) return null

  const lockConnect = appQueryParams.lockConnect === 'true'
  // back to the start screen: a fresh page, nothing of the ended session stays around
  const backAction = lockConnect ? undefined : () => window.location.reload()
  const hint = isError ? guessProblem(status) : undefined

  return <AppStatus
    progress={loadingProgress.active ? { value: loadingProgress.value, label: loadingProgress.label, detail: loadingProgress.detail, step: progressStep } : undefined}
    stalledSeconds={stalledSeconds}
    status={status}
    isError={isError}
    lastStatus={lastStatus}
    showReconnect={showReconnect}
    onReconnect={reconnectReload}
    serverMessage={minecraftJsonMessage}
    description={[descriptionHint, hint].filter(Boolean).join('\n')}
    details={details}
    backAction={backAction}
  >
    <DisplayingIndicator />
  </AppStatus>
}

export default withInjectableUi(AppStatusProviderBase, 'appStatusProvider')

const DisplayingIndicator = () => {
  useEffect(() => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        appStatusState.isDisplaying = true
      })
    })
  }, [])

  return <div />
}
