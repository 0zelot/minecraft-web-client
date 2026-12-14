// What a dialog button does, without any UI or network: input values → template substitution and payloads, the action → effects
// (send a custom click, run a command, ...) and what the screen does next (after_action). Tested in engine.test.ts.

import { AfterAction, cancelButton, Dialog, DialogAction, DialogButton, DialogInput, DialogRef, TextComponent } from './model'
import { NbtCompound, NbtTag, nbtByte, nbtCompound, nbtFloat, nbtString } from './nbtWire'

export type InputValue = string | boolean | number

export type InputValues = Record<string, InputValue>

export const initialInputValues = (dialog: Pick<Dialog, 'inputs'>): InputValues => Object.fromEntries(dialog.inputs.map(input => {
  switch (input.type) {
    case 'text':
      return [input.key, input.initial]
    case 'boolean':
      return [input.key, input.initial]
    case 'single_option':
      return [input.key, (input.options.find(option => option.initial) ?? input.options[0]!).id]
    case 'number_range':
      return [input.key, snapToStep(input, input.initial)]
  }
  return [(input as DialogInput).key, '']
}))

/** a slider value on its steps (from `start`), within the range */
export const snapToStep = (input: Extract<DialogInput, { type: 'number_range' }>, value: number) => {
  const low = Math.min(input.start, input.end)
  const high = Math.max(input.start, input.end)
  let snapped = value
  if (input.step) snapped = input.start + Math.round((value - input.start) / input.step) * input.step
  return Math.min(high, Math.max(low, snapped))
}

/** the shortest text that reads back as the same 32-bit float (the game keeps slider values as floats); whole numbers without ".0" */
export const formatFloat = (value: number) => {
  const float = Math.fround(value)
  if (Number.isInteger(float)) return String(float)
  for (let digits = 1; digits <= 9; digits++) {
    const candidate = Number(float.toPrecision(digits))
    if (Math.fround(candidate) === float) return String(candidate)
  }
  return String(float)
}

/** the value as text for $(key) in dynamic/run_command */
export const templateValue = (input: DialogInput, value: InputValue): string => {
  switch (input.type) {
    case 'boolean':
      return value ? input.onTrue : input.onFalse
    case 'number_range':
      return formatFloat(Number(value))
    default:
      return String(value)
  }
}

/** the value as NBT for dynamic/custom: text and options as strings, checkboxes as bytes, sliders as floats */
export const tagValue = (input: DialogInput, value: InputValue): NbtTag => {
  switch (input.type) {
    case 'boolean':
      return nbtByte(value ? 1 : 0)
    case 'number_range':
      return nbtFloat(Math.fround(Number(value)))
    default:
      return nbtString(String(value))
  }
}

export class DialogActionError extends Error {
  constructor (message: string) {
    super(message)
    this.name = 'DialogActionError'
  }
}

/** $(key) macros, like function macros: a key the dialog has no input for stops the action */
export const fillTemplate = (template: string, inputs: DialogInput[], values: InputValues) => template.replaceAll(/\$\(([\w.-]+)\)/g, (_, key: string) => {
  const input = inputs.find(candidate => candidate.key === key)
  if (!input) throw new DialogActionError(`Szablon polecenia używa $(${key}), a okno nie ma takiego pola.`)
  return templateValue(input, values[key] ?? '')
})

export const buildCustomPayload = (inputs: DialogInput[], values: InputValues, additions?: NbtCompound): NbtCompound => {
  // the dialog's fixed fields first, the player's input wins on the same key (like the game)
  const fields: Record<string, NbtTag> = { ...additions?.value }
  for (const input of inputs) fields[input.key] = tagValue(input, values[input.key] ?? '')
  return nbtCompound(fields)
}

/** an action with its inputs filled in: what has to happen */
export type ResolvedAction =
  | { kind: 'open_url', url: string }
  | { kind: 'run_command', command: string }
  | { kind: 'suggest_command', command: string }
  | { kind: 'copy_to_clipboard', value: string }
  | { kind: 'show_dialog', dialog: DialogRef }
  | { kind: 'custom', id: string, payload?: NbtTag }
  | { kind: 'none' }

