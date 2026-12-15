// The open replacements of the game's images (assets/open, made by generate.mjs): looked up by the sha256 of the game's
// image bytes. Used by the bundler loader (replaceLoader.cjs) and by the build for files copied without the bundler
// (renderer workers, entity textures). CommonJS: loaded by rspack and by rsbuild.config.ts.
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

const OPEN_DIR = path.join(__dirname, '../../../assets/open')

let table
/** sha256 of the game image -> absolute path of its replacement */
function replacementTable () {
  if (!table) {
    const file = path.join(OPEN_DIR, 'replacements.json')
    const { files } = JSON.parse(fs.readFileSync(file, 'utf8'))
    table = new Map(Object.entries(files).map(([hash, rel]) => [hash, path.join(OPEN_DIR, rel)]))
  }
  return table
}

const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')

/** the replacement file of an image, or undefined when it is not one of the game's */
const replacementFor = (bytes) => replacementTable().get(sha256(bytes))

const DATA_URL = /data:image\/(?:png|gif|webp|jpeg);base64,([A-Za-z0-9+/]+={0,2})/g

/**
 * Replaces the game's images given as base64 data: URLs inside text (JS, JSON, CSS).
 * @returns {{ text: string, replaced: string[] }} replaced: the replacement files used
 */
function replaceDataUrls (text) {
  const replaced = []
  if (!text.includes('data:image/')) return { text, replaced }
  const out = text.replace(DATA_URL, (all, b64) => {
    const file = replacementFor(Buffer.from(b64, 'base64'))
    if (!file) return all
    replaced.push(file)
    return `data:image/png;base64,${fs.readFileSync(file).toString('base64')}`
  })
  return { text: out, replaced }
}

/** replaces the game's images inside a text file in place; returns how many */
function replaceInFile (file) {
  const before = fs.readFileSync(file, 'utf8')
  const { text, replaced } = replaceDataUrls(before)
  if (replaced.length) fs.writeFileSync(file, text, 'utf8')
  return replaced.length
}

/** dist/textures/entity: the open entity textures under the paths of mc-assets/dist/other-textures/latest/entity */
function copyEntityTextures (toDir) {
  const { files } = JSON.parse(fs.readFileSync(path.join(OPEN_DIR, 'entity-files.json'), 'utf8'))
  fs.rmSync(toDir, { recursive: true, force: true })
  for (const [rel, from] of Object.entries(files)) {
    const to = path.join(toDir, rel)
    fs.mkdirSync(path.dirname(to), { recursive: true })
    fs.copyFileSync(path.join(OPEN_DIR, from), to)
  }
  return Object.keys(files).length
}

module.exports = { OPEN_DIR, replacementFor, replaceDataUrls, replaceInFile, copyEntityTextures }
