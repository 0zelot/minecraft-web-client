import { useContext, useEffect, useState } from 'react'
import { useSnapshot } from 'valtio'
import { showModal } from './globalState'
import { AppOptions, options } from './optionsStorage'
import { ActionRow, OptionRow, SettingsViewContext } from './react/settings/SettingsControls'
import { getPackCache } from './nightland/resourcePacks/packCache'

// Settings screen layout: tabs, each a list of sections and rows. NightLand keeps only what players need:
// render distance, field of view, mouse sensitivity, volume, the touch controls (keybindings on a computer) and the server's resource packs.
// An option row only names the option: its label, description, choices and limits come from `optionsMeta` (defaultOptions.ts / the renderer),
// the fields here override them. A `custom` row renders itself (usually with SettingRow / ActionRow) and is found by search with `text` + `keywords`.

export interface OptionItem {
  option: keyof AppOptions
  text?: string
  tooltip?: string
  /** forced control kind, by default it follows the value type and number of choices */
  control?: 'switch' | 'segmented' | 'picker' | 'slider'
  possibleValues?: Array<[string, string]>
  min?: number
  max?: number
  unit?: string
  valueText?: (value: number) => string
  valueOverride?: number
  onChange?: (value: number) => void
  /** slider applies the value when released */
  delayApply?: boolean
  disabledReason?: string
  disabledDuringGame?: boolean
  disableIf?: [option: keyof AppOptions, value: unknown]
  enableWarning?: string
  requiresRestart?: boolean
  requiresRestartWhenInGame?: boolean
  requiresChunksReload?: boolean
}

export interface CustomItem {
  custom: () => React.ReactNode
  /** for search, also the row's React key: unique */
  text: string
  keywords?: string
  /** false: the row renders nothing now, search skips it too */
  available?: () => boolean
}

export interface SectionItem {
  section: string
  /** old sub-page id, `openOptionsMenu(anchor)` scrolls here */
  anchor?: OptionsGroupType
}

export type SettingsItem = OptionItem | CustomItem | SectionItem

export type SettingsTabId = 'quick' | 'controls'

export interface SettingsTab {
  id: SettingsTabId
  label: string
  icon: string
  items: SettingsItem[]
  /** rarely changed rows, behind "Show advanced settings" at the end of the tab */
  advanced?: SettingsItem[]
  /** only repeats rows of other tabs: left out of search */
  shortcuts?: boolean
}

/** the old sub-pages: `openOptionsMenu(group)` still works and opens the tab (and section) that holds them now */
export type OptionsGroupType = 'main' | 'render' | 'renderer-advanced' | 'interface' | 'controls' | 'sound' | 'advanced' | 'VR' | 'export-import' | 'inventory'

export const groupToTab: Record<OptionsGroupType, SettingsTabId> = {
  main: 'quick',
  render: 'quick',
  'renderer-advanced': 'quick',
  VR: 'quick',
  interface: 'quick',
  inventory: 'quick',
  controls: 'controls',
  sound: 'quick',
  advanced: 'quick',
  'export-import': 'quick',
}

// #region custom rows

const custom = (text: string, render: () => React.ReactNode, keywords?: string, available?: () => boolean): CustomItem => ({ custom: render, text, keywords, available })

const isTouchDevice = () => matchMedia('(pointer: coarse)').matches
const isDesktopPointer = () => !isTouchDevice()

const KeybindingsRow = () => {
  const openView = useContext(SettingsViewContext)
  return <ActionRow label='Klawisze' description='Przypisanie klawiszy i przycisków pada do akcji.' buttonLabel='Edytuj...' onClick={() => openView('keybindings')} />
}

const TouchLayoutRow = () => {
  const { touchInteractionType, touchMovementType } = useSnapshot(options)
  return <ActionRow
    label='Układ przycisków dotykowych'
    description='Przesuń i zmień rozmiar przycisków na ekranie.'
    buttonLabel='Ustaw...'
    disabled={touchInteractionType === 'classic' && touchMovementType === 'classic'}
    onClick={() => showModal({ reactType: 'touch-buttons-setup' })}
  />
}

