import { expect, test } from '@playwright/test'

// Runs against the built client (pnpm build) with the stand-in game server and our proxy, see playwright.config.ts.
// The stand-in server kicks every player right after login with this reason (scripts/nightland/testGameServer.mjs):
const KICK_REASON = 'NightLand test: joining through the proxy works'
const DISCLAIMER = 'NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('e2eInitDone')) return
    sessionStorage.setItem('e2eInitDone', '1')
    localStorage.clear()
  })
})

test('start screen: Polish UI, links, disclaimer, nothing loaded from other hosts', async ({ page }) => {
  const hosts = new Set<string>()
  const brandImages = new Map<string, number>()
  page.on('request', request => hosts.add(new URL(request.url()).host))
  page.on('response', response => {
    const brandImage = /\/static\/image\/(logo_text|background)\./.exec(response.url())
    if (brandImage) brandImages.set(brandImage[1], response.status())
  })
  await page.goto('/')
  await expect(page.getByLabel('Twój nick')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Graj' })).toBeEnabled()
  await expectDisclaimerReadable(page)
  await expect(page.getByText('Klient przeglądarkowy kompatybilny z Minecraft: Java Edition')).toBeVisible()
  for (const [name, href] of [
    ['Discord', 'https://discord.gg/WG49RTh'],
    ['Sklep', 'https://nightland.pl/sklep'],
    ['Regulamin', 'https://nightland.pl/regulamin'],
    ['Panel gracza', 'https://nightland.pl/login'],
  ]) {
    await expect(page.getByRole('link', { name })).toHaveAttribute('href', href)
  }
  await expect(page.getByRole('link', { name: 'Kod źródłowy' })).toHaveAttribute('href', 'https://github.com/0zelot/minecraft-web-client')
  // no server list, no singleplayer, no proxy choice
  await expect(page.getByText(/singleplayer|multiplayer|proxy/i)).toHaveCount(0)
  await page.waitForLoadState('networkidle')
  expect([...hosts]).toEqual([new URL(page.url()).host])
  // the nightland.pl logo and background are bundled files (src/nightland/brand.ts), not links to the site
  expect(Object.fromEntries(brandImages)).toEqual({ logo_text: 200, background: 200 })
})

/** the disclaimer must be readable: on top (not under a backdrop or a window over the screen) and in a light color. A window over a screen
 * (the resource pack question) has its own footer, so at least one copy must pass */
const expectDisclaimerReadable = async (page: import('@playwright/test').Page) => {
  const disclaimers = page.getByText(DISCLAIMER)
  await expect(disclaimers.first()).toBeVisible()
  const readable = await disclaimers.evaluateAll(elements => elements.some(element => {
    const box = element.getBoundingClientRect()
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
    const onTop = hit === element || element.contains(hit)
    const [r, g, b] = getComputedStyle(element).color.match(/\d+/g)!.map(Number)
    return onTop && (r + g + b) / 3 > 120
  }))
  expect(readable).toBe(true)
}

test('in game: the pause menu has the NightLand links and flat buttons, the disclaimer is on top', async ({ page }) => {
  await page.goto('/')
  // Play_ nicks spawn in an empty world instead of being kicked (scripts/nightland/testGameServer.mjs)
  await page.getByLabel('Twój nick').fill('Play_Tester')
  await page.getByRole('button', { name: 'Graj' }).click()
  await page.waitForFunction(() => (window as any).bot?.entity?.position !== undefined, undefined, { timeout: 60_000, polling: 500 })
  await page.evaluate(() => (window as any).showModal({ reactType: 'pause-screen' }))

  await expect(page.getByRole('button', { name: 'Wróć do gry' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Ustawienia' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Rozłącz' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Discord' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sklep' })).toBeVisible()
  // no game texture behind the buttons unless a server resource pack brings one
  const atlas = await page.evaluate(() => getComputedStyle(document.body).getPropertyValue('--widgets-gui-atlas').trim())
  expect(atlas).toBe('none')
  await expectDisclaimerReadable(page)
})

test('nickname validation messages', async ({ page }) => {
  await page.goto('/')
  const input = page.getByLabel('Twój nick')
  const play = page.getByRole('button', { name: 'Graj' })

  await input.fill('ab')
  await play.click()
  await expect(page.getByRole('alert')).toContainText('za krótki')

  await input.fill('Zły nick!')
  await play.click()
  await expect(page.getByRole('alert')).toContainText('„ł”')
  await expect(page.getByRole('alert')).toContainText('spacja')

  await input.fill('a'.repeat(17))
  await play.click()
  await expect(page.getByRole('alert')).toContainText('za długi')
})

test('join through the proxy: the server kick reason is shown whole, reconnect is offered, the nick is remembered', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Twój nick').fill('Nocny_Tester')
  await page.getByRole('button', { name: 'Graj' }).click()

  await expect(page.getByRole('heading', { name: 'Serwer rozłączył Cię' })).toBeVisible({ timeout: 60_000 })
  await expect(page.getByTestId('server-message')).toHaveText(KICK_REASON)
  await expect(page.getByText('Nick: Nocny_Tester')).toBeVisible()
  await expectDisclaimerReadable(page)
  await expect(page.getByRole('button', { name: 'Połącz ponownie' })).toBeVisible()

  // back to the start screen: the nick is still there
  await page.getByRole('button', { name: 'Wróć do ekranu startowego' }).click()
  await expect(page.getByLabel('Twój nick')).toHaveValue('Nocny_Tester')
})

