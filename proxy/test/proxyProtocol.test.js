import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { isLoopback, parseIp } from '../src/ip.js'
import { buildProxyV1Header, buildProxyV2Header, parseProxyHeader } from '../src/proxyProtocol.js'

const V2_SIGNATURE = Buffer.from('0d0a0d0a000d0a515549540a', 'hex')

describe('parseIp', () => {
  it('reads IPv4', () => {
    assert.deepEqual(parseIp('203.0.113.7'), { family: 4, address: '203.0.113.7', bytes: Buffer.from([203, 0, 113, 7]) })
  })

  it('turns IPv4-mapped IPv6 into IPv4', () => {
    assert.equal(parseIp('::ffff:203.0.113.7')?.address, '203.0.113.7')
    assert.equal(parseIp('::ffff:203.0.113.7')?.family, 4)
    assert.equal(parseIp('::FFFF:cb00:7107')?.address, '203.0.113.7')
  })

  it('normalizes IPv6', () => {
    assert.equal(parseIp('2001:0db8:0000:0000:0000:0000:0000:0001')?.address, '2001:db8::1')
    assert.equal(parseIp('[2001:db8::1]')?.address, '2001:db8::1')
    assert.equal(parseIp('fe80::1%eth0')?.address, 'fe80::1')
    assert.equal(parseIp('::')?.address, '::')
    assert.equal(parseIp('2001:db8:0:1:1:1:1:1')?.address, '2001:db8:0:1:1:1:1:1')
  })

  it('refuses what is not one address', () => {
    for (const value of ['', 'localhost', '1.2.3', '1.2.3.4, 5.6.7.8', '256.1.1.1', '2001:db8:::1', undefined, 42]) {
      assert.equal(parseIp(value), null, String(value))
    }
  })

  it('knows loopback', () => {
    assert.equal(isLoopback('127.0.0.1'), true)
    assert.equal(isLoopback('127.1.2.3'), true)
    assert.equal(isLoopback('::1'), true)
    assert.equal(isLoopback('::ffff:127.0.0.1'), true)
    assert.equal(isLoopback('203.0.113.7'), false)
    assert.equal(isLoopback('::2'), false)
    assert.equal(isLoopback('garbage'), false)
  })
})

describe('PROXY protocol v2', () => {
  it('builds an IPv4 header byte for byte', () => {
    const header = buildProxyV2Header({ sourceIp: '203.0.113.7', sourcePort: 51_234, destinationIp: '127.0.0.1', destinationPort: 25_565 })
    const expected = Buffer.concat([
      V2_SIGNATURE,
      Buffer.from([0x21, 0x11, 0x00, 0x0C]),
      Buffer.from([203, 0, 113, 7]),
      Buffer.from([127, 0, 0, 1]),
      Buffer.from([0xC8, 0x22]), // 51234
      Buffer.from([0x63, 0xDD]), // 25565
    ])
    assert.deepEqual(header, expected)
  })

  it('builds an IPv6 header', () => {
    const header = buildProxyV2Header({ sourceIp: '2001:db8::7', sourcePort: 1, destinationIp: '::1', destinationPort: 25_565 })
    assert.equal(header.length, 16 + 36)
    assert.equal(header[13], 0x21)
    assert.equal(header.readUInt16BE(14), 36)
    assert.equal(header.subarray(16, 32).toString('hex'), '20010db8000000000000000000000007')
    assert.equal(header.subarray(32, 48).toString('hex'), '00000000000000000000000000000001')
  })

  it('sends a mapped IPv4 player as IPv4', () => {
    const header = buildProxyV2Header({ sourceIp: '::ffff:198.51.100.20', sourcePort: 0, destinationIp: '::ffff:127.0.0.1', destinationPort: 25_565 })
    assert.equal(header[13], 0x11)
    assert.deepEqual([...header.subarray(16, 20)], [198, 51, 100, 20])
  })

  it('keeps one family when the destination is of the other one', () => {
    const header = buildProxyV2Header({ sourceIp: '2001:db8::7', sourcePort: 0, destinationIp: '127.0.0.1', destinationPort: 25_565 })
    assert.equal(header[13], 0x21)
    assert.ok(header.subarray(32, 48).every(b => b === 0))
  })

  it('round-trips through the parser', () => {
    for (const sourceIp of ['203.0.113.7', '2001:db8::7']) {
      const header = buildProxyV2Header({ sourceIp, sourcePort: 4321, destinationIp: undefined, destinationPort: 25_566 })
      const parsed = parseProxyHeader(Buffer.concat([header, Buffer.from('rest')]))
      assert.equal(parsed?.sourceIp, sourceIp)
      assert.equal(parsed?.sourcePort, 4321)
      assert.equal(parsed?.destinationPort, 25_566)
      assert.equal(parsed?.length, header.length)
    }
  })

  it('refuses a source that is not an IP', () => {
    assert.throws(() => buildProxyV2Header({ sourceIp: 'evil', sourcePort: 0, destinationPort: 25_565 }), /not an IP/)
    assert.throws(() => buildProxyV2Header({ sourceIp: '1.2.3.4', sourcePort: 70_000, destinationPort: 25_565 }), /port/)
  })
})

describe('PROXY protocol v1', () => {
  it('builds TCP4 and TCP6 lines', () => {
    assert.equal(
      buildProxyV1Header({ sourceIp: '203.0.113.7', sourcePort: 51_234, destinationIp: '127.0.0.1', destinationPort: 25_565 }).toString(),
      'PROXY TCP4 203.0.113.7 127.0.0.1 51234 25565\r\n',
    )
    assert.equal(
      buildProxyV1Header({ sourceIp: '2001:db8::7', sourcePort: 1, destinationIp: '::1', destinationPort: 25_565 }).toString(),
      'PROXY TCP6 2001:db8::7 ::1 1 25565\r\n',
    )
  })

  it('round-trips through the parser', () => {
    const parsed = parseProxyHeader(buildProxyV1Header({ sourceIp: '203.0.113.7', sourcePort: 5, destinationIp: '127.0.0.1', destinationPort: 25_565 }))
    assert.equal(parsed?.version, 1)
    assert.equal(parsed?.sourceIp, '203.0.113.7')
  })
})

describe('parseProxyHeader', () => {
  it('waits for more data', () => {
    assert.equal(parseProxyHeader(Buffer.alloc(0)), null)
    assert.equal(parseProxyHeader(V2_SIGNATURE.subarray(0, 5)), null)
    assert.equal(parseProxyHeader(Buffer.from('PROXY TCP4 1.2')), null)
  })

  it('throws when the connection does not start with a header', () => {
    assert.throws(() => parseProxyHeader(Buffer.from([0x10, 0x00, 0xF7, 0x05])), /no PROXY header/)
  })
})
