#!/bin/sh
# Keeps PUBLIC_NAME pointing at this connection's public IP (Namecheap Dynamic DNS) and a Let's
# Encrypt certificate for it in /certs, which the front (front/) shows consoles. Let's Encrypt
# checks the name over port 80 (HTTP-01), so TCP 80 must be forwarded to this PC; it's only
# answered while a certificate is issued or renewed. Off while PUBLIC_NAME is empty.
#   PUBLIC_NAME              the host name, e.g. mc.example.com
#   NAMECHEAP_DDNS_PASSWORD  the domain's Dynamic DNS password (Namecheap: Advanced DNS)
#   NAMECHEAP_DOMAIN         the domain, when it isn't the name's last two labels (example.co.uk)
set -u

name=$(printf '%s' "${PUBLIC_NAME:-}" | tr 'A-Z' 'a-z')
if [ -z "$name" ]; then
  echo "[certs] off: set PUBLIC_NAME and NAMECHEAP_DDNS_PASSWORD in .env"
  exit 0
fi
domain=${NAMECHEAP_DOMAIN:-$(printf '%s' "$name" | awk -F. '{print $(NF-1)"."$NF}')}
host=${name%."$domain"}
[ "$host" = "$name" ] && host="@"

last_ip=""
update_dns() {
  if [ -z "${NAMECHEAP_DDNS_PASSWORD:-}" ]; then
    [ -n "$last_ip" ] || echo "[certs] NAMECHEAP_DDNS_PASSWORD is empty: $name must point at this connection by hand"
    last_ip="manual"
    return 0
  fi
  # No ip parameter: Namecheap takes the address the request comes from, this connection's.
  answer=$(curl -fsS --max-time 20 "https://dynamicdns.park-your-domain.com/update?host=$host&domain=$domain&password=$NAMECHEAP_DDNS_PASSWORD" 2>&1)
  case "$answer" in
    *"<ErrCount>0</ErrCount>"*)
      ip=$(printf '%s' "$answer" | sed -n 's/.*<IP>\([^<]*\)<\/IP>.*/\1/p')
      [ "$ip" = "$last_ip" ] || echo "[certs] $name points at $ip"
      last_ip="$ip"
      return 0
      ;;
    *)
      reason=$(printf '%s' "$answer" | sed -n 's/.*<Err1>\([^<]*\)<\/Err1>.*/\1/p')
      echo "[certs] Dynamic DNS update for $name failed: ${reason:-$(printf '%s' "$answer" | head -c 200)}"
      return 1
      ;;
  esac
}

issue() {
  # RSA rather than acme.sh's default ECDSA: the widest support among consoles' TLS.
  acme.sh --issue --standalone -d "$name" --server letsencrypt --keylength 2048
  status=$?
  # 2: the certificate is still valid, nothing to renew.
  [ "$status" -eq 0 ] || [ "$status" -eq 2 ] || return 1
  # Saved by acme.sh: renewals (acme.sh --cron) install the new one here too.
  acme.sh --install-cert -d "$name" --key-file /certs/key.pem --fullchain-file /certs/fullchain.pem
}

trap 'exit 0' TERM INT
pause() { sleep "$1" & wait $!; }

update_dns
# The record's change has to reach the resolvers Let's Encrypt asks.
pause 30
until issue; do
  echo "[certs] no certificate for $name yet: check that it points at this connection and that TCP 80 is forwarded to this PC. Trying again in an hour."
  pause 3600
  update_dns
done
echo "[certs] certificate for $name installed"

checks=0
while :; do
  pause 300
  update_dns
  checks=$((checks + 1))
  # Twice a day: acme.sh renews when the certificate has 30 days left, and installs it again.
  if [ $((checks % 144)) -eq 0 ]; then acme.sh --cron; fi
done
