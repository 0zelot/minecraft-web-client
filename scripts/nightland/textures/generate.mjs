#!/usr/bin/env node
// Open replacements for the game's textures in the build: assets/open/ (docs/zasoby.md, "Tekstury").
//
// For every texture of the game that the build ships (a target, named by its canonical key from reference.mjs) this takes:
//   1. Pixel Perfection Community Edition (CC BY-SA 4.0): the texture at its path, or at an older name of it;
//   2. VoxeLibre (CC BY-SA 3.0, some files CC BY-SA 4.0 / CC BY 4.0): the texture by its name;
//   3. otherwise a texture drawn by code (procedural.mjs, CC0).
// A pack texture is refused when it is a copy (or close to one) of the game's texture of the same name, and an entity or GUI
// texture also when it does not fit the UV layout the game uses now. The game's pixels are only compared against, never copied.
// Atlases are put together tile by tile in the game's layout (the atlas JSON of mc-assets stays as it is).
//
// usage: node scripts/nightland/textures/generate.mjs [--ppce <dir>] [--voxelibre <dir>] [--from-dist <dir>] [--add <targets.json>] [--dry]
//   --ppce / --voxelibre  checkouts of the packs at the commits in PACKS; without them they are fetched (git) into .cache/nightland-packs/
//   --from-dist           more targets: every game image found in a build (what the audit reports after a package update)
//   --add                 more targets: a JSON list of keys (or of objects with a `key`)
//   --dry                 only report what would be taken from where
// Outputs (assets/open/): textures/**, entity-files.json (dist/textures/entity), index.json, replacements.json (for the
// bundler loader), manifest.json (for the audit), atlas-parts/*.json and rejected.json (attribution and refusals), README.md.

import fs from 'node:fs'
import path from 'node:path'
import childProcess from 'node:child_process'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { collectMedia, sha256, walkFiles } from '../assetAudit.mjs'
import { buildReferenceIndex, identify, referenceBytes, ROOT, packageDir, pixelKey } from './reference.mjs'
import { decode, encode, resize, crop, blit, createImage, sameness, layoutScores, isFullyTransparent, getPixel, setPixel } from './image.mjs'
import { Ppce, VoxeLibre, PPCE_INFO, VOXELIBRE_INFO, voxelibreLicense, blockAtlasCandidates, itemAtlasCandidates, withAliases, bareName } from './sources.mjs'
import * as P from './procedural.mjs'

const require = createRequire(path.join(ROOT, 'package.json'))

export const OUT = path.join(ROOT, 'assets/open')
/** a pack texture with more than this share of its visible pixels equal to the game's texture is a copy */
export const MAX_SAMENESS = 0.3
/**
 * UV layout: a GUI texture must overlap the game's one at least MIN_LAYOUT (pixel by pixel); an entity texture must fill
 * at least MIN_COVERAGE of the parts the game's texture fills and overlap it at least MIN_ENTITY_OVERLAP (in cells of 1/16 of
 * the width: other pixel art on the same UV parts is fine, a moved or resized part is not)
 */
export const MIN_LAYOUT = 0.7
export const MIN_COVERAGE = 0.75
export const MIN_ENTITY_OVERLAP = 0.5

export const PACKS = {
  ppce: {
    ...PPCE_INFO,
    git: 'https://github.com/Athemis/PixelPerfectionCE',
    commit: '28e38cab7c1f03f86364ef704f705bebcc13cb3d',
    sparse: ['/*.md', '/LICENSE*', '/assets/minecraft/textures/'],
  },
  voxelibre: {
    ...VOXELIBRE_INFO,
    git: 'https://github.com/VoxeLibre/VoxeLibre',
    commit: '4492ce6ff8d856daa4567abe2ea689f4e7a39842',
    sparse: ['/*.md', '/LICENSE*', '/*.txt', 'textures/', '**/textures/*.png', '**/LICENSE*', '**/README*', '**/license*'],
  },
}

const GENERATED = { source: 'generated', license: 'CC0-1.0', author: 'NightLand (wygenerowane kodem)' }

// #region setup

function parseArgs (argv) {
  const args = { add: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--dry') args.dry = true
    else if (a === '--ppce') args.ppce = argv[++i]
    else if (a === '--voxelibre') args.voxelibre = argv[++i]
    else if (a === '--add') args.add.push(argv[++i])
    else if (a === '--from-dist') args.fromDist = argv[++i]
    else throw new Error(`unknown argument ${a}`)
  }
  return args
}