test('reconnect joins again with the same nick', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Twój nick').fill('Nocny_Tester')
  await page.getByRole('button', { name: 'Graj' }).click()
  await expect(page.getByTestId('server-message')).toHaveText(KICK_REASON, { timeout: 60_000 })
  await page.getByRole('button', { name: 'Połącz ponownie' }).click()
  // a reload, then the second attempt ends with the same kick
  await expect(page.getByTestId('server-message')).toHaveText(KICK_REASON, { timeout: 60_000 })
  await expect(page.getByText('Nick: Nocny_Tester')).toBeVisible()
})

// Server resource packs: nicks starting with Pack_ make the stand-in server send its test pack (scripts/nightland/testResourcePacks.mjs)
// and kick with the answers it got, e.g. "Resource pack: accepted → downloaded → successfully_loaded · downloads: 1".
const PACK_LOADED = (downloads: number) => `Resource pack: accepted → downloaded → successfully_loaded · downloads: ${downloads}`
const REQUIRED_PACK_KICK = 'Musisz zaakceptować paczkę zasobów serwera, żeby grać na NightLand.'

const join = async (page: import('@playwright/test').Page, nick: string) => {
  await page.goto('/')
  await page.getByLabel('Twój nick').fill(nick)
  await page.getByRole('button', { name: 'Graj' }).click()
}

/** the test pack paints stone magenta: is its texture what the renderer uses now? */
const packTextureApplied = async (page: import('@playwright/test').Page) => page.evaluate(() => {
  const texture = (globalThis as any).appViewer?.resourcesManager?.currentResources?.customTextures?.blocks?.textures?.stone as HTMLImageElement | undefined
  if (!texture) return false
  const canvas = document.createElement('canvas')
  canvas.width = texture.width
  canvas.height = texture.height
  const context = canvas.getContext('2d')!
  context.drawImage(texture, 0, 0)
  return [...context.getImageData(0, 0, 1, 1).data].join(',') === '255,0,255,255'
})

