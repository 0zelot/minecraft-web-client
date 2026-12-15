// Textures drawn by code, for everything the open packs do not have. Made for NightLand, CC0.
// They depend only on the texture's name and size (a seeded random generator per name): never on the game's pixels.

import { createHash } from 'node:crypto'
import { blit, createImage, getPixel, setPixel } from './image.mjs'

// #region colours

/** dye colours (approximate, by name) */
export const DYES = {
  white: [233, 236, 236],
  orange: [240, 118, 19],
  magenta: [189, 68, 179],
  light_blue: [58, 175, 217],
  yellow: [248, 197, 39],
  lime: [112, 185, 25],
  pink: [237, 141, 172],
  gray: [62, 68, 71],
  light_gray: [142, 142, 134],
  silver: [142, 142, 134],
  cyan: [21, 137, 145],
  purple: [121, 42, 172],
  blue: [53, 57, 157],
  brown: [114, 71, 40],
  green: [84, 109, 27],
  red: [160, 39, 34],
  black: [21, 21, 26],
}

const WOODS = {
  oak: [162, 130, 78],
  spruce: [114, 84, 48],
  birch: [196, 179, 123],
  jungle: [160, 115, 80],
  acacia: [168, 90, 50],
  dark_oak: [66, 43, 20],
  pale_oak: [227, 217, 214],
  mangrove: [117, 54, 48],
  cherry: [226, 178, 172],
  bamboo: [194, 173, 80],
  crimson: [101, 48, 70],
  warped: [43, 104, 99],
  poplar: [180, 160, 110],
}

/** material words, most specific first: [word, colour, pattern] */
const MATERIALS = [
  ['deepslate', [77, 77, 82], 'rough'],
  ['blackstone', [42, 36, 41], 'rough'],
  ['basalt', [80, 80, 86], 'rough'],
  ['tuff', [108, 109, 102], 'rough'],
  ['calcite', [223, 224, 220], 'smooth'],
  ['dripstone', [134, 107, 92], 'rough'],
  ['andesite', [136, 136, 137], 'rough'],
  ['diorite', [188, 188, 189], 'rough'],
  ['granite', [149, 103, 85], 'rough'],
  ['cobblestone', [127, 127, 127], 'cobble'],
  ['cobbled', [80, 80, 84], 'cobble'],
  ['end_stone', [219, 222, 158], 'rough'],
  ['netherrack', [97, 38, 38], 'rough'],
  ['nether_brick', [44, 21, 26], 'bricks'],
  ['soul_sand', [81, 62, 50], 'rough'],
  ['soul_soil', [75, 57, 46], 'rough'],
  ['red_sandstone', [186, 99, 29], 'layered'],
  ['sandstone', [216, 203, 155], 'layered'],
  ['red_sand', [190, 102, 33], 'rough'],
  ['suspicious_sand', [219, 207, 163], 'rough'],
  ['sand', [219, 207, 163], 'rough'],
  ['suspicious_gravel', [131, 127, 126], 'cobble'],
  ['gravel', [131, 127, 126], 'cobble'],
  ['mud_brick', [137, 103, 79], 'bricks'],
  ['packed_mud', [142, 106, 79], 'rough'],
  ['mud', [60, 57, 60], 'rough'],
  ['clay', [160, 166, 179], 'smooth'],
  ['dirt', [134, 96, 67], 'rough'],
  ['farmland', [110, 75, 50], 'rough'],
  ['podzol', [91, 63, 24], 'rough'],
  ['mycelium', [111, 98, 101], 'rough'],
  ['grass_block', [109, 153, 48], 'rough'],
  ['moss', [89, 109, 45], 'rough'],
  ['snow', [249, 254, 254], 'smooth'],
  ['powder_snow', [248, 253, 253], 'smooth'],
  ['blue_ice', [116, 167, 253], 'smooth'],
  ['packed_ice', [141, 180, 250], 'smooth'],
  ['ice', [145, 183, 253], 'glassy'],
  ['obsidian', [21, 18, 30], 'rough'],
  ['bedrock', [85, 85, 85], 'cobble'],
  ['purpur', [169, 125, 169], 'tiles'],
  ['prismarine', [99, 156, 151], 'rough'],
  ['quartz', [235, 229, 222], 'smooth'],
  ['amethyst', [133, 97, 191], 'crystal'],
  ['sculk', [12, 30, 36], 'rough'],
  ['copper', [192, 107, 79], 'metal'],
  ['iron', [216, 216, 216], 'metal'],
  ['gold', [246, 208, 61], 'metal'],
  ['diamond', [98, 237, 228], 'metal'],
  ['emerald', [42, 203, 87], 'metal'],
  ['lapis', [30, 67, 140], 'metal'],
  ['redstone', [175, 24, 5], 'metal'],
  ['netherite', [66, 61, 63], 'metal'],
  ['coal', [16, 15, 15], 'metal'],
  ['resin', [227, 113, 26], 'rough'],
  ['glowstone', [171, 131, 84], 'crystal'],
  ['sea_lantern', [172, 199, 190], 'crystal'],
  ['shroomlight', [240, 146, 70], 'crystal'],
  ['froglight', [246, 240, 190], 'crystal'],
  ['magma', [142, 63, 31], 'crystal'],
  ['nether_wart', [114, 3, 2], 'rough'],
  ['wart', [114, 3, 2], 'rough'],
  ['honeycomb', [229, 148, 29], 'tiles'],
  ['honey', [251, 185, 52], 'glassy'],
  ['slime', [111, 192, 91], 'glassy'],
  ['sponge', [195, 192, 74], 'rough'],
  ['hay', [166, 136, 38], 'stalks'],
  ['bone', [229, 225, 207], 'stalks'],
  ['dried_kelp', [50, 58, 38], 'rough'],
  ['terracotta', [152, 94, 67], 'smooth'],
  ['brick', [150, 97, 83], 'bricks'],
  ['stone', [125, 125, 125], 'rough'],
  ['water', [63, 118, 228], 'liquid'],
  ['lava', [207, 92, 20], 'liquid'],
  ['fire', [228, 140, 30], 'flame'],
  ['portal', [110, 40, 200], 'liquid'],
  ['tnt', [219, 68, 26], 'smooth'],
  ['bookshelf', [117, 94, 60], 'shelves'],
  ['melon', [111, 145, 30], 'rough'],
  ['pumpkin', [198, 118, 24], 'stalks'],
  ['cactus', [85, 127, 43], 'stalks'],
  ['mushroom', [150, 111, 81], 'rough'],
  ['coral', [200, 80, 120], 'rough'],
  ['leaves', [72, 132, 42], 'leaves'],
  ['glass', [200, 225, 235], 'glass'],
  ['wool', [233, 236, 236], 'cloth'],
  ['carpet', [233, 236, 236], 'cloth'],
  ['concrete_powder', [200, 200, 200], 'rough'],
  ['concrete', [200, 200, 200], 'smooth'],
]

