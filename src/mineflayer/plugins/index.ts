import mouse from './mouse'
import packetsPatcher from './packetsPatcher'
import mapChunkListener from './mapChunkListener'
import ping from './ping'
import webFeatures from './webFeatures'

// register
webFeatures()
packetsPatcher()
mapChunkListener()


customEvents.on('mineflayerBotCreated', () => {
  bot.loadPlugin(ping)
  bot.loadPlugin(mouse)
})
