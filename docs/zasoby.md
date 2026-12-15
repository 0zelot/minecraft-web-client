# Zasoby klienta: skąd pochodzą i jak to sprawdzamy

Zasada: w zbudowanym kliencie nie ma żadnej grafiki, fontu, dźwięku ani tekstu z gry lub od Mojanga/Microsoftu.
Każdy obraz, font i dźwięk, który trafia do `dist`, ma znane źródło i otwartą licencję, zapisane w
[`assets-manifest.json`](../assets-manifest.json). Pilnuje tego audyt `scripts/nightland/auditAssets.mjs`.

## Audyt

```sh
pnpm build
pnpm audit:assets            # kod wyjścia 1, gdy jest choć jedno naruszenie
pnpm audit:assets --all      # pełna lista zamiast pierwszych 25 w każdej grupie
pnpm audit:assets --missing brakujace.json   # szkielety wpisów dla zasobów spoza manifestu
pnpm test:assets-audit       # testy samego audytu
```

Audyt przegląda każdy plik w `dist`:

- pliki graficzne, fonty i dźwięki, rozpoznawane po rozszerzeniu i po pierwszych bajtach (zmiana nazwy nic nie da);
- w plikach tekstowych (JS, CSS, HTML, JSON, mapy źródeł): adresy `data:` (base64 i zakodowane procentowo, np. SVG)
  oraz gołe napisy base64, które po zdekodowaniu są obrazem, fontem lub dźwiękiem;
- skompresowane bloki gzip+base64 (tak pakowane są dane `minecraft-data`): rozpakowuje je i sprawdza ich treść tak samo.

Naruszenia, które psują build:

| Rodzaj | Kiedy |
|---|---|
| Zasób z gry | Plik ma te same bajty albo te same piksele (np. po przekodowaniu PNG → WebP) co dowolny obraz z paczek `mc-assets`, `minecraft-renderer`, `minecraft-inventory`, `@dimaka/interface`, albo jest jednym z plików upstreamu z listy [`scripts/nightland/data/forbiddenAssetHashes.json`](../scripts/nightland/data/forbiddenAssetHashes.json) (panoramy, font Mojangles, dźwięk kliknięcia itd.). Wpis w manifeście tego nie zmienia. |
| Zasób spoza manifestu | Obraz/font/dźwięk, którego SHA-256 nie ma w `assets-manifest.json`. |
| Adres serwerów Mojanga | W kodzie jest `resources.download.minecraft.net`, `piston-data.mojang.com`, `piston-meta.mojang.com`, `launchermeta.mojang.com` albo `launcher.mojang.com`. |
| Tekst z gry | Charakterystyczne zdania z pliku tłumaczeń gry, tekstów powitalnych (splash) lub ekranu tytułowego. |
| Błąd manifestu | Wpis bez `sha256`, `name`, `source`, `author`, `license` albo z licencją spoza listy. |

Dozwolone licencje: `CC0-1.0`, `CC-BY-3.0`, `CC-BY-4.0`, `CC-BY-SA-3.0`, `CC-BY-SA-4.0`, `OFL-1.1`, `MIT`,
`Apache-2.0` oraz `LicenseRef-NightLand` (własne grafiki serwera NightLand).

`textures.minecraft.net` nie jest zakazany: stamtąd w trakcie gry przychodzą skórki graczy, które wysyła serwer
(dane graczy, nie zasoby klienta).

## Manifest

```json
{
  "sha256": "…64 znaki hex…",
  "name": "co to jest",
  "source": "skąd (URL repozytorium, paczka npm z wersją albo plik w tym repozytorium)",
  "author": "autor",
  "license": "CC-BY-SA-4.0",
  "parts": "assets/open/…/ATTRIBUTION.json"
}
```

`parts` jest opcjonalne: dla atlasów i innych plików złożonych z wielu tekstur wskazuje plik z atrybucją każdej części.
Wpis dotyczy konkretnych bajtów, więc po zmianie pliku trzeba zaktualizować `sha256`.

Wpisy, których nie ma już w buildzie, audyt wypisuje jako ostrzeżenie (nie błąd), żeby manifest nie puchł.

## Fonty

Font gry (czat, HUD, ekwipunek, napisy na tabliczkach): **Departure Mono** 1.500, Helena Zhang, SIL OFL 1.1
(`assets/fonts/DepartureMono.woff2`, licencja obok). To podzbiór: łacina z polskimi znakami i podstawowa
interpunkcja, 8 KB. Rejestruje go `src/nightland/fonts.ts` pod nazwą `NightLand Pixel`, a dodatkowo pod nazwami
`mojangles` i `minecraft`, o które prosi kod renderera (tabliczki, nazwy graczy). To tylko nazwy w CSS: plik jest ten sam.

Ekrany NightLand (start, stany połączenia, okna serwera) używają fontów systemowych.

## Dźwięki

Klient nie zawiera żadnych dźwięków. Nazwy zdarzeń dźwiękowych pochodzą z danych protokołu (`minecraft-data`),
a pliki gra bierze wyłącznie z paczki zasobów serwera:

- `assets/<przestrzeń>/sounds.json` w każdej przestrzeni nazw paczki (np. `minecraft`, `nightland`), w zwykłym formacie
  (wpisy jako napisy albo obiekty z `name`, `volume`, `weight`, `attenuation_distance`, `type: "event"`);
- pliki `assets/<przestrzeń>/sounds/<ścieżka>.ogg`;
- dźwięki podane jako adres `https://…` (rozszerzenie: `timeout` w ms).

Bez takiej paczki gra jest cicha. Usunięte zostały skrypty, które pobierały dźwięki gry z serwerów Mojanga
(`prepareSounds.mjs`, `embeddedSounds.mjs`, `downloadSoundsMap.mjs`, `uploadSound*.ts`), oraz dźwięk kliknięcia.

## Tła, panoramy, logo

Usunięte: panoramy ekranu tytułowego, tło ładowania, napis „Java Edition”, `gui.png`, tekstury pękania bloków
z `assets/`, logo upstreamu (zastąpione tymczasową ikoną NightLand), teksty powitalne (splash). Trójwymiarowe tło menu
renderera jest wyłączone: ekrany NightLand mają własne tło.

Mapy źródeł w buildzie produkcyjnym nie zawierają treści źródeł (`nosources-source-map`): śledzenie błędów dalej
wskazuje pliki i linie, a mapy nie powielają każdego modułu, także obrazków z zależności, które nie trafiły do kodu.