// #endregion

// #region random

export function rngFor (name) {
  const seed = createHash('sha256').update(name).digest()
  let a = seed.readUInt32LE(0)
  let b = seed.readUInt32LE(4)
  let c = seed.readUInt32LE(8)
  let d = seed.readUInt32LE(12)
  // sfc32
  return () => {
    a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0
    let t = (a + b) | 0
    a = b ^ (b >>> 9)
    b = (c + (c << 3)) | 0
    c = (c << 21) | (c >>> 11)
    d = (d + 1) | 0
    t = (t + d) | 0
    c = (c + t) | 0
    return (t >>> 0) / 4_294_967_296
  }
}

const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)))
const shade = ([r, g, b], f) => [clamp(r * f), clamp(g * f), clamp(b * f)]
const mix = (c1, c2, t) => [clamp(c1[0] + (c2[0] - c1[0]) * t), clamp(c1[1] + (c2[1] - c1[1]) * t), clamp(c1[2] + (c2[2] - c1[2]) * t)]

/** a colour for any name, used when nothing in the name says more */
export function hashColor (name) {
  const h = createHash('sha256').update(name).digest()
  const hue = h[0] / 255 * 360
  const s = 0.35 + h[1] / 255 * 0.3
  const l = 0.35 + h[2] / 255 * 0.25
  const k = (n) => (n + hue / 30) % 12
  const a = s * Math.min(l, 1 - l)
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  return [clamp(f(0) * 255), clamp(f(8) * 255), clamp(f(4) * 255)]
}

// #endregion

const words = (name) => name.toLowerCase().split(/[/_.\-]+/)

function dyeIn (name) {
  const lower = name.toLowerCase()
  for (const dye of ['light_blue', 'light_gray', ...Object.keys(DYES)]) {
    if (lower.includes(dye)) return DYES[dye]
  }
  return null
}

function woodIn (name) {
  const lower = name.toLowerCase()
  for (const [wood, color] of Object.entries(WOODS)) {
    if (lower.includes(wood)) return color
  }
  return null
}

function materialIn (name) {
  const lower = name.toLowerCase()
  for (const [word, color, pattern] of MATERIALS) {
    if (lower.includes(word)) return { color, pattern, word }
  }
  return null
}

function copperTint (name, color) {
  if (/oxidized/.test(name)) return [82, 162, 132]
  if (/weathered/.test(name)) return [108, 153, 110]
  if (/exposed/.test(name)) return [161, 125, 103]
  return color
}

// #region block patterns

/** base colour in four shades (few colours: pixel-art look, small PNGs) */
function fill (img, rng, base, amp = 0.12) {
  const shades = [-1, -1 / 3, 1 / 3, 1].map(k => shade(base, 1 + k * amp))
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) setPixel(img, x, y, shades[Math.floor(rng() * 4)])
  }
}

function border (img, color, width = 1) {
  for (let i = 0; i < width; i++) {
    for (let x = 0; x < img.width; x++) {
      setPixel(img, x, i, color)
      setPixel(img, x, img.height - 1 - i, color)
    }
    for (let y = 0; y < img.height; y++) {
      setPixel(img, i, y, color)
      setPixel(img, img.width - 1 - i, y, color)
    }
  }
}

