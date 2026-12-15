import fs from 'fs'
import path from 'path'

import { stopAllSounds } from '../basicSounds'
import { musicSystem } from './musicSystem'
import { computeEffectiveVolume, DEFAULT_ATTENUATION_DISTANCE } from './soundAttenuation'

// NightLand ships no sound files (none of the game's sounds may be in the build). The sound system knows only the names of
// the sound events (protocol data from minecraft-data), and plays a sound only when the server's resource pack has it in
// its assets/minecraft/sounds.json. Without such a pack the game is silent, apart from sounds the server sends as URLs.

interface BlockSoundMap {
  [blockName: string]: string
}

interface ResourcePackSoundEntry {
  name: string
  type?: 'file' | 'event'
  stream?: boolean
  volume?: number
  weight?: number
  /** NightLand extension: load timeout for sounds given as URLs */
  timeout?: number
  attenuation_distance?: number
}

interface ResourcePackSound {
  category?: string
  /** an entry is either a file name or an object */
  sounds: Array<ResourcePackSoundEntry | string>
}

interface ResourcePackSoundsJson {
  [soundId: string]: ResourcePackSound
}

/** registry id (0-based, the order of the sound_event registry) → sound event name */
export type SoundNames = Record<number, string>

/**
 * minecraft-data's sounds of a version → registry ids. Its ids start at 0 in older versions and at 1 (registry id + 1) in
 * newer ones; both lists start with the first registry entry, so the smallest id is registry id 0.
 */
export function soundNamesFromMcData (sounds: Record<string, { id: number, name: string }> | Array<{ id: number, name: string }> | undefined): SoundNames {
  const list = Object.values(sounds ?? {})
  if (!list.length) return {}
  const first = Math.min(...list.map(s => s.id))
  const names: SoundNames = {}
  for (const { id, name } of list) names[id - first] = name
  return names
}

export class SoundMap {
  /** registry id → name, for sound packets that send an id */
  readonly soundsIdToName: Record<string, string>
  private readonly knownNames: Set<string>
  private activeResourcePackBasePath: string | undefined
  /** sound event (namespaced unless minecraft) → its sounds.json entry */
  private activeResourcePackSounds = new Map<string, ResourcePackSound>()

  constructor (soundNames: SoundNames) {
    this.soundsIdToName = {}
    for (const [id, name] of Object.entries(soundNames)) this.soundsIdToName[id] = name
    this.knownNames = new Set(Object.values(soundNames))
  }

  /** Reads the sounds.json of every namespace of the pack (the one with sounds; see getActiveResourcepackBasePath). */
  async updateActiveResourcePackBasePath (basePath: string | undefined) {
    this.activeResourcePackBasePath = basePath
    this.activeResourcePackSounds = new Map()
    if (!basePath) return
    const namespaces = await fs.promises.readdir(path.join(basePath, 'assets')).catch(() => [] as string[])
    for (const namespace of namespaces) {
      let content: string
      try {
        content = await fs.promises.readFile(path.join(basePath, 'assets', namespace, 'sounds.json'), 'utf8')
      } catch {
        continue
      }
      try {
        const json = JSON.parse(content) as ResourcePackSoundsJson
        for (const [event, sound] of Object.entries(json)) {
          if (!Array.isArray(sound?.sounds)) continue
          this.activeResourcePackSounds.set(namespace === 'minecraft' ? event : `${namespace}:${event}`, sound)
        }
      } catch (err) {
        console.warn(`[sounds] assets/${namespace}/sounds.json of the server resource pack cannot be read`, err)
      }
    }
  }

