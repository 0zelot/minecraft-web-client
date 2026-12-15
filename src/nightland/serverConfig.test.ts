import { describe, expect, it, vi } from 'vitest'
import { applyEnvToConfig } from '../../scripts/nightland/writeConfig.mjs'
import { parseServerTarget, resolveWsProxyUrl } from './serverConfig'

vi.mock('../globalState', () => ({ miscUiState: { appConfig: null } }))

const baseConfig = {
  server: { version: '26.1', host: 'nightland.pl', port: 25_565, wsProxyUrl: '/ws', authMode: 'offline' },
  pauseLinks: [],
}

describe('resolveWsProxyUrl', () => {
  it('resolves a path against the page, wss on https', () => {
    expect(resolveWsProxyUrl('/ws', { protocol: 'https:', host: 'graj.nightland.pl' })).toBe('wss://graj.nightland.pl/ws')
  })

  it('uses ws on http (local dev)', () => {
    expect(resolveWsProxyUrl('/ws', { protocol: 'http:', host: 'localhost:3000' })).toBe('ws://localhost:3000/ws')
  })

  it('keeps full ws(s) URLs', () => {
    expect(resolveWsProxyUrl('wss://proxy.example/ws', { protocol: 'https:', host: 'x' })).toBe('wss://proxy.example/ws')
  })

  it('rejects anything else', () => {
    expect(() => resolveWsProxyUrl('https://proxy.example', { protocol: 'https:', host: 'x' })).toThrow(/WS_PROXY_URL/)
  })
})

describe('parseServerTarget', () => {
  it('reads the server section', () => {
    expect(parseServerTarget(baseConfig)).toEqual({ ...baseConfig.server, resourcePackProxyUrl: '' })
  })

  it('takes the resource pack proxy URL (a path or http(s)) and refuses anything else', () => {
    expect(parseServerTarget({ server: { ...baseConfig.server, resourcePackProxyUrl: '/rp' } }).resourcePackProxyUrl).toBe('/rp')
    // eslint-disable-next-line no-script-url -- the test checks that such a URL is refused
    expect(() => parseServerTarget({ server: { ...baseConfig.server, resourcePackProxyUrl: 'javascript:x' } })).toThrow(/RESOURCE_PACK_PROXY_URL/)
  })

  it('accepts the port as a string', () => {
    expect(parseServerTarget({ server: { ...baseConfig.server, port: '25566' } }).port).toBe(25_566)
  })

  it('fails with a Polish message when the section is missing', () => {
    expect(() => parseServerTarget({})).toThrow(/Brak sekcji "server"/)
    expect(() => parseServerTarget(null)).toThrow(/Brak sekcji "server"/)
  })

  it('rejects a bad port and an unsupported auth mode', () => {
    expect(() => parseServerTarget({ server: { ...baseConfig.server, port: 70_000 } })).toThrow(/MC_SERVER_PORT/)
    expect(() => parseServerTarget({ server: { ...baseConfig.server, authMode: 'microsoft' } })).toThrow(/AUTH_MODE/)
  })
})

describe('writeConfig: applyEnvToConfig', () => {
  it('overrides the server section from env and keeps the rest', () => {
    const config = applyEnvToConfig(baseConfig, {
      MC_VERSION: '1.21.8',
      MC_SERVER_HOST: '127.0.0.1',
      MC_SERVER_PORT: '25566',
      WS_PROXY_URL: 'wss://graj.example/ws',
      AUTH_MODE: 'offline',
    })
    expect(config.server).toEqual({ version: '1.21.8', host: '127.0.0.1', port: 25_566, wsProxyUrl: 'wss://graj.example/ws', authMode: 'offline' })
    expect(config.pauseLinks).toEqual([])
    expect(baseConfig.server.host).toBe('nightland.pl')
  })

  it('ignores empty variables', () => {
    expect(applyEnvToConfig(baseConfig, { MC_SERVER_HOST: '' }).server.host).toBe('nightland.pl')
  })

  it('sets or turns off the resource pack proxy URL', () => {
    expect(applyEnvToConfig(baseConfig, { RESOURCE_PACK_PROXY_URL: 'https://graj.example/rp' }).server.resourcePackProxyUrl).toBe('https://graj.example/rp')
    expect(applyEnvToConfig({ server: { ...baseConfig.server, resourcePackProxyUrl: '/rp' } }, { RESOURCE_PACK_PROXY_URL: 'off' }).server.resourcePackProxyUrl).toBe('')
    expect(() => applyEnvToConfig(baseConfig, { RESOURCE_PACK_PROXY_URL: 'ftp://x' })).toThrow(/RESOURCE_PACK_PROXY_URL/)
  })

  it('refuses a config the client could not use', () => {
    expect(() => applyEnvToConfig(baseConfig, { MC_SERVER_PORT: 'abc' })).toThrow(/MC_SERVER_PORT/)
    expect(() => applyEnvToConfig(baseConfig, { WS_PROXY_URL: 'http://x' })).toThrow(/WS_PROXY_URL/)
    expect(() => applyEnvToConfig(baseConfig, { AUTH_MODE: 'microsoft' })).toThrow(/AUTH_MODE/)
  })
})
