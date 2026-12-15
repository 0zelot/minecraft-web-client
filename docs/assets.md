# Client assets: where they come from and how it is checked

Rule: the built client has no graphics, fonts, sounds or texts of the game or of Mojang/Microsoft.
Every image, font and sound that ends up in `dist` has a known source and an open license, recorded in
[`assets-manifest.json`](../assets-manifest.json). The audit `scripts/nightland/auditAssets.mjs` enforces it.

## Audit

The audit runs by itself at the end of every `pnpm build` (`onAfterBuild` in `rsbuild.config.ts`): a single violation
ends the build with exit code 1. There is no switch to skip it. CI
([`.github/workflows/ci.yml`](../.github/workflows/ci.yml)) does the same: build with the audit, tsc, lint, unit tests,
tests of the audit, the textures and the proxy, and the e2e tests in Chromium, on every push to `nightland` and every pull
request.

```sh
pnpm build                   # build + audit
pnpm audit:assets            # audit of an existing dist only; exit code 1 on any violation
pnpm audit:assets --all      # the full list instead of the first 25 of each group
pnpm audit:assets --missing missing.json   # skeleton entries for the assets that are not in the manifest
pnpm test:assets-audit       # tests of the audit itself
```

The audit goes through every file in `dist`:

- images, fonts and sounds, recognised by their extension and by their first bytes (renaming a file does not help);
- in text files (JS, CSS, HTML, JSON, source maps): `data:` URLs (base64 and percent-encoded, e.g. SVG) and bare base64
  strings that decode to an image, a font or a sound;
- compressed gzip+base64 blocks (the `minecraft-data` data is packed like that), also as element content
  (`<script>H4sI…</script>`): they are unpacked and their content is checked the same way.

The upstream single file build (`SINGLE_FILE_BUILD`) is disabled: rsbuild stops with an error. It was meant for offline
singleplayer, which is gone, and the game font and the mob textures are separate files that one HTML file would miss.
Storybook (`pnpm storybook`) stays as a local tool only: it runs on vite, without the texture replacement of
`scripts/nightland/textures`, so it is not built into `dist` and not published.

Violations that fail the build:

| Kind | When |
|---|---|
| Asset of the game | The file has the same bytes or the same pixels (e.g. after re-encoding PNG → WebP) as any image of the packages `mc-assets`, `minecraft-renderer`, `minecraft-inventory`, `@dimaka/interface`, or it is one of the upstream files listed in [`scripts/nightland/data/forbiddenAssetHashes.json`](../scripts/nightland/data/forbiddenAssetHashes.json) (panoramas, the Mojangles font, the click sound etc.). A plain manifest entry does not change that (exception: `notFromGame`, below). Flat images (one colour, e.g. fully transparent) do not count as game graphics: there is nothing in them to copy. |
| Asset not in the manifest | An image/font/sound whose SHA-256 is not in `assets-manifest.json`. |
| Address of Mojang servers | The code contains `resources.download.minecraft.net`, `piston-data.mojang.com`, `piston-meta.mojang.com`, `launchermeta.mojang.com` or `launcher.mojang.com`. |
| Text of the game | Distinctive sentences of the game's translation file, splash texts or title screen. |
| Manifest error | An entry without `sha256`, `name`, `source`, `author`, `license`, or with a license that is not on the list. |

Allowed licenses: `CC0-1.0`, `CC-BY-3.0`, `CC-BY-4.0`, `CC-BY-SA-3.0`, `CC-BY-SA-4.0`, `OFL-1.1`, `MIT`,
`Apache-2.0` and `LicenseRef-NightLand` (graphics of the NightLand server itself).

`textures.minecraft.net` is not forbidden: the player skins that the server sends come from there during the game (data of
the players, not assets of the client).

## Manifest

