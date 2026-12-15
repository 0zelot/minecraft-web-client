// Index of the game's images shipped by the asset packages (mc-assets, minecraft-renderer, minecraft-inventory,
// @dimaka/interface). Used to recognise them in a build (by bytes or by decoded pixels) and to know what each one is
// (its canonical key, a path in mc-assets whenever one has the same pixels), so that a replacement can be made and found.
// The game's pixels are only ever compared against, never copied into an output.

import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { extractEmbedded, sha256, walkFiles, detectMediaType } from '../assetAudit.mjs'
import { decode } from './image.mjs'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const require = createRequire(path.join(ROOT, 'package.json'))

export const REFERENCE_PACKAGES = ['mc-assets', 'minecraft-renderer', 'minecraft-inventory', '@dimaka/interface']

export const packageDir = (name) => path.dirname(require.resolve(`${name}/package.json`))

/** lower = preferred as the canonical name of a picture found in several places */
const keyPriority = (key) => {
  if (key.startsWith('mc-assets/dist/other-textures/latest/')) return 0
  if (key.startsWith('mc-assets/dist/other-textures/')) return 1
  if (key.startsWith('mc-assets/')) return 2
  if (key.startsWith('minecraft-renderer/src/') && !key.includes('#')) return 3
  if (key.startsWith('minecraft-renderer/src/')) return 4
  if (key.startsWith('minecraft-inventory/')) return 5
  return 6
}

/** one colour over the whole picture (fully transparent pixels count as equal) */
export function isFlat (image) {
  const d = image.data
  for (let i = 4; i < d.length; i += 4) {
    if (d[i + 3] === 0 && d[3] === 0) continue
    if (d[i] !== d[0] || d[i + 1] !== d[1] || d[i + 2] !== d[2] || d[i + 3] !== d[3]) return false
  }
  return true
}

const pixelKey = (image) => sha256(Buffer.concat([Buffer.from(`${image.width}x${image.height}:`), image.data]))

/** data: URLs inside a JSON document, keyed by their JSON path */
function embeddedInJson (text) {
  let json
  try {
    json = JSON.parse(text)
  } catch {
    return null
  }
  const out = []
  const visit = (value, pathParts) => {
    if (typeof value === 'string') {
      if (value.startsWith('data:image/')) {
        const media = extractEmbedded(`"${value}"`).media[0]
        if (media) out.push({ name: pathParts.join('.'), path: pathParts, bytes: media.bytes })
      }
    } else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) visit(v, [...pathParts, k])
    }
  }
  visit(json, [])
  return out
}

/**
 * @returns {Promise<{ entries: Map<string, {key: string, width: number, height: number, bytesHash: string, pixelHash: string, file?: string, json?: {file: string, name: string, path: string[]}}>, byBytes: Map<string, string>, byPixels: Map<string, string>, flat: Set<string>}>}
 *   entries by canonical key; byBytes / byPixels: hash -> canonical key
 */
export async function buildReferenceIndex ({ packages = REFERENCE_PACKAGES } = {}) {
  /** pixel hash -> all occurrences */
  const groups = new Map()
  const byBytesRaw = new Map()
  /** pixel hashes of flat pictures (one colour, e.g. fully transparent): nothing of the game in them */
  const flat = new Set()

  const add = async (key, bytes, extra) => {
    const type = detectMediaType(bytes)
    if (!type || !['png', 'gif', 'webp', 'jpeg'].includes(type)) return
    let image
    try {
      image = await decode(bytes)
    } catch {
      return
    }
    const px = pixelKey(image)
    const bytesHash = sha256(bytes)
    if (isFlat(image)) flat.add(px)
    if (!groups.has(px)) groups.set(px, [])
    groups.get(px).push({ key, width: image.width, height: image.height, bytesHash, pixelHash: px, ...extra })
    byBytesRaw.set(bytesHash, px)
  }

  for (const name of packages) {
    let dir
    try {
      dir = packageDir(name)
    } catch {
      continue
    }
    for (const file of walkFiles(dir)) {
      const rel = path.relative(dir, file).split(path.sep).join('/')
      if (rel.startsWith('node_modules/')) continue
      const ext = path.extname(file).slice(1).toLowerCase()
      if (['png', 'webp', 'gif', 'jpg', 'jpeg'].includes(ext)) {
        await add(`${name}/${rel}`, fs.readFileSync(file), { file })
      } else if (ext === 'json') {
        const text = fs.readFileSync(file, 'utf8')
        if (!text.includes('data:image/')) continue
        for (const { name: jsonName, path: jsonPath, bytes } of embeddedInJson(text) ?? []) {
          await add(`${name}/${rel}#${jsonName}`, bytes, { json: { file, name: jsonName, path: jsonPath } })
        }
      } else if (['js', 'mjs', 'ts', 'tsx'].includes(ext)) {
        const text = fs.readFileSync(file, 'utf8')
        if (!text.includes('base64')) continue
        let n = 0
        for (const media of extractEmbedded(text).media) {
          if (media.weak) continue
          const index = n++
          await add(`${name}/${rel}@${index}`, media.bytes, { embeddedIn: file, embeddedIndex: index })
        }
      }
    }
  }

  const entries = new Map()
  const byPixels = new Map()
  for (const [px, list] of groups) {
    list.sort((a, b) => keyPriority(a.key) - keyPriority(b.key) || a.key.localeCompare(b.key))
    const canonical = list[0]
    entries.set(canonical.key, { ...canonical, aliases: list.slice(1).map(e => e.key) })
    byPixels.set(px, canonical.key)
  }
  const byBytes = new Map()
  for (const [bytesHash, px] of byBytesRaw) byBytes.set(bytesHash, byPixels.get(px))
  return { entries, byBytes, byPixels, flat }
}

/** the bytes of a reference entry (to compare against: never copied into an output) */
export function referenceBytes (entry) {
  if (entry.file) return fs.readFileSync(entry.file)
  if (entry.json) {
    let value = JSON.parse(fs.readFileSync(entry.json.file, 'utf8'))
    for (const part of entry.json.path) value = value[part]
    return extractEmbedded(`"${value}"`).media[0].bytes
  }
  if (entry.embeddedIn) {
    return extractEmbedded(fs.readFileSync(entry.embeddedIn, 'utf8')).media.filter(m => !m.weak)[entry.embeddedIndex].bytes
  }
  throw new Error(`no bytes for ${entry.key}`)
}

/** canonical key of a picture, or undefined when it is not one of the game's */
export async function identify (index, bytes) {
  const byBytes = index.byBytes.get(sha256(bytes))
  if (byBytes) return byBytes
  try {
    return index.byPixels.get(pixelKey(await decode(bytes)))
  } catch {
    return undefined
  }
}

export { pixelKey }
