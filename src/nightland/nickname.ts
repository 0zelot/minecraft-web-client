export const NICKNAME_MIN_LENGTH = 3
export const NICKNAME_MAX_LENGTH = 16
const NICKNAME_STORAGE_KEY = 'nightland:nickname'

export type NicknameValidation = { valid: true, nickname: string } | { valid: false, error: string }

/** Nick rules of Java Edition offline mode: 3–16 characters, letters A–Z, digits and underscore. Messages are for players, in Polish. */
export const validateNickname = (input: string): NicknameValidation => {
  const nickname = input.trim()
  if (!nickname) return { valid: false, error: 'Wpisz nick.' }
  if (nickname.length < NICKNAME_MIN_LENGTH) {
    return { valid: false, error: `Nick jest za krótki: musi mieć co najmniej ${NICKNAME_MIN_LENGTH} znaki.` }
  }
  if (nickname.length > NICKNAME_MAX_LENGTH) {
    return { valid: false, error: `Nick jest za długi: może mieć najwyżej ${NICKNAME_MAX_LENGTH} znaków.` }
  }
  if (/\W/.test(nickname)) {
    const invalid = [...new Set(nickname.replaceAll(/\w/g, ''))]
    const shown = invalid.map(char => (char === ' ' ? 'spacja' : `„${char}”`)).join(', ')
    return { valid: false, error: `Nick może zawierać tylko litery A–Z (bez polskich znaków), cyfry i podkreślnik _. Niedozwolone: ${shown}.` }
  }
  return { valid: true, nickname }
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

const defaultStorage = (): StorageLike | undefined => {
  try {
    return window.localStorage
  } catch {
    // access to localStorage itself can throw (blocked cookies, sandboxed iframe)
    return undefined
  }
}

/** The last nick the player joined with, or '' when none is saved or storage is unavailable */
export const loadSavedNickname = (storage = defaultStorage()): string => {
  try {
    return storage?.getItem(NICKNAME_STORAGE_KEY) ?? ''
  } catch (err) {
    console.warn('Could not read the saved nickname', err)
    return ''
  }
}

export const saveNickname = (nickname: string, storage = defaultStorage()) => {
  try {
    storage?.setItem(NICKNAME_STORAGE_KEY, nickname)
  } catch (err) {
    // full or blocked storage: the nick is just not remembered
    console.warn('Could not save the nickname', err)
  }
}
