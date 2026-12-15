import { describe, expect, it, vi } from 'vitest'
import { createSerializer, createDeserializer } from 'minecraft-protocol'
import { Dialog, DialogFormatError, parseDialog } from './model'
import { CUSTOM_CLICK_ACTION_PACKETS, customClickActionFields, decodeAnonymousTag, encodeAnonymousTag, jsonToNbt, MAX_CUSTOM_PAYLOAD_BYTES, nbtToJson } from './nbtWire'
import { DialogEffects, fillTemplate, formatFloat, initialInputValues, layoutDialog, runButton, runEscape, snapToStep } from './engine'
import { createDialogRegistry, DIALOG_REGISTRY, PAUSE_SCREEN_ADDITIONS_TAG } from './registry'
import { componentToString, normalizeComponent } from './text'

const dialog = (json: Record<string, unknown>) => parseDialog(jsonToNbt(json))

const formatError = (json: Record<string, unknown>) => {
  try {
    dialog(json)
  } catch (err) {
    expect(err).toBeInstanceOf(DialogFormatError)
    return (err as DialogFormatError).message
  }
  throw new Error('no error')
}

const effects = (overrides: Partial<DialogEffects> = {}) => ({
  sendCustom: vi.fn(),
  runCommand: vi.fn(),
  suggestCommand: vi.fn(),
  copyToClipboard: vi.fn(),
  resolveDialog: vi.fn(() => { throw new Error('no dialogs') }),
  ...overrides,
}) satisfies DialogEffects

describe('dialog types', () => {
  it('notice: defaults (OK button, escape, close)', () => {
    const notice = dialog({ type: 'minecraft:notice', title: 'Witaj' })
    expect(notice).toMatchObject({
      type: 'notice',
      title: 'Witaj',
      body: [],
      inputs: [],
      canCloseWithEscape: true,
      pause: true,
      afterAction: 'close',
      action: { label: { translate: 'gui.ok' }, width: 150 },
    })
  })

  it('confirmation: yes / no buttons with actions', () => {
    const confirmation = dialog({
      type: 'confirmation',
      title: { text: 'Sure?', color: 'red' },
      yes: { label: 'Yes', action: { type: 'run_command', command: '/spawn' } },
      no: { label: 'No', width: 100 },
    })
    expect(confirmation.type).toBe('confirmation')
    if (confirmation.type !== 'confirmation') return
    expect(confirmation.title).toEqual({ text: 'Sure?', color: 'red' })
    expect(confirmation.yes.action).toEqual({ type: 'run_command', command: '/spawn' })
    expect(confirmation.no).toEqual({ label: 'No', width: 100, tooltip: undefined, action: undefined })
  })

  it('multi_action: buttons, columns, exit action; needs at least one action', () => {
    const multi = dialog({
      type: 'multi_action',
      title: 'Menu',
      columns: 3,
      actions: [{ label: 'A', tooltip: 'first' }, { label: 'B', action: { type: 'copy_to_clipboard', value: 'x' } }],
      exit_action: { label: 'Leave' },
    })
    expect(multi).toMatchObject({ type: 'multi_action', columns: 3, actions: [{ label: 'A', tooltip: 'first' }, { label: 'B' }], exitAction: { label: 'Leave' } })
    expect(formatError({ type: 'multi_action', title: 'x', actions: [] })).toContain('no actions')
  })

  it('server_links and dialog_list: defaults', () => {
    expect(dialog({ type: 'server_links', title: 'Linki' })).toMatchObject({ type: 'server_links', columns: 2, buttonWidth: 150, exitAction: undefined })
    const list = dialog({ type: 'dialog_list', title: 'Lista', dialogs: '#nightland:menu', button_width: 200 })
    expect(list).toMatchObject({ type: 'dialog_list', buttonWidth: 200, dialogs: { kind: 'tag', tag: 'nightland:menu' } })
    const inline = dialog({ type: 'dialog_list', title: 'Lista', dialogs: ['nightland:a', { type: 'notice', title: 'B' }] })
    expect(inline.type === 'dialog_list' && inline.dialogs).toMatchObject({ kind: 'list', entries: [{ kind: 'id', id: 'nightland:a' }, { kind: 'inline', dialog: { type: 'notice', title: 'B' } }] })
  })

  it('rejects what the game would not accept, saying where', () => {
    expect(formatError({ type: 'popup', title: 'x' })).toBe('dialog.type: unknown dialog type "popup"')
    expect(formatError({ type: 'notice' })).toBe('dialog.title: missing text component')
    expect(formatError({ type: 'notice', title: 'x', after_action: 'later' })).toContain('after_action')
    expect(formatError({ type: 'confirmation', title: 'x', yes: { label: 'a' } })).toContain('dialog.no')
    expect(formatError({ type: 'notice', title: 'x', action: { label: 'a', action: { type: 'teleport' } } })).toContain('dialog.action.action.type: unknown action "teleport"')
  })

  it('stops a dialog that nests itself too deep', () => {
    let nested: Record<string, unknown> = { type: 'notice', title: 'koniec' }
    for (let i = 0; i < 20; i++) nested = { type: 'notice', title: `${i}`, action: { label: 'dalej', action: { type: 'show_dialog', dialog: nested } } }
    expect(formatError(nested)).toContain('nested too deep')
  })
})

