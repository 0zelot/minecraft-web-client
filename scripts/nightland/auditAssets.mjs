#!/usr/bin/env node
// Audit of the build's media: see scripts/nightland/assetAudit.mjs and docs/assets.md.
//
//   node scripts/nightland/auditAssets.mjs [--dist dist] [--manifest assets-manifest.json]
//        [--report-only] [--all] [--json report.json] [--missing missing.json]
//
// Exit code 1 when there is any violation (unless --report-only).

import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { auditBuild, collectReferenceHashes, formatReport, loadManifest } from './assetAudit.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const require = createRequire(path.join(root, 'package.json'))

const args = process.argv.slice(2)
const flag = (name) => args.includes(name)
const option = (name, fallback) => {
  const i = args.indexOf(name)
  return i === -1 ? fallback : args[i + 1]
}

const distDir = path.resolve(root, option('--dist', 'dist'))
const manifestPath = path.resolve(root, option('--manifest', 'assets-manifest.json'))

if (!fs.existsSync(distDir)) {
  console.error(`No build directory: ${distDir}. Run pnpm build first.`)
  process.exit(2)
}

const manifest = fs.existsSync(manifestPath) ? loadManifest(manifestPath) : { assets: [] }
const forbidden = JSON.parse(fs.readFileSync(path.join(root, 'scripts/nightland/data/forbiddenAssetHashes.json'), 'utf8')).files

/**
 * Packages that ship the game's own graphics. Every image in them counts as Mojang's, so none may reach the build.
 * @dimaka/interface (touch controls) carries screenshots of the game's chest GUI in its sources.
 */
const REFERENCE_PACKAGES = ['mc-assets', 'minecraft-renderer', 'minecraft-inventory', '@dimaka/interface']
const sources = []
for (const name of REFERENCE_PACKAGES) {
  try {
    sources.push({ dir: path.dirname(require.resolve(`${name}/package.json`)), label: name })
  } catch {
    console.warn(`Note: package ${name} not found, it is skipped as a reference.`)
  }
}

let sharp
try {
  sharp = require('sharp')
} catch {
  console.warn('Note: sharp is missing, only the bytes of the files are compared, not the pixels.')
}

const started = Date.now()
const reference = await collectReferenceHashes(sources, { sharp })
const result = await auditBuild({ distDir, manifest, reference, forbidden, sharp, rootDir: root })

console.log(formatReport(result, { limit: flag('--all') ? Infinity : 25 }))
console.log(`\n(reference: ${reference.bytesHashes.size} files of ${sources.map(s => s.label).join(', ')} + ${forbidden.length} of the upstream list; ${((Date.now() - started) / 1000).toFixed(1)} s)`)

const jsonOut = option('--json')
if (jsonOut) {
  fs.writeFileSync(jsonOut, JSON.stringify({
    violations: result.violations,
    itemCount: result.itemCount,
    unused: result.unused.map(e => e.sha256),
  }, null, 2))
}

const missingOut = option('--missing')
if (missingOut) {
  // skeleton entries for the unlisted media, to be filled in by hand (license "TODO" fails the audit on purpose)
  const skeleton = result.violations.filter(v => v.kind === 'unlisted').map(v => ({
    sha256: v.sha256,
    name: v.where,
    source: 'TODO',
    author: 'TODO',
    license: 'TODO',
  }))
  fs.writeFileSync(missingOut, JSON.stringify(skeleton, null, 2))
  console.log(`Skeletons of ${skeleton.length} missing entries: ${missingOut}`)
}

if (result.violations.length && !flag('--report-only')) process.exit(1)
