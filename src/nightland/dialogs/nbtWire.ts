// NBT for the dialog protocol, in prismarine-nbt's typed form ({ type, value }), which is what minecraft-protocol gives for the
// anonymousNbt fields of show_dialog and registry_data.
//
// custom_click_action (serverbound, 1.21.6+): `id` (identifier) and the payload, which the game writes as a VarInt length (at most
// 65536) followed by one nameless tag (type byte + data; a single 0 byte, TAG_End, when there is no payload). minecraft-data
// describes the payload as `option anonymousNbt` (a boolean, then the tag), which the server cannot read: the click would kick the
// player. Checked against ViaVersion (Types.CUSTOM_CLICK_ACTION_TAG = LengthPrefixedTagType(65536)). The packet is redefined with
// a raw length-prefixed buffer (CUSTOM_CLICK_ACTION_PACKETS) and the tag is encoded here.

import nbt from 'prismarine-nbt'

export type NbtTag =
  | { type: 'byte' | 'short' | 'int' | 'float' | 'double', value: number }
  | { type: 'long', value: [number, number] | bigint }
  | { type: 'string', value: string }
  | { type: 'byteArray' | 'intArray', value: number[] }
  | { type: 'longArray', value: Array<[number, number] | bigint> }
  | { type: 'list', value: { type: string, value: unknown[] } }
  | NbtCompound

export interface NbtCompound {
  type: 'compound'
  name?: string
  value: Record<string, NbtTag>
}

const TAG_IDS: Record<string, number> = {
  end: 0, byte: 1, short: 2, int: 3, long: 4, float: 5, double: 6, byteArray: 7, string: 8, list: 9, compound: 10, intArray: 11, longArray: 12,
}

/** prismarine-nbt's protodef names of the tag payloads (its nbtSwitch) */
const PROTO_TYPES: Record<string, string> = {
  byte: 'i8', short: 'i16', int: 'i32', long: 'i64', float: 'f32', double: 'f64', byteArray: 'byteArray', string: 'shortString', list: 'list', compound: 'compound', intArray: 'intArray', longArray: 'longArray',
}

export const MAX_CUSTOM_PAYLOAD_BYTES = 65_536

/** the nameless network form of a tag: type byte + data; [0] (TAG_End) for none */
export const encodeAnonymousTag = (tag: NbtTag | undefined | null): Buffer => {
  if (!tag) return Buffer.from([0])
  const id = TAG_IDS[tag.type]
  if (id === undefined || id === 0) throw new Error(`unknown NBT tag type ${tag.type}`)
  const data = nbt.protos.big.createPacketBuffer(PROTO_TYPES[tag.type]!, tag.value) as Buffer
  return Buffer.concat([Buffer.from([id]), data])
}

/**
 * The fields of custom_click_action for minecraft-protocol with CUSTOM_CLICK_ACTION_PACKETS: `payload` is the tag, the length
 * prefix is written by the `buffer` type.
 */
export const customClickActionFields = (id: string, payload: NbtTag | undefined | null) => {
  const encoded = encodeAnonymousTag(payload)
  if (encoded.length > MAX_CUSTOM_PAYLOAD_BYTES) throw new Error(`payload of ${id} is ${encoded.length} bytes, the limit is ${MAX_CUSTOM_PAYLOAD_BYTES}`)
  return { id, payload: encoded }
}

/** decodes what customClickActionFields encodes (the payload buffer without its length prefix) */
export const decodeAnonymousTag = (buffer: Buffer): NbtTag | null => {
  if (buffer.length === 0 || buffer[0] === 0) return null
  const type = Object.keys(TAG_IDS).find(name => TAG_IDS[name] === buffer[0])
  if (!type) throw new Error(`unknown NBT tag id ${buffer[0]}`)
  const { data } = nbt.protos.big.parsePacketBuffer(PROTO_TYPES[type]!, buffer, 1)
  return { type, value: data } as NbtTag
}

/** minecraft-protocol `customPackets` replacing minecraft-data's custom_click_action (see above), for a client and the test server */
export const CUSTOM_CLICK_ACTION_PACKETS = (majorVersion: string) => ({
  [majorVersion]: {
    types: {
      packet_common_custom_click_action: ['container', [
        { name: 'id', type: 'string' },
        { name: 'payload', type: ['buffer', { countType: 'varint' }] },
      ]],
    },
  },
})

// #region building tags

export const nbtString = (value: string): NbtTag => ({ type: 'string', value })
export const nbtByte = (value: number): NbtTag => ({ type: 'byte', value })
export const nbtFloat = (value: number): NbtTag => ({ type: 'float', value })
export const nbtCompound = (value: Record<string, NbtTag>): NbtCompound => ({ type: 'compound', value })

/**
 * A plain JSON value as NBT, like the game reads a dialog written in JSON: strings, booleans as bytes, whole numbers as ints,
 * others as doubles, objects as compounds, arrays as lists (of one element type; mixed lists are wrapped like the game does).
 */
export const jsonToNbt = (value: unknown): NbtTag => {
  if (typeof value === 'string') return nbtString(value)
  if (typeof value === 'boolean') return nbtByte(value ? 1 : 0)
  if (typeof value === 'number') return Number.isInteger(value) ? { type: 'int', value } : { type: 'double', value }
  if (Array.isArray(value)) {
    const items = value.map(jsonToNbt)
    const types = new Set(items.map(item => item.type))
    if (items.length === 0) return { type: 'list', value: { type: 'end', value: [] } }
    if (types.size === 1) {
      const [type] = types
      return { type: 'list', value: { type, value: items.map(item => item.value) } }
    }
    // mixed list: each element in a compound under the empty key
    return { type: 'list', value: { type: 'compound', value: items.map(item => (item.type === 'compound' ? item.value : { '': item })) } }
  }
  if (value && typeof value === 'object') {
    return nbtCompound(Object.fromEntries(Object.entries(value).map(([key, item]) => [key, jsonToNbt(item)])))
  }
  throw new Error(`cannot write ${String(value)} as NBT`)
}

/** the plain JSON view of a tag (prismarine-nbt simplify), with mixed-list wrappers ({ "": x }) unwrapped */
export const nbtToJson = (tag: NbtTag | undefined): unknown => {
  if (!tag) return undefined
  return unwrapMixedLists(nbt.simplify(tag as any))
}

const unwrapMixedLists = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(unwrapMixedLists)
  if (value && typeof value === 'object') {
    const keys = Object.keys(value)
    if (keys.length === 1 && keys[0] === '') return unwrapMixedLists((value as Record<string, unknown>)[''])
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, unwrapMixedLists(item)]))
  }
  return value
}

/** a prismarine-nbt list of compounds holds bare field maps: wraps one back into a compound tag */
export const listElementAsTag = (listType: string, element: unknown): NbtTag => (listType === 'compound'
  ? { type: 'compound', value: element as Record<string, NbtTag> }
  : { type: listType, value: element } as NbtTag)

// #endregion
