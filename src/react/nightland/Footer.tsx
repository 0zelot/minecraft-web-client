import { useLayoutEffect, useRef } from 'react'
import { useSnapshot } from 'valtio'
import { miscUiState } from '../../globalState'
import { DEFAULT_SOURCE_CODE_URL, DISCLAIMER_TEXT } from '../../nightland/links'
import { NightlandLayer } from './NightlandLayer'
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

/**
 * The same footer at the bottom of the window, over a menu of the game (pause, settings, keybindings...). Rendered into #nl-root:
 * the menus are in #ui-root, which is scaled by --guiScale, and the footer keeps its plain size. Its height goes to
 * --nl-footer-height, which the menus keep free at the bottom (screens.css).
 */
export const ScreenFooter = () => {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const { style } = document.documentElement
    const observer = new ResizeObserver(() => style.setProperty('--nl-footer-height', `${element.offsetHeight}px`))
    observer.observe(element)
    return () => {
      observer.disconnect()
      if (!document.querySelector(`.${styles.overScreen}`)) style.removeProperty('--nl-footer-height')
    }
  }, [])
  return <NightlandLayer>
    <div ref={ref} className={styles.overScreen}>
      <Footer />
    </div>
  </NightlandLayer>
}
