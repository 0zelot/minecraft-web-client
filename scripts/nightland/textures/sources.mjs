// Open texture sources and how a game texture name maps onto them.
//
//  - Pixel Perfection Community Edition (PPCE): a resource pack for 1.16.2, so its files have the game's own paths
//    (assets/minecraft/textures/block/stone.png). CC BY-SA 4.0, XSSheep and the community.
//  - VoxeLibre: a Luanti game whose textures are mostly Pixel Perfection, with its own names
//    (mcl_copper_oxidized_cut.png for oxidized_cut_copper). Media CC BY-SA 3.0 unless noted (see LEGAL.md there).

import fs from 'node:fs'
import path from 'node:path'
import { walkFiles } from '../assetAudit.mjs'

export const PPCE_INFO = {
  name: 'Pixel Perfection Community Edition',
  url: 'https://github.com/Athemis/PixelPerfectionCE',
  author: 'XSSheep; StonePendant, freejusticehere, Stingraych, Nova_Wostra, lazerl0rd, Athemis (Community Edition)',
  license: 'CC-BY-SA-4.0',
}

export const VOXELIBRE_INFO = {
  name: 'VoxeLibre',
  url: 'https://github.com/VoxeLibre/VoxeLibre',
  author: 'VoxeLibre contributors; most textures based on Pixel Perfection by XSSheep',
  license: 'CC-BY-SA-3.0',
}

/** licenses of VoxeLibre media that differ from its default (LEGAL.md of VoxeLibre) */
export function voxelibreLicense (relPath) {
  const name = relPath.toLowerCase()
  if (name.includes('glazed_terracotta')) return { license: 'CC-BY-SA-4.0', author: 'MysticTempest (VoxeLibre)' }
  if (name.includes('cherry')) return { license: 'CC-BY-SA-4.0', author: 'Nova_Wostra, EmoryNB, Wbjitscool (VoxeLibre)' }
  if (name.includes('charcoal_block')) return { license: 'CC-BY-SA-4.0', author: 'blitzdoughnuts (VoxeLibre), based on Pixel Perfection by XSSheep' }
  if (name.includes('trim')) return { license: 'CC-BY-4.0', author: 'Aeonix_Aeon (VoxeLibre)' }
  return { license: VOXELIBRE_INFO.license, author: VOXELIBRE_INFO.author }
}

export class Ppce {
  constructor (root) {
    this.root = root
    this.textures = path.join(root, 'assets/minecraft/textures')
  }

  /** a texture by its path under textures/, e.g. "block/stone" */
  file (texturePath) {
    const file = path.join(this.textures, `${texturePath}.png`)
    return fs.existsSync(file) ? file : null
  }

  /** the animation of a texture (its .mcmeta), if any */
  mcmeta (texturePath) {
    const file = path.join(this.textures, `${texturePath}.png.mcmeta`)
    if (!fs.existsSync(file)) return null
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'))
    } catch {
      return null
    }
  }

  rel (file) {
    return path.relative(this.root, file).split(path.sep).join('/')
  }
}

const SYNONYMS = {
  blossom: '',
  tree: '',
  wood: 'planks',
}

const tokensOf = (name) => name.toLowerCase().replace(/\.png$/, '').split(/[_\-.]+/).filter(Boolean)
const tokenKey = (tokens) => [...tokens].sort().join(' ')

export class VoxeLibre {
  constructor (root) {
    this.root = root
    /** token set -> files (shortest prefix strip first) */
    this.byTokens = new Map()
    for (const file of walkFiles(root)) {
      if (!file.endsWith('.png')) continue
      if (file.includes(`${path.sep}tools${path.sep}`) || file.includes('screenshot')) continue
      const tokens = tokensOf(path.basename(file))
      // strip 0..3 leading tokens that name the mod (mcl_core_..., mobs_mc_..., mcl_colorblocks_...)
      for (let strip = 0; strip <= Math.min(3, tokens.length - 1); strip++) {
        const rest = tokens.slice(strip)
        const key = tokenKey(rest)
        if (!this.byTokens.has(key)) this.byTokens.set(key, [])
        this.byTokens.get(key).push({ file, strip })
      }
    }
    for (const list of this.byTokens.values()) list.sort((a, b) => a.strip - b.strip)
  }