  /** a playable URL for a sound event, from the server's resource pack only */
  async getSoundUrl (soundKey: string, volume = 1, depth = 0): Promise<{ url: string; volume: number; attenuationDistance: number; timeout?: number } | undefined> {
    const key = soundKey.replace(/^minecraft:/, '')
    const event = this.activeResourcePackSounds.get(key)
    const basePath = this.activeResourcePackBasePath
    if (!event?.sounds.length || !basePath || depth > 4) return undefined

    const entries = event.sounds.map(entry => (typeof entry === 'string' ? { name: entry } : entry))
    const totalWeight = entries.reduce((sum, entry) => sum + (entry.weight ?? 1), 0)
    let random = Math.random() * totalWeight
    const entry = entries.find(e => {
      random -= e.weight ?? 1
      return random <= 0
    }) ?? entries[0]
    const entryVolume = computeEffectiveVolume(entry.volume ?? 1, volume)
    const attenuationDistance = entry.attenuation_distance ?? DEFAULT_ATTENUATION_DISTANCE

    if (entry.type === 'event') return this.getSoundUrl(entry.name, volume * (entry.volume ?? 1), depth + 1)
    if (/^https?:\/\//.test(entry.name)) {
      return { url: entry.name, volume: entryVolume, attenuationDistance, timeout: entry.timeout }
    }
    const [namespace, file] = entry.name.includes(':') ? entry.name.split(':', 2) : ['minecraft', entry.name]
    try {
      const data = await fs.promises.readFile(path.join(basePath, 'assets', namespace, 'sounds', `${file}.ogg`))
      return { url: `data:audio/ogg;base64,${data.toString('base64')}`, volume: entryVolume, attenuationDistance }
    } catch {
      return undefined
    }
  }

  getBlockSound (blockName: string, category: string, fallback: string): string {
    const mappedName = blockSoundAliases[blockName] ?? blockName
    const key = `block.${mappedName}.${category}`
    return this.knownNames.has(key) ? key : fallback
  }

  getStepSound (blockName: string): string {
    return this.getBlockSound(blockName, 'step', 'block.stone.step')
  }

  getBreakSound (blockName: string): string {
    return this.getBlockSound(blockName, 'break', 'block.stone.break')
  }

  quit () {
    musicSystem.stopMusic()
    stopAllSounds()
  }
}

export function createSoundMap (sounds = (globalThis as { loadedData?: { sounds?: Parameters<typeof soundNamesFromMcData>[0] } }).loadedData?.sounds): SoundMap | null {
  const names = soundNamesFromMcData(sounds)
  if (!Object.keys(names).length) return null
  return new SoundMap(names)
}

