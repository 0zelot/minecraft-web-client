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
import { pointerLock } from '../utils'
import { useIsModalActive } from './utilsApp'
import Button from './Button'
import Screen from './Screen'
import styles from './PauseScreen.module.css'
import { reconnectReload } from './AppStatusProvider'
import NetworkStatus from './NetworkStatus'
import PauseLinkButtons from './PauseLinkButtons'
import LoadingTimer from './LoadingTimer'

export default () => {
  const isModalActive = useIsModalActive('pause-screen')
  const { noConnection } = useSnapshot(gameAdditionalState)
  const { appConfig } = useSnapshot(miscUiState)

  const handlePointerLockChange = () => {
    if (!pointerLock.hasPointerLock && activeModalStack.length === 0) {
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
    <LoadingTimer />
  </Screen>
}