```json
{
  "sha256": "…64 hex characters…",
  "name": "what it is",
  "source": "where from (repository URL, npm package with its version or a file of this repository)",
  "author": "author",
  "license": "CC-BY-SA-4.0",
  "parts": "assets/open/…/ATTRIBUTION.json"
}
```

`parts` is optional: for atlases and other files made of many textures it points to the file with the attribution of
every part. An entry is about exact bytes, so `sha256` has to be updated when the file changes.

`notFromGame` (optional) is for a file of a third-party library that is also in one of the packages with game graphics,
so the audit would take it for an asset of the game. It says where the file really comes from and how that was checked.
The only such entry is the lil-gui icon font in the renderer's `threeWorker.js` (glyphs: dropdown, folder, check mark;
checked with fontTools).

`assets-manifest.json` includes (`"include"`) the texture manifest [`assets/open/manifest.json`](../assets/open/manifest.json),
which the texture script generates (below).

Entries that are no longer in the build are reported as a warning (not an error), so the manifest does not grow stale.

## NightLand graphics

The favicon (`assets/favicon.png`), the text logo (`assets/nightland/logo_text.png`) and the background
(`assets/nightland/background.webp`) are the files of nightland.pl, used with the permission of the server's owner
(`LicenseRef-NightLand`). They are stored in the repository: the site's build changes its file URLs, so the client never
links to them. `src/nightland/brand.ts` sets the logo and the background as the CSS variables `--nl-logo-image` and
`--nl-background-image`.

## Textures

The textures of blocks, items, mobs, inventory windows, effects and the sky come from open packs or are drawn by code.
They are in [`assets/open/`](../assets/open/README.md), with a coverage table and the attribution of every file.

Sources, in this order:

1. **Pixel Perfection Community Edition** (PPCE), CC BY-SA 4.0, XSSheep and the community. A pack for 1.16, so it uses
   the game's paths: a texture is taken from its own path or from an older name (e.g. `short_grass` ← `grass`,
   `wool_colored_silver` ← `light_gray_wool`, armour `entity/equipment/humanoid/*` ← `models/armor/*_layer_1`).
2. **VoxeLibre**, CC BY-SA 3.0 by default (exceptions from its LEGAL.md: glazed terracotta, cherry, charcoal block
   CC BY-SA 4.0; armour trims CC BY 4.0). Looked up by name (another file structure).
3. **Generated** by code (`scripts/nightland/textures/procedural.mjs`), CC0: pattern and colour from the name (stones,
   planks, ores, wool, plants, tool icons etc.). Inventory windows have their slots where the `minecraft-inventory`
   registry puts them. Mob variants that PPCE does not have (e.g. coloured wolves, copper chests) are recoloured from the
   base PPCE variant (still CC BY-SA 4.0).

A pack texture is **rejected** when it is a copy of the game texture of the same name: identical pixels or more than 30%
of the visible pixels equal. PPCE has a few dozen of those, e.g. some effect icons, the sun and the moon. Mob and window
textures also have to fit the game's current UV layout: a PPCE mob has to fill at least 75% of the parts that the game
texture fills. [`assets/open/rejected.json`](../assets/open/rejected.json) lists what was rejected. The pixels of the game
are only compared, never copied.

Empty on purpose: the game logo (`gui/title/minecraft.png`) and the ready-made mob pictures of `minecraft-inventory`.

How it gets into the build:

- the rspack loader [`replaceLoader.cjs`](../scripts/nightland/textures/replaceLoader.cjs) replaces every game image in the
  packages `mc-assets`, `minecraft-renderer` and `minecraft-inventory`: imported PNGs and `data:` URLs in modules. It
  recognises them by the SHA-256 of their bytes (`assets/open/replacements.json`). The replacement happens before
  bundling, so the hashed file names and the service worker cache match the new content;
- the renderer's `threeWorker.js` is copied, not bundled: `rsbuild.config.ts` replaces the images in it after copying;
- `dist/textures/entity` (mob textures loaded during the game) are the files of `assets/open` listed in
  `assets/open/entity-files.json`.

