import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { ALLOWED_LICENSES, sha256 } from '../assetAudit.mjs'
import { createImage, decode, encode, getPixel, layoutScores, sameness, setPixel } from './image.mjs'
import * as P from './procedural.mjs'
import { blockAtlasCandidates, itemAtlasCandidates, withAliases } from './sources.mjs'

const require = createRequire(import.meta.url)
const { replacementFor, replaceDataUrls, OPEN_DIR } = require('./replacements.cjs')
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../..')

test('sameness counts equal visible pixels, layout compares the visible areas', () => {
  const a = createImage(4, 4)
  const b = createImage(4, 4)
  for (let x = 0; x < 4; x++) {
    setPixel(a, x, 0, [100, 100, 100])
    setPixel(b, x, 0, x < 2 ? [100, 100, 100] : [200, 0, 0])
  }
  assert.equal(sameness(a, b), 0.5)
  assert.equal(sameness(a, a), 1)
  assert.deepEqual(layoutScores(a, b), { iou: 1, coverage: 1 })
  const c = createImage(4, 4)
  setPixel(c, 0, 0, [1, 1, 1])
  assert.deepEqual(layoutScores(c, a), { iou: 0.25, coverage: 0.25 })
})

test('old texture names map to the names packs use', () => {
  assert.ok(blockAtlasCandidates('wool_colored_silver').includes('block/light_gray_wool'))
  assert.ok(blockAtlasCandidates('1.8/flower_rose').includes('block/poppy'))
  assert.ok(blockAtlasCandidates('log_big_oak_top').includes('block/dark_oak_log_top'))
  assert.ok(blockAtlasCandidates('short_grass').includes('block/grass'))
  assert.ok(itemAtlasCandidates('dye_powder_black').includes('item/ink_sac'))
  assert.ok(itemAtlasCandidates('gold_axe').includes('item/golden_axe'))
  assert.ok(itemAtlasCandidates('invsprite_oak_leaves').includes('block/oak_leaves'))
  assert.ok(withAliases('entity/equipment/humanoid/iron').includes('models/armor/iron_layer_1'))
  assert.ok(withAliases('entity/equipment/humanoid/leather_overlay').includes('models/armor/leather_layer_1_overlay'))
})

test('generated textures depend only on the name and size', async () => {
  const one = await encode(P.blockTexture('stone'))
  assert.deepEqual(await encode(P.blockTexture('stone')), one)
  assert.notDeepEqual(await encode(P.blockTexture('granite')), one)
  assert.equal(P.itemTexture('diamond_sword', 32, 32).width, 32)
  assert.equal(P.entityTexture('entity/cow/cow', 64, 32).height, 32)
  // overlays of another texture stay empty
  const eyes = P.entityTexture('entity/spider/spider_eyes', 64, 32)
  assert.ok(eyes.data.every((v, i) => i % 4 !== 3 || v === 0))
})

test('a generated container has its panel and the slots where the screen puts items', () => {
  const img = P.containerTexture(256, 256, { w: 176, h: 166 }, [{ x: 8, y: 84 }, { x: 134, y: 35, resultSlot: true }])
  assert.equal(getPixel(img, 200, 200)[3], 0, 'outside the panel: transparent')
  const panel = getPixel(img, 60, 20)
  const slot = getPixel(img, 12, 88)
  assert.equal(panel[3], 255)
  assert.notDeepEqual(slot, panel, 'slot inside differs from the panel')
  assert.notDeepEqual(getPixel(img, 140, 40), panel, 'result slot is bigger: still inside it')
})

test('game images are replaced by open ones, by their bytes', async () => {
  const gameFile = path.join(path.dirname(require.resolve('mc-assets/package.json')), 'dist/other-textures/latest/mob_effect/speed.png')
  const game = fs.readFileSync(gameFile)
  const file = replacementFor(game)
  assert.ok(file && fs.existsSync(file), 'every game image of the build has a replacement')
  const ours = fs.readFileSync(file)
  assert.notEqual(sha256(ours), sha256(game))
  const [a, b] = [await decode(ours), await decode(game)]
  assert.ok(sameness(a, b) <= 0.3)

  const js = `const icon = "data:image/png;base64,${game.toString('base64')}", other = "data:image/png;base64,${ours.toString('base64')}"`
  const { text, replaced } = replaceDataUrls(js)
  assert.equal(replaced.length, 1)
  assert.ok(!text.includes(game.toString('base64')))
  assert.equal(text.split(ours.toString('base64')).length - 1, 2)
  assert.equal(replaceDataUrls('no images here').text, 'no images here')
})

test('assets/open is complete: files, hashes, licenses and attribution of atlas parts', () => {
  const index = JSON.parse(fs.readFileSync(path.join(OPEN_DIR, 'index.json'), 'utf8'))
  const manifest = JSON.parse(fs.readFileSync(path.join(OPEN_DIR, 'manifest.json'), 'utf8'))
  const byHash = new Map(manifest.assets.map(a => [a.sha256, a]))
  for (const [key, t] of Object.entries(index.textures)) {
    const file = path.join(OPEN_DIR, t.file)
    assert.ok(fs.existsSync(file), `${key}: ${t.file}`)
    assert.ok(ALLOWED_LICENSES.has(t.license), `${key}: ${t.license}`)
    assert.ok(byHash.has(sha256(fs.readFileSync(file))), `${key}: not in manifest.json`)
    if (t.parts) {
      const parts = JSON.parse(fs.readFileSync(path.join(OPEN_DIR, t.parts), 'utf8'))
      for (const [tile, part] of Object.entries(parts)) assert.ok(ALLOWED_LICENSES.has(part.license), `${key}#${tile}`)
    }
  }
  const { files } = JSON.parse(fs.readFileSync(path.join(OPEN_DIR, 'entity-files.json'), 'utf8'))
  for (const [rel, file] of Object.entries(files)) assert.ok(fs.existsSync(path.join(OPEN_DIR, file)), rel)
  // the main manifest pulls these in
  const main = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets-manifest.json'), 'utf8'))
  assert.ok(main.include.includes('assets/open/manifest.json'))
})