/** a sparse, shallow checkout of a pack at its pinned commit */
export function ensurePack (name, dir) {
  const pack = PACKS[name]
  const git = (...args) => childProcess.execFileSync('git', ['-C', dir, ...args], { stdio: ['ignore', 'pipe', 'inherit'] }).toString().trim()
  if (fs.existsSync(path.join(dir, '.git'))) {
    const head = git('rev-parse', 'HEAD')
    if (head !== pack.commit) throw new Error(`${name}: ${dir} is at ${head}, expected ${pack.commit}`)
    return dir
  }
  console.log(`fetching ${pack.name} ${pack.commit.slice(0, 8)} into ${path.relative(ROOT, dir)}`)
  fs.mkdirSync(dir, { recursive: true })
  git('init', '-q')
  git('remote', 'add', 'origin', pack.git)
  git('config', 'core.sparseCheckout', 'true')
  git('config', 'core.sparseCheckoutCone', 'false')
  fs.writeFileSync(path.join(dir, '.git/info/sparse-checkout'), pack.sparse.join('\n') + '\n')
  git('fetch', '-q', '--depth', '1', '--filter=blob:none', 'origin', pack.commit)
  git('-c', 'advice.detachedHead=false', 'checkout', '-q', 'FETCH_HEAD')
  return dir
}

/** container screens: size and slot positions from the inventory registry of minecraft-inventory (MIT) */
async function loadInventoryRegistry () {
  const { tsImport } = await import(pathToFileURL(require.resolve('tsx/esm/api')).href)
  const file = path.join(packageDir('minecraft-inventory'), 'src/registry/inventories.ts')
  const mod = await tsImport(pathToFileURL(file).href, import.meta.url)
  const byTexture = new Map()
  for (const def of Object.values(mod.inventoryDefinitions ?? {})) {
    const m = /^([^/]+)\/textures\/(gui\/.+)\.png$/.exec(def.backgroundTexture ?? '')
    if (!m) continue
    // the smithing screen of 1.16 is the "legacy" smithing texture now
    const texturePath = m[1] === '1.16.4' && m[2] === 'gui/container/smithing' ? 'gui/container/legacy_smithing' : m[2]
    if (!byTexture.has(texturePath)) byTexture.set(texturePath, [])
    byTexture.get(texturePath).push(def)
  }
  return byTexture
}

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))
const unique = (list) => [...new Set(list)]

// #endregion