const PATTERNS = {
  rough (img, rng, base) {
    fill(img, rng, base, 0.14)
    // a few darker and lighter clumps
    for (let i = 0; i < (img.width * img.height) / 24; i++) {
      const x = Math.floor(rng() * img.width)
      const y = Math.floor(rng() * img.height)
      const f = rng() < 0.5 ? 0.8 : 1.15
      setPixel(img, x, y, shade(base, f))
      setPixel(img, x + 1, y, shade(base, f * 1.03))
    }
  },
  smooth (img, rng, base) {
    fill(img, rng, base, 0.04)
  },
  cobble (img, rng, base) {
    fill(img, rng, base, 0.08)
    const s = Math.max(4, Math.round(img.width / 4))
    for (let y = 0; y < img.height; y++) {
      for (let x = 0; x < img.width; x++) {
        const row = Math.floor(y / s)
        const ox = row % 2 ? s / 2 : 0
        if ((x + ox) % s === 0 || y % s === 0) setPixel(img, x, y, shade(base, 0.62))
      }
    }
  },
  bricks (img, rng, base) {
    fill(img, rng, base, 0.08)
    const h = Math.max(2, Math.round(img.height / 4))
    const w = Math.max(4, Math.round(img.width / 2))
    const mortar = shade(base, 1.45)
    for (let y = 0; y < img.height; y++) {
      for (let x = 0; x < img.width; x++) {
        const row = Math.floor(y / h)
        const ox = row % 2 ? w / 2 : 0
        if (y % h === h - 1 || (x + ox) % w === 0) setPixel(img, x, y, mortar)
      }
    }
  },
  tiles (img, rng, base) {
    fill(img, rng, base, 0.06)
    const s = Math.max(4, Math.round(img.width / 2))
    for (let y = 0; y < img.height; y++) {
      for (let x = 0; x < img.width; x++) {
        if (x % s === 0 || y % s === 0) setPixel(img, x, y, shade(base, 0.75))
        else if (x % s === 1 || y % s === 1) setPixel(img, x, y, shade(base, 1.12))
      }
    }
  },
  layered (img, rng, base) {
    fill(img, rng, base, 0.05)
    const step = Math.max(3, Math.round(img.height / 4))
    for (let y = step; y < img.height; y += step) {
      for (let x = 0; x < img.width; x++) setPixel(img, x, y, shade(base, 0.86))
    }
  },
  metal (img, rng, base) {
    fill(img, rng, base, 0.03)
    border(img, shade(base, 0.7))
    for (let x = 1; x < img.width - 1; x++) setPixel(img, x, 1, shade(base, 1.2))
    for (let y = 1; y < img.height - 1; y++) setPixel(img, 1, y, shade(base, 1.15))
  },
  crystal (img, rng, base) {
    fill(img, rng, base, 0.1)
    for (let i = 0; i < img.width; i++) {
      const x = Math.floor(rng() * img.width)
      const y = Math.floor(rng() * img.height)
      setPixel(img, x, y, shade(base, 1.4))
    }
    border(img, shade(base, 0.8))
  },
  glass (img, rng, base) {
    // transparent with a frame and a highlight
    const frame = [...shade(base, 0.85), 255]
    border(img, frame)
    for (let i = 2; i < Math.min(img.width, img.height) / 2; i++) setPixel(img, i, img.height - 1 - i, [...shade(base, 1.1), 140])
  },
  glassy (img, rng, base) {
    for (let y = 0; y < img.height; y++) {
      for (let x = 0; x < img.width; x++) setPixel(img, x, y, [...shade(base, 0.95 + rng() * 0.1), 190])
    }
    border(img, [...shade(base, 0.8), 230])
  },
  cloth (img, rng, base) {
    fill(img, rng, base, 0.05)
    for (let y = 0; y < img.height; y += 2) {
      for (let x = (y / 2) % 2; x < img.width; x += 2) setPixel(img, x, y, shade(base, 0.93))
    }
  },
  leaves (img, rng, base) {
    for (let y = 0; y < img.height; y++) {
      for (let x = 0; x < img.width; x++) {
        if (rng() < 0.18) continue
        setPixel(img, x, y, shade(base, 0.75 + rng() * 0.45))
      }
    }
  },
  stalks (img, rng, base) {
    fill(img, rng, base, 0.06)
    for (let x = 0; x < img.width; x += 3) {
      for (let y = 0; y < img.height; y++) setPixel(img, x, y, shade(base, 0.82))
    }
  },
  shelves (img, rng, base) {
    PATTERNS.planks(img, rng, base)
    const h = Math.round(img.height / 2)
    for (const top of [1, h + 1]) {
      for (let x = 1; x < img.width - 1; x++) {
        const book = DYES[Object.keys(DYES)[Math.floor(x / 2) % 16]]
        for (let y = top; y < top + h - 3; y++) setPixel(img, x, y, shade(book, 0.85 + (x % 2) * 0.1))
      }
    }
  },
  planks (img, rng, base) {
    fill(img, rng, base, 0.05)
    const h = Math.max(2, Math.round(img.height / 4))
    for (let y = 0; y < img.height; y++) {
      const row = Math.floor(y / h)
      for (let x = 0; x < img.width; x++) {
        if (y % h === h - 1) setPixel(img, x, y, shade(base, 0.7))
        else if ((x + row * 5) % img.width === 0) setPixel(img, x, y, shade(base, 0.75))
      }
    }
  },
  log (img, rng, base) {
    const bark = shade(base, 0.6)
    fill(img, rng, bark, 0.1)
    for (let x = 0; x < img.width; x += 2 + Math.floor(rng() * 2)) {
      for (let y = 0; y < img.height; y++) if (rng() < 0.8) setPixel(img, x, y, shade(bark, 0.75))
    }
  },
  log_top (img, rng, base) {
    fill(img, rng, base, 0.05)
    const cx = (img.width - 1) / 2
    const cy = (img.height - 1) / 2
    for (let y = 0; y < img.height; y++) {
      for (let x = 0; x < img.width; x++) {
        const r = Math.max(Math.abs(x - cx), Math.abs(y - cy))
        if (r > img.width / 2 - 1.5) setPixel(img, x, y, shade(base, 0.6))
        else if (Math.round(r) % 3 === 0) setPixel(img, x, y, shade(base, 0.85))
      }
    }
  },
  liquid (img, rng, base) {
    for (let y = 0; y < img.height; y++) {
      for (let x = 0; x < img.width; x++) {
        const wave = Math.sin((x + y * 0.5) * 0.7) * 0.06
        setPixel(img, x, y, [...shade(base, 0.92 + wave + rng() * 0.08), 255])
      }
    }
  },
  flame (img, rng, base) {
    for (let x = 0; x < img.width; x++) {
      const h = Math.floor(img.height * (0.4 + rng() * 0.55))
      for (let y = img.height - h; y < img.height; y++) {
        const t = (y - (img.height - h)) / h
        setPixel(img, x, y, [...mix([255, 230, 120], base, 1 - t), 255])
      }
    }
  },
}

function plant (img, rng, name, color) {
  const green = /dead|dried|withered/.test(name) ? [120, 96, 60] : [74, 140, 48]
  const stems = /grass|fern|bush|roots|sprouts|seagrass|kelp|vine|dripleaf|crop|stage|wheat|carrots|potatoes|beetroots/.test(name) ? 4 : 1
  for (let s = 0; s < stems; s++) {
    let x = Math.floor(img.width * (stems === 1 ? 0.5 : (s + 0.5) / stems))
    for (let y = img.height - 1; y > img.height * (stems === 1 ? 0.35 : 0.15 + rng() * 0.3); y--) {
      setPixel(img, x, y, shade(green, 0.85 + rng() * 0.3))
      if (rng() < 0.25) x += rng() < 0.5 ? -1 : 1
    }
  }
  if (color && stems === 1) {
    const cx = Math.floor(img.width / 2)
    const cy = Math.floor(img.height * 0.3)
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (Math.abs(dx) + Math.abs(dy) <= 3) setPixel(img, cx + dx, cy + dy, shade(color, 0.9 + rng() * 0.2))
      }
    }
    setPixel(img, cx, cy, [250, 220, 70])
  }
}

const PLANT_WORDS = /sapling|flower|tulip|orchid|allium|bluet|daisy|poppy|dandelion|cornflower|lily_of|rose|grass(?!_block)|fern|bush|mushroom(?!_block|_stem)|fungus|roots|sprouts|seagrass|kelp|vine|petals|dripleaf|propagule|crop|_stage|wheat|carrots|potatoes|beetroots|sweet_berry|cocoa|torchflower|pitcher|eyeblossom|cactus_flower|wildflowers|leaf_litter|shrub|lichen|spore_blossom|hanging_moss|firefly/

