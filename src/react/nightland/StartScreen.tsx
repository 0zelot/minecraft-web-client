import { useEffect, useRef, useState } from 'react'
import { useSnapshot } from 'valtio'
import { miscUiState, openOptionsMenu } from '../../globalState'
import { ConnectOptions } from '../../connect'
import { loadSavedNickname, NICKNAME_MAX_LENGTH, saveNickname, validateNickname } from '../../nightland/nickname'
import { nightlandLinks } from '../../nightland/links'
import { getServerTarget } from '../../nightland/serverConfig'
import Footer from './Footer'
import { NightlandLayer } from './NightlandLayer'
import styles from './startScreen.module.css'
import ui from './ui.module.css'

/** Asks the main loop (index.ts `connect`) to join the NightLand server */
export const startGame = (username: string) => {
  const connectOptions: ConnectOptions = { username }
  window.dispatchEvent(new CustomEvent('connect', { detail: connectOptions }))
}

const configError = () => {
  try {
    getServerTarget()
    return undefined
  } catch (err) {
    return (err as Error).message
  }
}

export default function StartScreen () {
  const { appConfig } = useSnapshot(miscUiState)
  const [nickname, setNickname] = useState(() => loadSavedNickname())
  const [error, setError] = useState<string | undefined>()
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    // on a phone the keyboard would cover the screen right away: focus only with a mouse
    if (matchMedia('(pointer: fine)').matches) inputRef.current?.focus()
  }, [])

  const brokenConfig = appConfig ? configError() : undefined

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const result = validateNickname(nickname)
    if (!result.valid) {
      setError(result.error)
      inputRef.current?.focus()
      return
    }
    setError(undefined)
    saveNickname(result.nickname)
    startGame(result.nickname)
  }

  return <NightlandLayer><div className={ui.root}>
    <div className={ui.backdrop} aria-hidden />
    <main className={styles.content}>
      <div className={styles.logo} role='img' aria-label='NightLand' />
      <p className={styles.tagline}>Tutaj każda noc to nowa przygoda</p>

      <form className={ui.card} onSubmit={onSubmit} noValidate>
        <label className={styles.label} htmlFor='nl-nickname'>Twój nick</label>
        <input
          id='nl-nickname'
          ref={inputRef}
          className={`${styles.input} ${error ? styles.inputInvalid : ''}`}
          value={nickname}
          onChange={e => {
            setNickname(e.target.value)
            if (error) setError(undefined)
          }}
          autoComplete='username'
          autoCapitalize='off'
          autoCorrect='off'
          spellCheck={false}
          maxLength={NICKNAME_MAX_LENGTH + 8}
          placeholder='np. Nocny_Wedrowiec'
          aria-invalid={!!error}
          aria-describedby={error ? 'nl-nickname-error' : 'nl-nickname-hint'}
        />
        {error
          ? <p id='nl-nickname-error' className={styles.error} role='alert'>{error}</p>
          : <p id='nl-nickname-hint' className={styles.hint}>3–16 znaków: litery A–Z, cyfry i _</p>}
        <button className={`${ui.primary} ${styles.play}`} type='submit' disabled={!appConfig || !!brokenConfig}>
          {appConfig ? 'Graj' : 'Wczytywanie…'}
        </button>
        {brokenConfig && <p className={styles.error} role='alert'>Błąd konfiguracji klienta: {brokenConfig}</p>}
        <button className={ui.secondary} type='button' onClick={() => openOptionsMenu('main')}>Ustawienia</button>
      </form>

      <nav className={styles.links} aria-label='NightLand'>
        {nightlandLinks.map(link => <a key={link.url} href={link.url} target='_blank' rel='noopener noreferrer'>{link.label}</a>)}
      </nav>
    </main>
    <Footer />
  </div></NightlandLayer>
}
