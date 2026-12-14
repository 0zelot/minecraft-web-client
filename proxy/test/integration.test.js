import assert from 'node:assert/strict'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import { after, before, describe, it } from 'node:test'
import WebSocket from 'ws'
import { loadConfig } from '../src/config.js'
import { parseProxyHeader } from '../src/proxyProtocol.js'
import { createProxyServer } from '../src/server.js'

/**
 * A stand-in for Purpur with `proxies.proxy-protocol: true`: reads the PROXY header first, logs the player's address the way the
 * server log would, then echoes everything back with a prefix.
 */
const startFakeGameServer = async () => {
  /** @type {string[]} */
  const log = []
  /** @type {Array<ReturnType<typeof parseProxyHeader>>} */
  const headers = []
  const server = net.createServer((socket) => {
    let buffer = Buffer.alloc(0)
    let header = null
    socket.on('data', (chunk) => {
      if (header) {
        socket.write(Buffer.concat([Buffer.from('echo:'), chunk]))
        return
      }
      buffer = Buffer.concat([buffer, chunk])
      try {
        header = parseProxyHeader(buffer)
      } catch (err) {
        log.push(`[Server thread/WARN]: rejected connection from ${socket.remoteAddress}: ${err.message}`)
        socket.destroy()
        return
      }
      if (!header) return
      headers.push(header)
      log.push(`[Server thread/INFO]: Player connected from /${header.sourceIp}:${header.sourcePort}`)
      const rest = buffer.subarray(header.length)
      if (rest.length) socket.write(Buffer.concat([Buffer.from('echo:'), rest]))
    })
    socket.on('error', () => {})
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  return { server, log, headers, port: /** @type {net.AddressInfo} */ (server.address()).port }
}

const startProxy = async (env) => {
  const events = []
  const config = loadConfig({ MC_SERVER_HOST: '127.0.0.1', LISTEN_PORT: '0', ...env })
  const proxy = createProxyServer(config, { log: (event, fields) => events.push({ event, ...fields }) })
  const { port } = await proxy.listen()
  return { proxy, port, events }
}

/**
 * Opens a WebSocket like the browser client does. Resolves when it opens or is refused; `closed` always resolves with the close
 * code and reason (a refusal by the proxy is an open followed by a close with a reason the player can read).
 */
const connect = (url, headers = {}, options = {}) => new Promise((resolve) => {
  const ws = new WebSocket(url, { headers, ...options })
  /** @type {Buffer[]} */
  const received = []
  let resolveClosed
  /** @type {Promise<{ code?: number, reason: string }>} */
  const closed = new Promise(r => {
    resolveClosed = r
  })
  ws.on('message', data => received.push(Buffer.from(/** @type {Buffer} */ (data))))
  ws.on('open', () => resolve({ ws, received, closed, opened: true }))
  ws.on('close', (code, reason) => {
    resolveClosed({ code, reason: reason.toString() })
    resolve({ ws, received, closed, opened: false, code, reason: reason.toString() })
  })
  ws.on('unexpected-response', (_req, res) => {
    resolveClosed({ code: undefined, reason: '' })
    resolve({ ws, received, closed, opened: false, status: res.statusCode })
  })
  ws.on('error', () => {})
})

/** @param {{ closed: Promise<{ code?: number, reason: string }> }} connection */
const waitForClose = connection => connection.closed

const waitFor = async (check, timeoutMs = 3000) => {
  const start = Date.now()
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error('timed out')
    await new Promise(resolve => setTimeout(resolve, 10))
  }
}

describe('proxy end to end', () => {
  let game
  let proxy
  before(async () => {
    game = await startFakeGameServer()
    proxy = await startProxy({ MC_SERVER_PORT: String(game.port), MAX_CONN_PER_IP: '2', CONN_RATE_PER_MIN: '1000' })
  })
  after(async () => {
    await proxy.proxy.close()
    game.server.close()
  })

  it('the game server log shows the player IP from X-Real-IP, not 127.0.0.1', async () => {
    const connection = await connect(`ws://127.0.0.1:${proxy.port}/ws?client_mcraft=`, { 'X-Real-IP': '203.0.113.7', 'X-Real-Port': '51234' })
    const { ws, received, opened } = connection
    assert.equal(opened, true)
    ws.send(Buffer.from([0x10, 0x00, 0xF7, 0x05]))
    await waitFor(() => received.length > 0)
    assert.equal(Buffer.concat(received).toString('latin1'), `echo:${Buffer.from([0x10, 0x00, 0xF7, 0x05]).toString('latin1')}`)
    const line = game.log.at(-1)
    console.log(`fake server log: ${line}`)
    assert.equal(line, '[Server thread/INFO]: Player connected from /203.0.113.7:51234')
    assert.doesNotMatch(line, /127\.0\.0\.1/)
    assert.equal(game.headers.at(-1)?.version, 2)
    ws.close()
    await waitForClose(connection)
  })

  it('passes an IPv6 player as IPv6', async () => {
    const connection = await connect(`ws://127.0.0.1:${proxy.port}/ws`, { 'X-Real-IP': '2001:db8::42' })
    const { ws, received } = connection
    ws.send(Buffer.from('hi'))
    await waitFor(() => received.length > 0)
    assert.equal(game.log.at(-1), '[Server thread/INFO]: Player connected from /2001:db8::42:0')
    assert.equal(game.headers.at(-1)?.family, 6)
    ws.close()
    await waitForClose(connection)
  })

  it('ignores the requested path query: the target is fixed (no open relay)', async () => {
    const connection = await connect(`ws://127.0.0.1:${proxy.port}/ws?host=example.com&port=25565&server=evil.example`, { 'X-Real-IP': '203.0.113.9' })
    const { ws, received } = connection
    ws.send(Buffer.from('x'))
    await waitFor(() => received.length > 0)
    assert.equal(game.log.at(-1), '[Server thread/INFO]: Player connected from /203.0.113.9:0')
    ws.close()
    await waitForClose(connection)
  })

  it('serves WebSocket only on WS_PATH', async () => {
    for (const path of ['/', '/ws/example.com:25565', '/example.com']) {
      const result = await connect(`ws://127.0.0.1:${proxy.port}${path}`, { 'X-Real-IP': '203.0.113.7' })
      assert.equal(result.opened, false, path)
      assert.equal(result.status, 404, path)
    }
  })

  it('refuses localhost connections without X-Real-IP with a reason the player can read', async () => {
    const { code, reason } = await waitForClose(await connect(`ws://127.0.0.1:${proxy.port}/ws`))
    assert.equal(code, 4400)
    assert.match(reason, /adresu IP/)
  })

  it('limits open connections per IP', async () => {
    const headers = { 'X-Real-IP': '198.51.100.1' }
    const first = await connect(`ws://127.0.0.1:${proxy.port}/ws`, headers)
    const second = await connect(`ws://127.0.0.1:${proxy.port}/ws`, headers)
    const third = await connect(`ws://127.0.0.1:${proxy.port}/ws`, headers)
    assert.equal(first.opened, true)
    assert.equal(second.opened, true)
    const { code, reason } = await waitForClose(third)
    assert.equal(code, 4430)
    assert.match(reason, /otwartych połączeń/)
    // another player is not affected
    const other = await connect(`ws://127.0.0.1:${proxy.port}/ws`, { 'X-Real-IP': '198.51.100.2' })
    assert.equal(other.opened, true)
    for (const { ws } of [first, second, other]) ws.close()
    await Promise.all([first, second, other].map(waitForClose))
    await waitFor(() => proxy.proxy.limiter.totalOpen === 0)
  })

  it('closes on a text frame', async () => {
    const connection = await connect(`ws://127.0.0.1:${proxy.port}/ws`, { 'X-Real-IP': '203.0.113.10' })
    const { ws } = connection
    ws.send('not minecraft')
    const { code } = await waitForClose(connection)
    assert.equal(code, 1003)
  })

  it('logs one line per connection with the player IP', () => {
    const opened = proxy.events.filter(e => e.event === 'ws-open')
    assert.ok(opened.some(e => e.ip === '203.0.113.7' && e.target === `127.0.0.1:${game.port}`))
    assert.ok(proxy.events.some(e => e.event === 'ws-refused' && e.reason === 'limit-per-ip' && e.ip === '198.51.100.1'))
  })
})

describe('proxy limits and failures', () => {
  it('limits new connections per minute', async () => {
    const game = await startFakeGameServer()
    const { proxy, port } = await startProxy({ MC_SERVER_PORT: String(game.port), CONN_RATE_PER_MIN: '2' })
    const headers = { 'X-Real-IP': '198.51.100.7' }
    for (let i = 0; i < 2; i++) {
      const connection = await connect(`ws://127.0.0.1:${port}/ws`, headers)
      const { ws, opened } = connection
      assert.equal(opened, true)
      ws.close()
      await waitForClose(connection)
    }
    const refused = await connect(`ws://127.0.0.1:${port}/ws`, headers)
    const { code, reason } = await waitForClose(refused)
    assert.equal(code, 4429)
    assert.match(reason, /Spróbuj ponownie za minutę/)
    await proxy.close()
    game.server.close()
  })

  it('tells the player when the game server is down', async () => {
    const closed = net.createServer()
    await new Promise(resolve => closed.listen(0, '127.0.0.1', resolve))
    const deadPort = /** @type {net.AddressInfo} */ (closed.address()).port
    await new Promise(resolve => closed.close(resolve))
    const { proxy, port } = await startProxy({ MC_SERVER_PORT: String(deadPort) })
    const result = await connect(`ws://127.0.0.1:${port}/ws`, { 'X-Real-IP': '203.0.113.7' })
    const { code, reason } = await waitForClose(result)
    assert.equal(code, 4502)
    assert.match(reason, /niedostępny/)
    await waitFor(() => proxy.limiter.totalOpen === 0)
    await proxy.close()
  })

  it('accepts only ALLOWED_ORIGINS when set', async () => {
    const game = await startFakeGameServer()
    const { proxy, port } = await startProxy({ MC_SERVER_PORT: String(game.port), ALLOWED_ORIGINS: 'https://graj.nightland.pl' })
    const refused = await connect(`ws://127.0.0.1:${port}/ws`, { 'X-Real-IP': '203.0.113.7' }, { origin: 'https://other.example' })
    assert.equal(refused.status, 403)
    const accepted = await connect(`ws://127.0.0.1:${port}/ws`, { 'X-Real-IP': '203.0.113.7' }, { origin: 'https://graj.nightland.pl' })
    assert.equal(accepted.opened, true)
    accepted.ws.close()
    await waitForClose(accepted)
    await proxy.close()
    game.server.close()
  })

  it('sends PROXY v1 when asked', async () => {
    const game = await startFakeGameServer()
    const { proxy, port } = await startProxy({ MC_SERVER_PORT: String(game.port), PROXY_PROTOCOL: 'v1' })
    const connection = await connect(`ws://127.0.0.1:${port}/ws`, { 'X-Real-IP': '203.0.113.7' })
    const { ws, received } = connection
    ws.send(Buffer.from('x'))
    await waitFor(() => received.length > 0)
    assert.equal(game.headers.at(-1)?.version, 1)
    assert.equal(game.log.at(-1), '[Server thread/INFO]: Player connected from /203.0.113.7:0')
    ws.close()
    await waitForClose(connection)
    await proxy.close()
    game.server.close()
  })

  const externalIpv4 = Object.values(os.networkInterfaces()).flat().find(i => i && i.family === 'IPv4' && !i.internal)?.address
  it('ignores X-Real-IP from a peer that is not localhost', { skip: externalIpv4 ? false : 'no non-loopback IPv4 address on this machine' }, async () => {
    const game = await startFakeGameServer()
    const { proxy, port } = await startProxy({ MC_SERVER_PORT: String(game.port), LISTEN_HOST: externalIpv4 })
    const connection = await connect(`ws://${externalIpv4}:${port}/ws`, { 'X-Real-IP': '203.0.113.66', 'X-Forwarded-For': '203.0.113.67' }, { localAddress: externalIpv4 })
    const { ws, received, opened } = connection
    assert.equal(opened, true)
    ws.send(Buffer.from('x'))
    await waitFor(() => received.length > 0)
    assert.equal(game.log.at(-1), `[Server thread/INFO]: Player connected from /${externalIpv4}:${game.headers.at(-1)?.sourcePort}`)
    assert.doesNotMatch(game.log.at(-1) ?? '', /203\.0\.113/)
    ws.close()
    await waitForClose(connection)
    await proxy.close()
    game.server.close()
  })
})

describe('resource pack download (/rp)', () => {
  let packHost
  let packPort
  const pack = Buffer.alloc(5000, 7)
  before(async () => {
    packHost = http.createServer((req, res) => {
      if (req.url === '/pack.zip') {
        res.writeHead(200, { 'content-type': 'application/zip', 'content-length': String(pack.length) })
        res.end(pack)
      } else if (req.url === '/redirect-inside') {
        res.writeHead(302, { location: '/pack.zip' }).end()
      } else if (req.url === '/redirect-outside') {
        res.writeHead(302, { location: 'http://169.254.169.254/latest/meta-data/' }).end()
      } else {
        res.writeHead(404).end()
      }
    })
    await new Promise(resolve => packHost.listen(0, '127.0.0.1', resolve))
    packPort = /** @type {net.AddressInfo} */ (packHost.address()).port
  })
  after(() => packHost.close())

  const get = (port, url, headers = { 'X-Real-IP': '203.0.113.7' }) => fetch(`http://127.0.0.1:${port}/rp?url=${encodeURIComponent(url)}`, { headers })

  it('is off without RESOURCE_PACK_ALLOWED_HOSTS', async () => {
    const { proxy, port } = await startProxy({})
    assert.equal((await get(port, `http://127.0.0.1:${packPort}/pack.zip`)).status, 404)
    await proxy.close()
  })

  it('downloads from an allowed host, follows redirects only to allowed hosts', async () => {
    const { proxy, port } = await startProxy({ RESOURCE_PACK_ALLOWED_HOSTS: '127.0.0.1', RESOURCE_PACK_ALLOW_HTTP: 'true', RESOURCE_PACK_RATE_PER_MIN: '100' })
    const ok = await get(port, `http://127.0.0.1:${packPort}/pack.zip`)
    assert.equal(ok.status, 200)
    assert.equal(ok.headers.get('access-control-allow-origin'), '*')
    assert.deepEqual(Buffer.from(await ok.arrayBuffer()), pack)

    const redirected = await get(port, `http://127.0.0.1:${packPort}/redirect-inside`)
    assert.equal(redirected.status, 200)
    assert.equal((await redirected.arrayBuffer()).byteLength, pack.length)

    const outside = await get(port, `http://127.0.0.1:${packPort}/redirect-outside`)
    assert.equal(outside.status, 502)
    assert.match(await outside.text(), /redirect refused/)

    assert.equal((await get(port, 'http://example.com/pack.zip')).status, 403)
    assert.equal((await get(port, 'file:///etc/passwd')).status, 400)
    assert.equal((await get(port, 'not a url')).status, 400)
    await proxy.close()
  })

  it('refuses http unless allowed, and packs over the size limit', async () => {
    const { proxy, port } = await startProxy({ RESOURCE_PACK_ALLOWED_HOSTS: '127.0.0.1', RESOURCE_PACK_MAX_MB: '1' })
    assert.equal((await get(port, `http://127.0.0.1:${packPort}/pack.zip`)).status, 400)
    await proxy.close()

    const big = http.createServer((_req, res) => {
      res.writeHead(200, { 'content-length': String(2 * 1024 * 1024) })
      res.end(Buffer.alloc(2 * 1024 * 1024))
    })
    await new Promise(resolve => big.listen(0, '127.0.0.1', resolve))
    const bigPort = /** @type {net.AddressInfo} */ (big.address()).port
    const second = await startProxy({ RESOURCE_PACK_ALLOWED_HOSTS: '127.0.0.1', RESOURCE_PACK_ALLOW_HTTP: 'true', RESOURCE_PACK_MAX_MB: '1' })
    assert.equal((await get(second.port, `http://127.0.0.1:${bigPort}/x.zip`)).status, 413)
    await second.proxy.close()
    big.close()
  })
})