/** a block texture (also block entities in the block atlas) */
export function blockTexture (name, width = 16, height = 16) {
  const img = createImage(width, height)
  const rng = rngFor(`block:${name}`)
  const lower = name.toLowerCase()
  if (/destroy_stage_(\d)/.test(lower)) return destroyStage(Number(/destroy_stage_(\d)/.exec(lower)[1]), width, height)
  if (PLANT_WORDS.test(lower) && !/_block|_planks|pot|_top$|_bottom$/.test(lower)) {
    plant(img, rng, lower, dyeIn(lower) ?? (/(poppy|rose)/.test(lower) ? DYES.red : /dandelion/.test(lower) ? DYES.yellow : /cornflower|orchid/.test(lower) ? DYES.light_blue : null))
    return img
  }
  const wood = woodIn(lower)
  if (wood && /log|stem|wood|hyphae|block(?!_)|planks|door|trapdoor|sign|fence|shelf|chest|boat|mosaic|leaves|sapling|button|pressure/.test(lower)) {
    if (/leaves/.test(lower)) {
      PATTERNS.leaves(img, rng, /cherry/.test(lower) ? [232, 165, 190] : /azalea/.test(lower) ? [90, 128, 50] : [72, 132, 42])
    } else if (/(log|stem)_top|_top$/.test(lower) && /log|stem|bamboo_block/.test(lower)) {
      PATTERNS.log_top(img, rng, /stripped/.test(lower) ? shade(wood, 1.05) : wood)
    } else if (/log|stem|wood|hyphae|bamboo_block/.test(lower) && !/stripped/.test(lower)) {
      PATTERNS.log(img, rng, wood)
    } else {
      PATTERNS.planks(img, rng, /stripped/.test(lower) ? shade(wood, 1.1) : wood)
      if (/door|trapdoor/.test(lower)) border(img, shade(wood, 0.6))
    }
    return img
  }
  const dye = dyeIn(lower)
  const mat = materialIn(lower)
  let base = mat?.color ?? dye ?? hashColor(lower)
  let pattern = mat?.pattern ?? 'rough'
  if (dye && mat && ['wool', 'carpet', 'concrete', 'concrete_powder', 'terracotta', 'glass', 'candle', 'bed', 'banner', 'shulker'].some(w => lower.includes(w))) {
    base = mat.word === 'terracotta' ? mix(dye, [152, 94, 67], 0.35) : dye
  } else if (dye && !mat) {
    base = dye
    pattern = 'cloth'
  }
  if (/copper/.test(lower)) base = copperTint(lower, base)
  if (/_ore$|_ore_/.test(lower)) {
    const host = /deepslate/.test(lower) ? [77, 77, 82] : /nether/.test(lower) ? [97, 38, 38] : [125, 125, 125]
    PATTERNS.rough(img, rng, host)
    const speck = mat?.word === 'stone' ? hashColor(lower) : base
    for (let i = 0; i < (width * height) / 10; i++) {
      const x = Math.floor(rng() * (width - 1))
      const y = Math.floor(rng() * (height - 1))
      setPixel(img, x, y, speck)
      setPixel(img, x + 1, y, shade(speck, 0.8))
      setPixel(img, x, y + 1, shade(speck, 1.15))
    }
    return img
  }
  if (/bricks?|tiles/.test(lower) && pattern !== 'bricks') pattern = /tiles/.test(lower) ? 'tiles' : 'bricks'
  if (/^polished|smooth/.test(lower)) pattern = 'smooth'
  if (/chiseled|cut_/.test(lower)) pattern = 'tiles'
  if (/glass/.test(lower)) pattern = 'glass'
  PATTERNS[pattern](img, rng, base)
  if (/polished|chiseled/.test(lower) && pattern !== 'glass') border(img, shade(base, 0.75))
  if (/cracked/.test(lower)) {
    let x = Math.floor(rng() * width)
    for (let y = 0; y < height; y++) {
      setPixel(img, x, y, shade(base, 0.45))
      x = Math.max(0, Math.min(width - 1, x + Math.floor(rng() * 3) - 1))
    }
  }
  if (/mossy/.test(lower)) {
    for (let i = 0; i < (width * height) / 5; i++) setPixel(img, Math.floor(rng() * width), Math.floor(rng() * height), [89, 109, 45])
  }
  if (/_top$/.test(lower)) {
    for (let i = 0; i < img.data.length; i += 4) {
      img.data[i] = clamp(img.data[i] * 1.06)
      img.data[i + 1] = clamp(img.data[i + 1] * 1.06)
      img.data[i + 2] = clamp(img.data[i + 2] * 1.06)
    }
  }
  return img
}

/** cracks over a transparent texture, more of them at each stage (0..9) */
export function destroyStage (stage, width = 16, height = 16) {
  const img = createImage(width, height)
  const rng = rngFor('destroy')
  const lines = 2 + stage * 2
  for (let l = 0; l < lines; l++) {
    let x = Math.floor(rng() * width)
    let y = Math.floor(rng() * height)
    const len = 3 + Math.floor(rng() * (3 + stage))
    for (let i = 0; i < len; i++) {
      setPixel(img, x, y, [20, 20, 20, 150 + stage * 10])
      x += Math.floor(rng() * 3) - 1
      y += Math.floor(rng() * 3) - 1
    }
  }
  return img
}

// #endregion

// #region items

const TOOL_MATERIALS = {
  wooden: [150, 116, 65], wood: [150, 116, 65], stone: [130, 130, 130], iron: [220, 220, 220], golden: [250, 214, 70], gold: [250, 214, 70],
  diamond: [98, 237, 228], netherite: [76, 70, 72], copper: [216, 125, 90], leather: [150, 90, 50], chainmail: [170, 170, 175], turtle: [70, 160, 70],
}

function toolMaterial (name) {
  for (const [word, color] of Object.entries(TOOL_MATERIALS)) if (name.includes(word)) return color
  return dyeIn(name) ?? materialIn(name)?.color ?? hashColor(name)
}

const S = 16