export async function generate (args) {
  const cache = path.join(ROOT, '.cache/nightland-packs')
  const ppce = new Ppce(args.ppce ?? ensurePack('ppce', path.join(cache, 'ppce')))
  const vl = new VoxeLibre(args.voxelibre ?? ensurePack('voxelibre', path.join(cache, 'voxelibre')))
  for (const [name, dir] of [['ppce', ppce.root], ['voxelibre', vl.root]]) {
    try {
      const head = childProcess.execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD']).toString().trim()
      if (head !== PACKS[name].commit) console.warn(`warning: ${name} at ${head}, the attribution names ${PACKS[name].commit}`)
    } catch {}
  }
  console.time('reference index')
  const index = await buildReferenceIndex()
  console.timeEnd('reference index')
  const registry = await loadInventoryRegistry()
  const mcAssets = path.join(packageDir('mc-assets'), 'dist')

  // #region targets
  const previous = fs.existsSync(path.join(OUT, 'index.json')) ? readJson(path.join(OUT, 'index.json')) : { textures: {} }
  const targets = new Set(Object.keys(previous.textures))
  for (const file of args.add) {
    for (const item of readJson(file)) targets.add(typeof item === 'string' ? item : item.key)
  }
  // every game image still in a build (e.g. after an update of the asset packages brought new ones)
  if (args.fromDist) {
    let found = 0
    for (const item of collectMedia(path.resolve(args.fromDist)).items) {
      const key = await identify(index, item.bytes)
      if (key && !targets.has(key)) {
        targets.add(key)
        found++
      }
    }
    console.log(`${found} new targets from ${args.fromDist}`)
  }
  // entity textures the build copies as files (dist/textures/entity)
  const entityDir = path.join(mcAssets, 'other-textures/latest/entity')
  const mirror = []
  for (const file of walkFiles(entityDir)) {
    if (!file.endsWith('.png')) continue
    const key = index.byBytes.get(sha256(fs.readFileSync(file)))
    if (!key) throw new Error(`not in the reference index: ${file}`)
    mirror.push({ rel: path.relative(entityDir, file).split(path.sep).join('/'), key })
    targets.add(key)
  }
  for (const key of targets) {
    if (!index.entries.has(key)) throw new Error(`unknown target ${key} (not an image of the asset packages)`)
  }
  // #endregion

  // #region helpers
  const decoded = new Map()
  const load = async (file) => {
    if (!decoded.has(file)) decoded.set(file, await decode(fs.readFileSync(file)))
    return decoded.get(file)
  }

  const fromPpce = (file, note) => ({ source: 'ppce', from: ppce.rel(file), license: PPCE_INFO.license, author: PPCE_INFO.author, ...note && { note } })
  const fromVl = (file) => ({ source: 'voxelibre', from: vl.rel(file), ...voxelibreLicense(vl.rel(file)) })

  /** a pack texture at the target size, or null when its proportions differ (an animation strip gives its first frame) */
  const fit = (src, w, h) => {
    if (src.width * h === src.height * w) return resize(src, w, h)
    if (w === h && src.height > src.width && src.height % src.width === 0) return resize(crop(src, 0, 0, src.width, src.width), w, h)
    return null
  }

  const check = (img, ref, layout) => {
    const px = pixelKey(img)
    if (index.byPixels.has(px) && !index.flat.has(px)) return { ok: false, reason: 'identical to a game texture' }
    if (!ref) return { ok: true }
    if (isFullyTransparent(img) && !isFullyTransparent(ref)) return { ok: false, reason: 'empty' }
    const same = sameness(img, ref)
    if (same > MAX_SAMENESS) return { ok: false, reason: `copy of the game texture (${Math.round(same * 100)}% of the pixels)` }
    if (layout === 'entity') {
      const { iou, coverage } = layoutScores(img, ref, Math.max(1, Math.round(ref.width / 16)))
      if (coverage < MIN_COVERAGE || iou < MIN_ENTITY_OVERLAP) return { ok: false, reason: `different UV layout (${Math.round(coverage * 100)}% of the parts filled, ${Math.round(iou * 100)}% overlap)` }
    } else if (layout) {
      const { iou } = layoutScores(img, ref)
      if (iou < MIN_LAYOUT) return { ok: false, reason: `different UV layout (${Math.round(iou * 100)}% overlap)` }
    }
    return { ok: true }
  }

  /** VoxeLibre names to look up for a texture path */
  const voxelibreNames = (texturePath) => {
    const parts = texturePath.split('/')
    const last = parts.at(-1)
    if (parts[0] !== 'entity' || parts.length < 3) return [last]
    const dir = parts.at(-2)
    return last === dir ? [last] : [`${dir}_${last}`, ...last.includes(dir) ? [last] : []]
  }

  /** the first acceptable pack texture for any of `paths` */
  const fromPacks = async (paths, ref, { layout = false, voxelibre = false, rejected = [] } = {}) => {
    const { width: w, height: h } = ref
    for (const p of paths) {
      const file = ppce.file(p)
      if (!file) continue
      const img = fit(await load(file), w, h)
      if (!img) {
        rejected.push({ from: ppce.rel(file), reason: 'different proportions' })
        continue
      }
      const verdict = check(img, ref, layout)
      if (verdict.ok) return { img, ...fromPpce(file) }
      rejected.push({ from: ppce.rel(file), reason: verdict.reason })
    }
    if (!voxelibre) return null
    const names = unique(paths.filter(p => /^(block|item|entity)\//.test(p)).flatMap(voxelibreNames))
    for (const name of names) {
      for (const file of vl.find(name)) {
        const img = fit(await load(file), w, h)
        if (!img) continue
        const verdict = check(img, ref, layout)
        if (verdict.ok) return { img, ...fromVl(file) }
        rejected.push({ from: vl.rel(file), reason: verdict.reason })
      }
    }
    return null
  }

  /** a spawn egg: the egg of PPCE in two colours of the mob */
  const spawnEgg = async (mob, ref) => {
    const base = ppce.file('item/spawn_egg')
    const overlay = ppce.file('item/spawn_egg_overlay')
    if (!base || !overlay) return null
    const b = fit(await load(base), 16, 16)
    const o = fit(await load(overlay), 16, 16)
    const shell = P.mobColor(mob)
    const spots = P.hashColor(`${mob}:spots`)
    const out = createImage(16, 16)
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const [or, og, ob, oa] = getPixel(o, x, y)
        const [br, bg, bb, ba] = getPixel(b, x, y)
        const [r, g, bl, a, tint] = oa > 0 ? [or, og, ob, oa, spots] : [br, bg, bb, ba, shell]
        if (!a) continue
        const l = (r * 0.3 + g * 0.59 + bl * 0.11) / 255
        setPixel(out, x, y, [Math.round(tint[0] * l), Math.round(tint[1] * l), Math.round(tint[2] * l), a])
      }
    }
    const img = resize(out, ref.width, ref.height)
    if (!check(img, ref, false).ok) return null
    return { img, ...fromPpce(base, `item/spawn_egg + spawn_egg_overlay, coloured for ${mob}`) }
  }
  // #endregion

  // #region single textures
  const RENDERER_ENTITY_PATHS = {
    boat: ['entity/boat/oak'],
    cat: ['entity/cat/tabby', 'entity/cat/red'],
    cod: ['entity/fish/cod'],
    horse: ['entity/horse/horse_brown', 'entity/horse/horse_chestnut'],
    pillager: ['entity/illager/pillager'],
    guardian: ['entity/guardian'],
  }

  const describePath = (p) => {
    const paths = withAliases(p)
    if (p.startsWith('gui/title/')) return { kind: 'branding', path: p, paths: [] }
    if (p.startsWith('gui/container/')) return { kind: 'container', path: p, paths }
    if (p.startsWith('gui/sprites/')) return { kind: 'sprite', path: p, paths }
    if (p.startsWith('gui/')) return { kind: 'gui', path: p, paths }
    if (p.startsWith('entity/') || p.startsWith('models/')) return { kind: 'entity', path: p, paths, voxelibre: true }
    if (p.startsWith('mob_effect/')) return { kind: 'effect', path: p, paths: withAliases(p.replace(/_\d+$/, '')) }
    if (p.startsWith('environment/')) return { kind: 'environment', path: p, paths }
    if (p.startsWith('block/')) return { kind: 'block', path: p, paths, voxelibre: true }
    if (p.startsWith('item/')) return { kind: 'item', path: p, paths, voxelibre: true }
    if (/^(particle|misc|painting|map|colormap|trims)\//.test(p)) return { kind: 'misc', path: p, paths }
    throw new Error(`no rule for the texture path ${p}`)
  }

  const describeKey = (key) => {
    let m = /^mc-assets\/dist\/other-textures\/[^/]+\/(.+)\.png$/.exec(key)
    if (m) return describePath(m[1])
    m = /^minecraft-renderer\/src\/assets\/(destroy_stage_\d)\.png$/.exec(key)
    if (m) return describePath(`block/${m[1]}`)
    m = /^minecraft-renderer\/src\/three\/entity\/\w+\.json#(\w+)$/.exec(key)
    if (m) return { kind: 'entity', path: `entity/${m[1]}`, paths: RENDERER_ENTITY_PATHS[m[1]] ?? [`entity/${m[1]}/${m[1]}`, `entity/${m[1]}`], voxelibre: true }
    m = /^minecraft-renderer\/src\/sign-renderer\/playground\.ts@\d+$/.exec(key)
    // the front of an oak sign (24x12), also the background of the sign editor (src/react/SignEditor.tsx)
    if (m) return { kind: 'signFace', path: 'entity/signs/oak', paths: ['entity/signs/oak'] }
    m = /^minecraft-inventory\/src\/assets\/beacon\/(\w+)\.png$/.exec(key)
    if (m) return describePath(`item/${m[1]}`)
    m = /^minecraft-inventory\/src\/assets\/entities\/(\w+)\.png$/.exec(key)
    if (m) return { kind: 'preview', path: `preview/${m[1]}`, paths: [] }
    m = /^mc-assets\/dist\/(blocks|items|particles)Atlas(Latest|Legacy)\.png$/.exec(key)
    if (m) return { kind: 'atlas', family: m[1], which: m[2].toLowerCase() }
    if (key === 'mc-assets/dist/blocksAnimationsAtlas.png') return { kind: 'animations' }
    throw new Error(`no rule for ${key}`)
  }

  /** panel size and slots of a container texture */
  const containerLayout = (texturePath, ref) => {
    const defs = registry.get(texturePath) ?? []
    const base = texturePath.split('/').at(-1)
    const def = defs.find(d => d.name === base) ?? [...defs].sort((a, b) => (b.slots?.length ?? 0) - (a.slots?.length ?? 0))[0]
    if (def) return { panel: { w: def.backgroundWidth, h: def.backgroundHeight }, slots: def.slots ?? [] }
    // not in the registry: only the size of the drawn area (bounding box of the visible pixels), no slots
    let w = 0
    let h = 0
    for (let y = 0; y < ref.height; y++) {
      for (let x = 0; x < ref.width; x++) {
        if (getPixel(ref, x, y)[3] > 8) {
          w = Math.max(w, x + 1)
          h = Math.max(h, y + 1)
        }
      }
    }
    return { panel: { w, h }, slots: [] }
  }

  const procedural = (info, ref) => {
    const { width: w, height: h } = ref
    const name = info.path
    switch (info.kind) {
      case 'entity': return P.entityTexture(name, w, h)
      case 'container': {
        const { panel, slots } = containerLayout(name, ref)
        return P.containerTexture(w, h, panel, slots)
      }
      case 'sprite': return P.guiSprite(name, w, h)
      case 'gui': return P.guiSheet(name, w, h)
      case 'effect': return P.effectIcon(name.split('/').at(-1), w, h)
      case 'environment': {
        if (/sun/.test(name)) return P.sunTexture(w, h)
        if (/moon/.test(name)) return P.moonPhasesTexture(w, h)
        if (/clouds/.test(name)) return P.cloudsTexture(w, h)
        if (/rain|snow/.test(name)) return P.weatherTexture(name, w, h)
        return P.blockTexture('end_stone', w, h)
      }
      case 'block': return P.blockTexture(bareName(name), w, h)
      case 'item': return P.itemTexture(bareName(name), w, h)
      default: return P.entityTexture(name, w, h)
    }
  }

  /** PPCE textures of other variants of the same mob or block entity (same folder, or the folder's own file) */
  const siblingsOf = (texturePath) => {
    const parts = texturePath.split('/')
    const out = []
    for (let depth = parts.length - 1; depth >= 2; depth--) {
      const dir = path.join(ppce.textures, ...parts.slice(0, depth))
      if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
        out.push(...fs.readdirSync(dir).filter(f => f.endsWith('.png')).sort().map(f => path.join(dir, f)))
      }
      if (fs.existsSync(`${dir}.png`)) out.push(`${dir}.png`)
    }
    return out
  }

  /** an entity texture recoloured from another variant in PPCE (wolf_ashen from wolf, copper chest from the normal chest) */
  const variantOf = async (info, ref, rejected) => {
    if (P.isOverlayTexture(info.path)) return null
    const color = P.variantColor(info.path)
    for (const file of unique(info.paths.filter(p => p.startsWith('entity/')).flatMap(siblingsOf))) {
      const src = fit(await load(file), ref.width, ref.height)
      if (!src) continue
      const img = P.recolour(src, color)
      const verdict = check(img, ref, 'entity')
      if (verdict.ok) return { img, ...fromPpce(file, `recoloured variant of ${ppce.rel(file)}`) }
      rejected.push({ from: `${ppce.rel(file)} (recoloured)`, reason: verdict.reason })
    }
    return null
  }

  // the screen changed since 1.16 (other slots): the PPCE texture of the same name does not fit
  const CHANGED_SINCE_PPCE = new Set(['gui/container/smithing'])

  /** the front face of a sign: the board part of the sign texture (UV 2,2 24x12 of 64x32) */
  const signFace = async (info, ref, rejected) => {
    for (const p of info.paths) {
      const file = ppce.file(p)
      if (!file) continue
      const sheet = resize(await load(file), 64, 32)
      const img = resize(crop(sheet, 2, 2, 24, 12), ref.width, ref.height)
      const verdict = check(img, ref, false)
      if (verdict.ok) return { img, ...fromPpce(file, 'front of the sign board (UV 2,2 24x12)') }
      rejected.push({ from: ppce.rel(file), reason: verdict.reason })
    }
    return { img: P.blockTexture('oak_planks', ref.width, ref.height), ...GENERATED }
  }

  const singleTexture = async (key, info, ref) => {
    const rejected = []
    if (info.kind === 'signFace') return { ...await signFace(info, ref, rejected), rejected }
    if (info.kind === 'branding') return { img: P.transparent(ref.width, ref.height), ...GENERATED, note: 'game logo: left empty on purpose' }
    if (info.kind === 'preview') return { img: P.transparent(ref.width, ref.height), ...GENERATED, note: 'picture of a mob from the game: left empty on purpose' }
    // whole interface sheets (widgets, icons, bars) keep their sprite positions since 1.9: no layout check
    const layout = info.kind === 'entity' ? 'entity' : ['container', 'sprite'].includes(info.kind)
    const paths = CHANGED_SINCE_PPCE.has(info.path) ? [] : info.paths
    const packs = await fromPacks(paths, ref, { layout, voxelibre: info.voxelibre, rejected })
    if (packs) return { ...packs, rejected }
    if (info.kind === 'entity') {
      const variant = await variantOf(info, ref, rejected)
      if (variant) return { ...variant, rejected }
    }
    return { img: procedural(info, ref), ...GENERATED, rejected }
  }
  // #endregion

  // #region atlases
  const atlasTile = async (family, tile, ref) => {
    const rejected = []
    const bare = bareName(tile).replace(/^invsprite_/, '')
    const { width: w, height: h } = ref
    if (/^(missing_texture|errored|missingno)$/.test(bare)) return { img: P.missingTexture(w, h), ...GENERATED, rejected }
    if (bare === 'air') return { img: P.transparent(w, h), ...GENERATED, rejected }
    if (family === 'blocks') {
      const entityLike = /^(entity|banner)\//.test(tile)
      const packs = await fromPacks(blockAtlasCandidates(tile), ref, { layout: entityLike && 'entity', voxelibre: true, rejected })
      if (packs) return { ...packs, rejected }
      return { img: entityLike ? P.entityTexture(tile, w, h) : P.blockTexture(bare, w, h), ...GENERATED, rejected }
    }
    if (family === 'items') {
      const packs = await fromPacks(itemAtlasCandidates(tile), ref, { voxelibre: true, rejected })
      if (packs) return { ...packs, rejected }
      const egg = /(\w+)_spawn_egg$/.exec(bare)
      if (egg) {
        const made = await spawnEgg(egg[1], ref)
        if (made) return { ...made, rejected }
      }
      const blockLike = /leaves|grass|vines|scaffolding/.test(bare) && tile.startsWith('invsprite_')
      return { img: blockLike ? P.blockTexture(bare, w, h) : P.itemTexture(bare, w, h), ...GENERATED, rejected }
    }
    // particles
    const packs = await fromPacks([`particle/${bare}`], ref, { rejected })
    if (packs) return { ...packs, rejected }
    return { img: P.particleTexture(bare, w, h), ...GENERATED, rejected }
  }

  const composeAtlas = async (info, ref, rejectedLog, label) => {
    const json = readJson(path.join(mcAssets, `${info.family}Atlases.json`))[info.which]
    const out = createImage(ref.width, ref.height)
    const parts = {}
    for (const [tile, t] of Object.entries(json.textures)) {
      const x = Math.round(t.u * ref.width)
      const y = Math.round(t.v * ref.height)
      const w = Math.round((t.su ?? json.suSv) * ref.width)
      const h = Math.round((t.sv ?? json.suSv) * ref.height)
      const result = await atlasTile(info.family, tile, crop(ref, x, y, w, h))
      blit(out, result.img, x, y)
      parts[tile] = partOf(result)
      if (result.rejected?.length) rejectedLog[`${label}#${tile}`] = result.rejected
    }
    return { img: out, parts }
  }

  const LIQUID = /water|lava|portal|magma|fire|sculk|kelp|seagrass/
  const composeAnimations = async (ref, rejectedLog, label) => {
    const json = readJson(path.join(mcAssets, 'blocksAnimations.json'))
    const out = createImage(ref.width, ref.height)
    const parts = {}
    const sections = [['latest', json.latest], ...Object.entries(json.versions ?? {})]
    for (const [section, entries] of sections) {
      for (const [name, a] of Object.entries(entries)) {
        const { frameWidth: fw, frameHeight: fh, frameCount: n, x, y } = a
        const refStrip = crop(ref, x, y, fw, fh * n)
        const rejected = []
        let result = null
        const files = [
          ...blockAtlasCandidates(name).map(p => ppce.file(p)).filter(Boolean).map(file => ({ file, origin: fromPpce(file) })),
          ...vl.find(name).map(file => ({ file, origin: fromVl(file) })),
        ]
        for (const { file, origin } of files) {
          const src = await load(file)
          const frames = Math.max(1, Math.floor(src.height / src.width))
          const strip = createImage(fw, fh * n)
          for (let i = 0; i < n; i++) blit(strip, resize(crop(src, 0, (i % frames) * src.width, src.width, src.width), fw, fh), 0, i * fh)
          const verdict = check(strip, refStrip, false)
          if (verdict.ok) {
            result = { img: strip, ...origin }
            break
          }
          rejected.push({ from: origin.from, reason: verdict.reason })
        }
        if (!result) {
          const base = P.blockTexture(name, fw, fh)
          const strip = createImage(fw, fh * n)
          for (let i = 0; i < n; i++) {
            // liquids and glowing blocks flow: each frame one pixel further down
            const shift = LIQUID.test(name) ? i % fh : 0
            blit(strip, crop(base, 0, fh - shift, fw, shift), 0, i * fh)
            blit(strip, crop(base, 0, 0, fw, fh - shift), 0, i * fh + shift)
          }
          result = { img: strip, ...GENERATED }
        }
        blit(out, result.img, x, y)
        parts[`${section}/${name}`] = partOf(result)
        if (rejected.length) rejectedLog[`${label}#${section}/${name}`] = rejected
      }
    }
    return { img: out, parts }
  }
  // #endregion

  const partOf = (r) => ({ source: r.source, ...r.from && { from: r.from }, license: r.license, author: r.author, ...r.note && { note: r.note } })

  // #region run
  const outFileOf = (key) => {
    let p = key.replace(/^mc-assets\/dist\//, '').replace(/^(minecraft-[a-z]+)\/src\//, '$1/')
    p = p.replace(/\.[a-z]+#/, '/').replace(/\.[a-z]+@(\d+)$/, '_$1').replace(/\.png$/, '')
    return `textures/${p}.png`
  }

  const results = new Map()
  const rejectedLog = {}
  const atlasParts = {}
  console.time('textures')
  for (const key of [...targets].sort()) {
    const entry = index.entries.get(key)
    const ref = await decode(referenceBytes(entry))
    const info = describeKey(key)
    let result
    if (info.kind === 'atlas') {
      const { img, parts } = await composeAtlas(info, ref, rejectedLog, key)
      atlasParts[key] = parts
      result = { img, source: 'composite', license: 'CC-BY-SA-4.0', author: compositeAuthor(parts) }
    } else if (info.kind === 'animations') {
      const { img, parts } = await composeAnimations(ref, rejectedLog, key)
      atlasParts[key] = parts
      result = { img, source: 'composite', license: 'CC-BY-SA-4.0', author: compositeAuthor(parts) }
    } else {
      result = await singleTexture(key, info, ref)
      if (result.rejected?.length) rejectedLog[key] = result.rejected
    }
    if (result.img.width !== ref.width || result.img.height !== ref.height) throw new Error(`${key}: made ${result.img.width}x${result.img.height}, needs ${ref.width}x${ref.height}`)
    results.set(key, { ...result, kind: info.kind, file: outFileOf(key), width: ref.width, height: ref.height })
  }
  console.timeEnd('textures')

  const summary = summarize(results, atlasParts)
  printSummary(summary)
  if (args.dry) return { results, summary, rejectedLog }

  // files
  for (const dir of ['textures', 'entity', 'atlas-parts']) fs.rmSync(path.join(OUT, dir), { recursive: true, force: true })
  const bytesOf = new Map()
  for (const [key, r] of results) {
    const bytes = await encode(r.img)
    bytesOf.set(key, bytes)
    fs.mkdirSync(path.dirname(path.join(OUT, r.file)), { recursive: true })
    fs.writeFileSync(path.join(OUT, r.file), bytes)
  }
  // entity textures the build copies as files: dist/textures/entity/<rel> <- assets/open/<file> (rsbuild.config.ts)
  fs.writeFileSync(path.join(OUT, 'entity-files.json'), JSON.stringify({
    $comment: 'Files of dist/textures/entity (as in mc-assets/dist/other-textures/latest/entity) -> their open replacement in assets/open.',
    files: Object.fromEntries(mirror.map(({ rel, key }) => [rel, results.get(key).file]).sort(([a], [b]) => a.localeCompare(b))),
  }, null, 1) + '\n')
  fs.mkdirSync(path.join(OUT, 'atlas-parts'), { recursive: true })
  for (const [key, parts] of Object.entries(atlasParts)) {
    fs.writeFileSync(path.join(OUT, 'atlas-parts', `${path.basename(key, '.png')}.json`), JSON.stringify(sortObject(parts), null, 1) + '\n')
  }

  // index.json: every target and where its replacement comes from
  const textures = {}
  for (const [key, r] of [...results].sort(([a], [b]) => a.localeCompare(b))) {
    textures[key] = {
      file: r.file,
      size: `${r.width}x${r.height}`,
      source: r.source,
      ...r.from && { from: r.from },
      license: r.license,
      author: r.author,
      ...r.note && { note: r.note },
      ...atlasParts[key] && { parts: `atlas-parts/${path.basename(key, '.png')}.json` },
    }
  }
  fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify({
    $comment: 'Open replacements of the textures of the game in the build: canonical key (scripts/nightland/textures/reference.mjs) -> file. Made by scripts/nightland/textures/generate.mjs; see docs/zasoby.md.',
    packs: Object.fromEntries(Object.entries(PACKS).map(([name, p]) => [name, { name: p.name, url: p.url, commit: p.commit, license: p.license, author: p.author }])),
    textures,
  }, null, 1) + '\n')

  // replacements.json: sha256 of every copy (bytes) of a game texture in the asset packages -> our file (for the bundler loader)
  const files = {}
  for (const [bytesHash, key] of index.byBytes) {
    if (results.has(key)) files[bytesHash] = results.get(key).file
  }
  fs.writeFileSync(path.join(OUT, 'replacements.json'), JSON.stringify({
    $comment: 'sha256 of the game image (bytes, as in the asset packages) -> its open replacement. Used by scripts/nightland/textures/replaceLoader.cjs.',
    files: sortObject(files),
  }, null, 1) + '\n')

  // manifest.json: what the audit of the build accepts (included from assets-manifest.json)
  const assets = new Map()
  const addAsset = (bytes, name, r, parts) => {
    const hash = sha256(bytes)
    if (assets.has(hash)) return
    assets.set(hash, {
      sha256: hash,
      name,
      source: r.source === 'composite' ? 'NightLand: atlas złożony z tekstur PPCE, VoxeLibre i wygenerowanych' : r.source === 'generated' ? 'NightLand: wygenerowane kodem (scripts/nightland/textures/procedural.mjs)' : `${PACKS[r.source].name} ${PACKS[r.source].url} (${r.from})`,
      author: r.author,
      license: r.license,
      ...parts && { parts },
    })
  }
  for (const [key, r] of results) addAsset(bytesOf.get(key), `assets/open/${r.file}`, r, atlasParts[key] ? `assets/open/atlas-parts/${path.basename(key, '.png')}.json` : undefined)
  fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify({
    $comment: 'Textures of assets/open (generated by scripts/nightland/textures/generate.mjs), included by assets-manifest.json.',
    assets: [...assets.values()].sort((a, b) => a.name.localeCompare(b.name)),
  }, null, 1) + '\n')

  fs.writeFileSync(path.join(OUT, 'rejected.json'), JSON.stringify({
    $comment: `Pack textures that were not used: copies of the game's textures (more than ${MAX_SAMENESS * 100}% of the pixels equal) or not fitting the UV layout (see MIN_LAYOUT, MIN_COVERAGE and MIN_ENTITY_OVERLAP in generate.mjs).`,
    rejected: sortObject(rejectedLog),
  }, null, 1) + '\n')
  fs.writeFileSync(path.join(OUT, 'README.md'), readme(summary, rejectedLog))
  console.log(`written to ${path.relative(ROOT, OUT)}: ${results.size} textures (${mirror.length} entity files map onto them)`)
  return { results, summary, rejectedLog }
  // #endregion
}

