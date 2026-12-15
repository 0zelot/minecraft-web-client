# Deployment

The client is a static site plus a small WebSocket proxy. Production layout, on one Linux machine next to Purpur:

```
player's browser ──https──▶ nginx (web) ── /ws, /rp ──▶ WebSocket proxy (ws-proxy) ──PROXY v2──▶ Purpur 127.0.0.1:25566
                            graj.nightland.pl              127.0.0.1:8080
Java player ──────────────▶ HAProxy :25565 (optional) ─────────────────────────────────PROXY v2──▶ Purpur 127.0.0.1:25566
```

- **web** (`Dockerfile`): nginx with the built client. It serves the site over HTTPS, forwards `/ws` (the game connection)
  and `/rp` (resource pack downloads) to the proxy on 127.0.0.1, with the player's address in `X-Real-IP`. On every start
  it writes the client's `config.json` from `.env`, so a change of server, port or version needs a restart, not a rebuild.
- **ws-proxy** (`proxy/Dockerfile`): connects only to the one game server of `.env`, sends a PROXY protocol header with the
  player's address, limits connections per IP. It trusts `X-Real-IP` only on connections from 127.0.0.1/::1, which is
  why both run with the host's network.
- **haproxy** (optional, `--profile haproxy`): Java players' entrance when Purpur runs with the PROXY protocol on.
- **certbot** (optional, `--profile letsencrypt`): Let's Encrypt certificates for `SERVER_NAME`.

Requirements: Linux with Docker Engine and the compose plugin, DNS `graj.nightland.pl` → this machine, ports 80 and 443
open (and 25565 with HAProxy).

## 1. Configure

```sh
cp .env.example .env
```

Set at least `MC_VERSION`, `MC_SERVER_HOST`, `MC_SERVER_PORT`, `SERVER_NAME` and `ALLOWED_ORIGINS`, and where the proxy
reaches Purpur (`MC_BACKEND_HOST`, `MC_BACKEND_PORT`). Every variable is described in `.env.example`.

`MC_SERVER_HOST:MC_SERVER_PORT` is what the client writes into the handshake (the address players know).
`MC_BACKEND_HOST:MC_BACKEND_PORT` is where the proxy really connects; leave them empty to use the former. Nothing a
browser sends can change the target: the proxy is not an open relay.

## 2. Purpur and the PROXY protocol

The proxy sends every player's real address in a PROXY protocol v2 header. Purpur reads it with, in
`config/paper-global.yml`:

```yaml
proxies:
  proxy-protocol: true
```

With that on, Purpur accepts **only** connections that start with a PROXY header. So:

- Purpur must not be reachable from the internet directly (anyone could send a header with any address). In
  `server.properties`: `server-ip=127.0.0.1` and `server-port=25566`.
- Java players then connect through HAProxy on the public port 25565, which adds the header for them:
  `docker compose --profile haproxy up -d` (`HAPROXY_BIND`, `HAPROXY_BACKEND` in `.env`).
- `.env`: `MC_BACKEND_HOST=127.0.0.1`, `MC_BACKEND_PORT=25566`, `PROXY_PROTOCOL=v2`.

ViaVersion/ViaBackwards on Purpur take care of the difference between `MC_VERSION` and the server's version.

Without the PROXY protocol (`PROXY_PROTOCOL=none`), Purpur sees every web player as 127.0.0.1: IP bans, per-IP limits of
plugins and logs lose the real address. Use it only for tests.

## 3. TLS certificate

The site needs HTTPS (`wss://` for the game connection, and browsers require a secure page for many features).

**Let's Encrypt with the bundled certbot**, first certificate:

```sh
docker compose up -d web          # without a certificate it answers only the ACME challenge on port 80
docker compose run --rm --entrypoint certbot certbot certonly --webroot -w /var/www/acme \
  -d graj.nightland.pl --email admin@example.com --agree-tos --no-eff-email
docker compose restart web        # now with HTTPS
docker compose --profile letsencrypt up -d certbot   # renews twice a day; web reloads nginx twice a day
```

**certbot already on the host**: `LETSENCRYPT_DIR=/etc/letsencrypt` and `ACME_DIR=<its webroot>` in `.env`
(or `TLS_CERT` / `TLS_KEY` for other certificate files under that directory).

**TLS ended in front** (another reverse proxy or a CDN): `TLS=off`, and `REAL_IP_FROM` with the addresses of that proxy,
so nginx takes the player's address from `REAL_IP_HEADER` and not the proxy's own. It must forward WebSocket upgrades for
`/ws`.

## 4. Start

```sh
export RELEASE_TAG=$(git rev-parse --short HEAD) # optional: the client version shown on the connection screen
docker compose up -d --build                     # web + ws-proxy
docker compose --profile haproxy up -d           # + HAProxy for Java players
docker compose logs -f ws-proxy                  # one line per connection: player IP, duration, bytes, reason
```

Check: `https://graj.nightland.pl/healthz` answers `ok`, the start screen shows, and joining works. The proxy logs the
player's public address (not 127.0.0.1), and so does Purpur.

After changing `.env`: `docker compose up -d` (recreates what changed). After updating the code:
`git pull && RELEASE_TAG=$(git rev-parse --short HEAD) docker compose up -d --build`.

## Without Docker

- Client: `pnpm install --frozen-lockfile && pnpm build`, then serve `dist/` with any web server. `dist/config.json` is
  written from the environment at build time; `node scripts/nightland/writeConfig.mjs dist/config.json dist/config.json`
  rewrites it later. Forward `/ws` (with WebSocket upgrade) and `/rp` to the proxy and set `X-Real-IP` to the client
  address, replacing any value the browser sent; `deploy/nginx/app.conf.template` is the reference.
- Proxy: `cd proxy && npm ci --omit=dev && node src/index.js` with the variables of `.env` (Node 22+). Keep
  `LISTEN_HOST=127.0.0.1` and run it on the same machine as the web server.

## Settings that matter for abuse

- `MAX_CONN_PER_IP`, `CONN_RATE_PER_MIN`, `MAX_CONNECTIONS`: limits of the proxy per player IP and in total.
- `ALLOWED_ORIGINS`: only pages from these origins may open the WebSocket (`https://graj.nightland.pl`).
- `RESOURCE_PACK_ALLOWED_HOSTS`: `/rp` downloads only from these hosts (https, at most 3 redirects, size and rate
  limits); empty turns `/rp` off. See `docs/server-resource-packs.md`.
- The proxy closes a connection with a reason the player sees (limits, server unavailable), so a refusal is never silent.
