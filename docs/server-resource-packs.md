# Server resource packs in the browser client

The client handles server resource packs like the official 1.20.3+ client: several packs at once (by UUID), adding and removing them in the configuration phase and during the game, SHA-1 checks and the same answers to the server. Code: `src/nightland/resourcePacks/`.

## What happens after the server sends a pack

1. The URL has to start with `http://` or `https://`. Any other URL → `INVALID_URL`.
2. The question to the player (the setting **Paczki zasobów serwera**, server resource packs):
   - **Pytaj** (ask) – shows a window with the server's text (`resource-pack-prompt`), the source and whether the pack is required;
   - **Zawsze pobieraj** (always download) – no question;
   - **Nigdy** (never) – declines without asking (`DECLINED`), but still asks about a required pack.

   The answer is remembered, as in the official client. The player changes it in the settings. Declining a required pack disconnects the player. If the server kicks the player by itself within 1.5 s, the player sees the server's message.
3. After accepting, the client sends `ACCEPTED`, then gets the pack. It looks in the browser storage first (IndexedDB, key = SHA-1). If the pack is not there, it downloads it directly, and through the `/rp` proxy (below) when CORS blocks that. When the server gave a SHA-1 and the checksum does not match → `FAILED_DOWNLOAD`. With a matching checksum → `DOWNLOADED`.
4. The client waits until all packs are downloaded and rebuilds the textures once. It sends `SUCCESSFULLY_LOADED`, and `FAILED_RELOAD` for a pack that cannot be used (e.g. no `pack.mcmeta`). A pack sent later is applied on top.
5. A pack that is removed or replaced before it was applied gets `DISCARDED`.

When the server disconnects the player after a failed download, the disconnect screen shows the server's message and, under it, the reason on the client's side (e.g. missing CORS headers, a SHA-1 mismatch).

## Purpur configuration (server.properties)

```properties
resource-pack=https://files.example.com/packs/nightland-1.0.zip
resource-pack-sha1=<the 40 characters of sha1sum of the pack>
require-resource-pack=true
resource-pack-prompt={"text":"Paczka NightLand: nowe tekstury","color":"gold"}
```

- **Always give the SHA-1** (`sha1sum nightland-1.0.zip`). Without it the client does not check the pack and does not store it in the browser, so it downloads the pack on every join.
- When the pack changes, change the file **and** the SHA-1, ideally also the file name. Then the browser does not serve the old version from its HTTP cache.
- Client limit: 250 MB per pack, as in the official client.

## CORS: headers on the server that hosts the pack

The official client downloads a pack without restrictions. A page in a browser may read a file of another domain only if that domain allows it with the `Access-Control-Allow-Origin` header. Without it the download fails, and the browser does not tell why.

A pack on your own server with nginx:

```nginx
location /packs/ {
    # the client's site; "*" works too, the pack is public
    add_header Access-Control-Allow-Origin "https://graj.nightland.pl" always;
}
```

A plain `GET` without cookies or custom headers is enough. The browser sends no `OPTIONS` request for it, and `Content-Length` (the progress bar) is readable without extra headers.

Check:

```sh
curl -sI -H 'Origin: https://graj.nightland.pl' https://files.example.com/packs/nightland-1.0.zip | grep -i access-control
```

### https page, http pack

The page runs on `https://`, so the browser does not download a pack from an `http://` URL (mixed content). The client then goes to the `/rp` proxy right away. The proxy downloads it only with `RESOURCE_PACK_ALLOW_HTTP=true`. An `https://` URL is better.

## Download through the proxy (`/rp`) – when the headers cannot be added

If the pack is on a hosting where headers cannot be set, the NightLand proxy can download it for the client:

```env
RESOURCE_PACK_ALLOWED_HOSTS=files.example.com,cdn.example.net
RESOURCE_PACK_ALLOW_HTTP=false
RESOURCE_PACK_MAX_MB=250
RESOURCE_PACK_RATE_PER_MIN=10
```

- The proxy downloads only from the hosts on the list, also after redirects (at most 3). It accepts only `https` (`http` with `RESOURCE_PACK_ALLOW_HTTP`) and rejects URLs with a user name or a password. So it cannot be used to reach anything else.
- An empty list disables `/rp` (404 response). The client then tells the player that the host of the pack does not allow downloads from a browser.
- Limits per player IP: one download at a time and `RESOURCE_PACK_RATE_PER_MIN` per minute.
- The proxy neither checks nor stores anything. The client checks the SHA-1 anyway.
- The `/rp` URL the client uses: `server.resourcePackProxyUrl` in `config.json` (variable `RESOURCE_PACK_PROXY_URL`, `/rp` by default, `off` disables it).

The client first tries to download the pack directly, and after a CORS block through `/rp`. A host without CORS therefore gets two requests: the browser rejects the answer to the first one, the proxy sends the second.

## Browser storage

- IndexedDB `nightland-resource-packs`, the key is the SHA-1. Every entry is checked again when it is read, a damaged one is removed.
- Up to 512 MB and 8 packs. The least recently used go first.
- Settings → **Zapisane paczki zasobów** (stored resource packs) → **Wyczyść** (clear).
- When IndexedDB is not available (e.g. private mode in some browsers), the pack is downloaded on every join.

## Tests

- `src/nightland/resourcePacks/*.test.ts` (vitest): SHA-1, cache, download with the fallback and the proxy's messages, and the whole state machine: statuses, question, order, removal, replacement, errors when applying.
- `e2e/nightland.spec.ts` (Playwright): a pack in the configuration phase with the server's text, a check of the texture in the renderer, joining again from the browser storage without a question and without a download, a host without CORS through `/rp`, a wrong SHA-1, declining a required pack. Stand-in server: `scripts/nightland/testResourcePacks.mjs`.
