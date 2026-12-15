// Server resource packs for the stand-in game server (testGameServer.mjs): a tiny real pack (pack.mcmeta + a 16×16 stone
// texture), an HTTP server that serves it with and without CORS headers, and the scenarios the e2e tests pick by the player's nick.
// The server reports what the client answered in its kick message, e.g.
//   "Resource pack: accepted → downloaded → successfully_loaded · downloads: 1"
import http from 'node:http'
import zlib from 'node:zlib'
import crypto from 'node:crypto'
import JSZip from 'jszip'
import nbt from 'prismarine-nbt'

export const PACK_STATUS_NAMES = ['successfully_loaded', 'declined', 'failed_download', 'accepted', 'downloaded', 'invalid_url', 'failed_reload', 'discarded']
const isTerminal = status => status !== 3 && status !== 4

/** what the stand-in server does with the resource pack, by the start of the nick */
export const PACK_SCENARIOS = {
  // like Purpur with resource-pack + require-resource-pack in server.properties: sent in the configuration phase, which waits for the answer
  Pack_Config: { phase: 'configuration', route: 'cors', hash: 'ok', forced: true, prompt: 'Paczka NightLand: nowe tekstury' },
  // like a plugin sending the pack after joining
  Pack_Play: { phase: 'play', route: 'cors', hash: 'ok', forced: false },
  // a host without CORS headers: only the proxy's /rp can download it
  Pack_NoCors: { phase: 'play', route: 'nocors', hash: 'ok', forced: false },
  Pack_BadHash: { phase: 'play', route: 'cors', hash: 'bad', forced: false },
  // a required pack: the server kicks when it is declined, like a plugin would
  Pack_Required: { phase: 'play', route: 'cors', hash: 'ok', forced: true },
}

export const REQUIRED_PACK_KICK = 'Musisz zaakceptować paczkę zasobów serwera, żeby grać na NightLand.'
export const TEST_PACK_UUID = '6e696768-746c-616e-642d-746573747061'

export const scenarioFor = (username) => {
  const name = Object.keys(PACK_SCENARIOS).find(prefix => username.startsWith(prefix))
  return name ? { name, ...PACK_SCENARIOS[name] } : undefined
}

/** a solid-color RGBA PNG */
export const solidPng = (size, [r, g, b, a]) => {
  const row = Buffer.alloc(size * 4 + 1)
  for (let x = 0; x < size; x++) row.set([r, g, b, a], 1 + x * 4)
  const raw = Buffer.concat(Array.from({ length: size }, () => row))
  const chunk = (type, data) => {
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const typed = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(zlib.crc32(typed))
    return Buffer.concat([length, typed, crc])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header.set([8, 6, 0, 0, 0], 8) // 8 bits, RGBA
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

export const buildTestPack = async () => {
  const zip = new JSZip()
  zip.file('pack.mcmeta', JSON.stringify({ pack: { pack_format: 75, description: 'NightLand test pack' } }))
  zip.file('assets/minecraft/textures/block/stone.png', solidPng(16, [255, 0, 255, 255]))
  const data = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
  return { data, sha1: crypto.createHash('sha1').update(data).digest('hex') }
}

/** serves the pack at /cors/pack.zip (with Access-Control-Allow-Origin) and /nocors/pack.zip (without); counts downloads per ?player= */
export const startPackHttpServer = async ({ log = () => {} } = {}) => {
  const pack = await buildTestPack()
  /** `${route}:${player}` → number of downloads */
  const downloads = new Map()
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const route = url.pathname === '/cors/pack.zip' ? 'cors' : url.pathname === '/nocors/pack.zip' ? 'nocors' : null
    if (!route || req.method !== 'GET') {
      res.writeHead(404).end()
      return
    }
    const key = `${route}:${url.searchParams.get('player') ?? ''}`
    downloads.set(key, (downloads.get(key) ?? 0) + 1)
    log(`pack download ${key} from ${req.socket.remoteAddress} (${req.headers['user-agent']?.slice(0, 40) ?? ''})`)
    res.writeHead(200, {
      'content-type': 'application/zip',
      'content-length': String(pack.data.length),
      ...(route === 'cors' ? { 'access-control-allow-origin': '*' } : {}),
    })
    res.end(pack.data)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address())
  return {
    pack,
    port,
    urlFor: (route, player) => `http://127.0.0.1:${port}/${route}/pack.zip?player=${encodeURIComponent(player)}`,
    downloadsOf: (route, player) => downloads.get(`${route}:${player}`) ?? 0,
    close: () => server.close(),
  }
}

/**
 * Runs the pack scenario of `client` (a minecraft-protocol server client), if its nick names one: sends the pack in its phase,
 * collects the answers and ends the connection with them. Call from the server's 'login' event.
 * @returns {boolean} true when the scenario took over the connection (the plain kick must not happen)
 */
export const runPackScenario = (client, packServer, log = () => {}) => {
  const scenario = scenarioFor(client.username)
  if (!scenario) return false
  const statuses = []
  const url = packServer.urlFor(scenario.route, client.username)
  const hash = scenario.hash === 'ok' ? packServer.pack.sha1 : '0'.repeat(40)
  let heldFinish = null

  const sendPack = () => {
    log(`${client.username}: sending pack (${scenario.name}, ${client.state})`)
    client.write('add_resource_pack', {
      uuid: TEST_PACK_UUID,
      url,
      hash,
      forced: scenario.forced,
      promptMessage: scenario.prompt ? nbt.comp({ text: nbt.string(scenario.prompt), color: nbt.string('gold') }) : undefined,
    })
  }
  const summary = () => `Resource pack: ${statuses.join(' → ')} · downloads: ${packServer.downloadsOf(scenario.route, client.username)}`

  client.on('resource_pack_receive', packet => {
    const name = PACK_STATUS_NAMES[packet.result] ?? String(packet.result)
    statuses.push(name)
    log(`${client.username}: resource pack ${packet.uuid} ${name}`)
    if (!isTerminal(packet.result)) return
    if (packet.result === 1 && scenario.forced) {
      client.end(REQUIRED_PACK_KICK)
      return
    }
    if (heldFinish) {
      // the configuration phase goes on once the pack is answered, the player joins and gets the summary
      const finish = heldFinish
      heldFinish = null
      finish()
    } else {
      setTimeout(() => client.end(summary()), 200)
    }
  })

  if (scenario.phase === 'configuration') {
    // hold finish_configuration (minecraft-protocol writes it right after the registries) until the pack is answered
    const write = client.write.bind(client)
    client.write = (name, params) => {
      if (name === 'finish_configuration' && statuses.every(status => !isTerminal(PACK_STATUS_NAMES.indexOf(status)))) {
        heldFinish = () => write(name, params)
        return
      }
      write(name, params)
    }
    client.once('login_acknowledged', sendPack)
    client.once('finish_configuration', () => setTimeout(() => client.end(summary()), 200))
  } else {
    client.once('finish_configuration', () => setTimeout(sendPack, 100))
  }
  return true
}
