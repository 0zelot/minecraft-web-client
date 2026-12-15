# Zasoby klienta: skąd pochodzą i jak to sprawdzamy

Zasada: w zbudowanym kliencie nie ma żadnej grafiki, fontu, dźwięku ani tekstu z gry lub od Mojanga/Microsoftu.
Każdy obraz, font i dźwięk, który trafia do `dist`, ma znane źródło i otwartą licencję, zapisane w
[`assets-manifest.json`](../assets-manifest.json). Pilnuje tego audyt `scripts/nightland/auditAssets.mjs`.

## Audyt

Audyt uruchamia się sam na końcu każdego `pnpm build` (`onAfterBuild` w `rsbuild.config.ts`): choć jedno naruszenie
kończy build kodem 1. Nie ma przełącznika, który by go pomijał. To samo robi CI
([`.github/workflows/ci.yml`](../.github/workflows/ci.yml)): build z audytem, tsc, lint, testy jednostkowe, testy
audytu, tekstur i proxy oraz testy e2e w Chromium, przy każdym pushu na `nightland` i każdym pull requeście.

```sh
pnpm build                   # build + audyt
pnpm audit:assets            # sam audyt gotowego dist; kod wyjścia 1, gdy jest choć jedno naruszenie
pnpm audit:assets --all      # pełna lista zamiast pierwszych 25 w każdej grupie
pnpm audit:assets --missing brakujace.json   # szkielety wpisów dla zasobów spoza manifestu
pnpm test:assets-audit       # testy samego audytu
```

Audyt przegląda każdy plik w `dist`:

- pliki graficzne, fonty i dźwięki, rozpoznawane po rozszerzeniu i po pierwszych bajtach (zmiana nazwy nic nie da);
- w plikach tekstowych (JS, CSS, HTML, JSON, mapy źródeł): adresy `data:` (base64 i zakodowane procentowo, np. SVG)
  oraz gołe napisy base64, które po zdekodowaniu są obrazem, fontem lub dźwiękiem;
- skompresowane bloki gzip+base64 (tak pakowane są dane `minecraft-data`), także jako treść elementu
  (`<script>H4sI…</script>`): rozpakowuje je i sprawdza ich treść tak samo.

Upstreamowy build jednoplikowy (`SINGLE_FILE_BUILD`) jest wyłączony: rsbuild kończy się błędem. Służył do grania
offline w singleplayera, którego nie ma, a font gry i tekstury mobów są osobnymi plikami, których w jednym HTML by
zabrakło. Storybook (`pnpm storybook`) zostaje tylko jako narzędzie lokalne: działa na vite, bez podmiany tekstur
z `scripts/nightland/textures`, więc nie jest budowany do `dist` ani publikowany.

Naruszenia, które psują build:

| Rodzaj | Kiedy |
|---|---|
| Zasób z gry | Plik ma te same bajty albo te same piksele (np. po przekodowaniu PNG → WebP) co dowolny obraz z paczek `mc-assets`, `minecraft-renderer`, `minecraft-inventory`, `@dimaka/interface`, albo jest jednym z plików upstreamu z listy [`scripts/nightland/data/forbiddenAssetHashes.json`](../scripts/nightland/data/forbiddenAssetHashes.json) (panoramy, font Mojangles, dźwięk kliknięcia itd.). Zwykły wpis w manifeście tego nie zmienia (wyjątek: `notFromGame`, niżej). Obrazy jednolite (jeden kolor, np. całkiem przezroczyste) nie liczą się jako grafika gry: nie ma w nich nic do skopiowania. |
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

`notFromGame` (opcjonalne) jest dla pliku cudzej biblioteki, który leży też w jednej z paczek z grafiką gry, więc audyt
uznałby go za zasób z gry. Wpisuje się tam, skąd plik naprawdę pochodzi i jak to sprawdzono. Jedyny taki wpis to font ikon
lil-gui w `threeWorker.js` renderera (glify: rozwijanie, folder, ptaszek; sprawdzone fontTools).

`assets-manifest.json` dołącza (`"include"`) manifest tekstur [`assets/open/manifest.json`](../assets/open/manifest.json),
który generuje skrypt tekstur (niżej).

Wpisy, których nie ma już w buildzie, audyt wypisuje jako ostrzeżenie (nie błąd), żeby manifest nie puchł.

## Tekstury

Tekstury bloków, przedmiotów, mobów, okien ekwipunku, efektów i nieba pochodzą z otwartych paczek albo są rysowane
kodem. Są w [`assets/open/`](../assets/open/README.md) razem z tabelą pokrycia i atrybucją każdego pliku.

Źródła, w tej kolejności:

1. **Pixel Perfection Community Edition** (PPCE), CC BY-SA 4.0, XSSheep i społeczność. Paczka dla 1.16, więc ma
   ścieżki gry: tekstura jest brana spod swojej ścieżki albo spod starszej nazwy (np. `short_grass` ← `grass`,
   `wool_colored_silver` ← `light_gray_wool`, zbroje `entity/equipment/humanoid/*` ← `models/armor/*_layer_1`).
2. **VoxeLibre**, domyślnie CC BY-SA 3.0 (wyjątki z jego LEGAL.md: glazurowana terakota, wiśnia, blok węgla drzewnego
   CC BY-SA 4.0; ozdoby zbroi CC BY 4.0). Szukane po nazwie (inna struktura plików).
