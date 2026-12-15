# NightLand Web Client

Browser client of the [NightLand](https://nightland.pl) server: open [graj.nightland.pl](https://graj.nightland.pl), type a nick, press **Graj**, and play. Nothing to install. The client speaks the Java Edition protocol and connects to one server only, through its own WebSocket proxy.

It is a fork of [zardoy/minecraft-web-client](https://github.com/zardoy/minecraft-web-client) (MIT). The interface is in Polish, the code and the documentation are in English.

> NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.

### What is different from upstream

- **One server.** The address, port and game version come from the configuration (`MC_SERVER_HOST`, `MC_SERVER_PORT`, `MC_VERSION`). There is no server list, no proxy choice and no singleplayer. The start screen asks only for a nick, which is kept in `localStorage`.
- **Own WebSocket to TCP proxy** ([`proxy/`](./proxy)). It connects only to the configured server, so it can't be used as an open relay. It passes the player's address to the server with the PROXY protocol (v2 or v1) and limits connections per IP.
- **No Mojang or Microsoft assets.** Textures come from open packs (Pixel Perfection CE, VoxeLibre) and from code, the font is under the OFL, and the game texts were written for this client. Custom textures and sounds come from the server's resource pack. An asset audit runs at the end of every build and fails it on any game asset, Mojang host or unlisted file ([docs/assets.md](./docs/assets.md)).
- **Server dialogs** (1.21.6+): every dialog type, input and action, used by the server's login plugin ([docs/server-dialogs.md](./docs/server-dialogs.md)).
- **Server resource packs**: several packs at once, SHA-1 checks, an IndexedDB cache, and the real statuses sent back to the server ([docs/server-resource-packs.md](./docs/server-resource-packs.md)).
- **Offline authentication only.** Players log in with the server's own login plugin (a dialog, with `/login` as the fallback).
- **Removed:** telemetry, ads, upstream links, client mods, singleplayer and the integrated server.
- **Errors and warnings are never hidden.** Kick reasons, connection errors and pack failures sent by the server are shown to the player.

### Deployment

`docker compose` runs nginx with the client and the WebSocket proxy, with optional certbot (Let's Encrypt) and HAProxy (PROXY protocol for Java players, so Purpur can require it from everyone).

```sh
cp .env.example .env    # the server, the domain, the limits
docker compose up -d --build
```

The whole setup, with the Purpur settings and TLS, is in [docs/deployment.md](./docs/deployment.md).

### Development

Node.js 22 and pnpm (`corepack enable`).

```sh
pnpm install
cp .env.example .env    # then empty ALLOWED_ORIGINS, so http://localhost:3000 may connect
node scripts/nightland/testGameServer.mjs --port 25566 &   # a stand-in server on MC_BACKEND_PORT (or your own Purpur)
pnpm start              # the client on http://localhost:3000 and the proxy on :8080
```

The stand-in server kicks a player after joining; a nick starting with `Play_` spawns in an empty world instead.

- `pnpm build`: the production build in `dist/`, with the asset audit
- `pnpm test-unit`, `pnpm test:proxy`, `pnpm test:assets-audit`, `pnpm test:textures`: unit tests
- `pnpm build && pnpm test:e2e`: browser tests; Playwright starts a stand-in game server, the proxy and `dist/` itself
- `pnpm lint`, `pnpm exec tsc --noEmit`

[CONTRIBUTING.md](./CONTRIBUTING.md) and [TECH.md](./TECH.md) describe the upstream code base: the renderer, mineflayer, the UI and debugging in the browser console.

### Documentation

- [docs/deployment.md](./docs/deployment.md): Docker, nginx, the proxy, TLS, HAProxy and Purpur
- [docs/assets.md](./docs/assets.md): where every asset comes from, the audit, the textures and the game texts
- [docs/server-dialogs.md](./docs/server-dialogs.md): server dialogs and the `?dialogPreview` page
- [docs/server-resource-packs.md](./docs/server-resource-packs.md): server resource packs and the `/rp` download proxy

### Credits and license

The code is under the [MIT license](./LICENSE), like upstream. [CREDITS.md](./CREDITS.md) lists every author and the license of every asset in the build. The NightLand name, logo, background and favicon belong to NightLand and are not covered by the MIT license.

Upstream credits go to [zardoy](https://github.com/zardoy) and the contributors of minecraft-web-client, and to the [PrismarineJS](https://github.com/PrismarineJS) projects it is built on.
