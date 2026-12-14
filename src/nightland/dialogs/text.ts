// Text components of dialogs into the shape the chat renderer (formatMessage, MessageFormatted) reads: arrays become a parent
// with children, the 1.21.5+ click_event / hover_event become clickEvent / hoverEvent with `value`, keybinds show their key.

import { messageToString } from '../../chatUtils'
import { TextComponent } from './model'

type Component = Record<string, any>

const clickValue = (event: Component) => event.value ?? event.url ?? event.command ?? event.page ?? event.dialog

const normalizeObject = (component: Component): Component => {
  const result: Component = { ...component }
  if (component.click_event && typeof component.click_event === 'object') {
    result.clickEvent = { action: component.click_event.action, value: clickValue(component.click_event) }
    delete result.click_event
  }
  if (component.hover_event && typeof component.hover_event === 'object') {
    const event = component.hover_event
    result.hoverEvent = { action: event.action, contents: event.value ?? event.contents ?? event }
    delete result.hover_event
  }
  if (typeof component.keybind === 'string' && component.text === undefined) result.text = component.keybind
  if (Array.isArray(component.extra)) result.extra = component.extra.map(child => normalizeComponent(child as TextComponent, true))
  if (Array.isArray(component.with)) result.with = component.with.map(arg => (typeof arg === 'string' ? arg : normalizeComponent(arg as TextComponent, true)))
  return result
}

/** a component as formatMessage takes it; `asObject` wraps plain strings (children must be objects) */
export function normalizeComponent (component: TextComponent | number | boolean | null | undefined, asObject = false): Component | string {
  if (component === null || component === undefined) return asObject ? { text: '' } : ''
  if (typeof component === 'string') return asObject ? { text: component } : component
  if (typeof component !== 'object') return asObject ? { text: String(component) } : String(component)
  if (Array.isArray(component)) {
    if (component.length === 0) return asObject ? { text: '' } : ''
    // the first element is the parent, the rest are its children (they inherit its style)
    const [first, ...rest] = component
    const parent = normalizeComponent(first as TextComponent, true) as Component
    return { ...parent, extra: [...(parent.extra ?? []), ...rest.map(child => normalizeComponent(child as TextComponent, true))] }
  }
  return normalizeObject(component)
}

/** plain text of a component (button labels outside dialogs, aria labels) */
export const componentToString = (component: TextComponent | undefined) => {
  if (component === undefined) return ''
  const normalized = normalizeComponent(component)
  try {
    return messageToString(normalized as any).replaceAll(/§./g, '')
  } catch {
    return typeof normalized === 'string' ? normalized : ''
  }
}
