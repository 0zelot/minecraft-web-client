import { expect, test } from '@playwright/test'

// Runs against the built client (pnpm build) with the stand-in game server and our proxy, see playwright.config.ts.
// The stand-in server kicks every player right after login with this reason (scripts/nightland/testGameServer.mjs):
const KICK_REASON = 'NightLand test: logowanie przez proxy działa'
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
  page.on('request', request => hosts.add(new URL(request.url()).host))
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
})

/** the disclaimer must be readable: on top (not under the backdrop) and in a light color */
const expectDisclaimerReadable = async (page: import('@playwright/test').Page) => {
  const disclaimer = page.getByText(DISCLAIMER)
  await expect(disclaimer).toBeVisible()
  const onTop = await disclaimer.evaluate(element => {
    const box = element.getBoundingClientRect()
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
    return hit === element || element.contains(hit)
  })
  expect(onTop).toBe(true)
  const color = await disclaimer.evaluate(element => getComputedStyle(element).color)
  const [r, g, b] = color.match(/\d+/g)!.map(Number)
  expect((r + g + b) / 3).toBeGreaterThan(120)
}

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
