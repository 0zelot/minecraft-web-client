import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createPackManager, PackEvent, PackPolicy, PackSha1MismatchError, PromptAnswer, PromptRequest, REQUIRED_PACK_DECLINED_MESSAGE } from './manager'
import { createMemoryPackStorage, createPackCache } from './packCache'
import { AddResourcePackPacket, packStatusName } from './protocol'
import { sha1Hex } from './sha1'

const encode = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer
const sha1 = (text: string) => createHash('sha1').update(text).digest('hex')

const UUID_A = 'aaaaaaaa-0000-0000-0000-000000000001'
const UUID_B = 'bbbbbbbb-0000-0000-0000-000000000002'

const deferred = <T = void> () => {
  let resolve!: (value: T) => void
  let reject!: (err: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const tick = async () => new Promise(resolve => {
  setTimeout(resolve, 0)
})

/** the manager with recording fakes around it; `files` maps a pack URL to its contents */
const createHarness = ({
  policy: initialPolicy = 'prompt' as PackPolicy,
  files = {} as Record<string, string>,
  cache = createPackCache(createMemoryPackStorage()),
  applyImpl = undefined as undefined | ((uuids: string[]) => Promise<{ failed: Array<{ uuid: string, error: unknown }> }>),
} = {}) => {
  const sent: string[] = []
  const prompts: PromptRequest[] = []
  const applied: string[][] = []
  const downloads: string[] = []
  const disconnects: string[] = []
  const events: PackEvent[] = []
  const busyChanges: boolean[] = []
  const gates = new Map<string, ReturnType<typeof deferred<void>>>()
  let policy = initialPolicy
  let answer: ((answer: PromptAnswer | undefined) => void) | undefined
  let promptClosed = 0

  const manager = createPackManager({
    send: (uuid, status) => sent.push(`${uuid.slice(0, 1)}:${packStatusName(status)}`),
    policy: () => policy,
    setPolicy (next) {
      policy = next
    },
    async prompt (request) {
      prompts.push(request)
      return new Promise(resolve => {
        answer = resolve
      })
    },
    updatePrompt: request => prompts.push(request),
    closePrompt () {
      promptClosed++
      answer?.(undefined)
    },
    async download (url, { signal }) {
      downloads.push(url.href)
      const gate = gates.get(url.href)
      if (gate) {
        const aborted = new Promise((_, reject) => {
          signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
        })
        await Promise.race([gate.promise, aborted])
      }
      if (!(url.href in files)) throw new Error(`404 ${url.href}`)
      return { data: encode(files[url.href]!), via: 'direct' }
    },
    sha1: sha1Hex,
    cache,
    async apply (packs) {
      applied.push(packs.map(pack => pack.uuid.slice(0, 1)))
      return applyImpl ? applyImpl(packs.map(pack => pack.uuid)) : { failed: [] }
    },
    disconnect: message => disconnects.push(message),
    notify: event => events.push(event),
    onBusyChange: busy => busyChanges.push(busy),
  })

  return {
    manager,
    sent,
    prompts,
    applied,
    downloads,
    disconnects,
    events,
    busyChanges,
    gates,
    get policy () {
      return policy
    },
    get promptClosed () {
      return promptClosed
    },
    async answer (value: PromptAnswer) {
      answer!(value)
      await tick()
    },
    async settle () {
      await tick()
      await manager.idle()
    },
  }
}

const URL_A = 'https://cdn.example.com/a.zip'
const URL_B = 'https://cdn.example.com/b.zip'
const files = { [URL_A]: 'pack a', [URL_B]: 'pack b' }
const add = (uuid: string, url: string, hash = '', forced = false, promptMessage?: unknown): AddResourcePackPacket => ({ uuid, url, hash, forced, promptMessage })

describe('server pack manager', () => {
  it('asks, then reports accepted → downloaded → successfully_loaded, remembering the answer', async () => {
    const h = createHarness({ files })
    h.manager.onAdd(add(UUID_A, URL_A, sha1('pack a'), false, { text: 'Paczka NightLand' }))
    expect(h.prompts).toEqual([{ packs: [{ uuid: UUID_A, url: URL_A }], required: false, message: { text: 'Paczka NightLand' } }])
    expect(h.sent).toEqual([])
    await h.answer('accept')
    await h.settle()
    expect(h.sent).toEqual(['a:accepted', 'a:downloaded', 'a:successfully_loaded'])
    expect(h.applied).toEqual([['a']])
    expect(h.policy).toBe('always')
    expect(h.events).toContainEqual({ type: 'loaded', count: 1, fromCache: 0 })
    expect(h.busyChanges).toEqual([true, false])
  })

  it('takes a pack with a known SHA-1 from the cache on the next connection, without downloading', async () => {
    const cache = createPackCache(createMemoryPackStorage())
    const first = createHarness({ files, cache, policy: 'always' })
    first.manager.onAdd(add(UUID_A, URL_A, sha1('pack a')))
    await first.settle()
    expect(first.downloads).toEqual([URL_A])

    const second = createHarness({ files: {}, cache, policy: 'always' })
    second.manager.onAdd(add(UUID_A, URL_A, sha1('pack a').toUpperCase()))
    await second.settle()
    expect(second.downloads).toEqual([])
    expect(second.sent).toEqual(['a:accepted', 'a:downloaded', 'a:successfully_loaded'])
    expect(second.events).toContainEqual({ type: 'loaded', count: 1, fromCache: 1 })
  })

  it('a SHA-1 mismatch is failed_download, and the pack is neither used nor cached', async () => {
    const storage = createMemoryPackStorage()
    const h = createHarness({ files, policy: 'always', cache: createPackCache(storage) })
    h.manager.onAdd(add(UUID_A, URL_A, sha1('something else')))
    await h.settle()
    expect(h.sent).toEqual(['a:accepted', 'a:failed_download'])
    expect(h.applied).toEqual([])
    expect(storage.entries.size).toBe(0)
    const failure = h.events.find(event => event.type === 'download-failed')
    expect(failure && 'error' in failure && failure.error).toBeInstanceOf(PackSha1MismatchError)
  })

  it('a pack without a SHA-1 is used but not cached', async () => {
    const storage = createMemoryPackStorage()
    const h = createHarness({ files, policy: 'always', cache: createPackCache(storage) })
    h.manager.onAdd(add(UUID_A, URL_A, 'not-a-hash'))
    await h.settle()
    expect(h.sent).toEqual(['a:accepted', 'a:downloaded', 'a:successfully_loaded'])
    expect(storage.entries.size).toBe(0)
  })

  it('a download error is failed_download', async () => {
    const h = createHarness({ files: {}, policy: 'always' })
    h.manager.onAdd(add(UUID_A, URL_A, sha1('pack a')))
    await h.settle()
    expect(h.sent).toEqual(['a:accepted', 'a:failed_download'])
    expect(h.events[0]).toMatchObject({ type: 'download-failed', url: URL_A, required: false })
  })

  it('a URL that is not http(s) is invalid_url, without asking', () => {
    const h = createHarness({ files })
    h.manager.onAdd(add(UUID_A, 'file:///etc/passwd'))
    h.manager.onAdd(add(UUID_B, 'nonsense'))
    expect(h.sent).toEqual(['a:invalid_url', 'b:invalid_url'])
    expect(h.prompts).toEqual([])
  })

  it('"never" declines without asking, but a required pack is still asked about', async () => {
    const h = createHarness({ files, policy: 'never' })
    h.manager.onAdd(add(UUID_A, URL_A))
    expect(h.sent).toEqual(['a:declined'])
    expect(h.events).toEqual([{ type: 'auto-declined', url: URL_A }])
    h.manager.onAdd(add(UUID_B, URL_B, '', true))
    expect(h.prompts).toHaveLength(1)
    expect(h.prompts[0]!.required).toBe(true)
  })

  it('declining remembers "never"; declining a required pack disconnects instead', async () => {
    const optional = createHarness({ files })
    optional.manager.onAdd(add(UUID_A, URL_A))
    await optional.answer('decline')
    expect(optional.sent).toEqual(['a:declined'])
    expect(optional.policy).toBe('never')
    expect(optional.disconnects).toEqual([])

    const required = createHarness({ files })
    required.manager.onAdd(add(UUID_A, URL_A, '', true))
    await required.answer('decline')
    expect(required.sent).toEqual(['a:declined'])
    expect(required.disconnects).toEqual([REQUIRED_PACK_DECLINED_MESSAGE])
    expect(required.policy).toBe('prompt')
  })

  it('packs arriving while the question is open join it; one rebuild applies them in the order sent', async () => {
    const h = createHarness({ files })
    h.manager.onAdd(add(UUID_A, URL_A, sha1('pack a')))
    h.manager.onAdd(add(UUID_B, URL_B, sha1('pack b'), true, { text: 'wymagana' }))
    expect(h.prompts.at(-1)).toEqual({ packs: [{ uuid: UUID_A, url: URL_A }, { uuid: UUID_B, url: URL_B }], required: true, message: { text: 'wymagana' } })
    await h.answer('accept')
    await h.settle()
    expect(h.sent.filter(status => status.startsWith('a:'))).toEqual(['a:accepted', 'a:downloaded', 'a:successfully_loaded'])
    expect(h.sent.filter(status => status.startsWith('b:'))).toEqual(['b:accepted', 'b:downloaded', 'b:successfully_loaded'])
    expect(h.applied).toEqual([['a', 'b']])
  })

  it('the stack waits for every download before rebuilding once', async () => {
    const h = createHarness({ files, policy: 'always' })
    const slow = deferred()
    h.gates.set(URL_B, slow)
    h.manager.onAdd(add(UUID_A, URL_A, sha1('pack a')))
    h.manager.onAdd(add(UUID_B, URL_B, sha1('pack b')))
    await tick()
    await tick()
    expect(h.applied).toEqual([])
    expect(h.manager.busy).toBe(true)
    slow.resolve()
    await h.settle()
    expect(h.applied).toEqual([['a', 'b']])
    expect(h.manager.busy).toBe(false)
  })

  it('a pack removed while downloading is discarded and never applied', async () => {
    const h = createHarness({ files, policy: 'always' })
    h.gates.set(URL_A, deferred())
    h.manager.onAdd(add(UUID_A, URL_A, sha1('pack a')))
    await tick()
    h.manager.onRemove({ uuid: UUID_A })
    await h.settle()
    expect(h.sent).toEqual(['a:accepted', 'a:discarded'])
    expect(h.applied.flat()).not.toContain('a')
  })

  it('removing the only pack waiting for an answer closes the question', async () => {
    const h = createHarness({ files })
    h.manager.onAdd(add(UUID_A, URL_A))
    h.manager.onRemove({ uuid: UUID_A })
    await tick()
    expect(h.promptClosed).toBe(1)
    expect(h.sent).toEqual(['a:discarded'])
  })

  it('removing an applied pack rebuilds without it; no uuid removes all', async () => {
    const h = createHarness({ files, policy: 'always' })
    h.manager.onAdd(add(UUID_A, URL_A, sha1('pack a')))
    h.manager.onAdd(add(UUID_B, URL_B, sha1('pack b')))
    await h.settle()
    h.manager.onRemove({ uuid: UUID_A })
    await h.settle()
    expect(h.applied.at(-1)).toEqual(['b'])
    h.manager.onRemove({})
    await h.settle()
    expect(h.applied.at(-1)).toEqual([])
    // applied packs are not "discarded"
    expect(h.sent.filter(status => status.endsWith('discarded'))).toEqual([])
    expect(h.manager.snapshot()).toEqual([])
  })

  it('a new pack under a used UUID replaces it and goes on top', async () => {
    const h = createHarness({ files: { ...files, 'https://cdn.example.com/a2.zip': 'pack a2' }, policy: 'always' })
    h.manager.onAdd(add(UUID_A, URL_A, sha1('pack a')))
    h.manager.onAdd(add(UUID_B, URL_B, sha1('pack b')))
    await h.settle()
    h.manager.onAdd(add(UUID_A, 'https://cdn.example.com/a2.zip', sha1('pack a2')))
    await h.settle()
    expect(h.applied.at(-1)).toEqual(['b', 'a'])
    expect(h.manager.snapshot().map(pack => pack.url)).toEqual([URL_B, 'https://cdn.example.com/a2.zip'])
  })

  it('the same pack sent again only repeats the answers', async () => {
    const h = createHarness({ files, policy: 'always' })
    h.manager.onAdd(add(UUID_A, URL_A, sha1('pack a')))
    await h.settle()
    h.manager.onAdd(add(UUID_A, URL_A, sha1('pack a')))
    await h.settle()
    expect(h.sent).toEqual(['a:accepted', 'a:downloaded', 'a:successfully_loaded', 'a:accepted', 'a:downloaded', 'a:successfully_loaded'])
    expect(h.downloads).toEqual([URL_A])
    expect(h.applied).toEqual([['a']])
  })

  it('a pack the textures cannot use is failed_reload, the others still load', async () => {
    const h = createHarness({
      files,
      policy: 'always',
      applyImpl: async uuids => ({ failed: uuids.includes(UUID_A) ? [{ uuid: UUID_A, error: new Error('missing pack.mcmeta') }] : [] }),
    })
    h.manager.onAdd(add(UUID_A, URL_A, sha1('pack a')))
    h.manager.onAdd(add(UUID_B, URL_B, sha1('pack b')))
    await h.settle()
    expect(h.sent).toContain('a:failed_reload')
    expect(h.sent).toContain('b:successfully_loaded')
    expect(h.sent).not.toContain('a:successfully_loaded')
    expect(h.manager.snapshot().map(pack => pack.uuid)).toEqual([UUID_B])
  })

  it('when rebuilding fails, the new packs are failed_reload and the previous stack is restored', async () => {
    let fail = false
    const h = createHarness({
      files,
      policy: 'always',
      async applyImpl () {
        if (fail) throw new Error('atlas too large')
        return { failed: [] }
      },
    })
    h.manager.onAdd(add(UUID_A, URL_A, sha1('pack a')))
    await h.settle()
    fail = true
    h.manager.onAdd(add(UUID_B, URL_B, sha1('pack b')))
    await h.settle()
    expect(h.sent.filter(status => status.startsWith('b:'))).toEqual(['b:accepted', 'b:downloaded', 'b:failed_reload'])
    expect(h.applied).toEqual([['a'], ['a', 'b'], ['a']])
    expect(h.events.some(event => event.type === 'reload-failed' && event.url === URL_B)).toBe(true)
  })

  it('after close nothing more is sent', async () => {
    const h = createHarness({ files, policy: 'always' })
    h.gates.set(URL_A, deferred())
    h.manager.onAdd(add(UUID_A, URL_A, sha1('pack a')))
    h.manager.close()
    h.manager.onAdd(add(UUID_B, URL_B))
    await h.settle()
    expect(h.sent).toEqual(['a:accepted'])
    expect(h.manager.busy).toBe(false)
  })
})
