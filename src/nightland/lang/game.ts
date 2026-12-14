/**
 * Polish texts for the game's translation keys that the server can send in text components (`{"translate": "gui.ok"}`) and that
 * dialogs use by default. Written for this client (not taken from the game). Looked up before any other language data by
 * formatMessage (src/chatUtils.ts); a key that is missing here shows its `fallback` or the key itself.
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

export const gameText = (key: string): string | undefined => gameTextsPl[key]