test('resource pack in the configuration phase: the question with the server text, download, SHA-1, answers; cached for the next join', async ({ page }) => {
  await join(page, 'Pack_Config1')
  const prompt = page.getByTestId('resource-pack-prompt')
  await expect(prompt).toBeVisible({ timeout: 60_000 })
  await expect(page.getByTestId('resource-pack-server-message')).toHaveText('Paczka NightLand: nowe tekstury')
  await expect(page.getByTestId('resource-pack-required')).toBeVisible()
  await expect(prompt.getByText(/^Źródło: 127\.0\.0\.1:\d+$/)).toBeVisible()
  // the loading screen stays under the question, Escape does not drop it (the server waits for the answer)
  await expect(page.getByRole('status')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(prompt).toBeVisible()
  await expectDisclaimerReadable(page)

  await prompt.getByRole('button', { name: 'Pobierz i użyj' }).click()
  await expect(page.getByTestId('server-message')).toHaveText(PACK_LOADED(1), { timeout: 60_000 })
  expect(await packTextureApplied(page)).toBe(true)

  // the answer is remembered and the pack comes from IndexedDB: no question (the server would wait for it), no second download
  await Promise.all([page.waitForEvent('framenavigated'), page.getByRole('button', { name: 'Połącz ponownie' }).click()])
  await expect(page.getByTestId('server-message')).toHaveText(PACK_LOADED(1), { timeout: 60_000 })
  expect(await packTextureApplied(page)).toBe(true)
})

test('resource pack from a host without CORS headers is downloaded through the proxy (/rp)', async ({ page }) => {
  const proxied: string[] = []
  page.on('request', request => {
    if (new URL(request.url()).pathname === '/rp') proxied.push(request.url())
  })
  await join(page, 'Pack_NoCors1')
  await page.getByTestId('resource-pack-prompt').getByRole('button', { name: 'Pobierz i użyj' }).click({ timeout: 60_000 })
  // two requests reach the pack host: the browser's own (its answer has no CORS headers, so the page may not read it) and the proxy's
  await expect(page.getByTestId('server-message')).toHaveText(PACK_LOADED(2), { timeout: 60_000 })
  expect(proxied).toHaveLength(1)
  expect(new URL(proxied[0]!).searchParams.get('url')).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/nocors\/pack\.zip\?player=Pack_NoCors1$/)
  expect(await packTextureApplied(page)).toBe(true)
})

test('resource pack with a wrong SHA-1 is failed_download, not used, and the reason is on the disconnect screen', async ({ page }) => {
  await join(page, 'Pack_BadHash1')
  await page.getByTestId('resource-pack-prompt').getByRole('button', { name: 'Pobierz i użyj' }).click({ timeout: 60_000 })
  await expect(page.getByTestId('server-message')).toHaveText('Resource pack: accepted → failed_download · downloads: 1', { timeout: 60_000 })
  await expect(page.getByText(/^Nie udało się pobrać paczki zasobów serwera: Suma kontrolna SHA-1 pobranej paczki nie zgadza się/)).toBeVisible()
  expect(await packTextureApplied(page)).toBe(false)
})

test('declining a required resource pack: the server kick reason is what the player sees', async ({ page }) => {
  await join(page, 'Pack_Required1')
  const prompt = page.getByTestId('resource-pack-prompt')
  await expect(prompt.getByTestId('resource-pack-required')).toBeVisible({ timeout: 60_000 })
  await prompt.getByRole('button', { name: 'Odrzuć i rozłącz' }).click()
  await expect(page.getByTestId('server-message')).toHaveText(REQUIRED_PACK_KICK, { timeout: 30_000 })
  await expect(page.getByRole('button', { name: 'Połącz ponownie' })).toBeVisible()
})

test('texts the server sends by key are Polish, and a key the client does not know is shown with its arguments', async ({ page }) => {
  // the stand-in server kicks Text_ nicks with {translate: multiplayer.disconnect.banned.reason, with: [{translate: <unknown key>, with: [abc, 42]}]}
  await join(page, 'Text_Kick1')
  await expect(page.getByTestId('server-message')).toHaveText('Masz bana na tym serwerze.\nPowód: nightland.test.unknown_key [abc, 42]', { timeout: 60_000 })
})

// Server dialogs: nicks starting with Dialog_ make the stand-in server show its test dialogs (scripts/nightland/testDialogs.mjs) and kick
// with what the client sent back: "Dialog: <id> <payload as JSON>" for custom_click_action, "Command: <command>" for a command.