  /** candidate files for a game texture name like "oxidized_cut_copper" (no folder) */
  find (gameName) {
    const tokens = tokensOf(gameName)
    const variants = [tokens]
    const mapped = tokens.map(t => SYNONYMS[t] ?? t).filter(Boolean)
    if (tokenKey(mapped) !== tokenKey(tokens)) variants.push(mapped)
    const out = []
    for (const variant of variants) {
      for (const hit of this.byTokens.get(tokenKey(variant)) ?? []) {
        if (!out.includes(hit.file)) out.push(hit.file)
      }
    }
    return out
  }

  rel (file) {
    return path.relative(this.root, file).split(path.sep).join('/')
  }
}

/**
 * Where a texture of the game would be in a 1.16 resource pack, for a canonical key or an atlas texture name.
 * Returns texture paths under textures/ (without .png), most likely first.
 */
export function ppceCandidates (name) {
  // canonical keys of single files
  let m = /^mc-assets\/dist\/other-textures\/[^/]+\/(.+)\.png$/.exec(name)
  if (m) return [m[1]]
  m = /^minecraft-renderer\/src\/assets\/(destroy_stage_\d)\.png$/.exec(name)
  if (m) return [`block/${m[1]}`]
  m = /^minecraft-inventory\/src\/assets\/beacon\/(.+)\.png$/.exec(name)
  if (m) return [`item/${m[1]}`]
  return []
}

