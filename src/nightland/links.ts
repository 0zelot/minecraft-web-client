/** Links shown on the start screen. URLs of NightLand services. */
export const nightlandLinks = [
  { label: 'Discord', url: 'https://discord.gg/WG49RTh' },
  { label: 'Sklep', url: 'https://nightland.pl/sklep' },
  { label: 'Regulamin', url: 'https://nightland.pl/regulamin' },
  { label: 'Panel gracza', url: 'https://nightland.pl/login' },
] as const

/** Required on every screen: this client is not a Mojang / Microsoft product */
export const DISCLAIMER_TEXT = 'NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.'

/** Source code of this client (MIT license of the upstream project) */
export const DEFAULT_SOURCE_CODE_URL = 'https://github.com/0zelot/minecraft-web-client'
