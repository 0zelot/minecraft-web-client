// Small RGBA image helpers on top of sharp (dev dependency of the build).
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const require = createRequire(path.join(root, 'package.json'))
export const sharp = require('sharp')

/** @typedef {{ width: number, height: number, data: Buffer }} Image  RGBA, 4 bytes per pixel */

export const createImage = (width, height) => ({ width, height, data: Buffer.alloc(width * height * 4) })

/** @returns {Promise<Image>} */
export async function decode (input) {
  const { data, info } = await sharp(input, { failOn: 'none' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return { width: info.width, height: info.height, data }
}

/** PNG bytes, deterministic (no metadata), max compression */
export async function encode (image) {
  return sharp(image.data, { raw: { width: image.width, height: image.height, channels: 4 } })
    .png({ compressionLevel: 9, adaptiveFiltering: true, palette: false })
    .toBuffer()
}

/** nearest-neighbour resize (pixel art) */
export function resize (image, width, height) {
  if (image.width === width && image.height === height) return image
  const out = createImage(width, height)
  for (let y = 0; y < height; y++) {
    const sy = Math.min(image.height - 1, Math.floor(y * image.height / height))
    for (let x = 0; x < width; x++) {
      const sx = Math.min(image.width - 1, Math.floor(x * image.width / width))
      image.data.copy(out.data, (y * width + x) * 4, (sy * image.width + sx) * 4, (sy * image.width + sx) * 4 + 4)
    }
  }
  return out
}

export function crop (image, x, y, width, height) {
  const out = createImage(width, height)
  for (let row = 0; row < height; row++) {
    const sy = y + row
    if (sy < 0 || sy >= image.height) continue
    for (let col = 0; col < width; col++) {
      const sx = x + col
      if (sx < 0 || sx >= image.width) continue
      image.data.copy(out.data, (row * width + col) * 4, (sy * image.width + sx) * 4, (sy * image.width + sx) * 4 + 4)
    }
  }
  return out
}

export function blit (target, source, x, y) {
  for (let row = 0; row < source.height; row++) {
    const ty = y + row
    if (ty < 0 || ty >= target.height) continue
    for (let col = 0; col < source.width; col++) {
      const tx = x + col
      if (tx < 0 || tx >= target.width) continue
      source.data.copy(target.data, (ty * target.width + tx) * 4, (row * source.width + col) * 4, (row * source.width + col) * 4 + 4)
    }
  }
}

export const getPixel = (image, x, y) => {
  const i = (y * image.width + x) * 4
  return [image.data[i], image.data[i + 1], image.data[i + 2], image.data[i + 3]]
}

export const setPixel = (image, x, y, [r, g, b, a = 255]) => {
  if (x < 0 || y < 0 || x >= image.width || y >= image.height) return
  const i = (y * image.width + x) * 4
  image.data[i] = r
  image.data[i + 1] = g
  image.data[i + 2] = b
  image.data[i + 3] = a
}

/**
 * How much of `candidate` is a copy of `original` (same size): the share of pixels visible in either image that are
 * the same in both (each channel within `tolerance`). 0 = nothing alike, 1 = identical.
 */
export function sameness (candidate, original, tolerance = 4) {
  if (candidate.width !== original.width || candidate.height !== original.height) {
    original = resize(original, candidate.width, candidate.height)
  }
  let visible = 0
  let same = 0
  const a = candidate.data
  const b = original.data
  for (let i = 0; i < a.length; i += 4) {
    const va = a[i + 3] > 8
    const vb = b[i + 3] > 8
    if (!va && !vb) continue
    visible++
    if (va && vb && Math.abs(a[i] - b[i]) <= tolerance && Math.abs(a[i + 1] - b[i + 1]) <= tolerance && Math.abs(a[i + 2] - b[i + 2]) <= tolerance) same++
  }
  return visible ? same / visible : 1
}

/**
 * How well the candidate fits the UV layout of the original, compared in cells of `cell` pixels so that different pixel art
 * on the same UV parts still matches:
 *  - iou: overlap of the visible cells (intersection over union);
 *  - coverage: share of the original's visible cells that the candidate also fills (the parts the model shows).
 */
export function layoutScores (candidate, original, cell = 1) {
  if (candidate.width !== original.width || candidate.height !== original.height) {
    original = resize(original, candidate.width, candidate.height)
  }
  const cols = Math.ceil(candidate.width / cell)
  const rows = Math.ceil(candidate.height / cell)
  const mask = (image) => {
    const out = new Uint8Array(cols * rows)
    for (let y = 0; y < image.height; y++) {
      for (let x = 0; x < image.width; x++) {
        if (image.data[(y * image.width + x) * 4 + 3] > 8) out[Math.floor(y / cell) * cols + Math.floor(x / cell)] = 1
      }
    }
    return out
  }
  const a = mask(candidate)
  const b = mask(original)
  let union = 0
  let both = 0
  let needed = 0
  for (let i = 0; i < a.length; i++) {
    if (a[i] || b[i]) union++
    if (a[i] && b[i]) both++
    if (b[i]) needed++
  }
  return { iou: union ? both / union : 1, coverage: needed ? both / needed : 1 }
}

/** overlap of the visible areas (intersection over union, pixel by pixel) */
export const layoutMatch = (candidate, original, cell = 1) => layoutScores(candidate, original, cell).iou

export const isFullyTransparent = (image) => {
  for (let i = 3; i < image.data.length; i += 4) if (image.data[i] > 0) return false
  return true
}
