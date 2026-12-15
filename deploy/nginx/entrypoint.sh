#!/bin/sh
# Runs in the client image before nginx starts (/docker-entrypoint.d/40-nightland.sh). From the environment (.env):
# - the client's config.json (MC_VERSION, MC_SERVER_HOST, MC_SERVER_PORT, WS_PROXY_URL, AUTH_MODE, RESOURCE_PACK_PROXY_URL),
#   validated like the build does, so one image serves any server: change .env and restart, no rebuild;
# - the nginx site for SERVER_NAME: HTTPS with an HTTP redirect (TLS=on) or plain HTTP (TLS=off).
set -eu

html=/usr/share/nginx/html
templates=/etc/nginx/nightland
out=/etc/nginx/conf.d

node /opt/nightland/writeConfig.mjs /opt/nightland/config.base.json "$html/config.json"

SERVER_NAME="${SERVER_NAME:-_}"
HTTP_PORT="${HTTP_PORT:-80}"
HTTPS_PORT="${HTTPS_PORT:-443}"
PROXY_PORT="${PROXY_PORT:-8080}"
TLS="${TLS:-on}"
TLS_CERT="${TLS_CERT:-/etc/letsencrypt/live/$SERVER_NAME/fullchain.pem}"
TLS_KEY="${TLS_KEY:-/etc/letsencrypt/live/$SERVER_NAME/privkey.pem}"
ACME_ROOT="${ACME_ROOT:-/var/www/acme}"
export PROXY_PORT

envsubst '${PROXY_PORT}' < "$templates/app.conf.template" > "$out/nightland-app.inc"

# IPv6 listeners only where the host has IPv6 (nginx does not start if it cannot bind them)
listen() {
  echo "    listen $1;"
  if [ -f /proc/net/if_inet6 ]; then echo "    listen [::]:$1;"; fi
}

# Behind another reverse proxy or CDN (REAL_IP_FROM, CIDRs): take the visitor's address from REAL_IP_HEADER,
# only on connections from those addresses
: > "$out/nightland-realip.inc"
if [ -n "${REAL_IP_FROM:-}" ]; then
  for cidr in $(echo "$REAL_IP_FROM" | tr ',' ' '); do echo "set_real_ip_from $cidr;" >> "$out/nightland-realip.inc"; done
  echo "real_ip_header ${REAL_IP_HEADER:-X-Forwarded-For};" >> "$out/nightland-realip.inc"
  echo "real_ip_recursive on;" >> "$out/nightland-realip.inc"
fi

{
  echo 'add_header X-Content-Type-Options "nosniff" always;'
  echo 'add_header Referrer-Policy "strict-origin-when-cross-origin" always;'
  if [ "$TLS" = "on" ]; then echo 'add_header Strict-Transport-Security "max-age=31536000" always;'; fi
} > "$out/nightland-headers.inc"

acme_location="    location /.well-known/acme-challenge/ { root $ACME_ROOT; default_type text/plain; }"
health_location='    location = /healthz { access_log off; default_type text/plain; return 200 "ok\n"; }'

{
  echo 'server_tokens off;'
  echo
  if [ "$TLS" = "off" ]; then
    echo "# TLS=off: plain HTTP (local tests, or TLS ended by a reverse proxy in front, see REAL_IP_FROM)"
    echo "server {"
    listen "$HTTP_PORT"
    echo "    server_name $SERVER_NAME;"
    echo "    include $out/nightland-headers.inc;"
    echo "    include $out/nightland-app.inc;"
    echo "}"
  elif [ -f "$TLS_CERT" ] && [ -f "$TLS_KEY" ]; then
    redirect_port=""
    if [ "$HTTPS_PORT" != "443" ]; then redirect_port=":$HTTPS_PORT"; fi
    echo "server {"
    listen "$HTTP_PORT"
    echo "    server_name $SERVER_NAME;"
    echo "$acme_location"
    echo "$health_location"
    echo "    location / { return 301 https://\$host$redirect_port\$request_uri; }"
    echo "}"
    echo
    echo "server {"
    listen "$HTTPS_PORT ssl"
    echo "    http2 on;"
    echo "    server_name $SERVER_NAME;"
    echo "    ssl_certificate $TLS_CERT;"
    echo "    ssl_certificate_key $TLS_KEY;"
    echo "    ssl_protocols TLSv1.2 TLSv1.3;"
    echo "    ssl_session_cache shared:nightland:10m;"
    echo "    ssl_session_timeout 1d;"
    echo "    include $out/nightland-headers.inc;"
    echo "    include $out/nightland-app.inc;"
    echo "}"
  else
    echo "nightland: TLS=on but there is no certificate at $TLS_CERT: serving only the ACME challenge on port $HTTP_PORT" \
      "until one is issued (docs/deployment.md), then restart this container" >&2
    echo "server {"
    listen "$HTTP_PORT"
    echo "    server_name $SERVER_NAME;"
    echo "$acme_location"
    echo "$health_location"
    echo "    location / { default_type text/plain; return 503 \"No TLS certificate yet.\\n\"; }"
    echo "}"
  fi
} > "$out/nightland.conf"

# renewed certificates (certbot renew) are picked up by a reload twice a day
if [ "$TLS" = "on" ]; then
  (while sleep 12h; do nginx -s reload; done) &
fi
