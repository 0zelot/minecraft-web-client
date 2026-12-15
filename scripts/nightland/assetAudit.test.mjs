import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { deflateSync, gzipSync } from 'node:zlib'
import {
  auditBuild,
  collectMedia,
  collectReferenceHashes,
  detectMediaType,
  extractEmbedded,
  findForbiddenHosts,
  findMojangText,
  formatReport,
  loadManifest,
  sha256,
  validateManifest,
} from './assetAudit.mjs'

// smallest valid PNGs: 1x1, differing only in the pixel colour
const pngOf = (r, g, b) => {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xED_B8_83_20 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const crc = (buf) => {
    let c = 0xFF_FF_FF_FF
    for (const byte of buf) c = crcTable[(c ^ byte) & 0xFF] ^ (c >>> 8)
    return (c ^ 0xFF_FF_FF_FF) >>> 0
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const sum = Buffer.alloc(4)
    sum.writeUInt32BE(crc(body))
    return Buffer.concat([len, body, sum])
  }
  const ihdr = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0])
  const zlib = deflateSync(Buffer.from([0, r, g, b])) // one row: filter byte + RGB
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), chunk('IHDR', ihdr), chunk('IDAT', zlib), chunk('IEND', Buffer.alloc(0))])
}

const RED = pngOf(255, 0, 0)
const BLUE = pngOf(0, 0, 255)

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nl-audit-'))
const write = (dir, rel, content) => {
  const file = path.join(dir, rel)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content)
}
const entry = (bytes, extra = {}) => ({ sha256: sha256(bytes), name: 'test', source: 'test', author: 'test', license: 'CC0-1.0', ...extra })

test('media types are recognised by their first bytes', () => {
  assert.equal(detectMediaType(RED), 'png')
  assert.equal(detectMediaType(Buffer.from('RIFF\0\0\0\0WEBPVP8 ')), 'webp')
  assert.equal(detectMediaType(Buffer.from('RIFF\0\0\0\0WAVEfmt ')), 'wav')
  assert.equal(detectMediaType(Buffer.from('OggS\0\x02')), 'ogg')
  assert.equal(detectMediaType(Buffer.from('wOF2\0\x01\0\0')), 'woff2')
  assert.equal(detectMediaType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')), 'svg')
  assert.equal(detectMediaType(Buffer.from('<?xml version="1.0"?><svg/>')), 'svg')
  assert.equal(detectMediaType(Buffer.from('{"a":1}')), null)
  assert.equal(detectMediaType(Buffer.from([0x00, 0x61, 0x73, 0x6D])), null) // wasm
})

test('data URLs, bare base64 literals and gzip payloads are found in text', () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
  const gz = gzipSync(Buffer.from(`{"img":"data:image/png;base64,${BLUE.toString('base64')}"}`)).toString('base64')
  const text = [
    `a="data:image/png;base64,${RED.toString('base64')}";`,
    `b='${BLUE.toString('base64')}';`,
    `c=url("data:image/svg+xml,${encodeURIComponent(svg)}");`,
    `d="data:application/json;base64,${Buffer.from('{"x":1}').toString('base64')}";`,
    `e="${gz}";`,
    'f="just a long string without media AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";',
  ].join('\n')
  const { media, gzipTexts } = extractEmbedded(text)
  assert.deepEqual(media.map(m => [m.kind, m.type]), [['data-url', 'png'], ['data-url', 'svg'], ['base64', 'png']])
  assert.ok(media[0].bytes.equals(RED))
  assert.ok(media[2].bytes.equals(BLUE))
  assert.equal(media[1].bytes.toString(), svg)
  assert.equal(gzipTexts.length, 1)
  assert.ok(extractEmbedded(gzipTexts[0].text).media[0].bytes.equals(BLUE))
})

test('gzipped scripts of the single file build (element content, not a string literal) are read too', () => {
  const gz = gzipSync(Buffer.from(`x="data:image/png;base64,${RED.toString('base64')}"`)).toString('base64')
  const html = `<html><script type="text/plain" data-gz="script">${gz}</script><script>loader()</script></html>`
  const { gzipTexts } = extractEmbedded(html)
  assert.equal(gzipTexts.length, 1)
  assert.ok(extractEmbedded(gzipTexts[0].text).media[0].bytes.equals(RED))
})