test('dialog in the configuration phase (login plugin): over the loading screen, Escape does not close it, dynamic/custom payload, waiting', async ({ page }) => {
  await join(page, 'Dialog_Login1')
  const dialog = page.getByTestId('dialog')
  await expect(dialog).toBeVisible({ timeout: 60_000 })
  await expect(dialog.getByRole('heading', { name: 'Logowanie' })).toBeVisible()
  await expect(dialog.getByText('Wpisz hasło, żeby wejść na serwer.')).toBeVisible()
  // the loading screen stays under the dialog; the dialog has can_close_with_escape: false
  await expect(page.getByRole('status')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeVisible()
  await expectDisclaimerReadable(page)

  const password = dialog.getByLabel('Hasło')
  await expect(password).toBeFocused()
  await password.fill('x'.repeat(40))
  await expect(password).toHaveValue('x'.repeat(32)) // max_length
  await password.fill('secret123')
  await expect(dialog.getByLabel('Zapamiętaj mnie')).toBeChecked()
  await dialog.getByRole('button', { name: 'Zaloguj' }).click()
  // after_action: wait_for_response
  await expect(page.getByTestId('dialog-waiting')).toBeVisible()
  await expect(page.getByTestId('server-message')).toHaveText('Dialog: nightland:login {"version":1,"password":"secret123","remember":1}', { timeout: 30_000 })
  await expect(dialog).toHaveCount(0)
})

test('dialog in play by registry index: inputs into dynamic/run_command', async ({ page }) => {
  await join(page, 'Dialog_Play1')
  const dialog = page.getByTestId('dialog')
  await expect(dialog.getByRole('heading', { name: 'Sklep' })).toBeVisible({ timeout: 60_000 })
  await dialog.getByLabel('Dla kogo').fill('Gracz')
  // the slider: 16 by default, 4 steps right
  const slider = dialog.getByRole('slider')
  await expect(dialog.getByText('Ile: 16')).toBeVisible()
  await slider.focus()
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight')
  await expect(dialog.getByText('Ile: 20')).toBeVisible()
  await dialog.getByLabel('Tryb').selectOption('skyblock')
  await dialog.getByRole('button', { name: 'Kup' }).click()
  await expect(page.getByTestId('server-message')).toHaveText('Command: kup skyblock 20 Gracz', { timeout: 30_000 })
})

test('dialog show_dialog by id: item body, then Escape runs the notice action', async ({ page }) => {
  await join(page, 'Dialog_Play2')
  const dialog = page.getByTestId('dialog')
  await dialog.getByRole('button', { name: 'Regulamin' }).click({ timeout: 60_000 })
  await expect(dialog.getByRole('heading', { name: 'Regulamin' })).toBeVisible()
  await expect(dialog.getByTestId('dialog-item')).toContainText('Nagroda za przeczytanie')
  await expect(dialog.getByTestId('dialog-item')).toContainText('3')
  await expect(dialog.getByText('innych')).toHaveCSS('font-weight', '900')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('server-message')).toHaveText('Dialog: nightland:read', { timeout: 30_000 })
})

test('a dialog the client cannot read is not dropped: the player sees why', async ({ page }) => {
  await join(page, 'Dialog_Bad1')
  const dialog = page.getByTestId('dialog')
  await expect(dialog.getByRole('heading', { name: 'Nie można wyświetlić okna serwera' })).toBeVisible({ timeout: 60_000 })
  await expect(dialog).toContainText('Błędny format okna (dialog.title): missing text component')
  await dialog.getByRole('button', { name: 'OK' }).click()
  await expect(dialog).toHaveCount(0)
})

