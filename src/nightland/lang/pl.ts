/**
 * Polish texts of the client interface. Keys are the English texts used in the code (`translate('...')`, button labels),
 * values are what the player sees. Fill in freely: a missing key shows the English text and is collected in
 * `window.missingTranslations` (in the browser console: `copy([...missingTranslations].join('\n'))`).
 *
 * Game texts sent by the server (chat, kicks, dialogs, item names from the server) are not translated here: they are shown as sent.
 */
export const pl: Record<string, string> = {
  // settings
  'Settings': 'Ustawienia',
  'Settings sections': 'Sekcje ustawień',
  'Search settings': 'Szukaj ustawień',
  'Filter keybindings': 'Filtruj klawisze',
  'Changed settings': 'Zmienione ustawienia',
  'Changed from default': 'Zmienione względem domyślnych',
  'Changed. Click to reset to default': 'Zmienione. Kliknij, aby przywrócić domyślne',
  'Reset to default': 'Przywróć domyślne',
  'Reset Changed Settings': 'Przywróć zmienione ustawienia',
  'Reset...': 'Przywróć…',
  'Nothing found': 'Nic nie znaleziono',
  'All settings are at their defaults': 'Wszystkie ustawienia mają wartości domyślne',
  'Show advanced settings': 'Pokaż ustawienia zaawansowane',
  'Hide advanced settings': 'Ukryj ustawienia zaawansowane',
  'Applies after reloading the page. Click to reload now': 'Zadziała po odświeżeniu strony. Kliknij, aby odświeżyć teraz',
  'This setting requires a reload to take effect': 'To ustawienie wymaga odświeżenia strony',
  'Apply': 'Zastosuj',
  'Apply with': 'Zastosuj z',
  'Apply later without reload': 'Zastosuj później, bez odświeżania',
  'Reload': 'Odśwież',
  'Reload chunks': 'Przeładuj chunki',
  'Select value': 'Wybierz wartość',
  'Keybindings': 'Klawisze',
  'Reset the keys to default': 'Przywróć domyślne klawisze',
  'Reset the gamepad button to default': 'Przywróć domyślny przycisk pada',
  'Action': 'Akcja',
  'Key': 'Klawisz',
  'Alt Key': 'Drugi klawisz',
  'Gamepad': 'Pad',
  'Search...': 'Szukaj…',
  'Clear search': 'Wyczyść wyszukiwanie',

  // common buttons
  'Done': 'Gotowe',
  'Back': 'Wróć',
  'Cancel': 'Anuluj',
  'Close': 'Zamknij',
  'Yes': 'Tak',
  'No': 'Nie',
  'OK': 'OK',
  'Next': 'Dalej',
  'Previous': 'Wstecz',
  'Enable': 'Włącz',
  'Disable': 'Wyłącz',
  'Open Page': 'Otwórz stronę',
  'No thanks': 'Nie, dziękuję',
  'Other': 'Inne',

  // in game
  'You Died!': 'Zginąłeś!',
  'Respawn': 'Odrodź się',
  'Disconnect': 'Rozłącz',
  'Click to capture mouse': 'Kliknij, aby przechwycić mysz',
  // book and quill
  'Sign': 'Podpisz',
  'Edit': 'Edytuj',
  'Close all and return to the game': 'Zamknij wszystko i wróć do gry',
  'Reconnect immediately (reload page)': 'Połącz ponownie (odświeża stronę)',
  'Chat opened': 'Czat otwarty',
  'Loading world chunks': 'Wczytywanie świata',
  'Processing GUI textures': 'Przygotowywanie tekstur interfejsu',
  'Point at a setting to see what it does. Type to search.': 'Wskaż ustawienie, aby zobaczyć, co robi. Pisz, aby wyszukać.',
  'Tap a setting to see what it does.': 'Dotknij ustawienia, aby zobaczyć, co robi.',
  'Modern': 'Nowoczesne',
  'Classic': 'Klasyczne',
  'Buttons': 'Przyciski',

  // voice chat (only when a server offers it)
  'Voice Chat': 'Czat głosowy',
  'Voice chat settings': 'Ustawienia czatu głosowego',
  'Leave voice': 'Opuść czat głosowy',
  'Master volume': 'Głośność ogólna',
}
