# Otwarte tekstury klienta NightLand

Wygenerowane przez `node scripts/nightland/textures/generate.mjs`. Nie edytuj ręcznie, opis jest w `docs/zasoby.md`.

Każda tekstura gry, którą klient pokazuje, ma tu zamiennik z jednego z trzech źródeł:

- **PPCE**: [Pixel Perfection Community Edition](https://github.com/Athemis/PixelPerfectionCE) (commit `28e38cab`), CC-BY-SA-4.0, XSSheep; StonePendant, freejusticehere, Stingraych, Nova_Wostra, lazerl0rd, Athemis (Community Edition);
- **VoxeLibre**: [VoxeLibre](https://github.com/VoxeLibre/VoxeLibre) (commit `4492ce6f`), domyślnie CC-BY-SA-3.0; wyjątki według LEGAL.md VoxeLibre są zapisane przy plikach;
- **wygenerowane**: rysowane kodem (`scripts/nightland/textures/procedural.mjs`), CC0-1.0.

Atlasy (`textures/*Atlas*.png`) są składane kafelek po kafelku. Jako całość mają licencję CC-BY-SA-4.0. Źródło każdego kafelka podaje `atlas-parts/<atlas>.json`.

| Rodzaj | PPCE | VoxeLibre | wygenerowane |
| --- | ---: | ---: | ---: |
| Atlas `blocksAnimationsAtlas` | 59 | 4 | 11 |
| Atlas `blocksAtlasLatest` | 1004 | 83 | 650 |
| Atlas `blocksAtlasLegacy` | 397 | 1 | 30 |
| Atlas `itemsAtlasLatest` | 689 | 96 | 350 |
| Atlas `itemsAtlasLegacy` | 344 | 6 | 29 |
| Moby i byty (pliki) | 461 | 19 | 375 |
| Arkusze interfejsu | 5 | 0 | 0 |
| Niebo i pogoda | 1 | 0 | 2 |
| Okna ekwipunku | 19 | 0 | 2 |
| Elementy okien | 0 | 0 | 21 |
| Logo gry (puste) | 0 | 0 | 1 |
| Ikony efektów | 28 | 0 | 5 |
| Przedmioty (pliki) | 5 | 0 | 0 |
| Podglądy mobów (puste) | 0 | 0 | 3 |
| Bloki (pliki) | 10 | 0 | 0 |
| Tło edytora tabliczek | 1 | 0 | 0 |
| **Razem** | **3023** | **209** | **1479** |

Generator pominął 148 tekstur z paczek, które były kopiami tekstur gry (ponad 30% takich samych pikseli), i 1139 o innym układzie UV albo innych proporcjach. Pełna lista jest w `rejected.json`.

Zmiany względem paczek: zmiana rozmiaru (najbliższy sąsiad), pierwsza klatka animacji, ułożenie w atlasy, pokolorowanie jaj spawnu i wariantów mobów (np. wilk w innym kolorze zrobiony ze zwykłego wilka z PPCE).
