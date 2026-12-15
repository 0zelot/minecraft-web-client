import departureMonoUrl from '../../assets/fonts/DepartureMono.woff2?url'

/**
 * The game's pixel font: Departure Mono 1.500 by Helena Zhang (SIL OFL 1.1, https://github.com/rektdeckard/departure-mono),
 * subset to Latin with Polish letters, see assets/fonts and CREDITS.md. Drawn on an 11 px grid; legible from 8 px up.
 *
 * The same file is also registered under the family names `mojangles` and `minecraft`: the renderer and other upstream
 * code ask for those names (sign text, name tags, waypoints) and get this font instead of the game's.
 *
 * Registered from JS rather than with @font-face in CSS: the bundler writes asset URLs relative to the page, which is
 * right here but wrong inside a stylesheet that lives in static/css/.
 */
export const GAME_FONT_FAMILY = 'NightLand Pixel'
const FAMILIES = [GAME_FONT_FAMILY, 'mojangles', 'minecraft']

export const registerGameFonts = () => {
  if (typeof FontFace === 'undefined' || typeof document === 'undefined') return
  for (const family of FAMILIES) {
    const face = new FontFace(family, `url(${departureMonoUrl}) format('woff2')`, { display: 'swap' })
    document.fonts.add(face)
    // the first face starts the download; the others reuse the cached file
    face.load().catch((error) => {
      console.warn(`Font ${family} could not be loaded`, error)
    })
  }
}