/** server packs kept in the browser (IndexedDB, by SHA-1), so the next join does not download them again */
const PackCacheRow = () => {
  const [usage, setUsage] = useState<{ count: number, bytes: number } | null>(null)
  const refresh = async () => {
    const entries = await (await getPackCache()).list()
    setUsage({ count: entries.length, bytes: entries.reduce((sum, entry) => sum + entry.size, 0) })
  }
  useEffect(() => {
    void refresh()
  }, [])
  const size = usage ? `${(usage.bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : '…'
  return <ActionRow
    label='Zapisane paczki zasobów'
    description={usage?.count ? `${usage.count} w pamięci przeglądarki (${size}). Przy następnym wejściu nie są pobierane ponownie.` : 'Brak zapisanych paczek.'}
    buttonLabel='Wyczyść'
    disabled={!usage?.count}
    onClick={async () => {
      await (await getPackCache()).clear()
      await refresh()
    }}
  />
}

// #endregion

export const settingsTabs: SettingsTab[] = [
  {
    id: 'quick',
    label: 'Ogólne',
    icon: 'sliders',
    items: [
      { section: 'Obraz', anchor: 'render' },
      { option: 'renderDistance', text: 'Zasięg renderowania', tooltip: 'Jak daleko wczytywany jest świat wokół Ciebie, w chunkach. Serwer może go ograniczyć; większy zasięg zużywa więcej pamięci.', unit: '', min: 1, max: 12 },
      { option: 'fov', text: 'Pole widzenia (FOV)', min: 30, max: 110, unit: '', tooltip: 'Jak szeroko widzisz. Większa wartość pokazuje więcej dookoła.' },
      { section: 'Sterowanie', anchor: 'controls' },
      custom('Czułość myszy', () => <OptionRow item={{ option: 'mouseSensX', text: 'Czułość myszy' }} />, 'mysz mouse sensitivity'),
      custom('Klawisze', () => <KeybindingsRow />, 'klawiatura keys keyboard bindings', isDesktopPointer),
      { section: 'Dźwięk', anchor: 'sound' },
      { option: 'volume', text: 'Głośność' },
      { section: 'Paczki zasobów serwera' },
      {
        option: 'serverResourcePacks',
        text: 'Paczki zasobów serwera',
        tooltip: 'Własne tekstury, modele i dźwięki serwera. „Pytaj”: przy każdej nowej paczce. Paczkę wymaganą przez serwer trzeba przyjąć, żeby grać.',
        possibleValues: [['prompt', 'Pytaj'], ['always', 'Zawsze pobieraj'], ['never', 'Nigdy']],
      },
      custom('Zapisane paczki zasobów', () => <PackCacheRow />, 'resource pack paczka pamięć cache wyczyść'),
    ],
  },
  {
    id: 'controls',
    label: 'Dotyk',
    icon: 'gamepad',
    items: [
      { section: 'Sterowanie dotykowe' },
      { option: 'touchMovementType', text: 'Poruszanie' },
      { option: 'touchInteractionType', text: 'Interakcja' },
      custom('Układ przycisków dotykowych', () => <TouchLayoutRow />, 'touch layout buttons'),
    ],
  },
]

export const isOptionItem = (item: SettingsItem): item is OptionItem => 'option' in item
export const isSectionItem = (item: SettingsItem): item is SectionItem => 'section' in item
export const isCustomItem = (item: SettingsItem): item is CustomItem => 'custom' in item

export const tryFindOptionConfig = (option: keyof AppOptions) => {
  for (const tab of settingsTabs) {
    for (const item of tab.items) {
      if (isOptionItem(item) && item.option === option) return item
    }
  }
  return null
}