// Block name mappings for sound effects
const blockSoundAliases: BlockSoundMap = {
  // Grass-like blocks
  grass_block: 'grass',
  tall_grass: 'grass',
  fern: 'grass',
  large_fern: 'grass',
  dead_bush: 'grass',
  seagrass: 'grass',
  tall_seagrass: 'grass',
  kelp: 'grass',
  kelp_plant: 'grass',
  sugar_cane: 'grass',
  bamboo: 'grass',
  vine: 'grass',
  nether_sprouts: 'grass',
  twisting_vines: 'grass',
  weeping_vines: 'grass',
  sweet_berry_bush: 'grass',
  glow_lichen: 'grass',
  moss_carpet: 'grass',
  moss_block: 'grass',
  hanging_roots: 'grass',
  spore_blossom: 'grass',
  small_dripleaf: 'grass',
  big_dripleaf: 'grass',
  flowering_azalea: 'grass',
  azalea: 'grass',
  azalea_leaves: 'grass',
  flowering_azalea_leaves: 'grass',

  // Dirt and ground blocks
  dirt: 'gravel',
  coarse_dirt: 'gravel',
  podzol: 'gravel',
  mycelium: 'gravel',
  farmland: 'gravel',
  dirt_path: 'gravel',
  rooted_dirt: 'rooted_dirt',

  // Crop blocks
  wheat: 'crop',
  potatoes: 'crop',
  carrots: 'crop',
  beetroots: 'crop',
  melon_stem: 'crop',
  pumpkin_stem: 'crop',
  sweet_berries: 'crop',
  cocoa: 'crop',
  nether_wart: 'crop',
  torchflower_crop: 'crop',
  pitcher_crop: 'crop',

  // Stone-like blocks
  cobblestone: 'stone',
  stone_bricks: 'stone',
  mossy_stone_bricks: 'stone',
  cracked_stone_bricks: 'stone',
  chiseled_stone_bricks: 'stone',
  stone_brick_slab: 'stone',
  stone_brick_stairs: 'stone',
  stone_brick_wall: 'stone',
  polished_granite: 'stone',
  granite: 'stone',
  andesite: 'stone',
  diorite: 'stone',
  polished_andesite: 'stone',
  polished_diorite: 'stone',
  deepslate: 'deepslate',
  cobbled_deepslate: 'deepslate',
  polished_deepslate: 'deepslate',
  deepslate_bricks: 'deepslate_bricks',
  deepslate_tiles: 'deepslate_tiles',
  calcite: 'stone',
  tuff: 'stone',
  smooth_stone: 'stone',
  smooth_sandstone: 'stone',
  smooth_quartz: 'stone',
  smooth_red_sandstone: 'stone',

  // Wood-like blocks
  oak_planks: 'wood',
  spruce_planks: 'wood',
  birch_planks: 'wood',
  jungle_planks: 'wood',
  acacia_planks: 'wood',
  dark_oak_planks: 'wood',
  crimson_planks: 'wood',
  warped_planks: 'wood',
  oak_log: 'wood',
  spruce_log: 'wood',
  birch_log: 'wood',
  jungle_log: 'wood',
  acacia_log: 'wood',
  dark_oak_log: 'wood',
  crimson_stem: 'stem',
  warped_stem: 'stem',

  // Metal blocks
  iron_block: 'metal',
  gold_block: 'metal',
  copper_block: 'copper',
  exposed_copper: 'copper',
  weathered_copper: 'copper',
  oxidized_copper: 'copper',
  netherite_block: 'netherite_block',
  ancient_debris: 'ancient_debris',
  lodestone: 'lodestone',
  chain: 'chain',
  anvil: 'anvil',
  chipped_anvil: 'anvil',
  damaged_anvil: 'anvil',

  // Glass blocks
  glass: 'glass',
  glass_pane: 'glass',
  white_stained_glass: 'glass',
  orange_stained_glass: 'glass',
  magenta_stained_glass: 'glass',
  light_blue_stained_glass: 'glass',
  yellow_stained_glass: 'glass',
  lime_stained_glass: 'glass',
  pink_stained_glass: 'glass',
  gray_stained_glass: 'glass',
  light_gray_stained_glass: 'glass',
  cyan_stained_glass: 'glass',
  purple_stained_glass: 'glass',
  blue_stained_glass: 'glass',
  brown_stained_glass: 'glass',
  green_stained_glass: 'glass',
  red_stained_glass: 'glass',
  black_stained_glass: 'glass',
  tinted_glass: 'glass',

  // Wool blocks
  white_wool: 'wool',
  orange_wool: 'wool',
  magenta_wool: 'wool',
  light_blue_wool: 'wool',
  yellow_wool: 'wool',
  lime_wool: 'wool',
  pink_wool: 'wool',
  gray_wool: 'wool',
  light_gray_wool: 'wool',
  cyan_wool: 'wool',
  purple_wool: 'wool',
  blue_wool: 'wool',
  brown_wool: 'wool',
  green_wool: 'wool',
  red_wool: 'wool',
  black_wool: 'wool',

  // Nether blocks
  netherrack: 'netherrack',
  nether_bricks: 'nether_bricks',
  red_nether_bricks: 'nether_bricks',
  nether_wart_block: 'wart_block',
  warped_wart_block: 'wart_block',
  soul_sand: 'soul_sand',
  soul_soil: 'soul_soil',
  basalt: 'basalt',
  polished_basalt: 'basalt',
  blackstone: 'gilded_blackstone',
  gilded_blackstone: 'gilded_blackstone',

  // Amethyst blocks
  amethyst_block: 'amethyst_block',
  amethyst_cluster: 'amethyst_cluster',
  large_amethyst_bud: 'large_amethyst_bud',
  medium_amethyst_bud: 'medium_amethyst_bud',
  small_amethyst_bud: 'small_amethyst_bud',

  // Miscellaneous
  sand: 'sand',
  red_sand: 'sand',
  gravel: 'gravel',
  snow: 'snow',
  snow_block: 'snow',
  powder_snow: 'powder_snow',
  ice: 'glass',
  packed_ice: 'glass',
  blue_ice: 'glass',
  slime_block: 'slime_block',
  honey_block: 'honey_block',
  scaffolding: 'scaffolding',
  ladder: 'ladder',
  lantern: 'lantern',
  soul_lantern: 'lantern',
  pointed_dripstone: 'pointed_dripstone',
  dripstone_block: 'dripstone_block',
  sculk_sensor: 'sculk_sensor',
  shroomlight: 'shroomlight'
}