function shapeFromRows (img, rows, color, rng, ox = 0, oy = 0) {
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const ch = row[x]
      if (ch === '.' || ch === ' ') continue
      const c = ch === '#' ? shade(color, 0.95 + rng() * 0.1) : ch === 'd' ? shade(color, 0.65) : ch === 'l' ? shade(color, 1.25) : ch === 'h' ? [110, 80, 45] : ch === 'k' ? [40, 40, 40] : ch === 'w' ? [235, 235, 235] : color
      setPixel(img, x + ox, y + oy, c)
    }
  })
}

// 16x16 silhouettes, drawn for NightLand: # body, d dark edge, l light, h handle (wood), k dark detail
const ICONS = {
  sword: ['..............dd', '.............d#d', '............d#ld', '...........d#ld.', '..........d#ld..', '.........d#ld...', '........d#ld....', '..d....d#ld.....', '..dd..d#ld......', '...dd##ld.......', '....dhd.........', '...dhhd.........', '..dhh.dd........', '.dhh............', 'dhh.............', 'dd..............'],
  pickaxe: ['....dddddd......', '...d######d.....', '..d#ld...d#d....', '.d#d.....dh#d...', '.dd.....dh..dd..', '.......dh....d..', '......dh........', '.....dh.........', '....dh..........', '...dh...........', '..dh............', '.dh.............', 'dh..............', 'd...............', '................', '................'],
  axe: ['.......ddd......', '......d###d.....', '.....d#l##dd....', '.....d##ldh.....', '......ddh#d.....', '.......dh.......', '......dh........', '.....dh.........', '....dh..........', '...dh...........', '..dh............', '.dh.............', 'dh..............', 'd...............', '................', '................'],
  shovel: ['...........ddd..', '..........d##d..', '.........d#l#d..', '.........d##d...', '........dhdd....', '.......dh.......', '......dh........', '.....dh.........', '....dh..........', '...dh...........', '..dh............', '.dh.............', 'dh..............', 'd...............', '................', '................'],
  hoe: ['.......dddd.....', '......d####d....', '.......ddh#d....', '........dh......', '.......dh.......', '......dh........', '.....dh.........', '....dh..........', '...dh...........', '..dh............', '.dh.............', 'dh..............', 'd...............', '................', '................', '................'],
  helmet: ['................', '................', '................', '....dddddddd....', '...d########d...', '..d##########d..', '..d#l######l#d..', '..d##dddddd##d..', '..d#d......d#d..', '..d#d......d#d..', '..ddd......ddd..', '................', '................', '................', '................', '................'],
  chestplate: ['..ddd......ddd..', '.d##d......d##d.', 'd###dddddddd###d', 'd##############d', '.d############d.', '..d##l####l##d..', '..d##########d..', '..d##########d..', '..d##########d..', '..d##########d..', '..d##########d..', '..dddddddddddd..', '................', '................', '................', '................'],
  leggings: ['..dddddddddddd..', '..d##########d..', '..d##########d..', '..d####dd####d..', '..d###d..d###d..', '..d###d..d###d..', '..d###d..d###d..', '..d###d..d###d..', '..d###d..d###d..', '..d###d..d###d..', '..ddddd..ddddd..', '................', '................', '................', '................', '................'],
  boots: ['................', '................', '................', '................', '................', '..dddd....dddd..', '..d##d....d##d..', '..d##d....d##d..', '..d##d....d##d..', '..d##d....d##d..', '.d###d....d###d.', 'd####d....d####d', 'dddddd....dddddd', '................', '................', '................'],
  ingot: ['................', '................', '................', '................', '.......dddddd...', '.....dd#lll##d..', '...dd#######dd..', '.dd########d....', 'd##########d....', 'd#########dd....', 'dddddddddd......', '................', '................', '................', '................', '................'],
  nugget: ['................', '................', '................', '................', '................', '......ddd.......', '.....d#l#d......', '....d##l##d.....', '....d#####d.....', '.....d###d......', '......ddd.......', '................', '................', '................', '................', '................'],
  gem: ['................', '................', '.....dddddd.....', '....d#llll#d....', '...d#l####l#d...', '..d##########d..', '..d##########d..', '...d########d...', '....d######d....', '.....d####d.....', '......d##d......', '.......dd.......', '................', '................', '................', '................'],
  dust: ['................', '................', '................', '................', '................', '.......#........', '.....#####......', '....##l####.....', '...#########....', '..###########...', '..dddddddddd....', '................', '................', '................', '................', '................'],
  bucket: ['................', '................', '................', '...dddddddddd...', '..d##########d..', '..dkkkkkkkkkkd..', '..d##########d..', '...d########d...', '...d########d...', '...d##l#####d...', '....d######d....', '....dddddddd....', '................', '................', '................', '................'],
  bottle: ['................', '......dddd......', '.......hh.......', '......d##d......', '......d##d......', '.....d####d.....', '....d######d....', '...d##l#####d...', '...d########d...', '...d########d...', '...d########d...', '....d######d....', '.....dddddd.....', '................', '................', '................'],
  book: ['................', '................', '...dddddddddd...', '..d#########dd..', '..d#l#######wd..', '..d##ddddd##wd..', '..d#########wd..', '..d#########wd..', '..d#########wd..', '..d#########wd..', '..d#########wd..', '..d#########wd..', '..dddddddddddd..', '................', '................', '................'],
  paper: ['................', '................', '...dddddddddd...', '...d########d...', '...d#kkkkkk#d...', '...d########d...', '...d#kkkkk##d...', '...d########d...', '...d#kkkkkk#d...', '...d########d...', '...d#kkkk###d...', '...d########d...', '...dddddddddd...', '................', '................', '................'],
  disc: ['................', '.....dddddd.....', '...dd######dd...', '..d##########d..', '..d###dddd###d..', '.d###d####d###d.', '.d##d##ll##d##d.', '.d##d#l##l#d##d.', '.d##d##ll##d##d.', '.d###d####d###d.', '..d###dddd###d..', '..d##########d..', '...dd######dd...', '.....dddddd.....', '................', '................'],
  egg: ['................', '................', '......dddd......', '.....d####d.....', '....d##l###d....', '....d#l####d....', '...d###kk###d...', '...d##kkkk##d...', '...d###kk###d...', '...d########d...', '....d######d....', '.....dddddd.....', '................', '................', '................', '................'],
  food: ['................', '................', '................', '.....dddddd.....', '....d######d....', '...d##l#####d...', '..d#l########d..', '..d##########d..', '..d##########d..', '...d########d...', '....dddddddd....', '................', '................', '................', '................', '................'],
  stick: ['................', '................', '............dd..', '...........dhd..', '..........dhd...', '.........dhd....', '........dhd.....', '.......dhd......', '......dhd.......', '.....dhd........', '....dhd.........', '...dhd..........', '...dd...........', '................', '................', '................'],
  arrow: ['...........dddd.', '............d##d', '...........d#ld.', '..........dhd.d.', '.........dhd....', '........dhd.....', '.......dhd......', '......dhd.......', '.....dhd........', '....dhd.........', '.kkdhd..........', '.kkhd...........', '..kk............', '................', '................', '................'],
  slot: ['................', '................', '................', '.....dddddd.....', '....d......d....', '...d........d...', '...d........d...', '...d........d...', '...d........d...', '...d........d...', '...d........d...', '....d......d....', '.....dddddd.....', '................', '................', '................'],
}

