// Polish names for the keybindings screen: its groups and actions are ids of the input schema (src/controls.ts), and key names come
// from parseBindingName (contro-max codes such as ShiftLeft, or gamepad button names).

const GROUPS: Record<string, string> = {
  movement: 'Ruch',
  general: 'Ogólne',
  ui: 'Interfejs',
  communication: 'Czat głosowy',
  advanced: 'Zaawansowane',
}

const ACTIONS: Record<string, string> = {
  forward: 'Do przodu',
  back: 'Do tyłu',
  left: 'W lewo',
  right: 'W prawo',
  jump: 'Skok',
  sneak: 'Skradanie',
  toggleSneakOrDown: 'Skradanie na stałe / w dół',
  sprint: 'Bieg',
  inventory: 'Ekwipunek',
  drop: 'Wyrzuć przedmiot',
  dropStack: 'Wyrzuć cały stos',
  nextHotbarSlot: 'Następne pole paska',
  prevHotbarSlot: 'Poprzednie pole paska',
  attackDestroy: 'Atak / niszczenie',
  interactPlace: 'Użycie / stawianie',
  swapHands: 'Zamiana rąk',
  selectItem: 'Wybór przedmiotu',
  quickActions: 'Szybkie akcje',
  rotateCameraLeft: 'Obrót kamery w lewo',
  rotateCameraRight: 'Obrót kamery w prawo',
  rotateCameraUp: 'Obrót kamery w górę',
  rotateCameraDown: 'Obrót kamery w dół',
  chat: 'Czat',
  command: 'Komenda',
  playersList: 'Lista graczy',
  debugOverlay: 'Informacje techniczne (F3)',
  debugOverlayHelpMenu: 'Pomoc do F3',
  zoom: 'Przybliżenie',
  togglePerspective: 'Zmiana widoku',
  takeScreenshot: 'Zrzut ekranu',
  visualEffectsPanel: 'Panel efektów wizualnych',
  toggleFullscreen: 'Pełny ekran',
  toggleMap: 'Mapa',
  leftClick: 'Lewy przycisk myszy',
  rightClick: 'Prawy przycisk myszy',
  speedupCursor: 'Szybszy kursor',
  pauseMenu: 'Menu gry',
  toggleMicrophone: 'Mikrofon',
  pushToTalk: 'Mów, gdy wciśnięty',
  voiceMenu: 'Menu czatu głosowego',
  lockUrl: 'Zablokuj adres strony',
  switchSlot: 'Wybór pola paska',
}

/** custom bindings (KeybindingsCustom) */
const CUSTOM_GROUPS: Record<string, string> = {
  chat: 'Wiadomości i komendy',
  setOrToggleSetting: 'Przełączanie ustawień',
  jsScripts: 'Skrypty JS',
}

const KEY_WORDS: Record<string, string> = {
  Space: 'Spacja',
  Control: 'Ctrl',
  Escape: 'Esc',
  Slash: '/',
  Backslash: '\\',
  Backquote: '`',
  Quote: '\'',
  Semicolon: ';',
  Comma: ',',
  Period: '.',
  Minus: '-',
  Equal: '=',
  Arrow: 'strzałka',
  Stick: 'gałka',
  Bumper: 'bumper',
  Trigger: 'spust',
  Click: 'przycisk myszy',
}

/** whole names of gamepad and mouse buttons, and key pairs that read better as one name */
const KEY_NAMES: Record<string, string> = {
  'Left Shift': 'Lewy Shift',
  'Right Shift': 'Prawy Shift',
  'Left Control': 'Lewy Ctrl',
  'Right Control': 'Prawy Ctrl',
  'Left Alt': 'Lewy Alt',
  'Right Alt': 'Prawy Alt',
  'Left Meta': 'Lewy Win/Cmd',
  'Right Meta': 'Prawy Win/Cmd',
  'Left Bracket': '[',
  'Right Bracket': ']',
  'Up Arrow': 'Strzałka w górę',
  'Down Arrow': 'Strzałka w dół',
  'Left Arrow': 'Strzałka w lewo',
  'Right Arrow': 'Strzałka w prawo',
  'Left Stick': 'Lewa gałka',
  'Right Stick': 'Prawa gałka',
  'Left Bumper': 'LB',
  'Right Bumper': 'RB',
  'Left Trigger': 'LT',
  'Right Trigger': 'RT',
  'Left Click': 'Lewy przycisk myszy',
  'Right Click': 'Prawy przycisk myszy',
  'Middle Click': 'Środkowy przycisk myszy',
  // the gamepad's d-pad
  Up: 'Krzyżak w górę',
  Down: 'Krzyżak w dół',
  Left: 'Krzyżak w lewo',
  Right: 'Krzyżak w prawo',
}

const humanize = (id: string) => {
  const parts = id.split(/(?=[A-Z])/)
  parts[0] = parts[0].charAt(0).toUpperCase() + parts[0].slice(1)
  return parts.join(' ')
}

export const keybindingGroupName = (group: string) => GROUPS[group] ?? humanize(group)
export const keybindingActionName = (action: string) => ACTIONS[action] ?? humanize(action)
export const customKeybindingGroupName = (group: string) => CUSTOM_GROUPS[group] ?? humanize(group)

/** the Polish name of a key or of a key combination such as `Left Shift + E` (each key is translated) */
export const keyNamePl = (name: string) => name
  .split(' + ')
  .map(part => KEY_NAMES[part] ?? part.split(' ').map(word => KEY_WORDS[word] ?? word).join(' '))
  .join(' + ')
