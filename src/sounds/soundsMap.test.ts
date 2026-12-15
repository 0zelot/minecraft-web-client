import fs from 'fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_ATTENUATION_DISTANCE } from './soundAttenuation'
import { createSoundMap, SoundMap, soundNamesFromMcData } from './soundsMap'

vi.mock('../basicSounds', () => ({ stopAllSounds: vi.fn() }))
vi.mock('./musicSystem', () => ({ musicSystem: { stopMusic: vi.fn(), playMusic: vi.fn() } }))

describe('soundNamesFromMcData', () => {
  it('maps 1-based ids (1.21.4+) to registry ids', () => {
    const names = soundNamesFromMcData({
      1: { id: 1, name: 'entity.allay.ambient_with_item' },
      2: { id: 2, name: 'entity.allay.ambient_without_item' },
      1601: { id: 1601, name: 'block.stone.step' },
    })
    expect(names[0]).toBe('entity.allay.ambient_with_item')
    expect(names[1]).toBe('entity.allay.ambient_without_item')
    expect(names[1600]).toBe('block.stone.step')
  })

  it('keeps 0-based ids (1.20.4) as they are', () => {
    const names = soundNamesFromMcData([{ id: 0, name: 'a' }, { id: 1, name: 'b' }])
    expect(names).toEqual({ 0: 'a', 1: 'b' })
  })

  it('works with real minecraft-data of the target version', () => {
    const mcData = require('minecraft-data')('26.1')
    const map = createSoundMap(mcData.sounds)!
    // sound packets send registry id + 1, the bot system subtracts 1
    expect(map.soundsIdToName[mcData.soundsByName['block.stone.step'].id - 1]).toBe('block.stone.step')
  })

  it('no sound names, no sound map', () => {
    expect(createSoundMap(undefined)).toBeNull()
  })
})

describe('SoundMap: sounds come only from the server resource pack', () => {
  const names = { 0: 'block.stone.break', 1: 'block.stone.step', 2: 'block.grass.step' }

  const mockPack = (files: Record<string, string | Buffer>) => {
    vi.spyOn(fs.promises, 'readdir').mockImplementation((async (dir: string) => {
      if (String(dir) === '/rp/assets') return ['minecraft', 'nightland']
      throw new Error('ENOENT')
    }) as any)
    vi.spyOn(fs.promises, 'readFile').mockImplementation((async (file: string) => {
      const content = files[String(file)]
      if (content === undefined) throw new Error(`ENOENT ${file}`)
      return content
    }) as any)
  }

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('has no sound without a pack, but knows the names (step sound fallbacks)', async () => {
    const map = new SoundMap(names)
    expect(await map.getSoundUrl('block.stone.break')).toBeUndefined()
    expect(map.getStepSound('grass_block')).toBe('block.grass.step')
    expect(map.getStepSound('unknown_block')).toBe('block.stone.step')
  })

  it('plays files of the pack, string and object entries, in any namespace', async () => {
    mockPack({
      '/rp/assets/minecraft/sounds.json': JSON.stringify({
        'block.stone.break': { sounds: ['dig/stone1'] },
        'block.bell.use': { sounds: [{ name: 'block/bell/bell_use01', volume: 12, attenuation_distance: 16 }] },
        'block.stone.step': { sounds: [{ name: 'block.stone.break', type: 'event' }] },
        'remote.track': { sounds: [{ name: 'https://example.com/track.ogg', timeout: 9000 }] },
      }),
      '/rp/assets/nightland/sounds.json': JSON.stringify({
        'ui.welcome': { sounds: ['nightland:ui/welcome'] },
      }),
      '/rp/assets/minecraft/sounds/dig/stone1.ogg': Buffer.from('stone'),
      '/rp/assets/minecraft/sounds/block/bell/bell_use01.ogg': Buffer.from('bell'),
      '/rp/assets/nightland/sounds/ui/welcome.ogg': Buffer.from('hello'),
    })
    const map = new SoundMap(names)
    await map.updateActiveResourcePackBasePath('/rp')

    const stone = await map.getSoundUrl('minecraft:block.stone.break', 0.6)
    expect(stone).toEqual({ url: `data:audio/ogg;base64,${Buffer.from('stone').toString('base64')}`, volume: 0.6, attenuationDistance: DEFAULT_ATTENUATION_DISTANCE })

    const bell = await map.getSoundUrl('block.bell.use', 2)
    expect(bell).toMatchObject({ volume: 24, attenuationDistance: 16 })

    expect((await map.getSoundUrl('block.stone.step'))?.url).toBe(stone!.url)
    expect(await map.getSoundUrl('remote.track')).toMatchObject({ url: 'https://example.com/track.ogg', timeout: 9000 })
    expect((await map.getSoundUrl('nightland:ui.welcome'))?.url).toBe(`data:audio/ogg;base64,${Buffer.from('hello').toString('base64')}`)

    // an event the pack does not have, or a file missing from the pack: silence
    expect(await map.getSoundUrl('block.grass.step')).toBeUndefined()
  })

  it('a broken sounds.json is reported and ignored', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    mockPack({ '/rp/assets/minecraft/sounds.json': '{ nope' })
    const map = new SoundMap(names)
    await map.updateActiveResourcePackBasePath('/rp')
    expect(await map.getSoundUrl('block.stone.break')).toBeUndefined()
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('sounds.json'), expect.anything())
  })
})