const ICON_RULES = [
  [/empty_slot|empty_armor_slot/, 'slot'],
  [/sword|spear/, 'sword'],
  [/pickaxe/, 'pickaxe'],
  [/_axe$|^axe/, 'axe'],
  [/shovel/, 'shovel'],
  [/_hoe$/, 'hoe'],
  [/helmet|_cap$|turtle_scute/, 'helmet'],
  [/chestplate|tunic/, 'chestplate'],
  [/leggings|pants/, 'leggings'],
  [/boots/, 'boots'],
  [/ingot|brick$|netherite_scrap|scute/, 'ingot'],
  [/nugget/, 'nugget'],
  [/diamond$|emerald$|quartz$|amethyst_shard|shard|crystal|echo|lapis_lazuli|heart_of_the_sea|nether_star|prismarine/, 'gem'],
  [/dust|powder|sugar|gunpowder|redstone$|glowstone|blaze_powder|dye$|bone_meal|ink_sac/, 'dust'],
  [/bucket/, 'bucket'],
  [/potion|bottle|honey_bottle|dragon_breath/, 'bottle'],
  [/book|written|writable/, 'book'],
  [/paper|map|banner_pattern|pattern$|template/, 'paper'],
  [/music_disc|disc_fragment/, 'disc'],
  [/spawn_egg|^egg|_egg$/, 'egg'],
  [/stick|rod|bone$|blaze_rod|breeze_rod/, 'stick'],
  [/arrow/, 'arrow'],
  [/apple|bread|beef|porkchop|chicken|mutton|rabbit|cod|salmon|potato|carrot|beetroot|melon_slice|cookie|pie|stew|soup|berries|fish|kelp|chorus|cake|steak|food/, 'food'],
]

