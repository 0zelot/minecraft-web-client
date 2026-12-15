import { useState, useEffect } from 'react'
import { useSnapshot } from 'valtio'
import { miscUiState } from '../globalState'
import './BossBarOverlay.css'
import BossBar, { BossBarType } from './BossBarOverlay'


export default () => {
  const { currentTouch } = useSnapshot(miscUiState)
  const [bossBars, setBossBars] = useState(new Map<string, BossBarType>())
  const addBossBar = (bossBar: BossBarType) => {
    setBossBars(prevBossBars => new Map(prevBossBars.set(bossBar.entityUUID, {
      ...bossBar,
      lastUpdated: Date.now()
    })))
  }

  const removeBossBar = (bossBar: BossBarType) => {
    setBossBars(prevBossBars => {
      const newBossBars = new Map(prevBossBars)
      newBossBars.delete(bossBar.entityUUID)
      return newBossBars
    })
  }

  useEffect(() => {
    // servers often send their boss bars right after the join, before this overlay mounts: start from what mineflayer already has
    // (bot.bossBars is a getter of its boss_bar plugin, missing from its typings)
    const known: unknown[] = (bot as unknown as { bossBars?: unknown[] }).bossBars ?? []
    for (const bossBar of known) addBossBar(bossBar as BossBarType)
    const onCreated = (bossBar) => {
      addBossBar(bossBar as BossBarType)
    }
    const onUpdated = (bossBar) => {
      if (!bossBar) return
      addBossBar(bossBar as BossBarType)
    }
    const onDeleted = (bossBar) => {
      if (!bossBar) return
      removeBossBar(bossBar as BossBarType)
    }
    bot.on('bossBarCreated', onCreated)
    bot.on('bossBarUpdated', onUpdated)
    bot.on('bossBarDeleted', onDeleted)
    return () => {
      bot.off('bossBarCreated', onCreated)
      bot.off('bossBarUpdated', onUpdated)
      bot.off('bossBarDeleted', onDeleted)
    }
  }, [])

  return (
    <div className={`bossBars ${currentTouch ? 'mobile' : ''}`} id="bossBars">
      {[...bossBars.values()].map(bar => (
        <BossBar key={bar.entityUUID} bar={bar} />
      ))}
    </div>
  )
}
