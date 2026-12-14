#!/usr/bin/env node
// Builds the client's config.json from a base file and the MC_* / WS_* / AUTH_MODE / RESOURCE_PACK_PROXY_URL environment variables.
// Used at build time (rsbuild.config.ts) and when the nginx container starts (deploy/client/entrypoint.sh),
// so one image serves any server: change .env and restart, no rebuild.
//
//   node scripts/nightland/writeConfig.mjs <base config.json> <output config.json>
import fs from 'fs'

const ENV_MAP = {
  MC_VERSION: ['version', String],
  MC_SERVER_HOST: ['host', String],
  MC_SERVER_PORT: ['port', Number],
  WS_PROXY_URL: ['wsProxyUrl', String],
  AUTH_MODE: ['authMode', String],
  // the proxy's /rp endpoint, used when a pack host sends no CORS headers; "off": never
  RESOURCE_PACK_PROXY_URL: ['resourcePackProxyUrl', value => (value === 'off' ? '' : value)],
}

const SUPPORTED_AUTH_MODES = ['offline']

/** @param {Record<string, any>} baseConfig @param {Record<string, string | undefined>} env */
export const applyEnvToConfig = (baseConfig, env) => {
  const config = structuredClone(baseConfig)
  config.server = { ...config.server }
  for (const [envName, [key, convert]] of Object.entries(ENV_MAP)) {
    const value = env[envName]
    if (value === undefined || value === '') continue
    config.server[key] = convert(value)
  }
  const { server } = config
  const problems = []
  if (!server.version) problems.push('MC_VERSION is not set')
  if (!server.host) problems.push('MC_SERVER_HOST is not set')
  if (!Number.isInteger(server.port) || server.port < 1 || server.port > 65_535) problems.push(`MC_SERVER_PORT is not a port: ${server.port}`)
  if (!server.wsProxyUrl || !/^(wss?:\/\/|\/)/.test(server.wsProxyUrl)) problems.push(`WS_PROXY_URL must start with ws://, wss:// or /: ${server.wsProxyUrl}`)
  if (!SUPPORTED_AUTH_MODES.includes(server.authMode)) problems.push(`AUTH_MODE must be one of ${SUPPORTED_AUTH_MODES.join(', ')}: ${server.authMode}`)
  if (server.resourcePackProxyUrl && !/^(https?:\/\/|\/)/.test(server.resourcePackProxyUrl)) problems.push(`RESOURCE_PACK_PROXY_URL must start with https://, http:// or / (or be "off"): ${server.resourcePackProxyUrl}`)
  if (problems.length) throw new Error(`Invalid client configuration:\n- ${problems.join('\n- ')}`)
  return config
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${fs.realpathSync(process.argv[1])}`).href
if (isMain) {
  const [input, output] = process.argv.slice(2)
  if (!input || !output) {
    console.error('usage: writeConfig.mjs <base config.json> <output config.json>')
    process.exit(2)
  }
  try {
    const config = applyEnvToConfig(JSON.parse(fs.readFileSync(input, 'utf8')), process.env)
    fs.writeFileSync(output, JSON.stringify(config, undefined, 2))
    console.log(`config.json: ${config.server.host}:${config.server.port} (${config.server.version}) via ${config.server.wsProxyUrl}`)
  } catch (err) {
    console.error(err.message)
    process.exit(1)
  }
}
