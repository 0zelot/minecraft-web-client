// Server dialogs for the stand-in game server (testGameServer.mjs), picked by the player's nick like the resource pack scenarios.
// The server reports what the client sent back in its kick message, so the e2e tests read it on the disconnect screen:
//   "Dialog: nightland:login {"version":1,"password":"tajne123","remember":1}"   (custom_click_action)
//   "Polecenie: kup skyblock 20 Gracz"                                           (a command from a dialog)
import nbt from 'prismarine-nbt'

/**
 * custom_click_action as the game writes it (VarInt-length-prefixed nameless tag), for minecraft-protocol's `customPackets`;
 * the same definition as CUSTOM_CLICK_ACTION_PACKETS in src/nightland/dialogs/nbtWire.ts
 */
export const dialogCustomPackets = (majorVersion) => ({
  [majorVersion]: {
    types: {
      packet_common_custom_click_action: ['container', [
        { name: 'id', type: 'string' },
        { name: 'payload', type: ['buffer', { countType: 'varint' }] },
      ]],
    },
  },
})

/** NBT tag id → [prismarine-nbt type, its protodef payload type] */
const TAGS = { 1: ['byte', 'i8'], 2: ['short', 'i16'], 3: ['int', 'i32'], 4: ['long', 'i64'], 5: ['float', 'f32'], 6: ['double', 'f64'], 8: ['string', 'shortString'], 9: ['list', 'list'], 10: ['compound', 'compound'] }

/** the payload of custom_click_action as plain JSON (null for TAG_End) */
export const decodePayload = (buffer) => {
  if (!buffer?.length || buffer[0] === 0) return null
  const tag = TAGS[buffer[0]]
  if (!tag) throw new Error(`unknown tag ${buffer[0]}`)
  const { data } = nbt.protos.big.parsePacketBuffer(tag[1], buffer, 1)
  return nbt.simplify({ type: tag[0], value: data })
}

/** JSON (as in a data pack dialog) → prismarine-nbt typed NBT, like the game reads JSON: booleans as bytes, whole numbers as ints */
export const jsonToNbt = (value) => {
  if (typeof value === 'string') return { type: 'string', value }
  if (typeof value === 'boolean') return { type: 'byte', value: value ? 1 : 0 }
  if (typeof value === 'number') return Number.isInteger(value) ? { type: 'int', value } : { type: 'double', value }
  if (Array.isArray(value)) {
    const items = value.map(jsonToNbt)
    if (items.length === 0) return { type: 'list', value: { type: 'end', value: [] } }
    const types = new Set(items.map(item => item.type))
    if (types.size === 1) return { type: 'list', value: { type: items[0].type, value: items.map(item => item.value) } }
    return { type: 'list', value: { type: 'compound', value: items.map(item => (item.type === 'compound' ? item.value : { '': item })) } }
  }
  return { type: 'compound', value: Object.fromEntries(Object.entries(value).map(([key, item]) => [key, jsonToNbt(item)])) }
}

// the login plugin's dialog (configuration phase, before the player joins)
export const LOGIN_DIALOG = {
  type: 'minecraft:multi_action',
  title: { text: 'Logowanie', color: 'gold' },
  body: { type: 'minecraft:plain_message', contents: 'Wpisz hasło, żeby wejść na serwer.' },
  inputs: [
    { type: 'minecraft:text', key: 'password', label: 'Hasło', max_length: 32 },
    { type: 'minecraft:boolean', key: 'remember', label: 'Zapamiętaj mnie', initial: true },
  ],
  actions: [
    { label: 'Zaloguj', action: { type: 'minecraft:dynamic/custom', id: 'nightland:login', additions: { version: 1 } } },
  ],
  can_close_with_escape: false,
  after_action: 'wait_for_response',
}

