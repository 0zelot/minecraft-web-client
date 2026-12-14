// Example dialogs for the JSON preview (?dialogPreview): one per type, every body element, input and action. Written like a
// data pack dialog (JSON), the format the server's plugins also produce.

export const EXAMPLE_REGISTRY: Record<string, unknown> = {
  'nightland:regulamin': {
    type: 'minecraft:notice',
    title: 'Regulamin',
    external_title: 'Regulamin serwera',
    body: { type: 'minecraft:plain_message', contents: ['Pełny regulamin: ', { text: 'nightland.pl/regulamin', color: 'aqua', underlined: true, click_event: { action: 'open_url', url: 'https://nightland.pl/regulamin' } }] },
  },
  'nightland:nagroda': {
    type: 'minecraft:notice',
    title: 'Nagroda dnia',
    body: [
      { type: 'minecraft:item', item: { id: 'minecraft:diamond', count: 3 }, description: 'Trzy diamenty za codzienne logowanie.' },
      { type: 'minecraft:plain_message', contents: { text: 'Odbierz ją na spawnie.', color: 'gray' } },
    ],
  },
}

export const EXAMPLES: Record<string, { label: string, dialog: unknown }> = {
  login: {
    label: 'Logowanie (multi_action, dynamic/custom)',
    dialog: {
      type: 'minecraft:multi_action',
      title: { text: 'Witaj na NightLand', color: 'gold' },
      body: { type: 'minecraft:plain_message', contents: 'Zaloguj się hasłem, które ustawiłeś przy rejestracji.' },
      inputs: [
        { type: 'minecraft:text', key: 'password', label: 'Hasło', max_length: 64 },
        { type: 'minecraft:boolean', key: 'remember', label: 'Zapamiętaj to urządzenie', initial: false },
      ],
      actions: [
        { label: 'Zaloguj', action: { type: 'minecraft:dynamic/custom', id: 'nightland:login', additions: { version: 1 } } },
        { label: 'Przez /login', tooltip: 'To samo poleceniem', action: { type: 'minecraft:dynamic/run_command', template: '/login $(password)' } },
      ],
      columns: 2,
      can_close_with_escape: false,
      after_action: 'wait_for_response',
    },
  },
  notice: {
    label: 'Ogłoszenie (notice)',
    dialog: {
      type: 'minecraft:notice',
      title: 'Ogłoszenie',
      body: { type: 'minecraft:plain_message', contents: ['Restart serwera o ', { text: '21:00', bold: true, color: 'yellow' }, '.'] },
      action: { label: 'Rozumiem', width: 120 },
    },
  },
  confirmation: {
    label: 'Potwierdzenie (confirmation)',
    dialog: {
      type: 'minecraft:confirmation',
      title: 'Teleportacja',
      body: { type: 'minecraft:plain_message', contents: 'Przenieść Cię na spawn?' },
      yes: { label: { translate: 'gui.yes' }, action: { type: 'minecraft:run_command', command: '/spawn' } },
      no: { label: { translate: 'gui.no' } },
    },
  },
  inputs: {
    label: 'Wszystkie pola (inputs)',
    dialog: {
      type: 'minecraft:multi_action',
      title: 'Zgłoszenie',
      inputs: [
        { type: 'minecraft:text', key: 'title', label: 'Temat', max_length: 40 },
        { type: 'minecraft:text', key: 'details', label: 'Opis', max_length: 500, width: 300, multiline: { max_lines: 6, height: 80 } },
        { type: 'minecraft:single_option', key: 'kind', label: 'Rodzaj', options: [{ id: 'bug', display: 'Błąd' }, { id: 'player', display: 'Gracz', initial: true }, 'inne'] },
        { type: 'minecraft:number_range', key: 'priority', label: 'Pilność', start: 1, end: 5, step: 1, initial: 3 },
        { type: 'minecraft:boolean', key: 'anonymous', label: 'Anonimowo', on_true: 'tak', on_false: 'nie' },
      ],
      actions: [
        { label: 'Wyślij', action: { type: 'minecraft:dynamic/custom', id: 'nightland:report' } },
        { label: 'Jako polecenie', action: { type: 'minecraft:dynamic/run_command', template: 'report $(kind) $(priority) $(anonymous) $(title)' } },
      ],
      exit_action: { label: { translate: 'gui.cancel' } },
    },
  },
  actions: {
    label: 'Akcje (open_url, copy, suggest, show_dialog, custom)',
    dialog: {
      type: 'minecraft:multi_action',
      title: 'Na skróty',
      columns: 2,
      after_action: 'none',
      actions: [
        { label: 'Sklep', action: { type: 'minecraft:open_url', url: 'https://nightland.pl/sklep' } },
        { label: 'Discord', action: { type: 'minecraft:copy_to_clipboard', value: 'https://discord.gg/WG49RTh' } },
        { label: 'Napisz do gracza', action: { type: 'minecraft:suggest_command', command: '/msg ' } },
        { label: 'Regulamin', action: { type: 'minecraft:show_dialog', dialog: 'nightland:regulamin' } },
        { label: 'Nagroda', action: { type: 'minecraft:show_dialog', dialog: 'nightland:nagroda' } },
        { label: 'Odbierz', action: { type: 'minecraft:custom', id: 'nightland:claim', payload: { reward: 'daily' } } },
        { label: 'Strona 2', action: { type: 'minecraft:change_page', page: 2 } },
      ],
      exit_action: { label: { translate: 'gui.back' } },
    },
  },
  list: {
    label: 'Lista okien (dialog_list)',
    dialog: {
      type: 'minecraft:dialog_list',
      title: 'Pomoc',
      dialogs: ['nightland:regulamin', 'nightland:nagroda', 'nightland:brak'],
      columns: 1,
      button_width: 200,
      exit_action: { label: { translate: 'gui.back' } },
    },
  },
  links: {
    label: 'Linki serwera (server_links)',
    dialog: {
      type: 'minecraft:server_links',
      title: { translate: 'menu.server_links.title' },
      columns: 2,
      exit_action: { label: { translate: 'gui.back' } },
    },
  },
}

export const EXAMPLE_SERVER_LINKS = [
  { hasKnownType: true, knownType: 'website', link: 'https://nightland.pl' },
  { hasKnownType: false, unknownType: { text: 'Discord' }, link: 'https://discord.gg/WG49RTh' },
  { hasKnownType: false, unknownType: { text: 'Sklep' }, link: 'https://nightland.pl/sklep' },
  { hasKnownType: false, unknownType: { text: 'Regulamin' }, link: 'https://nightland.pl/regulamin' },
]
