#!/usr/bin/env node
import { loadConfig } from './config.js'
import { createProxyServer } from './server.js'

let config
try {
  config = loadConfig(process.env)
} catch (err) {
  console.error(`Invalid proxy configuration: ${/** @type {Error} */ (err).message}`)
  process.exit(1)
}

if (config.proxyProtocol === 'none') {
  console.warn('WARNING: PROXY_PROTOCOL=none, the game server sees the address of the proxy instead of the player. For tests only.')
}
if (config.allowLoopbackWithoutRealIp) {
  console.warn('WARNING: ALLOW_LOOPBACK_WITHOUT_REAL_IP=true, connections from localhost without X-Real-IP are accepted as 127.0.0.1. For local development only.')
}

const proxy = createProxyServer(config)
const { host, port } = await proxy.listen()
console.log(`NightLand WS proxy: ws://${host}:${port}${config.wsPath} -> ${config.target.host}:${config.target.port} (PROXY protocol: ${config.proxyProtocol})`)
console.log(`limits: ${config.maxConnPerIp} open / ${config.connRatePerMin} new per minute per IP${config.maxConnections ? `, ${config.maxConnections} total` : ''}`)
console.log(config.resourcePacks.allowedHosts.length
  ? `resource packs: /rp from ${config.resourcePacks.allowedHosts.join(', ')}`
  : 'resource packs: /rp off (RESOURCE_PACK_ALLOWED_HOSTS empty)')

const shutdown = async (signal) => {
  console.log(`${signal}: closing`)
  await proxy.close()
  process.exit(0)
}
process.on('SIGTERM', () => void shutdown('SIGTERM'))
process.on('SIGINT', () => void shutdown('SIGINT'))