// #region report

function compositeAuthor (parts) {
  const sources = new Set(Object.values(parts).map(p => p.source))
  const names = []
  if (sources.has('ppce')) names.push(`${PPCE_INFO.name}: ${PPCE_INFO.author}`)
  if (sources.has('voxelibre')) names.push(`${VOXELIBRE_INFO.name}: ${VOXELIBRE_INFO.author}`)
  if (sources.has('generated')) names.push(GENERATED.author)
  return names.join('; ')
}

const sortObject = (obj) => Object.fromEntries(Object.entries(obj).sort(([a], [b]) => a.localeCompare(b)))

function summarize (results, atlasParts) {
  const byKind = {}
  const count = (kind, source) => {
    byKind[kind] ??= { ppce: 0, voxelibre: 0, generated: 0 }
    byKind[kind][source] = (byKind[kind][source] ?? 0) + 1
  }
  for (const [key, r] of results) {
    if (atlasParts[key]) {
      const label = path.basename(key, '.png')
      for (const part of Object.values(atlasParts[key])) count(label, part.source)
    } else {
      count(r.kind, r.source)
    }
  }
  return byKind
}

function printSummary (summary) {
  console.log('kind'.padEnd(24), 'PPCE'.padStart(6), 'VoxeLibre'.padStart(10), 'generated'.padStart(10))
  for (const [kind, c] of Object.entries(summary)) {
    console.log(kind.padEnd(24), String(c.ppce).padStart(6), String(c.voxelibre).padStart(10), String(c.generated).padStart(10))
  }
}

