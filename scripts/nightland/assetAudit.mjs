// Audit of the media inside a build: every image, font and sound that ends up in dist (as a file, as a data: URL, as a
// base64 string, or inside a gzip+base64 payload) has to be listed in assets-manifest.json with its source and an open
// license, and none of them may be a file shipped by the game-asset packages (mc-assets, minecraft-renderer,
// minecraft-inventory) or one of the upstream Mojang-derived files listed in data/forbiddenAssetHashes.json.
// Text is checked too: Mojang download hosts and fingerprints of the game's own texts must not appear.
//
// Pure functions only; the CLI is scripts/nightland/auditAssets.mjs.

import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'

/** Hosts the game itself downloads its assets and versions from. Any reference to them fails the audit. */
export const FORBIDDEN_HOSTS = [
  'resources.download.minecraft.net',
  'piston-data.mojang.com',
  'piston-meta.mojang.com',
  'launchermeta.mojang.com',
  'launcher.mojang.com',
]

/**
 * Short, distinctive pieces of text written by Mojang for the game (its translation file, splash texts, title screen).
 * Finding one means the game's own text was bundled.
 */
export const MOJANG_TEXT_FINGERPRINTS = [
  { text: 'was squashed by a falling anvil', what: 'translation file of the game (en_us.json)' },
  { text: 'Unknown or incomplete command, see below for error', what: 'translation file of the game (en_us.json)' },
  { text: 'Ceci n\'est pas une pipe!', what: 'splash texts of the game (splashes.txt)' },
  { text: 'As seen on TV!', what: 'splash texts of the game (splashes.txt)' },
  { text: 'Copyright Mojang', what: 'title screen text of the game' },
]

/** Licenses an asset in the manifest may have (SPDX ids, plus NightLand's own graphics). */
export const ALLOWED_LICENSES = new Set([
  'CC0-1.0',
  'CC-BY-3.0',
  'CC-BY-4.0',
  'CC-BY-SA-3.0',
  'CC-BY-SA-4.0',
  'OFL-1.1',
  'MIT',
  'Apache-2.0',
  'LicenseRef-NightLand',
])

const MEDIA_EXTENSIONS = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'ico', 'svg',
  'ttf', 'otf', 'woff', 'woff2', 'eot',
  'mp3', 'ogg', 'oga', 'wav', 'flac', 'm4a', 'aac', 'opus', 'webm', 'mp4',
])
const TEXT_EXTENSIONS = new Set(['js', 'mjs', 'cjs', 'css', 'html', 'htm', 'json', 'map', 'txt', 'mcmeta', 'webmanifest', 'xml'])

export const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex')

const startsWith = (buffer, bytes, offset = 0) => buffer.length >= offset + bytes.length && bytes.every((b, i) => buffer[offset + i] === b)
const ascii = (buffer, start, end) => buffer.subarray(start, end).toString('latin1')

/** Recognises a media file by its first bytes. Returns a short type name, or null when the bytes are not media. */
export function detectMediaType (buffer) {
  if (startsWith(buffer, [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])) return 'png'
  if (startsWith(buffer, [0xFF, 0xD8, 0xFF])) return 'jpeg'
  if (ascii(buffer, 0, 6) === 'GIF87a' || ascii(buffer, 0, 6) === 'GIF89a') return 'gif'
  if (ascii(buffer, 0, 4) === 'RIFF') {
    const kind = ascii(buffer, 8, 12)
    if (kind === 'WEBP') return 'webp'
    if (kind === 'WAVE') return 'wav'
    return 'riff'
  }
  if (ascii(buffer, 0, 4) === 'OggS') return 'ogg'
  if (ascii(buffer, 0, 4) === 'fLaC') return 'flac'
  if (ascii(buffer, 0, 3) === 'ID3' || (buffer.length > 2 && buffer[0] === 0xFF && (buffer[1] & 0xE0) === 0xE0 && (buffer[1] & 0x06) !== 0)) return 'mp3'
  if (ascii(buffer, 0, 4) === 'wOFF') return 'woff'
  if (ascii(buffer, 0, 4) === 'wOF2') return 'woff2'
  if (startsWith(buffer, [0x00, 0x01, 0x00, 0x00]) && buffer.length > 12) return 'ttf'
  if (ascii(buffer, 0, 4) === 'OTTO') return 'otf'
  if (ascii(buffer, 0, 4) === 'true' || ascii(buffer, 0, 4) === 'ttcf') return 'ttf'
  if (startsWith(buffer, [0x00, 0x00, 0x01, 0x00]) && buffer.length > 6) return 'ico'
  if (ascii(buffer, 4, 8) === 'ftyp') return 'mp4'
  if (startsWith(buffer, [0x1A, 0x45, 0xDF, 0xA3])) return 'webm'
  const head = ascii(buffer, 0, 512).trimStart().toLowerCase()
  if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) return 'svg'
  return null
}

