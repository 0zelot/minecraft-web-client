import type { IndexedData } from 'minecraft-data'
import { serverTextsPl } from './serverTexts'

/**
 * Polish texts for the game's translation keys that the server can send in text components (`{"translate": "gui.ok"}`) and that
 * dialogs use by default. Written for this client (not taken from the game). The build ships no language data of the game, so
 * these, serverTextsPl and the registry names below are all formatMessage (src/chatUtils.ts) knows; any other key shows the
 * component's `fallback` or the key itself with its arguments.
 */
export const gameTextsPl: Record<string, string> = {
  'gui.ok': 'OK',
  'gui.yes': 'Tak',
  'gui.no': 'Nie',
  'gui.back': 'Wróć',
  'gui.cancel': 'Anuluj',
  'gui.done': 'Gotowe',
  'gui.proceed': 'Dalej',
  'gui.continue': 'Dalej',
  'gui.close': 'Zamknij',
  'gui.none': 'Brak',
  'gui.copy_link_to_clipboard': 'Kopiuj link',
  'options.on': 'Wł.',
  'options.off': 'Wył.',
  // number_range: "label: value"
  'options.generic_value': '%s: %s',
  'menu.server_links': 'Linki serwera',
  'menu.server_links.title': 'Linki serwera',
  'menu.returnToGame': 'Wróć do gry',
  'menu.custom_options': 'Okna serwera…',
  'menu.custom_options.title': 'Okna serwera',
  'menu.quick_actions': 'Szybkie akcje…',
  'menu.quick_actions.title': 'Szybkie akcje',
  'known_server_link.bug_report': 'Zgłoś błąd',
  'known_server_link.community_guidelines': 'Zasady społeczności',
  'known_server_link.support': 'Pomoc',
  'known_server_link.status': 'Status',
  'known_server_link.feedback': 'Opinie',
  'known_server_link.community': 'Społeczność',
  'known_server_link.website': 'Strona internetowa',
  'known_server_link.forums': 'Forum',
  'known_server_link.news': 'Aktualności',
  'known_server_link.announcements': 'Ogłoszenia',
}

/** All our texts by key. Also given to mineflayer as the version's language data (src/shims/minecraftData.ts), so its plain-text messages are Polish too. */
export const gameLanguagePl: Record<string, string> = { ...serverTextsPl, ...gameTextsPl }
const ownTexts = gameLanguagePl

export const gameText = (key: string): string | undefined => (Object.hasOwn(ownTexts, key) ? ownTexts[key] : undefined)

/** `effect.minecraft.speed` → the effect named `Speed` */
const snakeCase = (name: string) => name.replaceAll(/([a-z\d])([A-Z])/g, '$1_$2').toLowerCase()

/** `spruce_trapdoor` → `Spruce trapdoor`, for ids the registry does not name */
export const humanizeId = (id: string) => {
  const words = id.replace(/^.*[:/]/, '').replaceAll(/[_.]+/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/**
 * Names of registry entries the server refers to by key, such as the weapon in a death message
 * (`item.minecraft.diamond_sword`). They come from the registry data (minecraft-data), the same names item tooltips show; an id
 * the registry does not know (other versions, datapacks) is spelled out from the id itself.
 */
export const registryText = (key: string, mcData: IndexedData | undefined = (globalThis as any).loadedData): string | undefined => {
  const match = /^(item|block|entity|effect|enchantment|biome)\.minecraft\.([\w.]+)$/.exec(key)
  if (match) {
    const [, kind, id] = match
    const lookups: Record<string, () => { displayName?: string } | undefined> = {
      item: () => mcData?.itemsByName?.[id],
      block: () => mcData?.blocksByName?.[id],
      entity: () => mcData?.entitiesByName?.[id],
      enchantment: () => mcData?.enchantmentsByName?.[id],
      biome: () => Object.values(mcData?.biomes ?? {}).find(biome => biome.name === id),
      effect: () => Object.values(mcData?.effects ?? {}).find(effect => snakeCase(effect.name) === id),
    }
    let named: { displayName?: string } | undefined
    try {
      named = lookups[kind]()
    } catch {
      // registry data not loaded yet
    }
    return named?.displayName || humanizeId(id)
  }
  // advancements.story.mine_stone.title → "Mine stone"; descriptions have no text of their own
  const advancement = /^advancements\.\w+\.(\w+)\.title$/.exec(key)
  if (advancement) return humanizeId(advancement[1])
  return undefined
}

/** The text for a translation key: our Polish texts first, then registry names. Undefined for any other key. */
export const translateKey = (key: string, mcData?: IndexedData): string | undefined => gameText(key) ?? registryText(key, mcData)

/**
 * The format for a key no text is known for: the key, then its arguments, so whatever the server sent (an error, a player's
 * name) still reaches the player.
 */
export const unknownKeyFormat = (key: string, argCount: number) => (argCount > 0 ? `${key} [${Array.from({ length: argCount }, () => '%s').join(', ')}]` : key)