describe('dialog body', () => {
  it('plain_message: one element or a list', () => {
    expect(dialog({ type: 'notice', title: 't', body: { type: 'plain_message', contents: 'Hello' } }).body).toEqual([{ type: 'plain_message', contents: 'Hello', width: 200 }])
    expect(dialog({ type: 'notice', title: 't', body: [{ type: 'plain_message', contents: ['a', { text: 'b', bold: true }], width: 300 }] }).body)
      .toEqual([{ type: 'plain_message', contents: ['a', { text: 'b', bold: 1 }], width: 300 }]) // JSON booleans are bytes in NBT
  })

  it('item: id or stack, description in both forms, defaults', () => {
    const [item] = dialog({ type: 'notice', title: 't', body: { type: 'item', item: 'diamond' } }).body
    expect(item).toEqual({ type: 'item', item: { id: 'minecraft:diamond', count: 1 }, description: undefined, showDecorations: true, showTooltip: true, width: 16, height: 16 })
    const [stack] = dialog({ type: 'notice', title: 't', body: { type: 'item', item: { id: 'minecraft:emerald', count: 5 }, description: 'Nagroda', show_tooltip: false } }).body
    expect(stack).toMatchObject({ item: { id: 'minecraft:emerald', count: 5 }, description: { contents: 'Nagroda', width: 200 }, showTooltip: false })
    const [described] = dialog({ type: 'notice', title: 't', body: { type: 'item', item: 'stone', description: { contents: { text: 'Opis' }, width: 120 } } }).body
    expect(described).toMatchObject({ description: { contents: { text: 'Opis' }, width: 120 } })
    expect(formatError({ type: 'notice', title: 't', body: { type: 'video' } })).toContain('unknown body element "video"')
  })
})