const allowedUrl = (url: string) => {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

export const resolveAction = (action: DialogAction, inputs: DialogInput[], values: InputValues): ResolvedAction => {
  switch (action.type) {
    case 'open_url':
      if (!allowedUrl(action.url)) throw new DialogActionError(`Serwer podał adres, którego nie można otworzyć: ${action.url}`)
      return { kind: 'open_url', url: action.url }
    case 'run_command':
      return { kind: 'run_command', command: action.command.replace(/^\//, '') }
    case 'dynamic/run_command':
      return { kind: 'run_command', command: fillTemplate(action.template, inputs, values).replace(/^\//, '') }
    case 'suggest_command':
      return { kind: 'suggest_command', command: action.command }
    case 'copy_to_clipboard':
      return { kind: 'copy_to_clipboard', value: action.value }
    case 'show_dialog':
      return { kind: 'show_dialog', dialog: action.dialog }
    case 'custom':
      return { kind: 'custom', id: action.id, payload: action.payload }
    case 'dynamic/custom':
      return { kind: 'custom', id: action.id, payload: buildCustomPayload(inputs, values, action.additions) }
    case 'change_page':
      // turns book pages; nothing to do in a dialog
      return { kind: 'none' }
  }
  return { kind: 'none' }
}

export interface DialogEffects {
  sendCustom (id: string, payload: NbtTag | undefined): void
  runCommand (command: string): void
  suggestCommand (command: string): void
  copyToClipboard (value: string): void
  /** a dialog by reference (registry id or inline); throws when it cannot be shown */
  resolveDialog (ref: DialogRef): Dialog
}

/** what the screen does after a button */
export type DialogOutcome =
  | { next: 'close' }
  | { next: 'stay' }
  | { next: 'wait' }
  | { next: 'show', dialog: Dialog }
  /** ask before opening the link, then do `after` */
  | { next: 'confirm_url', url: string, after: 'close' | 'stay' | 'wait' }
  | { next: 'error', message: string }

const afterOutcome = (after: AfterAction): 'close' | 'stay' | 'wait' => (after === 'close' ? 'close' : after === 'none' ? 'stay' : 'wait')

/** runs a button of `dialog` (no button: only the after action). `after` overrides the dialog's after_action (Escape closes) */
export const runButton = (dialog: Dialog, button: DialogButton | undefined, values: InputValues, effects: DialogEffects, after: AfterAction = dialog.afterAction): DialogOutcome => {
  const next = afterOutcome(after)
  if (!button?.action) return { next }
  let resolved: ResolvedAction
  try {
    resolved = resolveAction(button.action, dialog.inputs, values)
  } catch (err) {
    return { next: 'error', message: err instanceof Error ? err.message : String(err) }
  }
  switch (resolved.kind) {
    case 'show_dialog':
      try {
        return { next: 'show', dialog: effects.resolveDialog(resolved.dialog) }
      } catch (err) {
        return { next: 'error', message: err instanceof Error ? err.message : String(err) }
      }
    case 'open_url':
      return { next: 'confirm_url', url: resolved.url, after: next }
    case 'suggest_command':
      // the chat opens with the command in it: the dialog goes away
      effects.suggestCommand(resolved.command)
      return { next: 'close' }
    case 'run_command':
      effects.runCommand(resolved.command)
      return { next }
    case 'copy_to_clipboard':
      effects.copyToClipboard(resolved.value)
      return { next }
    case 'custom':
      effects.sendCustom(resolved.id, resolved.payload)
      return { next }
    case 'none':
      return { next }
  }
  return { next }
}

/** Escape: nothing when the dialog does not allow it, else its cancel action and the dialog closes */
export const runEscape = (dialog: Dialog, values: InputValues, effects: DialogEffects): DialogOutcome => {
  if (!dialog.canCloseWithEscape) return { next: 'stay' }
  return runButton(dialog, cancelButton(dialog), values, effects, 'close')
}

// #region layout

export interface DialogLayout {
  /** buttons in a grid of `columns` (multi_action, server_links, dialog_list) */
  grid: DialogButton[]
  columns: number
  /** buttons at the bottom (notice, confirmation, exit_action) */
  footer: DialogButton[]
  /** entries the dialog refers to that could not be shown: told to the player, not hidden */
  problems: string[]
}

export interface DialogLookup {
  resolve (ref: DialogRef): Dialog
  tagDialogs (tag: string, onProblem?: (message: string) => void): Dialog[]
  serverLinks (): Array<{ label: TextComponent, url: string }>
}

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err))

export const layoutDialog = (dialog: Dialog, lookup: DialogLookup): DialogLayout => {
  switch (dialog.type) {
    case 'notice':
      return { grid: [], columns: 1, footer: [dialog.action], problems: [] }
    case 'confirmation':
      return { grid: [], columns: 1, footer: [dialog.yes, dialog.no], problems: [] }
    case 'multi_action':
      return { grid: dialog.actions, columns: dialog.columns, footer: dialog.exitAction ? [dialog.exitAction] : [], problems: [] }
    case 'server_links': {
      const grid = lookup.serverLinks().map((link): DialogButton => ({ label: link.label, width: dialog.buttonWidth, tooltip: link.url, action: { type: 'open_url', url: link.url } }))
      return { grid, columns: dialog.columns, footer: dialog.exitAction ? [dialog.exitAction] : [], problems: [] }
    }
    case 'dialog_list': {
      const problems: string[] = []
      let dialogs: Dialog[] = []
      if (dialog.dialogs.kind === 'tag') {
        dialogs = lookup.tagDialogs(dialog.dialogs.tag, problem => problems.push(problem))
      } else {
        for (const ref of dialog.dialogs.entries) {
          try {
            dialogs.push(lookup.resolve(ref))
          } catch (err) {
            problems.push(errorText(err))
          }
        }
      }
      const grid = dialogs.map((target): DialogButton => ({ label: target.externalTitle ?? target.title, width: dialog.buttonWidth, action: { type: 'show_dialog', dialog: { kind: 'inline', dialog: target } } }))
      return { grid, columns: dialog.columns, footer: dialog.exitAction ? [dialog.exitAction] : [], problems }
    }
  }
  return { grid: [], columns: 1, footer: [], problems: [] }
}

// #endregion
