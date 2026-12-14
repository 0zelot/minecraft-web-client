// Server dialogs (Java Edition 1.21.6+): the format the server sends (show_dialog, the minecraft:dialog registry), read into a typed
// model with the game's defaults. Input is the typed NBT minecraft-protocol gives (nbtWire.ts); a dialog written in JSON (the
// preview, tests) goes through jsonToNbt first, like the game reads JSON dialogs from data packs.
//
// Types: notice, confirmation, multi_action, server_links, dialog_list. Body: plain_message, item. Inputs: text, boolean,
// single_option, number_range. Actions: the click events (open_url, run_command, suggest_command, change_page, copy_to_clipboard,
// show_dialog, custom) and dynamic/run_command, dynamic/custom.

import { listElementAsTag, NbtCompound, NbtTag, nbtToJson } from './nbtWire'

/** a text component as the renderer takes it (plain JSON view of the NBT) */
export type TextComponent = string | Record<string, unknown> | unknown[]

export type DialogRef =
  | { kind: 'id', id: string }
  | { kind: 'inline', dialog: Dialog }

export type DialogAction =
  | { type: 'open_url', url: string }
  | { type: 'run_command', command: string }
  | { type: 'suggest_command', command: string }
  | { type: 'change_page', page: number }
  | { type: 'copy_to_clipboard', value: string }
  | { type: 'show_dialog', dialog: DialogRef }
  | { type: 'custom', id: string, payload?: NbtTag }
  | { type: 'dynamic/run_command', template: string }
  | { type: 'dynamic/custom', id: string, additions?: NbtCompound }

export interface DialogButton {
  label: TextComponent
  tooltip?: TextComponent
  width: number
  action?: DialogAction
}

export type DialogBody =
  | { type: 'plain_message', contents: TextComponent, width: number }
  | {
    type: 'item'
    item: { id: string, count: number }
    description?: { contents: TextComponent, width: number }
    showDecorations: boolean
    showTooltip: boolean
    width: number
    height: number
  }

export type DialogInput =
  | { type: 'text', key: string, label: TextComponent, labelVisible: boolean, width: number, initial: string, maxLength: number, multiline?: { maxLines?: number, height?: number } }
  | { type: 'boolean', key: string, label: TextComponent, initial: boolean, onTrue: string, onFalse: string }
  | { type: 'single_option', key: string, label: TextComponent, labelVisible: boolean, width: number, options: Array<{ id: string, display?: TextComponent, initial: boolean }> }
  | { type: 'number_range', key: string, label: TextComponent, labelFormat: string, width: number, start: number, end: number, step?: number, initial: number }

export type AfterAction = 'close' | 'none' | 'wait_for_response'

export type DialogListSource = { kind: 'tag', tag: string } | { kind: 'list', entries: DialogRef[] }

interface DialogCommon {
  title: TextComponent
  externalTitle?: TextComponent
  body: DialogBody[]
  inputs: DialogInput[]
  canCloseWithEscape: boolean
  /** pauses a singleplayer game; a multiplayer client has nothing to pause */
  pause: boolean
  afterAction: AfterAction
}

export type Dialog = DialogCommon & (
  | { type: 'notice', action: DialogButton }
  | { type: 'confirmation', yes: DialogButton, no: DialogButton }
  | { type: 'multi_action', actions: DialogButton[], columns: number, exitAction?: DialogButton }
  | { type: 'server_links', exitAction?: DialogButton, columns: number, buttonWidth: number }
  | { type: 'dialog_list', dialogs: DialogListSource, exitAction?: DialogButton, columns: number, buttonWidth: number }
)

export type DialogType = Dialog['type']

/** the server sent something that is not a dialog the game would accept: `path` says where */
export class DialogFormatError extends Error {
  override name = 'DialogFormatError'

  constructor (readonly path: string, problem: string) {
    super(`${path}: ${problem}`)
  }
}

// #region reading typed NBT

