// SHA-1 of a downloaded pack, to compare with the hash the server sent. Web Crypto where the page is a secure context (https,
// localhost); the plain implementation below elsewhere (e.g. a LAN address over http), where crypto.subtle does not exist.

const toHex = (bytes: Uint8Array) => {
  let out = ''
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0')
  return out
}

/** FIPS 180-4 SHA-1, for the rare page without crypto.subtle */
export const sha1HexFallback = (input: ArrayBuffer | Uint8Array): string => {
  const data = input instanceof Uint8Array ? input : new Uint8Array(input)
  const bitLength = data.length * 8
  // message + 0x80 + zero padding + 64-bit big-endian length, to a multiple of 64 bytes
  const paddedLength = Math.ceil((data.length + 9) / 64) * 64
  const padded = new Uint8Array(paddedLength)
  padded.set(data)
  padded[data.length] = 0x80
  const view = new DataView(padded.buffer)
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 2 ** 32))
  view.setUint32(paddedLength - 4, bitLength >>> 0)

  let h0 = 0x67_45_23_01
  let h1 = 0xEF_CD_AB_89
  let h2 = 0x98_BA_DC_FE
  let h3 = 0x10_32_54_76
  let h4 = 0xC3_D2_E1_F0
  const w = new Uint32Array(80)
  const rotl = (x: number, n: number) => (x << n) | (x >>> (32 - n))
  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4)
    for (let i = 16; i < 80; i++) w[i] = rotl(w[i - 3]! ^ w[i - 8]! ^ w[i - 14]! ^ w[i - 16]!, 1)
    let a = h0
    let b = h1
    let c = h2
    let d = h3
    let e = h4
    for (let i = 0; i < 80; i++) {
      let f: number
      let k: number
      if (i < 20) {
        f = (b & c) | (~b & d)
        k = 0x5A_82_79_99
      } else if (i < 40) {
        f = b ^ c ^ d
        k = 0x6E_D9_EB_A1
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d)
        k = 0x8F_1B_BC_DC
      } else {
        f = b ^ c ^ d
        k = 0xCA_62_C1_D6
      }
      const temp = (rotl(a, 5) + f + e + k + w[i]!) >>> 0
      e = d
      d = c
      c = rotl(b, 30) >>> 0
      b = a
      a = temp
    }
    h0 = (h0 + a) >>> 0
    h1 = (h1 + b) >>> 0
    h2 = (h2 + c) >>> 0
    h3 = (h3 + d) >>> 0
    h4 = (h4 + e) >>> 0
  }
  const out = new Uint8Array(20)
  const outView = new DataView(out.buffer)
  for (const [i, h] of [h0, h1, h2, h3, h4].entries()) outView.setUint32(i * 4, h)
  return toHex(out)
}

export const sha1Hex = async (data: ArrayBuffer): Promise<string> => {
  const subtle = globalThis.crypto?.subtle
  if (subtle) {
    return toHex(new Uint8Array(await subtle.digest('SHA-1', data)))
  }
  return sha1HexFallback(data)
}
