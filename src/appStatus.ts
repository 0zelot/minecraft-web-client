import { resetStateAfterDisconnect } from './browserfs'
import type { ConnectOptions } from './connect'
import { hideModal, activeModalStack, showModal, miscUiState } from './globalState'
import { appStatusState, resetAppStatusState } from './react/AppStatusProvider'
import { endLoadingProgress } from './loadingProgress'

let ourLastStatus: string | undefined = ''

const formatErrorDetail = (err: unknown): string => {
  const formatStack = (stack: string, fallbackMessage: string) => {
    const lines = stack.split('\n')
    const frame = lines[1]?.trim()
    return frame ? `${lines[0]}\n\n${frame}` : fallbackMessage
  }

  if (err instanceof Error) {
    if (err.stack) return formatStack(err.stack, err.message)
    return err.message
  }
  if (typeof err === 'object' && err !== null && 'message' in err && typeof (err as { message: unknown }).message === 'string') {
    const withMessage = err as { message: string, stack?: string }
    if (withMessage.stack) return formatStack(withMessage.stack, withMessage.message)
    return withMessage.message
  }
  return String(err)
}

export const formatLoadingScreenError = (source: string, err: unknown): string => {
  return `${source}: ${formatErrorDetail(err)}`
}

/** an error screen: a short title, the error text, and its first stack frame (none for expected errors, see UserError) */
export const showErrorScreen = (title: string, err: unknown) => {
  const expected = err instanceof Error && err.name === 'UserError'
  const message = err instanceof Error ? err.message : formatErrorDetail(err)
  const detail = expected ? '' : formatErrorDetail(err)
  setLoadingScreenStatus(title, true, false, false, undefined, {
    description: message,
    details: detail && detail !== message ? detail : '',
  })
}

/**
 * The player was disconnected. `serverMessage` is what the server or the proxy said (a text component or plain text): shown whole,
 * formatting included, never shortened or hidden. `description`: what went wrong on our side before (a resource pack download).
 */
export const showDisconnectScreen = (title: string, serverMessage: Record<string, any> | string, description = '') => {
  setLoadingScreenStatus(title, true, false, false, serverMessage, description ? { description } : undefined)
}

export const setLoadingScreenStatus = function (status: string | undefined | null, isError = false, hideDots = false, fromFlyingSquid = false, minecraftJsonMessage?: Record<string, any> | string, extra?: { description?: string, details?: string }) {
  if (typeof status === 'string') status = window.translateText?.(status) ?? status
  // null can come from flying squid, should restore our last status
  if (status === null) {
    status = ourLastStatus
  } else if (!fromFlyingSquid) {
    ourLastStatus = status
  }
  fromFlyingSquid = false

  if (status === undefined) {
    appStatusState.status = ''
    endLoadingProgress()

    hideModal({ reactType: 'app-status' }, {}, { force: true })
    return
  }

  if (!activeModalStack.some(x => x.reactType === 'app-status')) {
    // just showing app status
    resetAppStatusState()
  }
  showModal({ reactType: 'app-status' })
  if (appStatusState.isError) {
    return
  }
  appStatusState.hideDots = hideDots
  appStatusState.isError = isError
  appStatusState.lastStatus = isError ? appStatusState.status : ''
  appStatusState.status = status
  appStatusState.minecraftJsonMessage = minecraftJsonMessage ?? null
  appStatusState.descriptionHint = extra?.description ?? ''
  appStatusState.details = extra?.details ?? ''

  // an error ends the load: the bar is hidden on error screens and must not keep its stages for the next attempt
  if (isError) endLoadingProgress()
  if (isError && miscUiState.gameLoaded) {
    resetStateAfterDisconnect()
  }
}
globalThis.setLoadingScreenStatus = setLoadingScreenStatus

export const lastConnectOptions = {
  value: null as ConnectOptions | null,
  hadWorldLoaded: false
}
globalThis.lastConnectOptions = lastConnectOptions