3. **Wygenerowane** kodem (`scripts/nightland/textures/procedural.mjs`), CC0: wzór i kolor z nazwy (kamienie, deski,
   rudy, wełna, rośliny, ikony narzędzi itd.). Okna ekwipunku mają sloty w miejscach z rejestru `minecraft-inventory`.
   Warianty mobów, których PPCE nie ma (np. kolorowe wilki, miedziane skrzynie), są przekolorowanym wariantem
   podstawowym z PPCE (dalej CC BY-SA 4.0).

Tekstura z paczki jest **odrzucana**, gdy jest kopią tekstury gry o tej samej nazwie: identyczne piksele albo ponad 30%
takich samych widocznych pikseli. PPCE ma ich kilkadziesiąt, np. część ikon efektów, słońce i księżyc. Tekstury mobów
i okien muszą też pasować do dzisiejszego układu UV gry: mob z PPCE musi wypełniać co najmniej 75% części, które
wypełnia tekstura gry. Odrzucone wypisuje [`assets/open/rejected.json`](../assets/open/rejected.json). Piksele gry są
tylko porównywane, nigdy kopiowane.

Celowo puste: logo gry (`gui/title/minecraft.png`) i gotowe obrazki mobów z `minecraft-inventory`.

Jak to trafia do buildu:

- loader rspack [`replaceLoader.cjs`](../scripts/nightland/textures/replaceLoader.cjs) podmienia w paczkach
  `mc-assets`, `minecraft-renderer` i `minecraft-inventory` każdy obraz gry: importowane PNG i adresy `data:` w modułach.
  Rozpoznaje je po SHA-256 bajtów (`assets/open/replacements.json`). Podmiana jest przed bundlowaniem, więc nazwy plików
  z hashem i cache service workera odpowiadają nowej treści;
- `threeWorker.js` renderera jest kopiowany, nie bundlowany: obrazy w nim podmienia `rsbuild.config.ts` po skopiowaniu;
- `dist/textures/entity` (tekstury mobów ładowane w trakcie gry) to pliki z `assets/open` według
  `assets/open/entity-files.json`.

Gdy aktualizacja paczek wniesie nowe obrazy gry, audyt je zgłosi. Wtedy:

```sh
pnpm textures:generate --from-dist dist   # dopisuje każdy obraz gry, który jeszcze jest w buildzie
pnpm test:textures
pnpm build && pnpm audit:assets
```

Generator sam pobiera paczki (git, przypięte commity) do `.cache/nightland-packs/`. Można też podać `--ppce <katalog>`
i `--voxelibre <katalog>`. `--dry` tylko wypisuje, skąd co by wziął.

Podgląd bez serwera: `pnpm build && pnpm serve-dist`, potem `http://localhost:3000/?demo=1`. Za planszą startową
pojawia się wtedy siatka bloków.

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

## Teksty

Build nie zawiera pliku tłumaczeń gry (`language.json` z `minecraft-data`): `scripts/makeOptimizedMcData.mjs` zapisuje
dla każdej wersji pusty obiekt. Upstreamowy przełącznik `SKIP_MC_DATA_LANGUAGE` nie działał (skrypt zapisywał pełne dane
przed podmianą), co przy okazji zmniejszyło dane gry w buildzie z 7,3 do 2,9 MB.

Gdy serwer wysyła tekst z kluczem (`{"translate": "death.attack.player", "with": [...]}`), `formatMessage`
(`src/chatUtils.ts`) szuka po kolei:

1. własnych polskich tekstów: `src/nightland/lang/serverTexts.ts` (czat, gracze, śmierci, rozłączenia, błędy poleceń,
   tytuły okien, wyniki częstych poleceń) i `src/nightland/lang/game.ts` (przyciski okien serwera);
2. nazw z rejestru dla `item.minecraft.*`, `block.minecraft.*`, `entity.minecraft.*`, `effect.minecraft.*`,
   `enchantment.minecraft.*`, `biome.minecraft.*` (z `minecraft-data`, po angielsku; nieznany identyfikator jest
   rozpisywany, np. `Spruce trapdoor`) oraz tytułów osiągnięć z identyfikatora;
3. tekstu zastępczego z komponentu (`fallback`);
4. samego klucza **z argumentami**, np. `plugin.error [gracz, 42]`, żeby żaden komunikat serwera nie zniknął.

Teksty obsługują `%s`, numerowane `%1$s` (polski szyk bywa inny niż w kluczu) i `%%`. Te same teksty dostaje mineflayer
jako dane języka wersji (`src/shims/minecraftData.ts`), więc wiadomości w postaci zwykłego tekstu też są po polsku.

Nowy klucz: dopisz go do `serverTexts.ts`, z tymi samymi numerami argumentów co w kluczu gry.


Usunięte: panoramy ekranu tytułowego, tło ładowania, napis „Java Edition”, `gui.png`, tekstury pękania bloków
z `assets/`, logo upstreamu (zastąpione tymczasową ikoną NightLand), teksty powitalne (splash). Trójwymiarowe tło menu
renderera jest wyłączone: ekrany NightLand mają własne tło.

Mapy źródeł w buildzie produkcyjnym nie zawierają treści źródeł (`nosources-source-map`): śledzenie błędów dalej
wskazuje pliki i linie, a mapy nie powielają każdego modułu, także obrazków z zależności, które nie trafiły do kodu.
