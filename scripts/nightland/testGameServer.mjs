#!/usr/bin/env node
// A stand-in for the NightLand Purpur server in tests and local development: a minecraft-protocol server in offline mode behind a
// reader of the PROXY protocol header (what `proxies.proxy-protocol: true` does in Paper / Purpur). It logs the player's address
// from the header like the server log would and kicks the player after the configuration phase with `kickReason`.
// Nicks starting with Pack_ run a server resource pack scenario instead (testResourcePacks.mjs), Dialog_ a server dialog one
// (testDialogs.mjs), Text_ kick with a translated reason (TEXT_KICK_REASON), Play_ spawn in an empty world and stay (screens such as
// the pause menu), World_ spawn in a small world with blocks, items, mobs, chat and a login dialog (testWorld.mjs).
//
//   node scripts/nightland/testGameServer.mjs [--port 25566] [--version 26.1] [--kick "reason"]
import fs from 'node:fs'
import net from 'node:net'
import mc from 'minecraft-protocol'
import minecraftData from 'minecraft-data'
import nbt from 'prismarine-nbt'
import { parseProxyHeader } from '../../proxy/src/proxyProtocol.js'
import { runPackScenario, startPackHttpServer } from './testResourcePacks.mjs'
import { dialogCustomPackets, runDialogScenario } from './testDialogs.mjs'
import { runWorldScenario } from './testWorld.mjs'

export const DEFAULT_KICK_REASON = 'NightLand test: joining through the proxy works'

/** Kick reason for Text_ nicks: a key the client has a Polish text for, with a key it does not know as the argument */
export const TEXT_KICK_REASON = {
  translate: 'multiplayer.disconnect.banned.reason',
  with: [{ translate: 'nightland.test.unknown_key', with: ['abc', '42'] }],
}

const textComponentNbt = (component) => nbt.comp({
  translate: nbt.string(component.translate),
  with: nbt.list(component.with.every(arg => typeof arg === 'string') ? nbt.string(component.with) : nbt.comp(component.with.map(arg => textComponentNbt(arg).value))),
})

export const configVersion = () => JSON.parse(fs.readFileSync(new URL('../../config.json', import.meta.url), 'utf8')).server.version

/**
 * @param {{ version?: string, kickReason?: string, port?: number, log?: (line: string) => void }} [options]
 */
export const startTestGameServer = async ({ version = configVersion(), kickReason = DEFAULT_KICK_REASON, port = 0, log = () => {} } = {}) => {
  const gameServer = mc.createServer({
    version,
    'online-mode': false,
    host: '127.0.0.1',
    port: 0,
    motd: 'NightLand test',
    // read dialog clicks the way the real server does
    customPackets: dialogCustomPackets(version.split('.').slice(0, 2).join('.')),
  })
  await new Promise(resolve => gameServer.on('listening', resolve))
  const gamePort = gameServer.socketServer.address().port

  const state = {
    /** server log lines */
    serverLog: /** @type {string[]} */ ([]),
    handshakes: 0,
    /** bytes the client sent on the last connection before the server's first reply (handshake + login_start) */
    firstFlight: Buffer.alloc(0),
  }
  const addLog = (line) => {
    state.serverLog.push(line)
    log(line)
  }

  gameServer.on('connection', client => {
    client.on('set_protocol', () => state.handshakes++)
  })
  const packServer = await startPackHttpServer({ log: addLog })
  gameServer.on('login', client => {
    addLog(`${client.username} logged in (protocol ${client.protocolVersion})`)
    client.scenario = runPackScenario(client, packServer, addLog) || runDialogScenario(client, addLog)
  })
  // after configuration, in the play state: kick_disconnect, like a login plugin or a ban would
  gameServer.on('playerJoin', client => {
    if (client.scenario) return
    if (client.username.startsWith('Play_')) {
      // the game's own login packet for this version, then a position: the client spawns in an empty world and stays
      client.write('login', { ...minecraftData(version).loginPacket, entityId: client.id, enforcesSecureChat: false })
      client.write('position', { teleportId: 1, x: 0.5, y: 80, z: 0.5, dx: 0, dy: 0, dz: 0, yaw: 0, pitch: 0, flags: {} })
      addLog(`${client.username}: spawned`)
      return
    }
    if (client.username.startsWith('World_')) {
      runWorldScenario(client, { version, log: addLog })
      return
    }
    if (client.username.startsWith('Text_')) {
      client.end('', client._supportFeature('chatPacketsUseNbtComponents') ? textComponentNbt(TEXT_KICK_REASON) : JSON.stringify(TEXT_KICK_REASON))
      return
    }
    client.end(kickReason)
  })

  const reader = net.createServer(socket => {
    let buffer = Buffer.alloc(0)
    let serverReplied = false
    const onData = chunk => {
      buffer = Buffer.concat([buffer, chunk])
      let header
      try {
        header = parseProxyHeader(buffer)
      } catch (err) {
        addLog(`Rejected connection from ${socket.remoteAddress}: ${err.message}`)
        socket.destroy()
        return
      }
      if (!header) return
      socket.off('data', onData)
      addLog(`Player connected from /${header.sourceIp}:${header.sourcePort}`)
      const rest = buffer.subarray(header.length)
      state.firstFlight = Buffer.from(rest)
      const upstream = net.connect(gamePort, '127.0.0.1', () => {
        upstream.write(rest)
        socket.on('data', data => {
          if (!serverReplied) state.firstFlight = Buffer.concat([state.firstFlight, data])
          upstream.write(data)
        })
        upstream.on('data', data => {
          serverReplied = true
          socket.write(data)
        })
        upstream.on('end', () => socket.end())
        socket.on('end', () => upstream.end())
      })
      upstream.on('error', () => socket.destroy())
      socket.on('error', () => upstream.destroy())
    }
    socket.on('data', onData)
    socket.on('error', () => {})
  })
  await new Promise(resolve => reader.listen(port, '127.0.0.1', resolve))

  return {
    version,
    /** where the proxy should connect (MC_BACKEND_PORT) */
    port: /** @type {net.AddressInfo} */ (reader.address()).port,
    state,
    packServer,
    close: () => {
      reader.close()
      gameServer.close()
      packServer.close()
    },
  }
}

/** number of uncompressed Minecraft frames (VarInt length + payload) in `data` */
export const countFrames = (data) => {
  let offset = 0
  let frames = 0
  while (offset < data.length) {
    let length = 0
    let shift = 0
    let byte
    do {
      byte = data[offset++]
      length |= (byte & 0x7F) << shift
      shift += 7
    } while (byte & 0x80 && offset < data.length)
    offset += length
    frames++
  }
  return frames
}

if (import.meta.url === `file://${fs.realpathSync(process.argv[1] ?? '')}`) {
  const args = process.argv.slice(2)
  const arg = (name) => {
    const index = args.indexOf(name)
    return index === -1 ? undefined : args[index + 1]
  }
  const server = await startTestGameServer({
    port: Number(arg('--port') ?? 25_566),
    version: arg('--version') ?? configVersion(),
    kickReason: arg('--kick') ?? DEFAULT_KICK_REASON,
    log: line => console.log(`[test server] ${line}`),
  })
  console.log(`test game server ${server.version} with PROXY protocol on 127.0.0.1:${server.port}, resource packs on 127.0.0.1:${server.packServer.port}`)
}
