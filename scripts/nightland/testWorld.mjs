// World_ scenario of the stand-in server (testGameServer.mjs): a small flat world to play in, for tests and screenshots at the level
// of a player. Chunks with a row of common blocks, a tree, water and lava, an inventory, mobs and a player, a boss bar, the tab list,
// a title, chat, digging and placing blocks, and a login dialog like the NightLand login plugin's (password: WORLD_PASSWORD, the
// command /login <password> works too). Commands open the other screens a player meets: /die, /chest, /anvil, /enchant, /beacon,
// /furnace, /craft, /brewing, /sign, /kick.
import minecraftData from 'minecraft-data'
import prismarineRegistry from 'prismarine-registry'
import prismarineChunk from 'prismarine-chunk'
import { Vec3 } from 'vec3'
import { jsonToNbt } from './testDialogs.mjs'

export const WORLD_PASSWORD = 'secret123'
/** the radius of chunks sent around spawn */
const RADIUS = 3
const SURFACE_Y = 62
export const WORLD_SPAWN = { x: 0.5, y: SURFACE_Y + 1, z: 0.5 }

/** blocks on the ground in front of the spawn (z = 4, x = -12 ...), to look at the textures */
export const SHOWCASE_BLOCKS = [
  'stone', 'cobblestone', 'oak_planks', 'spruce_planks', 'birch_planks', 'oak_log', 'birch_log', 'bricks', 'sand', 'gravel',
  'glass', 'white_wool', 'red_wool', 'blue_wool', 'coal_ore', 'iron_ore', 'diamond_ore', 'gold_block', 'iron_block', 'diamond_block',
  'crafting_table', 'furnace', 'bookshelf', 'tnt', 'pumpkin', 'melon', 'glowstone', 'obsidian', 'netherrack', 'snow_block', 'ice',
  'oak_leaves', 'hay_block', 'sponge', 'terracotta',
]
/** plants and torches on top of the grass (z = 2) */
const DECORATION = ['short_grass', 'poppy', 'dandelion', 'torch', 'oak_sapling', 'red_mushroom', 'sugar_cane']

const INVENTORY = [
  ['diamond_sword', 1], ['iron_pickaxe', 1], ['oak_planks', 64], ['torch', 32], ['bread', 16], ['bow', 1], ['arrow', 64], ['apple', 5],
  ['writable_book', 1],
]

const text = (value) => jsonToNbt(typeof value === 'string' ? { text: value } : value)

/**
 * @param {import('minecraft-protocol').ServerClient} client
 * @param {{ version: string, log?: (line: string) => void }} options
 */