describe('dialog inputs', () => {
  it('text: defaults, multiline, max_length', () => {
    const { inputs } = dialog({
      type: 'notice',
      title: 't',
      inputs: [
        { type: 'text', key: 'nick', label: 'Nick' },
        { type: 'text', key: 'opis', label: 'Opis', max_length: 500, multiline: { max_lines: 4, height: 80 }, initial: 'abc', label_visible: false, width: 300 },
      ],
    })
    expect(inputs).toEqual([
      { type: 'text', key: 'nick', label: 'Nick', labelVisible: true, width: 200, initial: '', maxLength: 32, multiline: undefined },
      { type: 'text', key: 'opis', label: 'Opis', labelVisible: false, width: 300, initial: 'abc', maxLength: 500, multiline: { maxLines: 4, height: 80 } },
    ])
    expect(formatError({ type: 'notice', title: 't', inputs: [{ type: 'text', key: 'a', label: 'a', max_length: 2, initial: 'abc' }] })).toContain('longer than max_length')
    expect(formatError({ type: 'notice', title: 't', inputs: [{ type: 'text', key: 'a', label: 'a', multiline: { height: 600 } }] })).toContain('multiline.height')
  })

  it('boolean: initial and texts for templates', () => {
    const { inputs } = dialog({ type: 'notice', title: 't', inputs: [{ type: 'boolean', key: 'consent', label: 'Consent', initial: true, on_true: 'yes', on_false: 'no' }, { type: 'boolean', key: 'b', label: 'B' }] })
    expect(inputs).toEqual([
      { type: 'boolean', key: 'consent', label: 'Consent', initial: true, onTrue: 'yes', onFalse: 'no' },
      { type: 'boolean', key: 'b', label: 'B', initial: false, onTrue: 'true', onFalse: 'false' },
    ])
  })

  it('single_option: strings or objects, one initial at most', () => {
    const { inputs } = dialog({ type: 'notice', title: 't', inputs: [{ type: 'single_option', key: 'tryb', label: 'Tryb', options: ['a', { id: 'b', display: 'Bee', initial: true }] }] })
    expect(inputs[0]).toMatchObject({ type: 'single_option', options: [{ id: 'a', initial: false }, { id: 'b', display: 'Bee', initial: true }], width: 200, labelVisible: true })
    expect(formatError({ type: 'notice', title: 't', inputs: [{ type: 'single_option', key: 'a', label: 'a', options: [] }] })).toContain('no options')
    expect(formatError({ type: 'notice', title: 't', inputs: [{ type: 'single_option', key: 'a', label: 'a', options: [{ id: 'x', initial: true }, { id: 'y', initial: true }] }] })).toContain('more than one initial')
  })

  it('number_range: initial in the middle by default, step above 0, initial inside the range', () => {
    const { inputs } = dialog({ type: 'notice', title: 't', inputs: [{ type: 'number_range', key: 'amount', label: 'Amount', start: 0, end: 10 }, { type: 'number_range', key: 'k', label: 'K', start: 1, end: 64, step: 1, initial: 16, label_format: 'nl.count' }] })
    expect(inputs).toEqual([
      { type: 'number_range', key: 'amount', label: 'Amount', labelFormat: 'options.generic_value', width: 200, start: 0, end: 10, step: undefined, initial: 5 },
      { type: 'number_range', key: 'k', label: 'K', labelFormat: 'nl.count', width: 200, start: 1, end: 64, step: 1, initial: 16 },
    ])
    expect(formatError({ type: 'notice', title: 't', inputs: [{ type: 'number_range', key: 'a', label: 'a', start: 0, end: 1, step: 0 }] })).toContain('must be above 0')
    expect(formatError({ type: 'notice', title: 't', inputs: [{ type: 'number_range', key: 'a', label: 'a', start: 0, end: 1, initial: 3 }] })).toContain('outside')
  })

  it('keys: valid macro names, no duplicates', () => {
    expect(formatError({ type: 'notice', title: 't', inputs: [{ type: 'boolean', key: 'a b', label: 'a' }] })).toContain('not a valid key')
    expect(formatError({ type: 'notice', title: 't', inputs: [{ type: 'boolean', key: 'a', label: 'a' }, { type: 'text', key: 'a', label: 'b' }] })).toContain('key "a" is used twice')
  })
})

describe('custom_click_action payload (VarInt length + nameless tag, as the server reads it)', () => {
  const payload = jsonToNbt({ password: 'secret', remember: true })

  it('encodes a nameless tag, TAG_End for none', () => {
    expect(encodeAnonymousTag(null)).toEqual(Buffer.from([0]))
    const encoded = encodeAnonymousTag({ type: 'string', value: 'ab' })
    expect([...encoded]).toEqual([8, 0, 2, 0x61, 0x62])
    expect(nbtToJson(decodeAnonymousTag(encodeAnonymousTag(payload))!)).toEqual({ password: 'secret', remember: 1 })
  })

  it('is written with the length prefix in both states and reads back', () => {
    for (const [state, packetId] of [['configuration', 0x08], ['play', 0x44]] as const) {
      const serializer = createSerializer({ state, isServer: false, version: '26.1', customPackets: CUSTOM_CLICK_ACTION_PACKETS('26.1') } as any)
      const buffer: Buffer = serializer.createPacketBuffer({ name: 'custom_click_action', params: customClickActionFields('nightland:login', payload) })
      const tag = encodeAnonymousTag(payload)
      const id = Buffer.from('nightland:login')
      expect(buffer[0]).toBe(packetId)
      expect(buffer.subarray(1, 2 + id.length)).toEqual(Buffer.concat([Buffer.from([id.length]), id]))
      // VarInt length of the tag (under 128: one byte), then the tag itself
      expect(buffer[2 + id.length]).toBe(tag.length)
      expect(buffer.subarray(3 + id.length)).toEqual(tag)

      const deserializer = createDeserializer({ state, isServer: true, version: '26.1', customPackets: CUSTOM_CLICK_ACTION_PACKETS('26.1') } as any)
      const { data } = deserializer.parsePacketBuffer(buffer)
      expect(data.name).toBe('custom_click_action')
      expect(data.params.id).toBe('nightland:login')
      expect(nbtToJson(decodeAnonymousTag(data.params.payload)!)).toEqual({ password: 'secret', remember: 1 })
    }
  })

  it('refuses a payload over the limit', () => {
    expect(() => customClickActionFields('a:b', jsonToNbt({ a: 'x'.repeat(MAX_CUSTOM_PAYLOAD_BYTES / 2), b: 'y'.repeat(MAX_CUSTOM_PAYLOAD_BYTES / 2) }))).toThrow(/limit/)
  })
})