test('Mojang hosts and texts are reported, the skin host is not', () => {
  assert.deepEqual(findForbiddenHosts('fetch("https://resources.download.minecraft.net/ab/abcdef")'), ['resources.download.minecraft.net'])
  assert.deepEqual(findForbiddenHosts('https://piston-data.mojang.com/v1/objects/x launchermeta.mojang.com'), ['piston-data.mojang.com', 'launchermeta.mojang.com'])
  assert.deepEqual(findForbiddenHosts('http://textures.minecraft.net/texture/abc'), [])
  assert.equal(findMojangText('{"death.attack.anvil":"%1$s was squashed by a falling anvil"}').length, 1)
  assert.equal(findMojangText('NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.').length, 0)
})

test('manifest entries need hash, name, source, author and an open license', () => {
  assert.deepEqual(validateManifest({ assets: [entry(RED)] }), [])
  const problems = validateManifest({ assets: [{ sha256: 'x', name: 'a' }, entry(RED, { license: 'Mojang EULA' }), entry(RED)] })
  assert.ok(problems.some(p => p.includes('sha256')))
  assert.ok(problems.some(p => p.includes('"source"')))
  assert.ok(problems.some(p => p.includes('Mojang EULA')))
  assert.ok(problems.some(p => p.includes('duplicate')))
  assert.deepEqual(validateManifest({}), ['assets-manifest.json: no "assets" array'])
})