type Compound = Record<string, NbtTag>

const describe = (tag: NbtTag | undefined) => (tag ? tag.type : 'nothing')

const asCompound = (tag: NbtTag | undefined, path: string): Compound => {
  if (tag?.type !== 'compound') throw new DialogFormatError(path, `expected an object, got ${describe(tag)}`)
  return tag.value
}

const listItems = (tag: NbtTag | undefined, path: string): NbtTag[] => {
  if (!tag) return []
  if (tag.type !== 'list') throw new DialogFormatError(path, `expected a list, got ${describe(tag)}`)
  const { type, value } = tag.value
  return value.map(element => {
    const item = listElementAsTag(type, element)
    // a mixed list keeps non-compound elements in a compound under the empty key
    if (item.type === 'compound' && Object.keys(item.value).length === 1 && '' in item.value) return item.value['']!
    return item
  })
}

/** a field that may be one element or a list of them (body, dialog lists) */
const oneOrList = (tag: NbtTag | undefined, path: string): NbtTag[] => {
  if (!tag) return []
  return tag.type === 'list' ? listItems(tag, path) : [tag]
}

const str = (tag: NbtTag | undefined, path: string, fallback?: string): string => {
  if (!tag) {
    if (fallback !== undefined) return fallback
    throw new DialogFormatError(path, 'missing text value')
  }
  if (tag.type !== 'string') throw new DialogFormatError(path, `expected text, got ${tag.type}`)
  return tag.value
}

const num = (tag: NbtTag | undefined, path: string, fallback?: number): number => {
  if (!tag) {
    if (fallback !== undefined) return fallback
    throw new DialogFormatError(path, 'missing number')
  }
  if (!['byte', 'short', 'int', 'float', 'double'].includes(tag.type)) throw new DialogFormatError(path, `expected a number, got ${tag.type}`)
  return tag.value as number
}

const int = (tag: NbtTag | undefined, path: string, fallback: number, min: number, max: number): number => {
  const value = num(tag, path, fallback)
  if (!Number.isInteger(value) || value < min || value > max) throw new DialogFormatError(path, `expected a whole number from ${min} to ${max}, got ${value}`)
  return value
}

const bool = (tag: NbtTag | undefined, path: string, fallback: boolean): boolean => {
  if (!tag) return fallback
  if (tag.type === 'byte' || tag.type === 'short' || tag.type === 'int') return tag.value !== 0
  // a string "true" / "false" (JSON written as SNBT by hand)
  if (tag.type === 'string' && (tag.value === 'true' || tag.value === 'false')) return tag.value === 'true'
  throw new DialogFormatError(path, `expected true or false, got ${tag.type}`)
}

const text = (tag: NbtTag | undefined, path: string): TextComponent => {
  if (!tag) throw new DialogFormatError(path, 'missing text component')
  const json = nbtToJson(tag)
  if (typeof json === 'string' || Array.isArray(json) || (json && typeof json === 'object')) return json as TextComponent
  // numbers and booleans are shown as text, like the game does
  return String(json)
}

const optionalText = (tag: NbtTag | undefined, path: string) => (tag ? text(tag, path) : undefined)

/** "minecraft:notice" and "notice" are the same type */
const typeName = (tag: NbtTag | undefined, path: string) => str(tag, path).replace(/^minecraft:/, '')

/** namespaced id, minecraft: when no namespace is given */
export const normalizeId = (id: string) => (id.includes(':') ? id : `minecraft:${id}`)

// #endregion

// #region actions and buttons

