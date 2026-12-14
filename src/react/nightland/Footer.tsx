import { useSnapshot } from 'valtio'
import { miscUiState } from '../../globalState'
import { DEFAULT_SOURCE_CODE_URL, DISCLAIMER_TEXT } from '../../nightland/links'
import styles from './footer.module.css'

/** Disclaimer + source code link. Shown at the bottom of every NightLand screen. */
export default function Footer ({ className = '' }: { className?: string }) {
  const { appConfig } = useSnapshot(miscUiState)
  const sourceCodeUrl = appConfig?.sourceCodeUrl || DEFAULT_SOURCE_CODE_URL
  return <footer className={`${styles.footer} ${className}`}>
    <p className={styles.disclaimer}>{DISCLAIMER_TEXT}</p>
    <p className={styles.meta}>
      Klient przeglądarkowy kompatybilny z Minecraft: Java Edition
      {' · '}
      <a href={sourceCodeUrl} target='_blank' rel='noopener noreferrer'>Kod źródłowy</a>
      {' · '}
      <a href='./CREDITS.md' target='_blank' rel='noopener noreferrer'>Autorzy i licencje</a>
    </p>
  </footer>
}
