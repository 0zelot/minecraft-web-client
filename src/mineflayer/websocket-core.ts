import { Duplex } from 'stream'
import { UserError } from './userError'

class CustomDuplex extends Duplex {
  constructor (options, public writeAction) {
    super(options)
  }

  override _read () {}

  override _write (chunk, encoding, callback) {
    this.writeAction(chunk)
    callback()
  }
}

/**
 * How the last proxy WebSocket closed. Our proxy (proxy/src/server.js) closes with a 4xxx code and a reason written for the player
 * (rate limit, game server down, ...); the game server's own kick messages come as Minecraft packets instead.
 */
export const lastProxyClose = { code: 0, reason: '' }

/** the text to show when the connection to the proxy ended without a Minecraft disconnect packet */
export const describeProxyClose = () => {
  const { code, reason } = lastProxyClose
  if (code >= 4000 && code < 5000 && reason) return reason
  if (code === 1001) return reason || 'Proxy jest restartowane. Spróbuj ponownie za chwilę.'
  if (code === 1006) return 'Utracono połączenie z serwerem (sprawdź internet).'
  return 'Utracono połączenie z serwerem.'
}

export const getWebsocketStream = async (host: string) => {
  lastProxyClose.code = 0
  lastProxyClose.reason = ''
  const baseProtocol = host.startsWith('ws://') ? 'ws' : 'wss'
  const hostClean = host.replace('ws://', '').replace('wss://', '')
  const hostURL = new URL(`${baseProtocol}://${hostClean}`)
  const hostParams = hostURL.searchParams
  hostParams.append('client_mcraft', '')
  const ws = new WebSocket(`${baseProtocol}://${hostURL.host}${hostURL.pathname}?${hostParams.toString()}`)
  // ArrayBuffer messages: with the default Blob type every packet went through an async `blob.arrayBuffer()` copy, about 13 % of the
  // main thread on a Mali-G57 phone in a busy area of play.mcraft.fun
  ws.binaryType = 'arraybuffer'
  const clientDuplex = new CustomDuplex(undefined, data => {
    ws.send(data)
  })

  clientDuplex.on('error', () => {})

  ws.addEventListener('message', message => {
    clientDuplex.push(Buffer.from(message.data))
  })

  ws.addEventListener('close', (event) => {
    lastProxyClose.code = event.code
    lastProxyClose.reason = event.reason
    console.log('ws closed', event.code, event.reason)
    clientDuplex.end()
    setTimeout(() => {
      clientDuplex.emit('end', 'Connection lost')
    }, 500)
  })

  ws.addEventListener('error', err => {
    console.log('ws error', err)
    clientDuplex.emit('error', err)
  })

  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve)
    ws.addEventListener('error', err => {
      console.log('ws error', err)
      reject(new UserError('Nie udało się połączyć z proxy serwera. Sprawdź internet albo spróbuj ponownie za chwilę.'))
    })
  })

  return {
    mineflayerStream: clientDuplex,
    ws,
  }
}