/** an item icon (also used for the GUI icons in the beacon screen) */
export function itemTexture (name, width = S, height = S) {
  const lower = name.toLowerCase().replace(/^[\d.]+\//, '')
  const rng = rngFor(`item:${lower}`)
  const img = createImage(S, S)
  const rule = ICON_RULES.find(([re]) => re.test(lower))
  const color = /spawn_egg/.test(lower) ? hashColor(lower) : toolMaterial(lower)
  if (rule) {
    shapeFromRows(img, ICONS[rule[1]], rule[1] === 'slot' ? [139, 139, 139] : color, rng)
    if (rule[1] === 'slot') {
      for (let i = 3; i < img.data.length; i += 4) if (img.data[i]) img.data[i] = 150
    }
  } else if (PLANT_WORDS.test(lower) || /seeds|sapling/.test(lower)) {
    plant(img, rng, lower, dyeIn(lower))
  } else {
    shapeFromRows(img, ICONS.gem, color, rng)
  }
  if (width === S && height === S) return img
  // other sizes: centred, scaled by whole pixels
  const out = createImage(width, height)
  const scale = Math.max(1, Math.floor(Math.min(width, height) / S))
  const scaled = createImage(S * scale, S * scale)
  for (let y = 0; y < scaled.height; y++) for (let x = 0; x < scaled.width; x++) setPixel(scaled, x, y, getPixel(img, Math.floor(x / scale), Math.floor(y / scale)))
  blit(out, scaled, Math.floor((width - scaled.width) / 2), Math.floor((height - scaled.height) / 2))
  return out
}

// #endregion

// #region entities, GUI, misc

const MOB_COLORS = [
  [/zombie|drowned|husk/, [80, 130, 70]],
  [/skeleton|stray|bogged/, [205, 205, 200]],
  [/creeper/, [90, 170, 70]],
  [/spider/, [60, 50, 45]],
  [/enderman|ender_dragon|enderdragon|endermite/, [30, 25, 35]],
  [/cow|mooshroom/, [90, 60, 40]],
  [/pig|hoglin|piglin/, [230, 160, 160]],
  [/sheep/, [230, 230, 230]],
  [/chicken/, [240, 240, 240]],
  [/villager|illager|pillager|vindicator|evoker|witch|wandering_trader/, [150, 110, 80]],
  [/iron_golem/, [190, 185, 175]],
  [/snow_golem/, [240, 245, 250]],
  [/slime/, [110, 190, 90]],
  [/magmacube|magma_cube/, [150, 60, 30]],
  [/horse|donkey|mule|camel|llama/, [150, 105, 65]],
  [/wolf/, [190, 190, 185]],
  [/cat|ocelot|fox/, [220, 140, 60]],
  [/bee/, [235, 190, 60]],
  [/axolotl/, [240, 160, 190]],
  [/frog|tadpole|turtle/, [100, 150, 80]],
  [/fish|cod|salmon|dolphin|squid|guardian/, [100, 140, 170]],
  [/bear/, [240, 240, 235]],
  [/panda/, [235, 235, 235]],
  [/blaze/, [250, 200, 60]],
  [/ghast/, [235, 235, 235]],
  [/shulker/, [150, 110, 160]],
  [/allay|vex/, [120, 200, 230]],
  [/warden|sculk/, [20, 50, 60]],
  [/wither/, [40, 40, 40]],
  [/chest|boat|sign|bed|minecart/, [150, 110, 70]],
  [/banner|shield/, [220, 220, 220]],
  [/player|steve|alex|zuri|sunny|noor|makena|kai|efe|ari/, [120, 90, 70]],
]

/** layers drawn over another texture of the same mob (eyes, overlays, markings, saddles): empty */
const OVERLAY_WORDS = /overlay|_eyes|eyes_|emissive|_glow\b|crackiness|markings|collar|saddle|_armor$|charge|_outer|spots|bloom/

/** a layer drawn over another texture of the same mob (eyes, overlays, markings, saddles) */
export const isOverlayTexture = (name) => OVERLAY_WORDS.test(name.toLowerCase()) && !/glow_squid/.test(name.toLowerCase())

/** the colour that tells a variant apart (dye, copper age, wood, mob), for recolouring a texture of another variant */
export function variantColor (name) {
  const last = name.toLowerCase().split('/').at(-1)
  if (/copper|oxidized|weathered|exposed/.test(last)) return copperTint(last, [192, 107, 79])
  return dyeIn(last) ?? woodIn(last) ?? materialIn(last)?.color ?? hashColor(last)
}

/** a texture tinted towards `color` (light and shade kept) */
export function recolour (image, color, amount = 0.45) {
  const out = { width: image.width, height: image.height, data: Buffer.from(image.data) }
  for (let i = 0; i < out.data.length; i += 4) {
    if (!out.data[i + 3]) continue
    const l = (out.data[i] * 0.3 + out.data[i + 1] * 0.59 + out.data[i + 2] * 0.11) / 255
    for (let c = 0; c < 3; c++) out.data[i + c] = clamp(out.data[i + c] * (1 - amount) + color[c] * Math.min(1.4, l * 1.6) * amount)
  }
  return out
}

/** an entity texture: noise in a colour that fits the mob, over the whole texture (the UV layout is not known) */
export function entityTexture (name, width, height) {
  const lower = name.toLowerCase()
  const img = createImage(width, height)
  if (OVERLAY_WORDS.test(lower) && !/glow_squid/.test(lower)) return img
  const rng = rngFor(`entity:${lower}`)
  const color = dyeIn(lower.split('/').at(-1)) ?? MOB_COLORS.find(([re]) => re.test(lower))?.[1] ?? woodIn(lower) ?? hashColor(lower)
  PATTERNS.rough(img, rng, color)
  return img
}

/** a NightLand-style GUI panel of the given size, for screens no open pack draws */
export function guiPanel (width, height, panel = { x: 0, y: 0, w: width, h: height }) {
  const img = createImage(width, height)
  const bg = [42, 56, 74]
  const edgeLight = [92, 122, 158]
  const edgeDark = [16, 22, 31]
  for (let y = panel.y; y < panel.y + panel.h; y++) {
    for (let x = panel.x; x < panel.x + panel.w; x++) {
      const top = y === panel.y || x === panel.x
      const bottom = y === panel.y + panel.h - 1 || x === panel.x + panel.w - 1
      setPixel(img, x, y, top ? edgeLight : bottom ? edgeDark : bg)
    }
  }
  return img
}

/** an 18x18 status effect icon: a coloured disc */
export function effectIcon (name, width = 18, height = 18) {
  const img = createImage(width, height)
  const color = /poison|nausea|hunger|wither|weakness|slowness|mining_fatigue|blindness|darkness|bad_omen|unluck|instant_damage|infested|oozing|weaving|raid/.test(name) ? mix(hashColor(name), [90, 40, 40], 0.5) : hashColor(name)
  const cx = (width - 1) / 2
  const cy = (height - 1) / 2
  const r = Math.min(width, height) / 2 - 1.5
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const d = Math.hypot(x - cx, y - cy)
      if (d <= r) setPixel(img, x, y, d > r - 1.2 ? shade(color, 0.6) : (x < cx && y < cy ? shade(color, 1.2) : color))
    }
  }
  return img
}

/** an empty (transparent) image: for things that only show the game's own branding (title logo) */
export const transparent = (width, height) => createImage(width, height)

/** a small GUI sprite drawn from its name (progress arrows, buttons, text fields, enchanting slots) */
export function guiSprite (name, width, height) {
  const lower = name.toLowerCase()
  const img = createImage(width, height)
  const rng = rngFor(`gui:${lower}`)
  const disabled = /disabled/.test(lower)
  const highlighted = /highlighted|selected|hover/.test(lower)
  if (/progress|fuel|lit_|burn|arrow|bubbles/.test(lower)) {
    const color = /lit_|burn|fuel/.test(lower) ? [240, 150, 40] : [235, 235, 235]
    for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) setPixel(img, x, y, shade(color, 0.9 + rng() * 0.15))
    return img
  }
  if (/level_(\d)/.test(lower)) {
    const n = Number(/level_(\d)/.exec(lower)[1])
    const color = disabled ? [90, 90, 90] : [120, 230, 120]
    for (let i = 0; i < n; i++) {
      const x = Math.floor(width * (i + 1) / (n + 1))
      for (let dy = -2; dy <= 2; dy++) for (let dx = -1; dx <= 1; dx++) setPixel(img, x + dx, Math.floor(height / 2) + dy, color)
    }
    return img
  }
  if (/confirm/.test(lower) || /cancel/.test(lower)) {
    const color = /confirm/.test(lower) ? [80, 200, 90] : [220, 70, 60]
    for (let i = 3; i < Math.min(width, height) - 3; i++) {
      setPixel(img, i, i, color)
      if (/cancel/.test(lower)) setPixel(img, width - 1 - i, i, color)
      else if (i > Math.min(width, height) / 2) setPixel(img, i, Math.min(width, height) - i, color)
    }
    return img
  }
  const base = disabled ? [70, 70, 74] : highlighted ? [92, 143, 199] : /text_field|slot/.test(lower) ? [24, 30, 40] : [55, 90, 127]
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const edge = x === 0 || y === 0 || x === width - 1 || y === height - 1
      setPixel(img, x, y, edge ? shade(base, highlighted ? 1.4 : 0.6) : base)
    }
  }
  return img
}

// #endregion

// #region containers and sky

const PANEL = { fill: [176, 190, 208], light: [226, 234, 244], dark: [92, 108, 130] }
const SLOT = { fill: [120, 134, 154], light: [236, 242, 250], dark: [60, 72, 90] }