test('dialog JSON preview (?dialogPreview): every example renders, buttons show what would be sent, errors point at the field', async ({ page }) => {
  await page.goto('/?dialogPreview')
  const preview = page.getByTestId('dialog-preview')
  await expect(preview).toBeVisible()
  const dialog = preview.getByTestId('dialog')
  const log = preview.getByTestId('dialog-preview-log')

  await expect(dialog.getByRole('heading', { name: 'Witaj na NightLand' })).toBeVisible()
  await dialog.getByLabel('Hasło').fill('abc')
  await dialog.getByRole('button', { name: 'Zaloguj' }).click()
  await expect(log).toContainText('custom_click_action nightland:login {"version":1,"password":"abc","remember":0} · NBT (')
  await expect(preview.getByTestId('dialog-waiting')).toBeVisible()

  for (const [example, heading] of [
    ['Ogłoszenie (notice)', 'Ogłoszenie'],
    ['Potwierdzenie (confirmation)', 'Teleportacja'],
    ['Wszystkie pola (inputs)', 'Zgłoszenie'],
    ['Akcje (open_url, copy, suggest, show_dialog, custom)', 'Na skróty'],
    ['Lista okien (dialog_list)', 'Pomoc'],
    ['Linki serwera (server_links)', 'Linki serwera'],
  ]) {
    await preview.getByRole('button', { name: example }).click()
    await expect(dialog.getByRole('heading', { name: heading })).toBeVisible()
  }
  // server links: known types in Polish
  await expect(dialog.getByRole('button', { name: 'Strona internetowa' })).toBeVisible()

  await preview.getByRole('button', { name: 'Lista okien (dialog_list)' }).click()
  await expect(dialog.getByTestId('dialog-problems')).toContainText('Serwer nie ma okna nightland:brak.')
  await dialog.getByRole('button', { name: 'Regulamin serwera' }).click()
  await expect(dialog.getByRole('heading', { name: 'Regulamin' })).toBeVisible()

  await preview.getByRole('button', { name: 'Akcje (open_url, copy, suggest, show_dialog, custom)' }).click()
  await dialog.getByRole('button', { name: 'Sklep' }).click()
  await expect(dialog.getByTestId('dialog-url-confirm')).toContainText('https://nightland.pl/sklep')
  await dialog.getByRole('button', { name: 'Anuluj' }).click()
  await dialog.getByRole('button', { name: 'Odbierz' }).click()
  await expect(log).toContainText('custom_click_action nightland:claim {"reward":"daily"}')

  await preview.getByRole('button', { name: 'Wszystkie pola (inputs)' }).click()
  await dialog.getByLabel('Temat').fill('Griefer')
  await dialog.getByRole('button', { name: 'Jako polecenie' }).click()
  await expect(log).toContainText('polecenie: /report player 3 nie Griefer')

  await preview.getByTestId('dialog-preview-json').fill('{"type": "minecraft:notice", "title": "x", "inputs": [{"type": "minecraft:text", "key": "a b", "label": "A"}]}')
  await expect(preview.getByTestId('dialog-preview-error')).toHaveText('Błędny format okna (dialog.inputs[0].key): "a b" is not a valid key (letters, digits, _ . -)')
  await expectDisclaimerReadable(page)
})

