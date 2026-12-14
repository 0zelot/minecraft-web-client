import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { getClientAddress } from '../src/clientAddress.js'
import { loadConfig } from '../src/config.js'
import { ConnectionLimiter } from '../src/limits.js'

const request = (remoteAddress, headers = {}, remotePort = 50_000) => /** @type {any} */ ({ socket: { remoteAddress, remotePort }, headers })

describe('getClientAddress', () => {
  it('trusts X-Real-IP from 127.0.0.1 and ::1', () => {
    for (const peer of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) {
      const address = getClientAddress(request(peer, { 'x-real-ip': '203.0.113.7' }))
      assert.deepEqual(address, { ok: true, ip: '203.0.113.7', family: 4, port: 0, viaHeader: true }, peer)
    }
  })

  it('reads an IPv6 player and X-Real-Port', () => {
    const address = getClientAddress(request('127.0.0.1', { 'x-real-ip': '2001:db8::7', 'x-real-port': '40000' }))
    assert.deepEqual(address, { ok: true, ip: '2001:db8::7', family: 6, port: 40_000, viaHeader: true })
  })

  it('ignores X-Real-IP and X-Forwarded-For from anyone else', () => {
    const address = getClientAddress(request('198.51.100.20', { 'x-real-ip': '203.0.113.7', 'x-forwarded-for': '203.0.113.8' }, 1234))
    assert.deepEqual(address, { ok: true, ip: '198.51.100.20', family: 4, port: 1234, viaHeader: false })
  })

  it('unmaps an IPv4 peer of a dual-stack socket', () => {
    assert.equal(getClientAddress(request('::ffff:198.51.100.20')).ok && getClientAddress(request('::ffff:198.51.100.20')).ip, '198.51.100.20')
  })

  it('refuses localhost without the header (nginx misconfigured) unless allowed for development', () => {
    assert.equal(getClientAddress(request('127.0.0.1')).ok, false)
    assert.deepEqual(getClientAddress(request('127.0.0.1'), { allowLoopbackWithoutHeader: true }), { ok: true, ip: '127.0.0.1', family: 4, port: 50_000, viaHeader: false })
  })

  it('refuses a header that is not exactly one address', () => {
    for (const value of ['203.0.113.7, 10.0.0.1', 'unknown', '', ['1.2.3.4', '5.6.7.8']]) {
      assert.equal(getClientAddress(request('127.0.0.1', { 'x-real-ip': value })).ok, false, JSON.stringify(value))
    }
  })
})

describe('ConnectionLimiter', () => {
  it('limits open connections per IP', () => {
    const limiter = new ConnectionLimiter({ maxPerIp: 2, ratePerMin: 100 })
    assert.equal(limiter.tryAcquire('a').ok, true)
    assert.equal(limiter.tryAcquire('a').ok, true)
    assert.deepEqual(limiter.tryAcquire('a'), { ok: false, reason: 'per-ip' })
    assert.equal(limiter.tryAcquire('b').ok, true)
    limiter.release('a')
    assert.equal(limiter.tryAcquire('a').ok, true)
  })

  it('limits new connections per minute, refused attempts included', () => {
    let now = 0
    const limiter = new ConnectionLimiter({ maxPerIp: 100, ratePerMin: 3, now: () => now })
    for (let i = 0; i < 3; i++) {
      assert.equal(limiter.tryAcquire('a').ok, true)
      limiter.release('a')
    }
    assert.deepEqual(limiter.tryAcquire('a'), { ok: false, reason: 'rate' })
    now = 30_000
    assert.deepEqual(limiter.tryAcquire('a'), { ok: false, reason: 'rate' })
    now = 90_001
    assert.equal(limiter.tryAcquire('a').ok, true)
  })

  it('limits the total and forgets idle IPs', () => {
    let now = 0
    const limiter = new ConnectionLimiter({ maxPerIp: 5, ratePerMin: 5, maxTotal: 1, now: () => now })
    assert.equal(limiter.tryAcquire('a').ok, true)
    assert.deepEqual(limiter.tryAcquire('b'), { ok: false, reason: 'total' })
    limiter.release('a')
    limiter.release('a') // a second release is ignored
    assert.equal(limiter.totalOpen, 0)
    now = 61_000
    limiter.sweep()
    assert.equal(limiter.byIp.size, 0)
  })
})

describe('loadConfig', () => {
  it('reads the defaults', () => {
    const config = loadConfig({ MC_SERVER_HOST: 'nightland.pl' })
    assert.deepEqual(config.target, { host: 'nightland.pl', port: 25_565 })
    assert.equal(config.proxyProtocol, 'v2')
    assert.equal(config.listenHost, '127.0.0.1')
    assert.deepEqual(config.resourcePacks.allowedHosts, [])
  })

  it('dials MC_BACKEND_* when set', () => {
    const config = loadConfig({ MC_SERVER_HOST: 'nightland.pl', MC_SERVER_PORT: '25565', MC_BACKEND_HOST: '127.0.0.1', MC_BACKEND_PORT: '25566' })
    assert.deepEqual(config.target, { host: '127.0.0.1', port: 25_566 })
  })

  it('reads limits and lists', () => {
    const config = loadConfig({
      MC_SERVER_HOST: 'x',
      MAX_CONN_PER_IP: '2',
      CONN_RATE_PER_MIN: '7',
      RESOURCE_PACK_ALLOWED_HOSTS: 'Cdn.Nightland.pl, download.mc-packs.net',
      ALLOWED_ORIGINS: 'https://graj.nightland.pl',
    })
    assert.equal(config.maxConnPerIp, 2)
    assert.equal(config.connRatePerMin, 7)
    assert.deepEqual(config.resourcePacks.allowedHosts, ['cdn.nightland.pl', 'download.mc-packs.net'])
    assert.deepEqual(config.allowedOrigins, ['https://graj.nightland.pl'])
  })

  it('refuses bad values', () => {
    assert.throws(() => loadConfig({}), /MC_SERVER_HOST/)
    assert.throws(() => loadConfig({ MC_SERVER_HOST: 'x', MC_SERVER_PORT: '0' }), /MC_SERVER_PORT/)
    assert.throws(() => loadConfig({ MC_SERVER_HOST: 'x', MAX_CONN_PER_IP: 'many' }), /MAX_CONN_PER_IP/)
    assert.throws(() => loadConfig({ MC_SERVER_HOST: 'x', PROXY_PROTOCOL: 'v3' }), /PROXY_PROTOCOL/)
  })
})