function bevel (img, x, y, w, h, { fill, light, dark }) {
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) {
      const topLeft = yy === y || xx === x
      const bottomRight = yy === y + h - 1 || xx === x + w - 1
      setPixel(img, xx, yy, topLeft && !bottomRight ? dark : bottomRight && !topLeft ? light : fill)
    }
  }
}

/**
 * A container screen (sheet of `width` x `height`, usually 256x256): a NightLand panel of `panel` size at 0,0 with item slots
 * where the screen puts items (positions from the inventory registry of minecraft-inventory, MIT). Light, so that the
 * dark title text stays readable.
 */
export function containerTexture (width, height, panel, slots = []) {
  const img = createImage(width, height)
  const { w, h } = panel
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const corner = (x < 2 || x >= w - 2) && (y < 2 || y >= h - 2)
      if (corner && (x === 0 || x === w - 1) && (y === 0 || y === h - 1)) continue
      const edgeTL = x <= 1 || y <= 1
      const edgeBR = x >= w - 2 || y >= h - 2
      setPixel(img, x, y, edgeTL && !edgeBR ? PANEL.light : edgeBR && !edgeTL ? PANEL.dark : PANEL.fill)
    }
  }
  for (const slot of slots) {
    const size = slot.resultSlot ? 26 : 18
    const off = slot.resultSlot ? 5 : 1
    bevel(img, slot.x - off, slot.y - off, size, size, SLOT)
  }
  return img
}

/** the sun: a warm disc with a soft edge, centred */
export function sunTexture (width = 32, height = 32) {
  const img = createImage(width, height)
  const c = (width - 1) / 2
  const r = width / 4
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const d = Math.hypot(x - c, y - (height - 1) / 2)
      if (d <= r) setPixel(img, x, y, mix([255, 250, 214], [255, 214, 120], d / r))
      else if (d <= r + 3) setPixel(img, x, y, [255, 220, 140, Math.round(160 * (1 - (d - r) / 3))])
    }
  }
  return img
}

/** moon phases: 4 x 2 frames, full moon first, the lit part shrinking to the new moon and growing back */
export function moonPhasesTexture (width = 128, height = 64) {
  const img = createImage(width, height)
  const fw = width / 4
  const fh = height / 2
  const r = fw / 5
  for (let phase = 0; phase < 8; phase++) {
    const ox = (phase % 4) * fw
    const oy = Math.floor(phase / 4) * fh
    // 1 = full moon, -1 = new moon; waning (phases 1-3) lit on the left, waxing (5-7) on the right
    const k = Math.cos(phase / 8 * Math.PI * 2)
    for (let y = 0; y < fh; y++) {
      for (let x = 0; x < fw; x++) {
        const dx = x - (fw - 1) / 2
        const dy = y - (fh - 1) / 2
        if (Math.hypot(dx, dy) > r) continue
        const half = Math.sqrt(Math.max(0, r * r - dy * dy))
        const lit = phase <= 4 ? dx <= half * k : dx >= -half * k
        setPixel(img, ox + x, oy + y, lit ? [236, 238, 246] : [60, 64, 80])
      }
    }
  }
  return img
}

/** cloud map: white where there are clouds (smooth noise over a threshold), transparent elsewhere; wraps around */
export function cloudsTexture (width = 256, height = 256) {
  const img = createImage(width, height)
  const rng = rngFor('clouds')
  const cell = 16
  const gw = width / cell
  const gh = height / cell
  const grid = Array.from({ length: gw * gh }, () => rng())
  const at = (gx, gy) => grid[((gy + gh) % gh) * gw + ((gx + gw) % gw)]
  const smooth = (t) => t * t * (3 - 2 * t)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const gx = Math.floor(x / cell)
      const gy = Math.floor(y / cell)
      const fx = smooth((x % cell) / cell)
      const fy = smooth((y % cell) / cell)
      const v = (at(gx, gy) * (1 - fx) + at(gx + 1, gy) * fx) * (1 - fy) + (at(gx, gy + 1) * (1 - fx) + at(gx + 1, gy + 1) * fx) * fy
      const detail = rng() * 0.08
      if (v + detail > 0.62) setPixel(img, x, y, [255, 255, 255, 255])
    }
  }
  return img
}

/** a sheet of weather streaks (rain: thin blue lines, snow: white dots) */
export function weatherTexture (name, width = 64, height = 256) {
  const img = createImage(width, height)
  const rng = rngFor(`weather:${name}`)
  const snow = /snow/.test(name)
  for (let i = 0; i < width * height / (snow ? 40 : 60); i++) {
    const x = Math.floor(rng() * width)
    const y = Math.floor(rng() * height)
    if (snow) setPixel(img, x, y, [250, 250, 255, 230])
    else for (let k = 0; k < 4; k++) setPixel(img, x, y + k, [140, 170, 230, 170])
  }
  return img
}

/** missing texture marker of NightLand: a dark blue / light blue check */
export function missingTexture (width = 16, height = 16) {
  const img = createImage(width, height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      setPixel(img, x, y, (Math.floor(x / (width / 2)) + Math.floor(y / (height / 2))) % 2 ? [55, 90, 127] : [10, 14, 22])
    }
  }
  return img
}

// #endregion

/** the main colour of a mob (spawn eggs, entity textures) */
export const mobColor = (name) => MOB_COLORS.find(([re]) => re.test(name))?.[1] ?? hashColor(name)

/** a particle: a soft dot in a colour from the name */
export function particleTexture (name, width = 8, height = 8) {
  const img = createImage(width, height)
  const color = dyeIn(name) ?? hashColor(name)
  const c = (width - 1) / 2
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const d = Math.hypot(x - c, y - (height - 1) / 2) / (width / 2)
      if (d < 1) setPixel(img, x, y, [...shade(color, 1.2 - d * 0.4), Math.round(255 * (1 - d * d))])
    }
  }
  return img
}

/**
 * a whole interface sheet (widgets, icons, bars) that no open pack has: left empty (the client then shows no hotbar frame,
 * hearts, etc.), the build stays free of the game's graphics. All sheets the client uses now come from PPCE.
 */
export function guiSheet (name, width, height) {
  return createImage(width, height)
}
