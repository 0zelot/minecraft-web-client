// NightLand logo and background (files of nightland.pl, see assets-manifest.json) as theme variables.
// Set from here and not in theme.css: with the page-relative assetPrefix './', a relative url() is resolved against the
// stylesheet that uses the variable (static/css/), so the URL is made absolute against the page first.
import logoUrl from '../../assets/nightland/logo_text.png'
import backgroundUrl from '../../assets/nightland/background.webp'

const cssUrl = (url: string) => `url("${new URL(url, document.baseURI).href}")`

document.documentElement.style.setProperty('--nl-logo-image', cssUrl(logoUrl))
document.documentElement.style.setProperty('--nl-background-image', cssUrl(backgroundUrl))
