#!/bin/sh
# Writes nginx.conf from PUBLIC_NAME and GAME_PORT, keeps a certificate in /certs (a self-signed
# stand-in until the certs service installs the real one), and reloads nginx when it changes.
set -eu

name=$(printf '%s' "${PUBLIC_NAME:-}" | tr 'A-Z' 'a-z')
# No name: nothing matches, so every connection goes straight to the servers.
[ -n "$name" ] || name="no-public-name.invalid"
game_port="${GAME_PORT:-19133}"
sed -e "s/__NAME__/$name/g" -e "s/__GAME_PORT__/$game_port/g" /etc/nginx/front.conf.tmpl > /etc/nginx/nginx.conf

mkdir -p /certs
if [ ! -s /certs/fullchain.pem ] || [ ! -s /certs/key.pem ]; then
  echo "[front] no certificate yet: a self-signed stand-in (consoles refuse it) until the certs service installs one"
  openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -subj "/CN=$name" \
    -keyout /certs/key.pem -out /certs/fullchain.pem 2>/dev/null
fi

nginx -t -q
echo "[front] HTTPS for $name; plain HTTP passes through on 19132, $game_port and 19134"
nginx -g 'daemon off;' &
nginx_pid=$!
trap 'nginx -s quit; wait $nginx_pid; exit 0' TERM INT

stamp() { cat /certs/fullchain.pem /certs/key.pem 2>/dev/null | md5sum; }
last=$(stamp)
while kill -0 "$nginx_pid" 2>/dev/null; do
  sleep 30 &
  wait $!
  now=$(stamp)
  if [ "$now" != "$last" ]; then
    # The certs service writes the key and the chain one after the other.
    sleep 5
    last=$(stamp)
    if nginx -t -q && nginx -s reload; then echo "[front] certificate changed: reloaded"; fi
  fi
done