export const runWorldScenario = (client, { version, log = () => {} }) => {
  const data = minecraftData(version)
  const registry = prismarineRegistry(version)
  const Chunk = prismarineChunk(registry)
  const blockState = (name) => registry.blocksByName[name]?.defaultState
  const biomeEntries = data.loginPacket.dimensionCodec['minecraft:worldgen/biome'].entries
  const plains = biomeEntries.findIndex(entry => entry.key === 'minecraft:plains')

  /** @type {Map<string, InstanceType<typeof Chunk>>} */
  const chunks = new Map()
  const setBlock = (x, y, z, name) => {
    const chunk = chunks.get(`${x >> 4},${z >> 4}`)
    const state = blockState(name)
    if (!chunk || state === undefined) return false
    chunk.setBlockStateId(new Vec3(x & 15, y, z & 15), state)
    return true
  }

  for (let cx = -RADIUS; cx <= RADIUS; cx++) {
    for (let cz = -RADIUS; cz <= RADIUS; cz++) {
      const chunk = new Chunk({ minY: -64, worldHeight: 384 })
      for (let x = 0; x < 16; x++) {
        for (let z = 0; z < 16; z++) {
          chunk.setBlockStateId(new Vec3(x, SURFACE_Y - 6, z), blockState('bedrock'))
          for (let y = SURFACE_Y - 5; y <= SURFACE_Y - 3; y++) chunk.setBlockStateId(new Vec3(x, y, z), blockState('stone'))
          for (let y = SURFACE_Y - 2; y < SURFACE_Y; y++) chunk.setBlockStateId(new Vec3(x, y, z), blockState('dirt'))
          chunk.setBlockStateId(new Vec3(x, SURFACE_Y, z), blockState('grass_block'))
          for (let y = SURFACE_Y + 1; y < SURFACE_Y + 48; y++) chunk.setSkyLight(new Vec3(x, y, z), 15)
        }
      }
      for (let x = 0; x < 16; x += 4) {
        for (let z = 0; z < 16; z += 4) {
          for (let y = -64; y < 320; y += 4) chunk.setBiome(new Vec3(x, y, z), plains)
        }
      }
      chunks.set(`${cx},${cz}`, chunk)
    }
  }

  SHOWCASE_BLOCKS.forEach((name, index) => setBlock(index - 12, SURFACE_Y + 1, 4, name))
  DECORATION.forEach((name, index) => {
    if (name === 'sugar_cane') setBlock(index - 3, SURFACE_Y, 2, 'sand')
    setBlock(index - 3, SURFACE_Y + 1, 2, name)
  })
  // a tree
  for (let y = SURFACE_Y + 1; y <= SURFACE_Y + 5; y++) setBlock(6, y, -4, 'oak_log')
  for (let x = 4; x <= 8; x++) {
    for (let z = -6; z <= -2; z++) {
      for (let y = SURFACE_Y + 4; y <= SURFACE_Y + 6; y++) {
        if ((x !== 6 || z !== -4 || y === SURFACE_Y + 6) && Math.abs(x - 6) + Math.abs(z + 4) + (y - SURFACE_Y - 4) < 5) setBlock(x, y, z, 'oak_leaves')
      }
    }
  }
  // water and lava pools
  for (let x = -6; x <= -3; x++) for (let z = -6; z <= -3; z++) setBlock(x, SURFACE_Y, z, 'water')
  for (let x = -10; x <= -9; x++) for (let z = -6; z <= -5; z++) setBlock(x, SURFACE_Y, z, 'lava')

  const sendChunk = (cx, cz) => {
    const chunk = chunks.get(`${cx},${cz}`)
    const light = chunk.dumpLight()
    client.write('map_chunk', {
      x: cx,
      z: cz,
      heightmaps: [],
      chunkData: chunk.dump(),
      blockEntities: [],
      skyLightMask: light.skyLightMask,
      blockLightMask: light.blockLightMask,
      emptySkyLightMask: light.emptySkyLightMask,
      emptyBlockLightMask: light.emptyBlockLightMask,
      skyLight: light.skyLight,
      blockLight: light.blockLight,
    })
  }

  const slot = (name, count) => (name ? { itemCount: count, itemId: data.itemsByName[name].id, addedComponentCount: 0, removedComponentCount: 0, components: [], removeComponents: [] } : { itemCount: 0 })

  client.write('login', {
    ...data.loginPacket,
    entityId: client.id,
    viewDistance: RADIUS + 1,
    simulationDistance: RADIUS + 1,
    enforcesSecureChat: false,
    worldState: { ...data.loginPacket.worldState, gamemode: 'survival' },
  })
  client.write('spawn_position', { globalPos: { dimensionName: 'minecraft:overworld', location: { x: 0, y: SURFACE_Y + 1, z: 0 } }, yaw: 0, pitch: 0 })
  client.write('update_view_position', { chunkX: 0, chunkZ: 0 })
  client.write('game_state_change', { reason: 'level_chunks_load_start', gameMode: 0 })
  client.write('chunk_batch_start', {})
  for (const key of chunks.keys()) {
    const [cx, cz] = key.split(',').map(Number)
    sendChunk(cx, cz)
  }
  client.write('chunk_batch_finished', { batchSize: chunks.size })
  client.write('position', { teleportId: 1, ...WORLD_SPAWN, dx: 0, dy: 0, dz: 0, yaw: 0, pitch: 0, flags: {} })
  client.write('update_time', { age: 6000n, clockUpdates: [] })
  client.write('update_health', { health: 20, food: 20, foodSaturation: 5 })

  // player inventory: 9 crafting/armor slots, 27 main, 9 hotbar (36-44), offhand (45)
  const items = Array.from({ length: 46 }, () => slot())
  INVENTORY.forEach(([name, count], index) => { items[36 + index] = slot(name, count) })
  items[9] = slot('golden_apple', 3)
  items[45] = slot('shield', 1)
  client.write('window_items', { windowId: 0, stateId: 1, items, carriedItem: slot() })
  client.write('held_item_slot', { slot: 0 })

  // like a real server: the time every second (the client shows a connection warning after 2 s without packets) and pings answered
  let age = 6000n
  const clock = setInterval(() => { age += 20n; client.write('update_time', { age, clockUpdates: [] }) }, 1000)
  client.on('end', () => clearInterval(clock))
  client.on('ping_request', ({ id }) => client.write('ping_response', { id }))

  // mobs in front of the player, and another player (no skin: the default model)
  const mobs = [['cow', 3, 8], ['pig', -2, 9], ['sheep', 0, 11], ['zombie', 5, 12]]
  mobs.forEach(([name, x, z], index) => {
    client.write('spawn_entity', {
      entityId: 1000 + index, objectUUID: `00000000-0000-4000-8000-00000000100${index}`, type: data.entitiesByName[name].id,
      x: x + 0.5, y: SURFACE_Y + 1, z: z + 0.5, velocity: { x: 0, y: 0, z: 0 }, pitch: 0, yaw: -128, headPitch: 0, objectData: 0,
    })
  })
  const npc = { uuid: '00000000-0000-4000-8000-000000002000', name: 'Admin_NightLand' }
  client.write('player_info', {
    action: { add_player: true, update_listed: true, update_latency: true, update_game_mode: true },
    data: [{ uuid: npc.uuid, player: { name: npc.name, properties: [] }, gamemode: 0, listed: true, latency: 20 }],
  })
  client.write('spawn_entity', {
    entityId: 2000, objectUUID: npc.uuid, type: data.entitiesByName.player.id, x: -3.5, y: SURFACE_Y + 1, z: 7.5,
    velocity: { x: 0, y: 0, z: 0 }, pitch: 0, yaw: -128, headPitch: 0, objectData: 0,
  })

  client.write('playerlist_header', { header: text({ text: 'NightLand', color: 'gold', bold: true }), footer: text('Serwer testowy') })
  client.write('boss_bar', { entityUUID: '00000000-0000-4000-8000-000000003000', action: 0, title: text({ text: 'Wydarzenie: test', color: 'light_purple' }), health: 0.6, color: 5, dividers: 0, flags: 0 })
  client.write('system_chat', { content: text({ text: 'Witaj na serwerze testowym NightLand!', color: 'gold' }), isActionBar: false })

  const loginDialog = () => client.write('show_dialog', {
    dialog: {
      data: jsonToNbt({
        type: 'minecraft:multi_action',
        title: { text: 'Logowanie', color: 'gold' },
        body: { type: 'minecraft:plain_message', contents: 'Wpisz hasło, żeby zagrać.' },
        inputs: [{ type: 'minecraft:text', key: 'password', label: 'Hasło', max_length: 32 }],
        actions: [{ label: 'Zaloguj', action: { type: 'minecraft:dynamic/run_command', template: 'login $(password)' } }],
        can_close_with_escape: false,
      }),
    },
  })
  let loggedIn = false
  setTimeout(() => { if (!loggedIn) loginDialog() }, 1500)

  // window types by their protocol id in 26.1 (the order of the minecraft:menu registry)
  const WINDOWS = {
    chest: [2, 27, 'Skrzynia testowa'], anvil: [8, 3, 'Kowadło'], beacon: [9, 1, 'Magiczna latarnia'], brewing: [11, 5, 'Statyw'],
    craft: [12, 10, 'Stół rzemieślniczy'], enchant: [13, 2, 'Zaklinanie'], furnace: [14, 3, 'Piec'],
  }
  const openWindow = (name) => {
    const [type, size, title] = WINDOWS[name]
    client.write('open_window', { windowId: 1, inventoryType: type, windowTitle: text(title) })
    const own = items.slice(9, 45)
    const contents = Array.from({ length: size }, (_, index) => (name === 'chest' && index < 4 ? slot(['apple', 'bread', 'torch', 'oak_log'][index], 8) : slot()))
    client.write('window_items', { windowId: 1, stateId: 2, items: [...contents, ...own], carriedItem: slot() })
  }
  const SIGN = { x: 2, y: SURFACE_Y + 1, z: 2 }
  const commands = {
    die: () => client.write('update_health', { health: 0, food: 20, foodSaturation: 5 }),
    sign: () => {
      setBlock(SIGN.x, SIGN.y, SIGN.z, 'oak_sign')
      client.write('block_change', { location: SIGN, type: blockState('oak_sign') })
      client.write('open_sign_entity', { location: SIGN, isFrontText: true })
    },
    kick: () => client.end('', text({ text: 'Wyrzucono z serwera testowego (komenda /kick).', color: 'red' })),
  }
  client.on('client_command', ({ actionId }) => {
    if (actionId !== 'perform_respawn' && actionId !== 0) return
    client.write('respawn', { worldState: { ...data.loginPacket.worldState, gamemode: 'survival' }, copyMetadata: 0 })
    client.write('game_state_change', { reason: 'level_chunks_load_start', gameMode: 0 })
    for (const key of chunks.keys()) sendChunk(...key.split(',').map(Number))
    client.write('position', { teleportId: 2, ...WORLD_SPAWN, dx: 0, dy: 0, dz: 0, yaw: 0, pitch: 0, flags: {} })
    client.write('update_health', { health: 20, food: 20, foodSaturation: 5 })
    log(`${client.username} respawned`)
  })
  client.on('update_sign', ({ text1, text2, text3, text4 }) => log(`${client.username} sign: ${[text1, text2, text3, text4].join(' | ')}`))

  client.on('chat_command', ({ command }) => {
    log(`${client.username} command: /${command}`)
    const [name, ...args] = command.split(' ')
    if (WINDOWS[name]) return openWindow(name)
    if (commands[name]) return commands[name]()
    if (name !== 'login') {
      client.write('system_chat', { content: text({ text: `Nieznana komenda: /${name}`, color: 'red' }), isActionBar: false })
      return
    }
    if (args[0] !== WORLD_PASSWORD) {
      client.write('system_chat', { content: text({ text: 'Złe hasło.', color: 'red' }), isActionBar: false })
      loginDialog()
      return
    }
    loggedIn = true
    client.write('clear_dialog', {})
    client.write('system_chat', { content: text({ text: 'Zalogowano. Miłej gry!', color: 'green' }), isActionBar: false })
    client.write('set_title_time', { fadeIn: 5, stay: 40, fadeOut: 10 })
    client.write('set_title_subtitle', { text: text({ text: 'Zalogowano', color: 'gray' }) })
    client.write('set_title_text', { text: text({ text: 'NightLand', color: 'gold' }) })
    client.write('action_bar', { text: text({ text: 'Tryb przetrwania', color: 'yellow' }) })
  })
  client.on('chat_message', ({ message }) => {
    log(`${client.username} chat: ${message}`)
    client.write('system_chat', { content: text(`<${client.username}> ${message}`), isActionBar: false })
  })

  // survival digging: start (0), then finished (2) once the client's break time has passed
  client.on('block_dig', ({ status, location, sequence }) => {
    if (status === 2) {
      setBlock(location.x, location.y, location.z, 'air')
      client.write('block_change', { location, type: 0 })
      log(`${client.username} broke ${location.x} ${location.y} ${location.z}`)
    }
    client.write('acknowledge_player_digging', { sequenceId: sequence })
  })
  const FACE_OFFSET = [[0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1], [-1, 0, 0], [1, 0, 0]]
  client.on('block_place', ({ location, direction, sequence }) => {
    const [dx, dy, dz] = FACE_OFFSET[direction] ?? [0, 1, 0]
    const target = { x: location.x + dx, y: location.y + dy, z: location.z + dz }
    setBlock(target.x, target.y, target.z, 'oak_planks')
    client.write('block_change', { location: target, type: blockState('oak_planks') })
    client.write('acknowledge_player_digging', { sequenceId: sequence })
    log(`${client.username} placed ${target.x} ${target.y} ${target.z}`)
  })
  log(`${client.username}: spawned in the world (${chunks.size} chunks)`)
  return true
}
