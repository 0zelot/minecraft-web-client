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

## Dźwięki

Klient nie ma własnych dźwięków. Gra jest cicha, chyba że paczka zasobów serwera zawiera dźwięki
(`assets/<przestrzeń>/sounds.json` i pliki `.ogg`) albo serwer wysyła dźwięki jako adresy URL.

## Teksty

Teksty interfejsu napisano dla NightLand po polsku (`src/nightland/lang`).