When an update of the packages brings new game images, the audit reports them. Then:

```sh
pnpm textures:generate --from-dist dist   # adds every game image that is still in the build
pnpm test:textures
pnpm build && pnpm audit:assets
```

The generator downloads the packs by itself (git, pinned commits) into `.cache/nightland-packs/`. `--ppce <dir>` and
`--voxelibre <dir>` point to local copies instead. `--dry` only prints where each texture would come from.

Preview without a server: `pnpm build && pnpm serve-dist`, then `http://localhost:3000/?demo=1`. A grid of blocks shows up
behind the start screen.

## Fonts

The game font (chat, HUD, inventory, sign text): **Departure Mono** 1.500, Helena Zhang, SIL OFL 1.1
(`assets/fonts/DepartureMono.woff2`, license next to it). It is a subset: Latin with Polish letters and basic punctuation,
8 KB. `src/nightland/fonts.ts` registers it as `NightLand Pixel`, and also as `mojangles` and `minecraft`, the names the
renderer code asks for (signs, player names). These are only CSS names: the file is the same.

The NightLand screens (start, connection states, server dialogs) use system fonts.

## Sounds

The client contains no sounds. The names of the sound events come from the protocol data (`minecraft-data`), and the game
takes the files only from the server's resource pack:

- `assets/<namespace>/sounds.json` in every namespace of the pack (e.g. `minecraft`, `nightland`), in the usual format
  (entries as strings or objects with `name`, `volume`, `weight`, `attenuation_distance`, `type: "event"`);
- the files `assets/<namespace>/sounds/<path>.ogg`;
- sounds given as an `https://…` address (extension: `timeout` in ms).

Without such a pack the game is silent. The scripts that downloaded the game's sounds from Mojang's servers
(`prepareSounds.mjs`, `embeddedSounds.mjs`, `downloadSoundsMap.mjs`, `uploadSound*.ts`) and the click sound were removed.

## Game texts

The build has no translation file of the game (`language.json` of `minecraft-data`): `scripts/makeOptimizedMcData.mjs`
writes an empty object for every version. The upstream switch `SKIP_MC_DATA_LANGUAGE` did not work (the script stored the
full data before the replacement); fixing it also shrank the game data in the build from 7.3 to 2.9 MB.

When the server sends a text by key (`{"translate": "death.attack.player", "with": [...]}`), `formatMessage`
(`src/chatUtils.ts`) looks for, in order:

1. our own Polish texts: `src/nightland/lang/serverTexts.ts` (chat, players, deaths, disconnects, command errors, window
   titles, results of common commands) and `src/nightland/lang/game.ts` (buttons of server dialogs);
2. registry names for `item.minecraft.*`, `block.minecraft.*`, `entity.minecraft.*`, `effect.minecraft.*`,
   `enchantment.minecraft.*`, `biome.minecraft.*` (from `minecraft-data`, in English; an unknown id is spelled out, e.g.
   `Spruce trapdoor`) and advancement titles from their id;
3. the fallback text of the component (`fallback`);
4. the key itself **with its arguments**, e.g. `plugin.error [player, 42]`, so that no message of the server disappears.

The texts support `%s`, numbered `%1$s` (the Polish word order can differ from the key's) and `%%`. mineflayer gets the same
texts as the language data of the version (`src/shims/minecraftData.ts`), so messages in plain text form are Polish too.

A new key: add it to `serverTexts.ts`, with the same argument numbers as the game's key.

## Removed

The title screen panoramas, the loading background, the "Java Edition" text, `gui.png`, the block breaking textures of
`assets/`, the upstream logo (replaced by the NightLand favicon) and the splash texts. The renderer's 3D menu background is
disabled: the NightLand screens have their own background.

Source maps of the production build contain no source content (`nosources-source-map`): error tracking still points to
files and lines, and the maps do not duplicate every module, including images of dependencies that did not end up in the
code.