// the minecraft:dialog registry of the play scenario: show_dialog refers to nightland:menu by its index (0)
export const REGISTRY_DIALOGS = {
  'nightland:menu': {
    type: 'minecraft:multi_action',
    title: 'Sklep',
    external_title: 'Sklep serwera',
    inputs: [
      { type: 'minecraft:text', key: 'nick', label: 'Dla kogo', initial: '' },
      { type: 'minecraft:number_range', key: 'ile', label: 'Ile', start: 1, end: 64, step: 1, initial: 16 },
      { type: 'minecraft:single_option', key: 'tryb', label: 'Tryb', options: [{ id: 'survival', display: 'Survival' }, { id: 'skyblock', display: 'SkyBlock' }] },
    ],
    actions: [
      { label: 'Kup', action: { type: 'minecraft:dynamic/run_command', template: '/kup $(tryb) $(ile) $(nick)' } },
      { label: 'Regulamin', action: { type: 'minecraft:show_dialog', dialog: 'nightland:regulamin' } },
    ],
    exit_action: { label: 'Zamknij', action: { type: 'minecraft:custom', id: 'nightland:closed' } },
  },
  'nightland:regulamin': {
    type: 'minecraft:notice',
    title: 'Regulamin',
    body: [
      { type: 'minecraft:item', item: { id: 'minecraft:diamond', count: 3 }, description: 'Nagroda za przeczytanie' },
      { type: 'minecraft:plain_message', contents: ['Szanuj ', { text: 'innych', bold: true }, ' graczy.'] },
    ],
    action: { label: 'Przeczytałem', action: { type: 'minecraft:custom', id: 'nightland:read' } },
  },
}

/** nick prefix → what the stand-in server does */
export const DIALOG_SCENARIOS = ['Dialog_Login', 'Dialog_Play', 'Dialog_Bad']

/**
 * Runs the dialog scenario of `client` (a minecraft-protocol server client), if its nick names one. Call from the server's
 * 'login' event. Returns true when the scenario took over the connection.
 */
export const runDialogScenario = (client, log = () => {}) => {
  const name = DIALOG_SCENARIOS.find(prefix => client.username.startsWith(prefix))
  if (!name) return false
  const end = (reason) => {
    log(`${client.username}: ${reason}`)
    setTimeout(() => client.end(reason), 100)
  }

  client.on('custom_click_action', packet => {
    let payload
    try {
      payload = JSON.stringify(decodePayload(packet.payload))
    } catch (err) {
      // what a real server does with a payload it cannot read: disconnects
      end(`Nieczytelny payload ${packet.id}: ${err.message}`)
      return
    }
    if (packet.id === 'nightland:login' && heldFinish) {
      log(`${client.username}: login ${payload}`)
      loginPayload = payload
      // the plugin checks the password, then lets the player in (the dialog closes with the configuration phase)
      const finish = heldFinish
      heldFinish = null
      setTimeout(finish, 1500)
      return
    }
    end(`Dialog: ${packet.id}${payload === 'null' ? '' : ` ${payload}`}`)
  })
  for (const commandPacket of ['chat_command', 'chat_command_signed']) {
    client.on(commandPacket, packet => end(`Polecenie: ${packet.command}`))
  }

  let heldFinish = null
  let loginPayload = null
  if (name === 'Dialog_Login') {
    const write = client.write.bind(client)
    client.write = (packetName, params) => {
      if (packetName === 'finish_configuration' && !loginPayload) {
        heldFinish = () => write(packetName, params)
        return
      }
      write(packetName, params)
    }
    client.once('login_acknowledged', () => {
      client.write('show_dialog', { dialog: jsonToNbt(LOGIN_DIALOG) })
    })
    client.once('finish_configuration', () => setTimeout(() => end(`Dialog: nightland:login ${loginPayload}`), 300))
  }

  if (name === 'Dialog_Play') {
    // like a data pack on the server: our dialogs join the game's own in the minecraft:dialog registry, then the tags and links,
    // all before the configuration phase ends; show_dialog in play refers to nightland:menu by its index in that registry
    let menuIndex = 0
    const write = client.write.bind(client)
    client.write = (packetName, params) => {
      if (packetName === 'registry_data' && params.id === 'minecraft:dialog') {
        const entries = [...params.entries, ...Object.entries(REGISTRY_DIALOGS).map(([key, value]) => ({ key, value: jsonToNbt(value) }))]
        menuIndex = entries.findIndex(entry => entry.key === 'nightland:menu')
        write(packetName, { ...params, entries })
        return
      }
      if (packetName === 'finish_configuration') {
        write('tags', { tags: [{ tagType: 'minecraft:dialog', tags: [{ tagName: 'minecraft:pause_screen_additions', entries: [menuIndex] }] }] })
        write('server_links', { links: [{ hasKnownType: true, knownType: 'website', link: 'https://nightland.pl' }] })
      }
      write(packetName, params)
    }
    client.once('finish_configuration', () => setTimeout(() => client.write('show_dialog', { dialog: { dialog: menuIndex } }), 1500))
  }

  if (name === 'Dialog_Bad') {
    // no title: the client must say so, not show nothing
    client.once('finish_configuration', () => setTimeout(() => client.write('show_dialog', { dialog: { data: jsonToNbt({ type: 'minecraft:notice', body: { type: 'minecraft:plain_message', contents: 'x' } }) } }), 1500))
  }
  return true
}