const parseAction = (tag: NbtTag | undefined, path: string, ctx: ParseContext): DialogAction => {
  const action = asCompound(tag, path)
  const type = typeName(action.type, `${path}.type`)
  switch (type) {
    case 'open_url':
      return { type, url: str(action.url, `${path}.url`) }
    case 'run_command':
    case 'suggest_command':
      return { type, command: str(action.command, `${path}.command`) }
    case 'change_page':
      return { type, page: int(action.page, `${path}.page`, 1, 1, 2 ** 31 - 1) }
    case 'copy_to_clipboard':
      return { type, value: str(action.value, `${path}.value`) }
    case 'show_dialog':
      return { type, dialog: parseDialogRef(action.dialog, `${path}.dialog`, ctx) }
    case 'custom':
      return { type, id: normalizeId(str(action.id, `${path}.id`)), payload: action.payload }
    case 'dynamic/run_command':
      return { type, template: str(action.template, `${path}.template`) }
    case 'dynamic/custom':
      return { type, id: normalizeId(str(action.id, `${path}.id`)), additions: action.additions ? { type: 'compound', value: asCompound(action.additions, `${path}.additions`) } : undefined }
    default:
      throw new DialogFormatError(`${path}.type`, `unknown action "${type}"`)
  }
}

const parseButton = (tag: NbtTag | undefined, path: string, ctx: ParseContext, defaultWidth = 150): DialogButton => {
  const button = asCompound(tag, path)
  return {
    label: text(button.label, `${path}.label`),
    tooltip: optionalText(button.tooltip, `${path}.tooltip`),
    width: int(button.width, `${path}.width`, defaultWidth, 1, 1024),
    action: button.action ? parseAction(button.action, `${path}.action`, ctx) : undefined,
  }
}

const optionalButton = (tag: NbtTag | undefined, path: string, ctx: ParseContext) => (tag ? parseButton(tag, path, ctx) : undefined)

// #endregion

// #region body and inputs

const parseBody = (tag: NbtTag, path: string): DialogBody => {
  const body = asCompound(tag, path)
  const type = typeName(body.type, `${path}.type`)
  if (type === 'plain_message') {
    return { type, contents: text(body.contents, `${path}.contents`), width: int(body.width, `${path}.width`, 200, 1, 1024) }
  }
  if (type === 'item') {
    const item = body.item?.type === 'string' ? { id: body.item.value, count: 1 } : (() => {
      const stack = asCompound(body.item, `${path}.item`)
      return { id: str(stack.id, `${path}.item.id`), count: int(stack.count, `${path}.item.count`, 1, 1, 99) }
    })()
    let description: { contents: TextComponent, width: number } | undefined
    if (body.description) {
      // either a text component or { contents, width }
      const descriptionTag = body.description
      description = descriptionTag.type === 'compound' && 'contents' in descriptionTag.value
        ? { contents: text(descriptionTag.value.contents, `${path}.description.contents`), width: int(descriptionTag.value.width, `${path}.description.width`, 200, 1, 1024) }
        : { contents: text(descriptionTag, `${path}.description`), width: 200 }
    }
    return {
      type,
      item: { id: normalizeId(item.id), count: item.count },
      description,
      showDecorations: bool(body.show_decorations, `${path}.show_decorations`, true),
      showTooltip: bool(body.show_tooltip, `${path}.show_tooltip`, true),
      width: int(body.width, `${path}.width`, 16, 1, 256),
      height: int(body.height, `${path}.height`, 16, 1, 256),
    }
  }
  throw new DialogFormatError(`${path}.type`, `unknown body element "${type}"`)
}

const KEY_PATTERN = /^[\w.-]+$/

