import { pl } from './pl'

/** English texts that had no Polish translation, for filling in src/nightland/lang/pl.ts */
const missingTranslations = new Set<string>()
const polishValues = new Set(Object.values(pl))

/** The interface language is Polish. Used by `translate()` (src/globals.js) and button labels through `window.translateText`. */
export const translateText = (text: string): string => {
  const translated = pl[text]
  if (translated !== undefined) return translated
  // only interface texts: skip empty strings, numbers and texts that are already Polish
  if (text.trim() && /[A-Za-z]/.test(text) && !/[ĄĆĘŁŃÓŚŹŻąćęłńóśźż]/.test(text) && !polishValues.has(text)) missingTranslations.add(text)
  return text
}

window.translateText = translateText
;(window as any).missingTranslations = missingTranslations
