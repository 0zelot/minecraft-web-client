import { useEffect, useRef, useState } from 'react'
import { getServerTarget } from '../nightland/serverConfig'
import PixelartIcon, { pixelartIcons } from './PixelartIcon'
import styles from './NetworkStatus.module.css'

/** player → server with the current ping (the proxy is part of the route, it is not measured separately) */
export default () => {
  const [serverPing, setServerPing] = useState<number | null>(null)
  const [isServerStale, setIsServerStale] = useState(false)
  const serverTimeoutRef = useRef<NodeJS.Timeout>()

  useEffect(() => {
    const updatePing = async () => {
      try {
        const ping = await bot.pingServer()
        if (!ping) return
        setServerPing(ping)
        setIsServerStale(false)
        if (serverTimeoutRef.current) clearTimeout(serverTimeoutRef.current)
        serverTimeoutRef.current = setTimeout(() => setIsServerStale(true), 1000)
      } catch (err) {
        console.error('Failed to ping:', err)
      }
    }

    void updatePing()
    const interval = setInterval(updatePing, 1000)
    return () => {
      clearInterval(interval)
      if (serverTimeoutRef.current) clearTimeout(serverTimeoutRef.current)
    }
  }, [])

  if (!bot) return null
  const { username } = bot
  const ICON_SIZE = 18

  return (
    <div className={`${styles.container} ${styles.websocket}`}>
      <PixelartIcon className={styles.iconRow} iconName={pixelartIcons.user} width={ICON_SIZE} />
      <PixelartIcon className={`${styles.iconRow} ${styles.arrowRow}`} iconName={pixelartIcons['arrow-right']} width={16} />
      <PixelartIcon className={styles.iconRow} iconName={pixelartIcons['list-box']} width={ICON_SIZE} />

      <span className={styles.dataRow}>{username}</span>
      <span className={`${styles.dataRow} ${styles.ping} ${isServerStale ? styles.stale : ''}`}>{serverPing ?? '?'}ms</span>
      <span className={styles.dataRow}>{getServerTarget().host}</span>

      <span className={styles.totalRow}>Ping: {serverPing ?? '?'}ms</span>
    </div>
  )
}