// World_ nicks spawn in a small world of the stand-in server (scripts/nightland/testWorld.mjs): blocks, items, mobs, a boss bar,
// a login dialog like the NightLand login plugin's, chat and commands that open the other screens a player meets
test('in the world as a player: login dialog, boss bar, chat, inventory, a chest, death and respawn, all in Polish', async ({ page }) => {
  test.setTimeout(150_000)
  await join(page, 'World_E2E')
  await page.waitForFunction(() => (window as any).bot?.entity?.position !== undefined, undefined, { timeout: 60_000, polling: 500 })
  // the chunks arrived: the ground and the row of blocks are where the server put them
  await page.waitForFunction(() => {
    const { bot } = window as any
    const at = (x: number, y: number, z: number) => bot.blockAt(bot.entity.position.offset(x - bot.entity.position.x, y - bot.entity.position.y, z - bot.entity.position.z))?.name
    return at(0, 62, 0) === 'grass_block' && at(-12, 63, 4) === 'stone'
  }, undefined, { timeout: 30_000, polling: 500 })

  // the server's login dialog: a wrong password, then the right one
  const password = page.getByLabel('Hasło')
  await expect(password).toBeVisible({ timeout: 15_000 })
  await password.fill('zle-haslo')
  await page.getByRole('button', { name: 'Zaloguj' }).click()
  await expect(page.locator('#chat-messages')).toContainText('Złe hasło.')
  await page.getByLabel('Hasło').fill('secret123')
  await page.getByRole('button', { name: 'Zaloguj' }).click()
  await expect(page.locator('#chat-messages')).toContainText('Zalogowano. Miłej gry!')
  await expect(page.getByLabel('Hasło')).toBeHidden()

  // the boss bar was sent right after the join, before the HUD was up
  await expect(page.locator('.bossbar-title')).toHaveText('Wydarzenie: test')
  expect(await page.evaluate(() => (window as any).bot.inventory.items().map(item => item.name).slice(0, 3))).toEqual(['golden_apple', 'diamond_sword', 'iron_pickaxe'])

  // chat: a message goes to the server and comes back
  await page.keyboard.press('KeyT')
  await page.keyboard.type('Cześć wszystkim!')
  await page.keyboard.press('Enter')
  await expect(page.locator('#chat-messages')).toContainText('<World_E2E> Cześć wszystkim!')

  // the inventory with its item list, in Polish
  await page.keyboard.press('KeyE')
  await expect(page.getByPlaceholder('Szukaj przedmiotów…')).toBeVisible()
  await expect(page.getByText('INV 0.1.47')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.getByPlaceholder('Szukaj przedmiotów…')).toBeHidden()

  // a chest opened by the server, with its title and contents
  const command = async (text: string) => {
    await page.keyboard.press('KeyT')
    await page.keyboard.type(text)
    await page.keyboard.press('Enter')
  }
  await command('/chest')
  await expect(page.getByText('Skrzynia testowa')).toBeVisible()
  await expect(page.getByLabel(/^Pole 0: /)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByText('Skrzynia testowa')).toBeHidden()

  // death and respawn
  await command('/die')
  await expect(page.getByRole('heading', { name: 'Zginąłeś!' })).toBeVisible()
  await expectDisclaimerReadable(page)
  await page.getByText('Odrodź się').click()
  await expect(page.getByRole('heading', { name: 'Zginąłeś!' })).toBeHidden()
  await page.waitForFunction(() => (window as any).bot.health === 20, undefined, { timeout: 15_000 })

  // Escape in the game is still the pause menu (lock-lost events of modals do not open it, the player's Escape does)
  await expect(page.getByRole('heading', { name: 'Zginąłeś!' })).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Wróć do gry' })).toBeVisible()
})

/** the start screen comes up and nothing throws, whatever the browser's Gamepad API does (src/importsWorkaround.js) */
const expectLoadsWithGamepadApi = async (browser: import('@playwright/test').Browser, breakGamepadApi: () => void) => {
  const context = await browser.newContext()
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(breakGamepadApi)
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Graj' })).toBeVisible()
  await expect(page.getByText('Nie udało się wczytać strony')).toHaveCount(0)
  expect(errors).toEqual([])
  expect(await page.evaluate(() => navigator.getGamepads())).toEqual([])
  await context.close()
}

// arrow functions in a list: addInitScript sends their source to the page, where a method shorthand would not parse
const brokenGamepadApis: Array<[string, () => void]> = [
  ['missing (insecure page)', () => {
    delete (Navigator.prototype as any).getGamepads
  }],
  ['replaced by an extension, returns no list', () => {
    (Navigator.prototype as any).getGamepads = () => undefined
  }],
  ['blocked by permissions policy, throws', () => {
    (Navigator.prototype as any).getGamepads = () => {
      throw new DOMException('Access to the feature "gamepad" is disallowed by permissions policy.', 'SecurityError')
    }
  }],
]
for (const [name, breakGamepadApi] of brokenGamepadApis) {
  test(`the page loads when the Gamepad API is ${name}`, async ({ browser }) => expectLoadsWithGamepadApi(browser, breakGamepadApi))
}

test('keybindings screen in Polish', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => (window as any).showModal({ reactType: 'keybindings' }))
  await expect(page.getByText('Klawisze', { exact: true })).toBeVisible()
  await expect(page.getByText('Do przodu', { exact: true })).toBeVisible()
  await expect(page.getByText('Lewy Shift', { exact: true }).first()).toBeVisible()
  for (const english of ['Forward', 'Toggle Sneak Or Down', 'Keybindings', 'Left Shift']) {
    await expect(page.getByText(english, { exact: true })).toHaveCount(0)
  }
})