const parseInput = (tag: NbtTag, path: string): DialogInput => {
  const input = asCompound(tag, path)
  const type = typeName(input.type, `${path}.type`)
  const key = str(input.key, `${path}.key`)
  // the key is also a $(key) macro name in dynamic/run_command templates
  if (!KEY_PATTERN.test(key)) throw new DialogFormatError(`${path}.key`, `"${key}" is not a valid key (letters, digits, _ . -)`)
  const label = text(input.label, `${path}.label`)
  switch (type) {
    case 'text': {
      const maxLength = int(input.max_length, `${path}.max_length`, 32, 1, 2 ** 31 - 1)
      const initial = str(input.initial, `${path}.initial`, '')
      if (initial.length > maxLength) throw new DialogFormatError(`${path}.initial`, `longer than max_length (${maxLength})`)
      let multiline: { maxLines?: number, height?: number } | undefined
      if (input.multiline) {
        const options = asCompound(input.multiline, `${path}.multiline`)
        multiline = {
          maxLines: options.max_lines ? int(options.max_lines, `${path}.multiline.max_lines`, 1, 1, 2 ** 31 - 1) : undefined,
          height: options.height ? int(options.height, `${path}.multiline.height`, 1, 1, 512) : undefined,
        }
      }
      return { type, key, label, labelVisible: bool(input.label_visible, `${path}.label_visible`, true), width: int(input.width, `${path}.width`, 200, 1, 1024), initial, maxLength, multiline }
    }
    case 'boolean':
      return {
        type,
        key,
        label,
        initial: bool(input.initial, `${path}.initial`, false),
        onTrue: str(input.on_true, `${path}.on_true`, 'true'),
        onFalse: str(input.on_false, `${path}.on_false`, 'false'),
      }
    case 'single_option': {
      const options = listItems(input.options, `${path}.options`).map((option, index) => {
        const optionPath = `${path}.options[${index}]`
        if (option.type === 'string') return { id: option.value, display: undefined, initial: false }
        const entry = asCompound(option, optionPath)
        return { id: str(entry.id, `${optionPath}.id`), display: optionalText(entry.display, `${optionPath}.display`), initial: bool(entry.initial, `${optionPath}.initial`, false) }
      })
      if (options.length === 0) throw new DialogFormatError(`${path}.options`, 'no options')
      if (options.filter(option => option.initial).length > 1) throw new DialogFormatError(`${path}.options`, 'more than one initial option')
      return { type, key, label, labelVisible: bool(input.label_visible, `${path}.label_visible`, true), width: int(input.width, `${path}.width`, 200, 1, 1024), options }
    }
    case 'number_range': {
      const start = num(input.start, `${path}.start`)
      const end = num(input.end, `${path}.end`)
      const step = input.step ? num(input.step, `${path}.step`) : undefined
      if (step !== undefined && (Number.isNaN(step) || step <= 0)) throw new DialogFormatError(`${path}.step`, 'must be above 0')
      const low = Math.min(start, end)
      const high = Math.max(start, end)
      const initial = input.initial ? num(input.initial, `${path}.initial`) : (start + end) / 2
      if (initial < low || initial > high) throw new DialogFormatError(`${path}.initial`, `${initial} is outside ${start}..${end}`)
      return {
        type,
        key,
        label,
        labelFormat: str(input.label_format, `${path}.label_format`, 'options.generic_value'),
        width: int(input.width, `${path}.width`, 200, 1, 1024),
        start,
        end,
        step,
        initial,
      }
    }
    default:
      throw new DialogFormatError(`${path}.type`, `unknown input "${type}"`)
  }
}

// #endregion

export interface ParseContext {
  /** inline dialogs nested in actions and lists, to stop a dialog that contains itself */
  depth?: number
}

const MAX_DEPTH = 16

const parseDialogRef = (tag: NbtTag | undefined, path: string, ctx: ParseContext): DialogRef => {
  if (tag?.type === 'string') return { kind: 'id', id: normalizeId(tag.value) }
  return { kind: 'inline', dialog: parseDialog(tag, ctx, path) }
}

const parseDialogList = (tag: NbtTag | undefined, path: string, ctx: ParseContext): DialogListSource => {
  if (!tag) throw new DialogFormatError(path, 'missing dialogs')
  if (tag.type === 'string' && tag.value.startsWith('#')) return { kind: 'tag', tag: normalizeId(tag.value.slice(1)) }
  return { kind: 'list', entries: oneOrList(tag, path).map((entry, index) => parseDialogRef(entry, `${path}[${index}]`, ctx)) }
}