const loginDialog = () => dialog({
  type: 'multi_action',
  title: 'Login',
  can_close_with_escape: false,
  after_action: 'wait_for_response',
  inputs: [
    { type: 'text', key: 'password', label: 'Password', max_length: 64 },
    { type: 'boolean', key: 'remember', label: 'Remember', initial: true, on_true: 'yes', on_false: 'no' },
    { type: 'single_option', key: 'server', label: 'Server', options: ['survival', { id: 'skyblock', initial: true }] },
    { type: 'number_range', key: 'amount', label: 'Amount', start: 1, end: 10, step: 0.5, initial: 2.5 },
  ],
  actions: [
    { label: 'Log in', action: { type: 'dynamic/custom', id: 'nightland:login', additions: { version: 2, server: 'overridden' } } },
    { label: '/login', action: { type: 'dynamic/run_command', template: '/login $(password) $(remember) $(server) $(amount)' } },
    { label: 'Help', action: { type: 'open_url', url: 'https://nightland.pl/regulamin' } },
    { label: 'Bad', action: { type: 'open_url', url: `${'javascript'}:alert(1)` } },
    { label: 'Missing', action: { type: 'dynamic/run_command', template: 'say $(unknown)' } },
    { label: 'Chat', action: { type: 'suggest_command', command: '/msg ' } },
  ],
  exit_action: { label: 'Leave', action: { type: 'run_command', command: 'quit' } },
})

