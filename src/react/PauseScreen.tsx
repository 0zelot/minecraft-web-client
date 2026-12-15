import { useEffect } from 'react'
import { useSnapshot } from 'valtio'
import { ErrorBoundary } from '@zardoy/react-util'
import {
  activeModalStack,
  showModal,
  hideModal,
  miscUiState,
  openOptionsMenu,
  gameAdditionalState
} from '../globalState'
import { disconnect } from '../nightland/disconnect'
import { dialogState, openPauseScreenEntry } from '../nightland/dialogs/client'
import { componentToString } from '../nightland/dialogs/text'
import { pointerLock } from '../utils'
import { useIsModalActive } from './utilsApp'
import Button from './Button'
import Screen from './Screen'
import styles from './PauseScreen.module.css'
import { reconnectReload } from './AppStatusProvider'
import NetworkStatus from './NetworkStatus'
import PauseLinkButtons from './PauseLinkButtons'

export default () => {
  const isModalActive = useIsModalActive('pause-screen')
  const { noConnection } = useSnapshot(gameAdditionalState)
  const { appConfig } = useSnapshot(miscUiState)
  // the server's dialogs for the pause menu (#minecraft:pause_screen_additions) and its links
  const { pauseEntries } = useSnapshot(dialogState)
  const { additions } = dialogState.pauseEntries

  const handlePointerLockChange = () => {
    if (!pointerLock.hasPointerLock && activeModalStack.length === 0 && !pointerLock.modalSinceLock) {
      showModal({ reactType: 'pause-screen' })
    }
  }

  useEffect(() => {
    document.addEventListener('pointerlockchange', handlePointerLockChange)

    return () => {
      document.removeEventListener('pointerlockchange', handlePointerLockChange)
    }
  }, [])

  const onReturnPress = () => {
    hideModal({ reactType: 'pause-screen' })
  }

  if (!isModalActive) return null

  return <Screen title='Menu gry'>
    <ErrorBoundary renderError={() => <div>błąd</div>}>
      <div style={{ position: 'fixed', top: '5px', left: 'calc(env(safe-area-inset-left) + 5px)' }}>
        <NetworkStatus />
      </div>
    </ErrorBoundary>
    <div className={styles.pause_container}>
      <Button className="button" style={{ width: '204px' }} onClick={onReturnPress}>Wróć do gry</Button>
      {additions.length > 0 && (
        <Button className="button" style={{ width: '204px' }} onClick={() => openPauseScreenEntry('additions')}>
          {additions.length === 1 ? componentToString(additions[0].externalTitle ?? additions[0].title) : componentToString({ translate: 'menu.custom_options' })}
        </Button>
      )}
      {pauseEntries.hasServerLinks && (
        <Button className="button" style={{ width: '204px' }} onClick={() => openPauseScreenEntry('links')}>{componentToString({ translate: 'menu.server_links' })}</Button>
      )}
      <PauseLinkButtons />
      <Button className="button" style={{ width: '204px' }} onClick={() => openOptionsMenu('main')}>Ustawienia</Button>
      {(noConnection || appConfig?.alwaysReconnectButton) && (
        <Button className="button" style={{ width: '204px' }} onClick={reconnectReload}>
          Połącz ponownie
        </Button>
      )}
      <Button className="button" style={{ width: '204px' }} onClick={disconnect}>
        Rozłącz
      </Button>
    </div>
  </Screen>
}