const DEFAULT_NOTICE_BUTTON: DialogButton = { label: { translate: 'gui.ok' }, width: 150 }

/** reads one dialog; throws DialogFormatError pointing at the first problem */
export const parseDialog = (tag: NbtTag | undefined, ctx: ParseContext = {}, path = 'dialog'): Dialog => {
  const depth = (ctx.depth ?? 0) + 1
  if (depth > MAX_DEPTH) throw new DialogFormatError(path, 'dialogs nested too deep')
  const inner: ParseContext = { ...ctx, depth }
  const dialog = asCompound(tag, path)
  const type = typeName(dialog.type, `${path}.type`)
  const afterAction = str(dialog.after_action, `${path}.after_action`, 'close')
  if (afterAction !== 'close' && afterAction !== 'none' && afterAction !== 'wait_for_response') throw new DialogFormatError(`${path}.after_action`, `unknown value "${afterAction}"`)
  const common: DialogCommon = {
    title: text(dialog.title, `${path}.title`),
    externalTitle: optionalText(dialog.external_title, `${path}.external_title`),
    body: oneOrList(dialog.body, `${path}.body`).map((body, index) => parseBody(body, `${path}.body[${index}]`)),
    inputs: listItems(dialog.inputs, `${path}.inputs`).map((input, index) => parseInput(input, `${path}.inputs[${index}]`)),
    canCloseWithEscape: bool(dialog.can_close_with_escape, `${path}.can_close_with_escape`, true),
    pause: bool(dialog.pause, `${path}.pause`, true),
    afterAction,
  }
  const keys = common.inputs.map(input => input.key)
  const duplicate = keys.find((key, index) => keys.indexOf(key) !== index)
  if (duplicate) throw new DialogFormatError(`${path}.inputs`, `key "${duplicate}" is used twice`)

  switch (type) {
    case 'notice':
      return { ...common, type, action: dialog.action ? parseButton(dialog.action, `${path}.action`, inner) : DEFAULT_NOTICE_BUTTON }
    case 'confirmation':
      return { ...common, type, yes: parseButton(dialog.yes, `${path}.yes`, inner), no: parseButton(dialog.no, `${path}.no`, inner) }
    case 'multi_action': {
      const actions = listItems(dialog.actions, `${path}.actions`).map((button, index) => parseButton(button, `${path}.actions[${index}]`, inner))
      if (actions.length === 0) throw new DialogFormatError(`${path}.actions`, 'no actions')
      return { ...common, type, actions, columns: int(dialog.columns, `${path}.columns`, 2, 1, 2 ** 31 - 1), exitAction: optionalButton(dialog.exit_action, `${path}.exit_action`, inner) }
    }
    case 'server_links':
      return {
        ...common,
        type,
        exitAction: optionalButton(dialog.exit_action, `${path}.exit_action`, inner),
        columns: int(dialog.columns, `${path}.columns`, 2, 1, 2 ** 31 - 1),
        buttonWidth: int(dialog.button_width, `${path}.button_width`, 150, 1, 1024),
      }
    case 'dialog_list':
      return {
        ...common,
        type,
        dialogs: parseDialogList(dialog.dialogs, `${path}.dialogs`, inner),
        exitAction: optionalButton(dialog.exit_action, `${path}.exit_action`, inner),
        columns: int(dialog.columns, `${path}.columns`, 2, 1, 2 ** 31 - 1),
        buttonWidth: int(dialog.button_width, `${path}.button_width`, 150, 1, 1024),
      }
    default:
      throw new DialogFormatError(`${path}.type`, `unknown dialog type "${type}"`)
  }
}

/** what Escape runs (when the dialog allows it): the game's "cancel" action of each type */
export const cancelButton = (dialog: Dialog): DialogButton | undefined => {
  switch (dialog.type) {
    case 'notice':
      return dialog.action
    case 'confirmation':
      return dialog.no
    default:
      return dialog.exitAction
  }
}