describe('dialog actions', () => {
  it('starts inputs from their initial values', () => {
    expect(initialInputValues(loginDialog())).toEqual({ password: '', remember: true, server: 'skyblock', amount: 2.5 })
  })

  it('formats slider values as short floats', () => {
    expect(formatFloat(2)).toBe('2')
    expect(formatFloat(0.1)).toBe('0.1')
    expect(formatFloat(2.5)).toBe('2.5')
    expect(formatFloat(1 / 3)).toBe('0.33333334')
    const slider = loginDialog().inputs[3]
    if (slider.type !== 'number_range') throw new Error('slider')
    expect(snapToStep(slider, 2.7)).toBe(2.5)
    expect(snapToStep(slider, 99)).toBe(10)
  })

  it('dynamic/custom sends the inputs as typed NBT over the additions', () => {
    const fx = effects()
    const login = loginDialog()
    if (login.type !== 'multi_action') throw new Error('type')
    const outcome = runButton(login, login.actions[0], { ...initialInputValues(login), password: 'secret' }, fx)
    expect(outcome).toEqual({ next: 'wait' })
    expect(fx.sendCustom).toHaveBeenCalledOnce()
    const [id, payload] = vi.mocked(fx.sendCustom).mock.calls[0]!
    expect(id).toBe('nightland:login')
    expect(payload).toEqual({
      type: 'compound',
      value: {
        version: { type: 'int', value: 2 },
        server: { type: 'string', value: 'skyblock' },
        password: { type: 'string', value: 'secret' },
        remember: { type: 'byte', value: 1 },
        amount: { type: 'float', value: 2.5 },
      },
    })
  })

  it('dynamic/run_command fills $(key) and drops the leading slash', () => {
    const fx = effects()
    const login = loginDialog()
    if (login.type !== 'multi_action') throw new Error('type')
    runButton(login, login.actions[1], { ...initialInputValues(login), password: 'p4ss', remember: false }, fx)
    expect(fx.runCommand).toHaveBeenCalledWith('login p4ss no skyblock 2.5')
    expect(() => fillTemplate('$(x)', [], {})).toThrow(/\$\(x\)/)
  })

  it('a template with an unknown key does nothing and says why', () => {
    const fx = effects()
    const login = loginDialog()
    if (login.type !== 'multi_action') throw new Error('type')
    expect(runButton(login, login.actions[4], initialInputValues(login), fx)).toEqual({ next: 'error', message: 'Szablon polecenia używa $(unknown), a okno nie ma takiego pola.' })
    expect(fx.runCommand).not.toHaveBeenCalled()
  })

  it('open_url asks first, only http(s)', () => {
    const login = loginDialog()
    if (login.type !== 'multi_action') throw new Error('type')
    expect(runButton(login, login.actions[2], {}, effects())).toEqual({ next: 'confirm_url', url: 'https://nightland.pl/regulamin', after: 'wait' })
    expect(runButton(login, login.actions[3], {}, effects())).toMatchObject({ next: 'error' })
  })

  it('suggest_command puts the command in the chat and closes', () => {
    const fx = effects()
    const login = loginDialog()
    if (login.type !== 'multi_action') throw new Error('type')
    expect(runButton(login, login.actions[5], {}, fx)).toEqual({ next: 'close' })
    expect(fx.suggestCommand).toHaveBeenCalledWith('/msg ')
  })

  it('after_action: close, none (stays), wait_for_response', () => {
    const button = { label: 'x', width: 150, action: { type: 'copy_to_clipboard' as const, value: 'kod' } }
    for (const [after, next] of [['close', 'close'], ['none', 'stay'], ['wait_for_response', 'wait']] as const) {
      const fx = effects()
      const notice = dialog({ type: 'notice', title: 't', after_action: after })
      expect(runButton(notice, button, {}, fx)).toEqual({ next })
      expect(fx.copyToClipboard).toHaveBeenCalledWith('kod')
    }
  })

  it('custom sends its fixed payload; change_page does nothing', () => {
    const fx = effects()
    const notice = dialog({ type: 'notice', title: 't', action: { label: 'x', action: { type: 'custom', id: 'shop', payload: { item: 'miecz' } } } })
    if (notice.type !== 'notice') throw new Error('type')
    runButton(notice, notice.action, {}, fx)
    expect(fx.sendCustom).toHaveBeenCalledWith('minecraft:shop', { type: 'compound', value: { item: { type: 'string', value: 'miecz' } } })
    const page = dialog({ type: 'notice', title: 't', action: { label: 'x', action: { type: 'change_page', page: 2 } } })
    if (page.type !== 'notice') throw new Error('type')
    expect(runButton(page, page.action, {}, fx)).toEqual({ next: 'close' })
  })

  it('show_dialog opens the referenced dialog (or reports why not)', () => {
    const target = dialog({ type: 'notice', title: 'Drugie' })
    const fx = effects({ resolveDialog: vi.fn(() => target) })
    const first = dialog({ type: 'notice', title: 't', action: { label: 'x', action: { type: 'show_dialog', dialog: 'nightland:drugie' } } })
    if (first.type !== 'notice') throw new Error('type')
    expect(runButton(first, first.action, {}, fx)).toEqual({ next: 'show', dialog: target })
    expect(fx.resolveDialog).toHaveBeenCalledWith({ kind: 'id', id: 'nightland:drugie' })
    expect(runButton(first, first.action, {}, effects())).toEqual({ next: 'error', message: 'no dialogs' })
  })

  it('Escape: the cancel action of the type, closes; nothing when not allowed', () => {
    const fx = effects()
    const login = loginDialog()
    expect(runEscape(login, {}, fx)).toEqual({ next: 'stay' })
    expect(fx.runCommand).not.toHaveBeenCalled()

    const confirmation = dialog({ type: 'confirmation', title: 't', after_action: 'none', yes: { label: 'y', action: { type: 'run_command', command: 'yes' } }, no: { label: 'n', action: { type: 'run_command', command: 'no' } } })
    expect(runEscape(confirmation, {}, fx)).toEqual({ next: 'close' })
    expect(fx.runCommand).toHaveBeenCalledWith('no')
    // no exit action: just closes
    expect(runEscape(dialog({ type: 'multi_action', title: 't', actions: [{ label: 'a' }] }), {}, fx)).toEqual({ next: 'close' })
  })
})

const registryPacket = (entries: Record<string, Record<string, unknown> | undefined>) => ({
  id: 'minecraft:dialog',
  entries: Object.entries(entries).map(([key, value]) => ({ key, value: value ? jsonToNbt(value) : undefined })),
})