const KIND_LABELS = {
  entity: 'Moby i byty (pliki)',
  container: 'Okna ekwipunku',
  sprite: 'Elementy okien',
  gui: 'Arkusze interfejsu',
  effect: 'Ikony efektów',
  environment: 'Niebo i pogoda',
  block: 'Bloki (pliki)',
  item: 'Przedmioty (pliki)',
  branding: 'Logo gry (puste)',
  preview: 'Podglądy mobów (puste)',
  misc: 'Inne',
  signFace: 'Tło edytora tabliczek',
}

function readme (summary, rejectedLog) {
  const rows = Object.entries(summary).map(([kind, c]) => `| ${KIND_LABELS[kind] ?? `Atlas \`${kind}\``} | ${c.ppce} | ${c.voxelibre} | ${c.generated} |`)
  const total = Object.values(summary).reduce((t, c) => ({ ppce: t.ppce + c.ppce, voxelibre: t.voxelibre + c.voxelibre, generated: t.generated + c.generated }), { ppce: 0, voxelibre: 0, generated: 0 })
  const copies = Object.values(rejectedLog).flat().filter(r => /copy|identical/.test(r.reason)).length
  const layout = Object.values(rejectedLog).flat().filter(r => /layout|proportions/.test(r.reason)).length
  return `# Otwarte tekstury klienta NightLand

Wygenerowane przez \`node scripts/nightland/textures/generate.mjs\`. Nie edytuj ręcznie, opis jest w \`docs/zasoby.md\`.

Każda tekstura gry, którą klient pokazuje, ma tu zamiennik z jednego z trzech źródeł:

- **PPCE**: [${PPCE_INFO.name}](${PPCE_INFO.url}) (commit \`${PACKS.ppce.commit.slice(0, 8)}\`), ${PPCE_INFO.license}, ${PPCE_INFO.author};
- **VoxeLibre**: [${VOXELIBRE_INFO.name}](${VOXELIBRE_INFO.url}) (commit \`${PACKS.voxelibre.commit.slice(0, 8)}\`), domyślnie ${VOXELIBRE_INFO.license}; wyjątki według LEGAL.md VoxeLibre są zapisane przy plikach;
- **wygenerowane**: rysowane kodem (\`scripts/nightland/textures/procedural.mjs\`), CC0-1.0.

Atlasy (\`textures/*Atlas*.png\`) są składane kafelek po kafelku. Jako całość mają licencję CC-BY-SA-4.0. Źródło każdego kafelka podaje \`atlas-parts/<atlas>.json\`.

| Rodzaj | PPCE | VoxeLibre | wygenerowane |
| --- | ---: | ---: | ---: |
${rows.join('\n')}
| **Razem** | **${total.ppce}** | **${total.voxelibre}** | **${total.generated}** |

Generator pominął ${copies} tekstur z paczek, które były kopiami tekstur gry (ponad ${MAX_SAMENESS * 100}% takich samych pikseli), i ${layout} o innym układzie UV albo innych proporcjach. Pełna lista jest w \`rejected.json\`.

Zmiany względem paczek: zmiana rozmiaru (najbliższy sąsiad), pierwsza klatka animacji, ułożenie w atlasy, pokolorowanie jaj spawnu i wariantów mobów (np. wilk w innym kolorze zrobiony ze zwykłego wilka z PPCE).
`
}

// #endregion

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await generate(parseArgs(process.argv.slice(2)))
}