const isMediaMime = (mime) => /^(image|font|audio|video)\//.test(mime) || mime.includes('font')

const BASE64_RUN = /[A-Za-z0-9+/]{24,}={0,2}/y
const MIN_BASE64_MEDIA = 24

/**
 * Finds media embedded in text: `data:` URLs (base64 or percent-encoded), and bare base64 string literals whose bytes
 * are a media file. Also returns gzip payloads (base64 strings starting with the gzip magic) decompressed, so that the
 * caller can scan them as text in turn.
 */
export function extractEmbedded (text) {
  const media = []
  const gzipTexts = []
  const seenOffsets = new Set()

  const dataUrl = /data:([a-z]+\/[a-z0-9.+-]+)?((?:;[a-z0-9-]+(?:=[^;,"'`)\s]*)?)*?),/gi
  let match
  while ((match = dataUrl.exec(text))) {
    const mime = (match[1] || 'text/plain').toLowerCase()
    const params = (match[2] || '').toLowerCase()
    const start = match.index + match[0].length
    if (params.includes(';base64')) {
      BASE64_RUN.lastIndex = start
      const run = BASE64_RUN.exec(text)
      if (!run) continue
      seenOffsets.add(start)
      dataUrl.lastIndex = start + run[0].length
      const bytes = Buffer.from(run[0], 'base64')
      const type = detectMediaType(bytes)
      // source maps, wasm, json and the like are not media; anything declared or recognised as media is
      if (!type && !isMediaMime(mime)) continue
      media.push({ kind: 'data-url', mime, type: type ?? mime, bytes, offset: match.index })
    } else if (isMediaMime(mime)) {
      // percent-encoded or raw (svg): up to the closing quote / paren / whitespace
      const end = text.slice(start).search(/["'`)\s]/)
      const raw = end === -1 ? text.slice(start) : text.slice(start, start + end)
      let decoded = raw
      try {
        decoded = decodeURIComponent(raw)
      } catch {}
      const bytes = Buffer.from(decoded, 'utf8')
      media.push({ kind: 'data-url', mime, type: detectMediaType(bytes) ?? mime, bytes, offset: match.index })
    }
  }

  // bare base64 string literals: '"iVBOR...' etc. Only runs that start right after a quote are considered, or that are the
  // whole content of an element (`<script data-gz>H4sI…</script>`: the gzipped scripts of the single file build).
  const literal = /["'`>]([A-Za-z0-9+/]{24,}={0,2})(?=["'`<])/g
  while ((match = literal.exec(text))) {
    const start = match.index + 1
    if (seenOffsets.has(start)) continue
    const run = match[1]
    if (run.length < MIN_BASE64_MEDIA || run.length % 4 === 1) continue
    // cheap check on the first bytes before decoding megabytes
    const head = Buffer.from(run.slice(0, 32), 'base64')
    if (head[0] === 0x1F && head[1] === 0x8B) {
      try {
        gzipTexts.push({ offset: match.index, text: gunzipSync(Buffer.from(run, 'base64')).toString('utf8') })
      } catch {}
      continue
    }
    const headType = detectMediaType(head)
    if (!headType || headType === 'mp3' || headType === 'ttf' || headType === 'ico') {
      // weak magics (frame sync / zero bytes) only count when the whole run decodes to a plausible file
      if (!headType) continue
      const bytes = Buffer.from(run, 'base64')
      if (bytes.length < 256) continue
      media.push({ kind: 'base64', mime: null, type: headType, bytes, offset: match.index, weak: true })
      continue
    }
    media.push({ kind: 'base64', mime: null, type: headType, bytes: Buffer.from(run, 'base64'), offset: match.index })
  }

  return { media, gzipTexts }
}

export function findForbiddenHosts (text) {
  const found = []
  for (const host of FORBIDDEN_HOSTS) {
    if (text.includes(host)) found.push(host)
  }
  return found
}

export function findMojangText (text) {
  return MOJANG_TEXT_FINGERPRINTS.filter(({ text: needle }) => text.includes(needle))
}

const extensionOf = (file) => path.extname(file).slice(1).toLowerCase()

export function walkFiles (dir) {
  const out = []
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.isFile()) out.push(full)
    }
  }
  walk(dir)
  return out.sort()
}

/**
 * Collects every media item of a directory tree: media files (by extension or by content), and everything embedded in
 * text files (recursively through gzip payloads). Text problems (hosts, Mojang text) are collected too.
 */
export function collectMedia (dir, { maxGzipDepth = 2 } = {}) {
  const items = []
  const textProblems = []

  const scanText = (text, where, depth) => {
    for (const host of findForbiddenHosts(text)) textProblems.push({ where, kind: 'host', detail: host })
    for (const fp of findMojangText(text)) textProblems.push({ where, kind: 'mojang-text', detail: `${fp.what}: "${fp.text}"` })
    const { media, gzipTexts } = extractEmbedded(text)
    for (const m of media) items.push({ where: `${where} (${m.kind === 'data-url' ? `data:${m.mime}` : 'base64'} @${m.offset})`, type: m.type, bytes: m.bytes, embedded: true, weak: !!m.weak })
    if (depth < maxGzipDepth) {
      for (const gz of gzipTexts) scanText(gz.text, `${where} (gzip @${gz.offset})`, depth + 1)
    }
  }

  for (const file of walkFiles(dir)) {
    const rel = path.relative(dir, file).split(path.sep).join('/')
    const ext = extensionOf(file)
    const bytes = fs.readFileSync(file)
    if (TEXT_EXTENSIONS.has(ext)) {
      scanText(bytes.toString('utf8'), rel, 0)
      continue
    }
    const type = detectMediaType(bytes)
    if (MEDIA_EXTENSIONS.has(ext) || (type && ext !== 'wasm' && ext !== 'bin')) {
      items.push({ where: rel, type: type ?? ext, bytes, embedded: false })
    }
  }
  return { items, textProblems }
}

/** Decoded pixels of an image (RGBA plus size), hashed. The same picture re-encoded gives the same hash. */
export async function pixelHash (bytes, sharp) {
  return (await pixelInfo(bytes, sharp))?.hash ?? null
}

/** hash of the decoded pixels, and whether the picture is one flat colour (nothing in it to protect: fully transparent etc.) */
export async function pixelInfo (bytes, sharp) {
  try {
    const { data, info } = await sharp(bytes, { failOn: 'none' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    let flat = true
    for (let i = 4; i < data.length; i += 4) {
      if (data[i] !== data[0] || data[i + 1] !== data[1] || data[i + 2] !== data[2] || data[i + 3] !== data[3]) {
        // fully transparent pixels count as equal whatever their colour channels
        if (!(data[i + 3] === 0 && data[3] === 0)) {
          flat = false
          break
        }
      }
    }
    return { hash: sha256(Buffer.concat([Buffer.from(`${info.width}x${info.height}:`), data])), flat }
  } catch {
    return null
  }
}

const PIXEL_TYPES = new Set(['png', 'gif', 'webp', 'jpeg'])

/**
 * Hashes of everything a reference (forbidden) source contains: media files by bytes and by decoded pixels, and media
 * embedded in its text files. `origin` is a label used in the report.
 */
export async function collectReferenceHashes (sources, { sharp } = {}) {
  const bytesHashes = new Map()
  const pixelHashes = new Map()
  const add = async (bytes, type, origin) => {
    const hash = sha256(bytes)
    if (!bytesHashes.has(hash)) bytesHashes.set(hash, origin)
    if (sharp && PIXEL_TYPES.has(type)) {
      // a flat picture (one colour, e.g. fully transparent) has nothing of the game in it: same pixels elsewhere are no copy
      const px = await pixelInfo(bytes, sharp)
      if (px && !px.flat && !pixelHashes.has(px.hash)) pixelHashes.set(px.hash, origin)
    }
  }
  for (const { dir, label } of sources) {
    if (!fs.existsSync(dir)) continue
    for (const file of walkFiles(dir)) {
      const rel = path.relative(dir, file).split(path.sep).join('/')
      if (rel.startsWith('node_modules/')) continue
      const ext = extensionOf(file)
      const bytes = fs.readFileSync(file)
      if (['js', 'ts', 'tsx', 'json', 'css', 'mjs'].includes(ext)) {
        for (const m of extractEmbedded(bytes.toString('utf8')).media) {
          if (!m.weak) await add(m.bytes, m.type, `${label}/${rel} (osadzony)`)
        }
        continue
      }
      const type = detectMediaType(bytes)
      if (type && ext !== 'wasm') await add(bytes, type, `${label}/${rel}`)
    }
  }
  return { bytesHashes, pixelHashes }
}

/**
 * Reads a manifest and the manifests it includes (`"include": ["assets/open/manifest.json"]`, paths relative to it):
 * one list of assets.
 */
export function loadManifest (file, seen = new Set()) {
  const resolved = path.resolve(file)
  if (seen.has(resolved)) return { assets: [] }
  seen.add(resolved)
  const manifest = JSON.parse(fs.readFileSync(resolved, 'utf8'))
  const assets = [...manifest.assets ?? []]
  for (const included of manifest.include ?? []) {
    assets.push(...loadManifest(path.resolve(path.dirname(resolved), included), seen).assets)
  }
  return { ...manifest, assets }
}

/** Problems of the manifest itself (fields, licenses, duplicates). */
export function validateManifest (manifest) {
  const problems = []
  if (!manifest || !Array.isArray(manifest.assets)) return ['assets-manifest.json: no "assets" array']
  const seen = new Set()
  manifest.assets.forEach((entry, i) => {
    const at = `assets[${i}]${entry?.name ? ` (${entry.name})` : ''}`
    if (!entry || typeof entry !== 'object') {
      problems.push(`${at}: the entry is not an object`)
      return
    }
    if (!/^[0-9a-f]{64}$/.test(entry.sha256 ?? '')) problems.push(`${at}: no valid "sha256"`)
    else if (seen.has(entry.sha256)) problems.push(`${at}: duplicate sha256`)
    else seen.add(entry.sha256)
    for (const field of ['name', 'source', 'author', 'license']) {
      if (typeof entry[field] !== 'string' || !entry[field].trim()) problems.push(`${at}: no "${field}" field`)
    }
    if (entry.license && !ALLOWED_LICENSES.has(entry.license)) {
      problems.push(`${at}: license "${entry.license}" is not one of the allowed (${[...ALLOWED_LICENSES].join(', ')})`)
    }
    if (entry.parts !== undefined && typeof entry.parts !== 'string') problems.push(`${at}: "parts" must be the path of the file with the attribution of the parts`)
    if (entry.notFromGame !== undefined && (typeof entry.notFromGame !== 'string' || !entry.notFromGame.trim())) problems.push(`${at}: "notFromGame" must explain where the file really comes from`)
  })
  return problems
}

/**
 * The whole audit. Returns the list of violations (empty = pass) and some numbers for the report.
 * `reference` comes from collectReferenceHashes, `forbidden` is the `files` list of data/forbiddenAssetHashes.json.
 */
export async function auditBuild ({ distDir, manifest, reference, forbidden = [], sharp, rootDir }) {
  const violations = []
  for (const problem of validateManifest(manifest)) violations.push({ kind: 'manifest', where: 'assets-manifest.json', detail: problem })

  const listed = new Map((manifest?.assets ?? []).map(entry => [entry.sha256, entry]))
  const forbiddenByHash = new Map(forbidden.map(entry => [entry.sha256, entry]))
  const { items, textProblems } = collectMedia(distDir)

  for (const problem of textProblems) violations.push(problem)

  const usedHashes = new Set()
  const seenItems = new Set()
  for (const item of items) {
    const hash = sha256(item.bytes)
    usedHashes.add(hash)
    const key = `${hash}|${item.where.replace(/ \(.*$/, '')}`
    if (seenItems.has(key)) continue
    seenItems.add(key)

    const bad = forbiddenByHash.get(hash)
    if (bad) {
      violations.push({ kind: 'mojang', where: item.where, detail: `${bad.what} (${bad.name})`, sha256: hash })
      continue
    }
    // a third-party file that the asset packages also carry (e.g. the lil-gui icon font inside the renderer), checked by
    // hand: the manifest says where it really comes from
    const reviewed = listed.get(hash)?.notFromGame
    const refOrigin = reviewed ? undefined : reference?.bytesHashes.get(hash)
    if (refOrigin) {
      violations.push({ kind: 'mojang', where: item.where, detail: `identical to ${refOrigin}`, sha256: hash })
      continue
    }
    if (!reviewed && sharp && reference?.pixelHashes.size && PIXEL_TYPES.has(item.type)) {
      const px = await pixelHash(item.bytes, sharp)
      const pxOrigin = px && reference.pixelHashes.get(px)
      if (pxOrigin) {
        violations.push({ kind: 'mojang', where: item.where, detail: `same pixels as ${pxOrigin}`, sha256: hash })
        continue
      }
    }
    const entry = listed.get(hash)
    if (!entry) {
      if (item.weak) continue // a base64 literal that only looks like media by a weak magic: not proven to be media
      violations.push({ kind: 'unlisted', where: item.where, detail: `${item.type}, ${item.bytes.length} B, not in assets-manifest.json`, sha256: hash })
      continue
    }
    if (entry.parts && rootDir) {
      const partsFile = path.join(rootDir, entry.parts)
      if (!fs.existsSync(partsFile)) violations.push({ kind: 'manifest', where: item.where, detail: `missing attribution file of the parts ${entry.parts}` })
    }
  }

  const unused = (manifest?.assets ?? []).filter(entry => !usedHashes.has(entry.sha256))
  return { violations, itemCount: items.length, unused }
}

const KIND_LABELS = {
  manifest: 'Manifest error',
  host: 'Address of Mojang servers',
  'mojang-text': 'Text of the game',
  mojang: 'Asset of the game',
  unlisted: 'Asset not in the manifest',
}

export function formatReport ({ violations, itemCount, unused }, { limit = Infinity } = {}) {
  const lines = []
  lines.push(`Assets checked: ${itemCount}`)
  if (!violations.length) {
    lines.push('Asset audit: OK, no violations.')
  } else {
    const byKind = new Map()
    for (const v of violations) {
      if (!byKind.has(v.kind)) byKind.set(v.kind, [])
      byKind.get(v.kind).push(v)
    }
    lines.push(`Asset audit: ${violations.length} violations.`)
    for (const [kind, list] of byKind) {
      lines.push('', `${KIND_LABELS[kind] ?? kind} (${list.length}):`)
      for (const v of list.slice(0, limit)) lines.push(`  ${v.where}: ${v.detail}`)
      if (list.length > limit) lines.push(`  … and ${list.length - limit} more (--all shows all)`)
    }
  }
  if (unused.length) {
    lines.push('', `Note: ${unused.length} manifest entries are not in the build:`)
    for (const entry of unused.slice(0, limit)) lines.push(`  ${entry.name} (${entry.sha256.slice(0, 12)}…)`)
  }
  return lines.join('\n')
}