test('collectMedia finds files by extension and by content, and skips wasm', () => {
  const dist = tmpDir()
  write(dist, 'a.png', RED)
  write(dist, 'renamed.bin.dat', BLUE)
  write(dist, 'x.wasm', Buffer.from([0x00, 0x61, 0x73, 0x6D, 1, 0, 0, 0]))
  write(dist, 'js/app.js', `x="data:image/png;base64,${BLUE.toString('base64')}"`)
  const { items } = collectMedia(dist)
  assert.deepEqual(items.map(i => i.where.replace(/ \(.*/, '')).sort(), ['a.png', 'js/app.js', 'renamed.bin.dat'])
})

test('the audit passes a clean build and reports every kind of violation', async () => {
  const ref = tmpDir()
  write(ref, 'textures/stone.png', RED)
  write(ref, 'src/skin.ts', `export const steve = "data:image/png;base64,${pngOf(1, 2, 3).toString('base64')}"`)
  const reference = await collectReferenceHashes([{ dir: ref, label: 'mc-assets' }])
  assert.equal(reference.bytesHashes.size, 2)

  const clean = tmpDir()
  write(clean, 'own.png', BLUE)
  write(clean, 'index.js', 'console.log("NightLand")')
  const ok = await auditBuild({ distDir: clean, manifest: { assets: [entry(BLUE)] }, reference })
  assert.deepEqual(ok.violations, [])
  assert.match(formatReport(ok), /OK, no violations/)

  const dirty = tmpDir()
  write(dirty, 'own.png', BLUE)
  write(dirty, 'stone.png', RED) // the game's texture, even if someone lists it
  write(dirty, 'skin.js', `s="data:image/png;base64,${pngOf(1, 2, 3).toString('base64')}"`)
  write(dirty, 'other.png', pngOf(9, 9, 9)) // not listed
  write(dirty, 'old.ttf', Buffer.concat([Buffer.from([0, 1, 0, 0]), Buffer.alloc(64, 7)]))
  write(dirty, 'dl.js', 'fetch("https://piston-meta.mojang.com/mc/game/version_manifest.json")')
  write(dirty, 'lang.js', `x="${gzipSync('{"death.attack.anvil":"%1$s was squashed by a falling anvil"}').toString('base64')}"`)
  const forbidden = [{ sha256: sha256(Buffer.concat([Buffer.from([0, 1, 0, 0]), Buffer.alloc(64, 7)])), name: 'upstream assets/mojangles.ttf', what: 'font gry' }]
  const result = await auditBuild({
    distDir: dirty,
    manifest: { assets: [entry(BLUE), entry(RED, { name: 'stone' }), entry(Buffer.from('gone'), { name: 'removed' })] },
    reference,
    forbidden,
  })
  const kinds = result.violations.map(v => `${v.kind}:${v.where.replace(/ \(.*/, '')}`).sort()
  assert.deepEqual(kinds, [
    'host:dl.js',
    'mojang-text:lang.js',
    'mojang:old.ttf',
    'mojang:skin.js',
    'mojang:stone.png',
    'unlisted:other.png',
  ])
  assert.deepEqual(result.unused.map(e => e.name), ['removed'])
  const report = formatReport(result)
  assert.match(report, /6 violations/)
  assert.match(report, /Asset of the game \(3\)/)
  assert.match(report, /font gry/)
})

test('pixel comparison catches a re-encoded copy of a reference image', async (t) => {
  let sharp
  try {
    sharp = (await import('sharp')).default
  } catch {
    t.skip('no sharp')
    return
  }
  const ref = tmpDir()
  // two different pixels: a flat (one colour) picture would not count, see the next test
  const stone = await sharp(Buffer.from([255, 0, 0, 255, 0, 0, 255, 255]), { raw: { width: 2, height: 1, channels: 4 } }).png().toBuffer()
  write(ref, 'stone.png', stone)
  const reference = await collectReferenceHashes([{ dir: ref, label: 'mc-assets' }], { sharp })
  const dist = tmpDir()
  write(dist, 'copy.webp', await sharp(stone).webp({ lossless: true }).toBuffer())
  const result = await auditBuild({ distDir: dist, manifest: { assets: [] }, reference, sharp })
  assert.equal(result.violations.length, 1)
  assert.equal(result.violations[0].kind, 'mojang')
  assert.match(result.violations[0].detail, /same pixels as mc-assets\/stone\.png/)
})

test('flat pictures (one colour, e.g. fully transparent) are no copy; reviewed third-party files pass', async (t) => {
  let sharp
  try {
    sharp = (await import('sharp')).default
  } catch {
    t.skip('no sharp')
    return
  }
  const raw = (pixels, width) => sharp(Buffer.from(pixels), { raw: { width, height: pixels.length / 4 / width, channels: 4 } }).png()
  const ref = tmpDir()
  // fully transparent, with different hidden colours: still flat
  write(ref, 'empty.png', await raw([10, 20, 30, 0, 99, 0, 0, 0], 2).toBuffer())
  write(ref, 'lib.js', `export const font = "data:font/woff2;base64,${Buffer.from('wOF2-font-of-a-ui-library').toString('base64')}"`)
  const reference = await collectReferenceHashes([{ dir: ref, label: 'pkg' }], { sharp })
  const ours = await raw([0, 0, 0, 0, 0, 0, 0, 0], 2).png({ compressionLevel: 0 }).toBuffer()
  const font = Buffer.from('wOF2-font-of-a-ui-library')
  const dist = tmpDir()
  write(dist, 'ours.png', ours)
  write(dist, 'font.woff2', font)
  const manifest = { assets: [entry(ours), entry(font, { notFromGame: 'font ikon biblioteki UI, sprawdzony' })] }
  const result = await auditBuild({ distDir: dist, manifest, reference, sharp })
  assert.deepEqual(result.violations, [])
  // without the review the font is reported
  const unreviewed = await auditBuild({ distDir: dist, manifest: { assets: [entry(ours), entry(font)] }, reference, sharp })
  assert.deepEqual(unreviewed.violations.map(v => v.kind), ['mojang'])
  assert.match(validateManifest({ assets: [entry(font, { notFromGame: ' ' })] })[0], /notFromGame/)
})

test('a manifest includes other manifests', () => {
  const dir = tmpDir()
  fs.mkdirSync(path.join(dir, 'open'))
  fs.writeFileSync(path.join(dir, 'open/manifest.json'), JSON.stringify({ assets: [entry(RED, { name: 'from the pack' })] }))
  fs.writeFileSync(path.join(dir, 'main.json'), JSON.stringify({ include: ['open/manifest.json'], assets: [entry(BLUE)] }))
  const manifest = loadManifest(path.join(dir, 'main.json'))
  assert.deepEqual(manifest.assets.map(a => a.name).sort(), [entry(BLUE).name, 'from the pack'].sort())
})