describe('dialog registry', () => {
  it('finds dialogs by index (play show_dialog) and id, keeps errors', () => {
    const registry = createDialogRegistry()
    registry.onRegistryData({ id: 'minecraft:worldgen/biome', entries: [{ key: 'plains' }] })
    registry.onRegistryData(registryPacket({
      'nightland:login': { type: 'notice', title: 'Login' },
      'nightland:broken': { type: 'notice' },
      'nightland:empty': undefined,
    }))
    expect(registry.ids()).toEqual(['nightland:login', 'nightland:broken', 'nightland:empty'])
    expect(registry.byIndex(0).title).toBe('Login')
    expect(registry.byId('nightland:login')).toBe(registry.byIndex(0))
    expect(() => registry.byIndex(1)).toThrow(DialogFormatError)
    expect(() => registry.byIndex(1)).toThrow('nightland:broken.title: missing text component')
    expect(() => registry.byIndex(2)).toThrow('Serwer nie przysłał treści okna nightland:empty.')
    expect(() => registry.byIndex(7)).toThrow('Serwer odwołał się do okna nr 7, a zna ich tylko 3.')
    expect(() => registry.byId('nightland:nope')).toThrow('Serwer nie ma okna nightland:nope.')
  })

  it('tags (pause screen additions) and dialog_list by tag, with problems shown', () => {
    const registry = createDialogRegistry()
    registry.onRegistryData(registryPacket({
      'nightland:a': { type: 'notice', title: 'A', external_title: 'Przycisk A' },
      'nightland:b': { type: 'notice' },
      'nightland:c': { type: 'notice', title: 'C' },
    }))
    registry.onTags({ tags: [{ tagType: 'minecraft:item', tags: [] }, { tagType: DIALOG_REGISTRY, tags: [{ tagName: 'minecraft:pause_screen_additions', entries: [2, 0] }, { tagName: 'nightland:all', entries: [0, 1, 2] }] }] })
    expect(registry.tagDialogs(PAUSE_SCREEN_ADDITIONS_TAG).map(d => d.title)).toEqual(['C', 'A'])

    const list = dialog({ type: 'dialog_list', title: 'Lista', dialogs: '#nightland:all', columns: 1 })
    const layout = layoutDialog(list, registry)
    expect(layout.grid.map(button => button.label)).toEqual(['Przycisk A', 'C'])
    expect(layout.problems).toEqual(['nightland:b: Błędny format okna (nightland:b.title): missing text component'])
    expect(layout.columns).toBe(1)
  })

  it('server links: known types in Polish, custom labels', () => {
    const registry = createDialogRegistry()
    registry.onServerLinks({
      links: [
        { hasKnownType: true, knownType: 'website', link: 'https://nightland.pl' },
        { hasKnownType: false, unknownType: jsonToNbt({ text: 'Discord', color: 'blue' }), link: 'https://discord.gg/WG49RTh' },
      ],
    })
    const layout = layoutDialog(dialog({ type: 'server_links', title: 'Linki' }), registry)
    expect(layout.grid).toEqual([
      { label: { translate: 'known_server_link.website' }, width: 150, tooltip: 'https://nightland.pl', action: { type: 'open_url', url: 'https://nightland.pl' } },
      { label: { text: 'Discord', color: 'blue' }, width: 150, tooltip: 'https://discord.gg/WG49RTh', action: { type: 'open_url', url: 'https://discord.gg/WG49RTh' } },
    ])
    expect(componentToString(layout.grid[0].label)).toBe('Strona internetowa')
    registry.clear()
    expect(registry.serverLinks()).toEqual([])
  })

  it('layout: notice and confirmation buttons at the bottom', () => {
    const registry = createDialogRegistry()
    const notice: Dialog = dialog({ type: 'notice', title: 't' })
    expect(layoutDialog(notice, registry)).toMatchObject({ grid: [], footer: [{ label: { translate: 'gui.ok' } }] })
    const confirmation = dialog({ type: 'confirmation', title: 't', yes: { label: 'y' }, no: { label: 'n' } })
    expect(layoutDialog(confirmation, registry).footer.map(button => button.label)).toEqual(['y', 'n'])
  })
})

describe('dialog text', () => {
  it('turns arrays and 1.21.5+ events into what the chat renderer reads', () => {
    expect(normalizeComponent(['Hello ', { text: 'player', color: 'gold' }])).toEqual({ text: 'Hello ', extra: [{ text: 'player', color: 'gold' }] })
    expect(normalizeComponent({ text: 'site', click_event: { action: 'open_url', url: 'https://nightland.pl' } })).toEqual({ text: 'site', clickEvent: { action: 'open_url', value: 'https://nightland.pl' } })
    expect(componentToString({ translate: 'options.generic_value', with: ['Volume', '50'] })).toBe('Volume: 50')
    expect(componentToString({ translate: 'nightland.unknown', fallback: 'Fallback' })).toBe('Fallback')
    expect(componentToString({ translate: 'gui.yes' })).toBe('Tak')
  })
})
