# NightLand: klient przeglądarkowy — autorzy i licencje

Nieoficjalny klient przeglądarkowy serwera NightLand (nightland.pl), kompatybilny z Minecraft: Java Edition.

NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.

Klient nie zawiera żadnych grafik, fontów, dźwięków ani tekstów z gry. Wszystkie zasoby w buildzie są wymienione
(z sumą SHA-256, źródłem i licencją) w pliku `assets-manifest.json`, a build sprawdza to automatycznie
(`docs/zasoby.md`).

## Kod

- **minecraft-web-client** — zardoy i współtwórcy, wywodzi się z prismarine-web-client (PrismarineJS), licencja MIT
  („Copyright (c) 2020 PrismarineJS”), https://github.com/zardoy/minecraft-web-client. Ten klient jest jego forkiem;
  oryginalny plik `LICENSE` jest zachowany.
- **NightLand** — zmiany w tym forku, licencja MIT: https://github.com/0zelot/minecraft-web-client
- Biblioteki npm (mineflayer, minecraft-protocol, prismarine-*, three.js, React i inne) — licencje w ich paczkach;
  licencje kodu dołączonego do buildu są w plikach `*.LICENSE.txt` obok skryptów.

## Dane gry

Bez grafik, dźwięków i tekstów gry (te są podmieniane albo pomijane przy buildzie):

- **minecraft-data** 3.117 — PrismarineJS, MIT: protokół, rejestry bloków, przedmiotów i mobów, kształty kolizji.
  Plik tłumaczeń gry (`language.json`) nie trafia do buildu.
- **mc-assets** 0.2.91 — zardoy, MIT: modele bloków i przedmiotów (JSON) i mapy tekstur. Obrazy tej paczki są w buildzie
  zastępowane teksturami z `assets/open`.
- **minecraft-renderer** 0.1.157 i **minecraft-inventory** 0.1.47 — zardoy, MIT: renderer świata i okna ekwipunku.
  Ich obrazy są zastępowane tak samo.

## Fonty

| Font | Autor | Licencja | Źródło |
|---|---|---|---|
| Departure Mono 1.500 (font gry, podzbiór: łacina z polskimi znakami) | Helena Zhang | SIL Open Font License 1.1 (`assets/fonts/DepartureMono-OFL.txt`) | https://github.com/rektdeckard/departure-mono |
| pixelarticons (ikony) | Gerrit Halfmann | MIT | https://github.com/halfmage/pixelarticons |
| lil-gui (ikony panelu debugowania) | George Michael Brower | MIT | https://github.com/georgealways/lil-gui |

Interfejs NightLand używa fontów systemowych.

## Grafiki

| Co | Autor | Licencja |
|---|---|---|
| Ikona strony (tymczasowa), grafiki okna książki, ikony przycisków pada | NightLand | CC0 1.0 |

## Tekstury gry

Tekstury bloków, przedmiotów, mobów i interfejsu gry pochodzą z dwóch otwartych paczek, a brakujące są rysowane kodem.
Źródło i licencję każdego pliku podaje `assets/open/index.json`, a każdego kafelka atlasu `assets/open/atlas-parts/`.
Pokrycie: `assets/open/README.md`.

| Źródło | Autorzy | Licencja |
|---|---|---|
| [Pixel Perfection Community Edition](https://github.com/Athemis/PixelPerfectionCE) (commit 28e38cab) | XSSheep (Pixel Perfection); StonePendant, freejusticehere, Stingraych, Nova_Wostra, lazerl0rd, Athemis (Community Edition) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| [VoxeLibre](https://github.com/VoxeLibre/VoxeLibre) (commit 4492ce6f) | współtwórcy VoxeLibre, w większości na podstawie Pixel Perfection (XSSheep) | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/); glazurowana terakota (MysticTempest), wiśnia (Nova_Wostra, EmoryNB, Wbjitscool), blok węgla drzewnego (blitzdoughnuts): CC BY-SA 4.0; ozdoby zbroi (Aeonix_Aeon): [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Tekstury wygenerowane kodem (`scripts/nightland/textures/procedural.mjs`) | NightLand | CC0 1.0 |

Zmiany: zmiana rozmiaru, pierwsza klatka animacji, ułożenie w atlasy, pokolorowanie jaj spawnu i niektórych wariantów
mobów. Atlasy (pliki złożone z wielu tekstur) są udostępniane na licencji CC BY-SA 4.0.

## Dźwięki

Klient nie ma własnych dźwięków. Gra jest cicha, chyba że paczka zasobów serwera zawiera dźwięki
(`assets/<przestrzeń>/sounds.json` i pliki `.ogg`) albo serwer wysyła dźwięki jako adresy URL.

## Teksty

Teksty interfejsu i komunikatów, które wysyła serwer (czat, wejścia i wyjścia graczy, śmierci, powody rozłączenia,
błędy poleceń, tytuły okien), napisano dla NightLand po polsku (`src/nightland/lang`). Build nie zawiera pliku tłumaczeń
gry. Nazwy przedmiotów, bloków, mobów i efektów pochodzą z danych `minecraft-data` (MIT) i są po angielsku.
