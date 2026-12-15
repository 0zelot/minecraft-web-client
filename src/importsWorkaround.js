// workaround for mineflayer
globalThis.window ??= globalThis
globalThis.localStorage ??= {}
process.versions.node = '18.0.0'

// contro-max reads navigator.getGamepads() as a list as soon as the controls start. Without the Gamepad API (insecure page),
// with it blocked (permissions policy: it throws) or replaced by a privacy extension (it returns something else) the page
// would not load at all: there is just no gamepad then.
const nativeGetGamepads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads.bind(navigator) : undefined
let gamepadsWarned = false
const safeGetGamepads = () => {
  try {
    const gamepads = nativeGetGamepads?.()
    if (gamepads && typeof gamepads[Symbol.iterator] === 'function') return [...gamepads]
  } catch (err) {
    if (!gamepadsWarned) console.warn('navigator.getGamepads() failed, gamepads are off:', err)
    gamepadsWarned = true
    return []
  }
  if (!gamepadsWarned) console.warn('navigator.getGamepads() is not available or returns no list, gamepads are off')
  gamepadsWarned = true
  return []
}
try {
  navigator.getGamepads = safeGetGamepads
} catch {
  Object.defineProperty(navigator, 'getGamepads', { value: safeGetGamepads, configurable: true, writable: true })
}
