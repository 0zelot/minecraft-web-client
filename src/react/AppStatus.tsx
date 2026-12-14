import { useSnapshot } from 'valtio'
import { getServerKey } from '../nightland/serverConfig'
import { lastConnectOptions } from '../appStatus'
import { miscUiState } from '../globalState'
import MessageFormattedString from './MessageFormattedString'
import Footer from './nightland/Footer'
import { NightlandLayer } from './nightland/NightlandLayer'
import ui from './nightland/ui.module.css'
import styles from './nightland/statusScreen.module.css'
import { withInjectableUi } from './extendableSystem'

/**
 * Connection status screen: the loading stages while joining, and after a kick, a disconnect or an error the message exactly as it
 * came (the server's kick reason is shown whole, with its formatting), what failed, and the way back.
 */
const AppStatusBase = ({
  status,
  isError,
  lastStatus = '',
  backAction = undefined as undefined | (() => void),
  /** the server's message (kick reason) as a text component */
  serverMessage = null as null | Record<string, any> | string,
  /** details under the message: error text, hint */
  description = '' as string | JSX.Element,
  details = '',
  showReconnect = false,
  onReconnect = undefined as undefined | (() => void),
  /** overall progress of a long load: 0..1 with what is being done now; `step` = the sub-step running right now */
  progress = undefined as undefined | { value: number, label: string, detail?: string, step?: string },
  /** seconds without any change on the loading screen (shown with a reconnect button), undefined while it moves */
  stalledSeconds = undefined as undefined | number,
  children = null as React.ReactNode,
}) => {
  const { appConfig } = useSnapshot(miscUiState)
  const username = lastConnectOptions.value?.username
  const percent = Math.round((progress?.value ?? 0) * 100)
  const title = isError ? status : (progress?.label || status || 'Wczytywanie')

  return <NightlandLayer>
    <div className={ui.root} role={isError ? 'alertdialog' : 'status'} aria-live='polite' aria-labelledby='nl-status-title'>
      <div className={ui.backdrop} aria-hidden />
      <main className={styles.content}>
        <section className={`${ui.card} ${styles.card} ${isError ? styles.errorCard : ''}`}>
          <h1 id='nl-status-title' className={styles.title}>{title}</h1>

          {!isError && <>
            <div className={styles.bar} role='progressbar' aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label={title}>
              <div className={`${styles.fill} ${progress ? '' : styles.indeterminate}`} style={progress ? { width: `${percent}%` } : undefined} />
            </div>
            <div className={styles.progressInfo}>
              <span>{progress?.step ?? progress?.detail ?? ''}</span>
              {progress && <span>{percent}%</span>}
            </div>
            {stalledSeconds !== undefined && <div className={styles.stall}>
              <span>Brak postępu od {stalledSeconds} s.</span>
              <button className={ui.secondary} type='button' onClick={() => (onReconnect ? onReconnect() : window.location.reload())}>Połącz ponownie</button>
            </div>}
          </>}

          {isError && <>
            {serverMessage && <div className={styles.serverMessage} data-testid='server-message'>
              <MessageFormattedString message={serverMessage} fallbackColor='white' />
            </div>}
            {description && <div className={styles.description}>{description}</div>}
            {details && <pre className={styles.details}>{details}</pre>}
            {lastStatus && <p className={styles.meta}>Ostatni etap: {lastStatus}</p>}
            <p className={styles.meta}>
              Serwer: {getServerKey() ?? 'brak konfiguracji'}
              {username && <> · Nick: {username}</>}
              {appConfig?.server?.version && <> · Wersja: {appConfig.server.version}</>}
              {process.env.RELEASE_TAG && <> · Klient: {process.env.RELEASE_TAG}</>}
            </p>
            <div className={styles.actions}>
              {showReconnect && onReconnect && <button className={ui.primary} type='button' onClick={onReconnect} autoFocus>Połącz ponownie</button>}
              {backAction && <button className={ui.secondary} type='button' onClick={backAction}>Wróć do ekranu startowego</button>}
            </div>
          </>}
          {children}
        </section>
      </main>
      <Footer />
    </div>
  </NightlandLayer>
}

export default withInjectableUi(AppStatusBase, 'appStatus')