/** texture paths for a name in a block atlas ("stone", "entity/chest/normal", "1.8/trip_wire") */
export function blockAtlasCandidates (name) {
  if (name.startsWith('entity/') || name.startsWith('banner/')) return withAliases(name.startsWith('banner/') ? `entity/${name}` : name)
  const bare = name.replace(/^[\d.]+\//, '')
  return unique([...withAliases(`block/${bare}`), ...legacyBlockNames(bare).flatMap(n => withAliases(`block/${n}`))])
}

/** texture paths for a name in an items atlas ("diamond_sword", "1.8/book_enchanted") */
export function itemAtlasCandidates (name) {
  const bare = name.replace(/^[\d.]+\//, '').replace(/^invsprite_/, '')
  return unique([
    ...withAliases(`item/${bare}`),
    ...legacyItemNames(bare).flatMap(n => withAliases(`item/${n}`)),
    `block/${bare}`,
  ])
}

const unique = (list) => [...new Set(list)]

/** texture paths renamed since 1.16 (the version of PPCE): newest name -> 1.16 name */
const PATH_ALIASES = [
  [/^block\/short_grass$/, 'block/grass'],
  [/^block\/dirt_path_(\w+)$/, 'block/grass_path_$1'],
  [/^(block|item)\/iron_chain$/, '$1/chain'],
  [/^item\/turtle_scute$/, 'item/scute'],
  [/^entity\/equipment\/humanoid\/leather_overlay$/, 'models/armor/leather_layer_1_overlay'],
  [/^entity\/equipment\/humanoid_leggings\/leather_overlay$/, 'models/armor/leather_layer_2_overlay'],
  [/^entity\/equipment\/humanoid\/(\w+)$/, 'models/armor/$1_layer_1'],
  [/^entity\/equipment\/humanoid_leggings\/(\w+)$/, 'models/armor/$1_layer_2'],
  [/^entity\/equipment\/horse_body\/(\w+)$/, 'entity/horse/armor/horse_armor_$1'],
  [/^entity\/(cow|pig)\/temperate_(cow|pig)$/, 'entity/$1/$2'],
  [/^entity\/chicken\/temperate_chicken$/, 'entity/chicken'],
  [/^entity\/player\/wide\/steve$/, 'entity/steve'],
  [/^entity\/player\/slim\/alex$/, 'entity/alex'],
  [/^environment\/celestial\/(sun|moon_phases|end_sky)$/, 'environment/$1'],
  [/^gui\/container\/legacy_smithing$/, 'gui/container/smithing'],
]

/** a texture path and the older names it had */
export function withAliases (texturePath) {
  const out = [texturePath]
  for (const [re, to] of PATH_ALIASES) {
    if (re.test(texturePath)) out.push(texturePath.replace(re, to))
  }
  return out
}

const DYE_RENAMES = { silver: 'light_gray' }
const dye = (c) => DYE_RENAMES[c] ?? c
const TREE_RENAMES = { big_oak: 'dark_oak', roofed_oak: 'dark_oak' }
const tree = (t) => TREE_RENAMES[t] ?? t

// 1.8 names of block textures, renamed in 1.13 (rules first, then single names)
const LEGACY_BLOCK_RULES = [
  [/^wool_colored_(\w+)$/, (m) => `${dye(m[1])}_wool`],
  [/^glass_pane_top_(\w+)$/, (m) => `${dye(m[1])}_stained_glass_pane_top`],
  [/^glass_(?!pane)(\w+)$/, (m) => `${dye(m[1])}_stained_glass`],
  [/^hardened_clay_stained_(\w+)$/, (m) => `${dye(m[1])}_terracotta`],
  [/^concrete_powder_(\w+)$/, (m) => `${dye(m[1])}_concrete_powder`],
  [/^concrete_(\w+)$/, (m) => `${dye(m[1])}_concrete`],
  [/^glazed_terracotta_(\w+)$/, (m) => `${dye(m[1])}_glazed_terracotta`],
  [/^shulker_top_(\w+)$/, (m) => `${dye(m[1])}_shulker_box`],
  [/^log_(\w+?)_top$/, (m) => `${tree(m[1])}_log_top`],
  [/^log_(\w+)$/, (m) => `${tree(m[1])}_log`],
  [/^planks_(\w+)$/, (m) => `${tree(m[1])}_planks`],
  [/^leaves_(\w+?)(_opaque)?$/, (m) => `${tree(m[1])}_leaves`],
  [/^sapling_(\w+)$/, (m) => `${tree(m[1])}_sapling`],
  [/^door_(\w+)_(lower|upper)$/, (m) => `${m[1] === 'wood' ? 'oak' : tree(m[1])}_door_${m[2] === 'lower' ? 'bottom' : 'top'}`],
  [/^stone_(andesite|diorite|granite)_smooth$/, (m) => `polished_${m[1]}`],
  [/^stone_(andesite|diorite|granite)$/, (m) => m[1]],
  [/^(carrots|beetroots|potatoes|wheat|nether_wart|cocoa)_stage_(\d)$/, (m) => `${m[1]}_stage${m[2]}`],
  [/^double_plant_(\w+)_(bottom|top)$/, (m) => `${{ syringa: 'lilac', grass: 'tall_grass', fern: 'large_fern', rose: 'rose_bush', paeonia: 'peony' }[m[1]] ?? m[1]}_${m[2]}`],
  [/^anvil_top_damaged_(\d)$/, (m) => ['anvil_top', 'chipped_anvil_top', 'damaged_anvil_top'][Number(m[1])] ?? 'anvil_top'],
  [/^fire_layer_(\d)$/, (m) => `fire_${m[1]}`],
  [/^mushroom_block_skin_(brown|red)$/, (m) => `${m[1]}_mushroom_block`],
  [/^mushroom_(brown|red)$/, (m) => `${m[1]}_mushroom`],
  [/^(red_)?sandstone_(normal|carved|smooth)$/, (m) => `${m[2] === 'carved' ? 'chiseled_' : m[2] === 'smooth' ? 'cut_' : ''}${m[1] ?? ''}sandstone`],
  [/^dirt_podzol_(side|top)$/, (m) => `podzol_${m[1]}`],
  [/^rail_(golden|detector|activator)(_powered)?$/, (m) => `${{ golden: 'powered', detector: 'detector', activator: 'activator' }[m[1]]}_rail${m[2] ? '_on' : ''}`],
  [/^flower_(\w+)$/, (m) => ({ rose: 'poppy', houstonia: 'azure_bluet', paeonia: 'peony_top', tulip_red: 'red_tulip', tulip_orange: 'orange_tulip', tulip_white: 'white_tulip', tulip_pink: 'pink_tulip' })[m[1]] ?? m[1]],
]

const LEGACY_BLOCK_NAMES = {
  trip_wire: 'tripwire',
  trip_wire_source: 'tripwire_hook',
  tallgrass: 'grass',
  deadbush: 'dead_bush',
  trapdoor: 'oak_trapdoor',
  stonebrick: 'stone_bricks',
  stonebrick_mossy: 'mossy_stone_bricks',
  stonebrick_cracked: 'cracked_stone_bricks',
  stonebrick_carved: 'chiseled_stone_bricks',
  grass_side: 'grass_block_side',
  grass_top: 'grass_block_top',
  grass_side_overlay: 'grass_block_side_overlay',
  grass_side_snowed: 'grass_block_snow',
  cobblestone_mossy: 'mossy_cobblestone',
  brick: 'bricks',
  nether_brick: 'nether_bricks',
  red_nether_brick: 'red_nether_bricks',
  quartz_block_chiseled: 'chiseled_quartz_block',
  quartz_block_chiseled_top: 'chiseled_quartz_block_top',
  quartz_block_lines: 'quartz_pillar',
  quartz_block_lines_top: 'quartz_pillar_top',
  quartz_ore: 'nether_quartz_ore',
  prismarine_rough: 'prismarine',
  prismarine_dark: 'dark_prismarine',
  furnace_front_off: 'furnace_front',
  pumpkin_face_off: 'carved_pumpkin',
  pumpkin_face_on: 'jack_o_lantern',
  rail_normal: 'rail',
  rail_normal_turned: 'rail_corner',
  redstone_dust_cross: 'redstone_dust_dot',
  redstone_dust_line: 'redstone_dust_line0',
  redstone_lamp_off: 'redstone_lamp',
  redstone_torch_on: 'redstone_torch',
  repeater_off: 'repeater',
  comparator_off: 'comparator',
  torch_on: 'torch',
  piston_top_normal: 'piston_top',
  ice_packed: 'packed_ice',
  noteblock: 'note_block',
  web: 'cobweb',
  waterlily: 'lily_pad',
  reeds: 'sugar_cane',
  melon_stem_disconnected: 'melon_stem',
  melon_stem_connected: 'attached_melon_stem',
  pumpkin_stem_disconnected: 'pumpkin_stem',
  pumpkin_stem_connected: 'attached_pumpkin_stem',
  farmland_wet: 'farmland_moist',
  farmland_dry: 'farmland',
  endframe_top: 'end_portal_frame_top',
  endframe_side: 'end_portal_frame_side',
  endframe_eye: 'end_portal_frame_eye',
  anvil_base: 'anvil',
  mob_spawner: 'spawner',
  portal: 'nether_portal',
  slime: 'slime_block',
  sponge_wet: 'wet_sponge',
  stone_slab_side: 'smooth_stone_slab_side',
  stone_slab_top: 'smooth_stone',
  hardened_clay: 'terracotta',
  itemframe_background: 'item_frame',
  magma: 'magma',
  hay_block_side: 'hay_block_side',
}

/** 1.13+ names of a 1.8 block texture name */
export function legacyBlockNames (bare) {
  const out = []
  if (LEGACY_BLOCK_NAMES[bare]) out.push(LEGACY_BLOCK_NAMES[bare])
  for (const [re, fn] of LEGACY_BLOCK_RULES) {
    const m = re.exec(bare)
    if (m) out.push(fn(m))
  }
  return out
}

const LEGACY_ITEM_RULES = [
  [/^dye_powder_(\w+)$/, (m) => ({ black: 'ink_sac', blue: 'lapis_lazuli', brown: 'cocoa_beans', white: 'bone_meal' })[m[1]] ?? `${dye(m[1])}_dye`],
  [/^gold_(sword|shovel|pickaxe|axe|hoe|helmet|chestplate|leggings|boots|horse_armor)$/, (m) => `golden_${m[1]}`],
  [/^wood_(sword|shovel|pickaxe|axe|hoe)$/, (m) => `wooden_${m[1]}`],
  [/^(\w+)_cooked$/, (m) => `cooked_${m[1]}`],
  [/^(beef|chicken|porkchop|rabbit|mutton)_raw$/, (m) => m[1]],
  [/^bucket_(\w+)$/, (m) => m[1] === 'empty' ? 'bucket' : `${m[1]}_bucket`],
  [/^book_(\w+)$/, (m) => ({ normal: 'book', writable: 'writable_book', written: 'written_book', enchanted: 'enchanted_book' })[m[1]] ?? 'book'],
  [/^potion_bottle_(\w+)$/, (m) => ({ drinkable: 'potion', empty: 'glass_bottle', splash: 'splash_potion', lingering: 'lingering_potion' })[m[1]] ?? 'potion'],
  [/^record_(\w+)$/, (m) => `music_disc_${m[1]}`],
  [/^seeds_(\w+)$/, (m) => `${m[1]}_seeds`],
  [/^minecart_(\w+)$/, (m) => m[1] === 'normal' ? 'minecart' : `${m[1]}_minecart`],
  [/^door_(\w+)$/, (m) => m[1] === 'wood' ? 'oak_door' : `${tree(m[1])}_door`],
  [/^fish_(\w+)_raw$/, (m) => ({ cod: 'cod', salmon: 'salmon', clownfish: 'tropical_fish', pufferfish: 'pufferfish' })[m[1]] ?? m[1]],
  [/^fish_(\w+)_cooked$/, (m) => `cooked_${m[1]}`],
  [/^(compass|clock)$/, (m) => `${m[1]}_00`],
]

const LEGACY_ITEM_NAMES = {
  bow_standby: 'bow',
  carrot_golden: 'golden_carrot',
  apple_golden: 'golden_apple',
  fireworks: 'firework_rocket',
  fireworks_charge: 'firework_star',
  fireworks_charge_overlay: 'firework_star_overlay',
  fishing_rod_uncast: 'fishing_rod',
  fishing_rod_cast: 'fishing_rod_cast',
  potato_poisonous: 'poisonous_potato',
  potato_baked: 'baked_potato',
  wooden_armorstand: 'armor_stand',
  cactus_green: 'green_dye',
  rose_red: 'red_dye',
  dandelion_yellow: 'yellow_dye',
  melon_speckled: 'glistering_melon_slice',
  melon: 'melon_slice',
  spider_eye_fermented: 'fermented_spider_eye',
  reeds: 'sugar_cane',
  boat: 'oak_boat',
  sign: 'oak_sign',
  slimeball: 'slime_ball',
  netherbrick: 'nether_brick',
  map_filled: 'filled_map',
  map_empty: 'map',
  fireball: 'fire_charge',
  totem: 'totem_of_undying',
  chorus_fruit_popped: 'popped_chorus_fruit',
  experience_bottle: 'experience_bottle',
  scute: 'scute',
}

/** 1.13+ names of a 1.8 item texture name */
export function legacyItemNames (bare) {
  const out = []
  if (LEGACY_ITEM_NAMES[bare]) out.push(LEGACY_ITEM_NAMES[bare])
  for (const [re, fn] of LEGACY_ITEM_RULES) {
    const m = re.exec(bare)
    if (m) out.push(fn(m))
  }
  return out
}

/** the game name of a texture (last path part), for VoxeLibre lookups */
export const bareName = (texturePath) => texturePath.split('/').at(-1)
