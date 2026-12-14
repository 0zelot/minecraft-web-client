#!/usr/bin/env node
// End-to-end check of the connection path the browser client uses, with the real Minecraft protocol:
//
//   minecraft-protocol client (stream over a WebSocket, as mineflayer gets it from src/index.ts) -> proxy/ (PROXY v2) -> PROXY reader
//   (stands in for Purpur's proxies.proxy-protocol) -> minecraft-protocol server, offline mode
//
// mineflayer itself only calls mc.createClient with these options; it is not loaded here because the fork's physics dependency is
// built for the browser bundle only.
//
// The server kicks the player right after login with a reason; the check passes when the bot gets that exact reason (handshake and
// login went through the proxy once, intact) and the PROXY header carried the player's IP from X-Real-IP, not 127.0.0.1.
//
//   node scripts/nightland/proxyLoginCheck.mjs [version] [--double-connect]
//     version: default the one from config.json
//     --double-connect: also emit 'connect' by hand after createClient, as upstream did (shows why it was removed)
import { Duplex } from 'node:stream'
import mc from 'minecraft-protocol'
import { loadConfig } from '../../proxy/src/config.js'
import { createProxyServer } from '../../proxy/src/server.js'
import { configVersion, countFrames, DEFAULT_KICK_REASON, startTestGameServer } from './testGameServer.mjs'

const args = process.argv.slice(2)
const doubleConnect = args.includes('--double-connect')
const version = args.find(arg => !arg.startsWith('--')) ?? configVersion()
const PLAYER_IP = '203.0.113.77'
const KICK_REASON = DEFAULT_KICK_REASON

const game = await startTestGameServer({ version, kickReason: KICK_REASON, log: line => console.log(`[game server log] ${line}`) })
const readerPort = game.port

const proxy = createProxyServer(loadConfig({ MC_SERVER_HOST: 'nightland.pl', MC_SERVER_PORT: '25565', MC_BACKEND_HOST: '127.0.0.1', MC_BACKEND_PORT: String(readerPort), LISTEN_PORT: '0' }))
const { port: proxyPort } = await proxy.listen()

// the same Duplex over a WebSocket as src/mineflayer/websocket-core.ts, with Node's WebSocket (X-Real-IP stands in for nginx)
const { default: WebSocket } = await import('ws')
const ws = new WebSocket(`ws://127.0.0.1:${proxyPort}/ws?client_mcraft=`, { headers: { 'X-Real-IP': PLAYER_IP } })
ws.binaryType = 'arraybuffer'
const stream = new Duplex({
  read () {},
  write (chunk, _encoding, callback) {
    ws.send(chunk)
    callback()
  },
})
ws.on('message', data => stream.push(Buffer.from(data)))
ws.on('close', () => stream.push(null))
await new Promise((resolve, reject) => {
  ws.on('open', resolve)
  ws.on('error', reject)
})

const client = mc.createClient({ host: 'nightland.pl', port: 25_565, version, stream, auth: 'offline', username: 'NocnyTester' })
if (doubleConnect) client.emit('connect')
const result = await new Promise(resolve => {
  const timer = setTimeout(() => resolve({ ok: false, why: 'timeout' }), 20_000)
  const onKick = packet => {
    clearTimeout(timer)
    resolve({ ok: true, reason: packet.reason })
  }
  client.on('disconnect', onKick) // login state
  client.on('kick_disconnect', onKick) // configuration / play
  client.on('error', err => {
    clearTimeout(timer)
    resolve({ ok: false, why: err.message })
  })
  client.on('end', reason => {
    clearTimeout(timer)
    resolve({ ok: false, why: `connection ended: ${reason}` })
  })
})

const failures = []
if (!result.ok) failures.push(`bot did not get the kick: ${result.why}`)
else if (!JSON.stringify(result.reason).includes(KICK_REASON)) failures.push(`unexpected kick reason: ${JSON.stringify(result.reason)}`)
if (game.state.handshakes !== 1) failures.push(`server got ${game.state.handshakes} handshakes, expected 1`)
const framesBeforeReply = countFrames(game.state.firstFlight)
if (framesBeforeReply !== 2) failures.push(`client sent ${framesBeforeReply} packets before the server replied, expected 2 (handshake, login_start): the handshake went out twice`)
if (game.state.serverLog[0] !== `Player connected from /${PLAYER_IP}:0`) failures.push(`server log: ${game.state.serverLog[0]}`)

ws.close()
await proxy.close()
game.close()

if (failures.length) {
  console.error(`FAIL (${version}):\n- ${failures.join('\n- ')}`)
  process.exit(1)
}
console.log(`OK (${version}): one handshake, login through the proxy, kick reason delivered, server saw ${PLAYER_IP}`)
process.exit(0)
