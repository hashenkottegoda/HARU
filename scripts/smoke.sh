#!/usr/bin/env bash
# Checks a running HARU Admin from the outside (M12, docs/DEPLOYMENT.md). Read-only.
#
#   bash scripts/smoke.sh https://admin.haruinternational.com [server-ip]
#
# With the server's IP it also checks that the app and database ports are closed to the
# internet (only Caddy on 80/443 may answer).
set -uo pipefail

url="${1:-}"
ip="${2:-}"
[[ "$url" =~ ^https?://[^/]+$ ]] || {
  echo "Usage: bash scripts/smoke.sh https://your.domain [server-ip]" >&2
  exit 2
}
failures=0
check() {
  if eval "$2"; then echo "✔ $1"; else echo "✘ $1"; failures=$((failures + 1)); fi
}

headers="$(curl -sS -D - -o /dev/null --max-time 15 "$url/login")"
header() { grep -i "^$1:" <<<"$headers" | head -n 1; }
check "the sign-in page answers 200" '[[ "$(head -n 1 <<<"$headers")" =~ \ 200 ]]'
check "Content-Security-Policy is strict" '[[ "$(header content-security-policy)" == *"object-src '"'"'none'"'"'"* ]]'
check "pages can't be framed" '[[ "$(header x-frame-options)" == *DENY* ]]'
if [[ "$url" == https://* ]]; then
  check "HSTS is set" '[[ -n "$(header strict-transport-security)" ]]'
  check "plain http redirects to https" \
    '[[ "$(curl -s -o /dev/null -w "%{redirect_url}" --max-time 15 "http://${url#https://}/login")" == https://* ]]'
fi
check "signed-out visitors are sent to sign in" \
  '[[ "$(curl -s -o /dev/null -w "%{http_code} %{redirect_url}" --max-time 15 "$url/")" == 307\ *"/login"* ]]'
check "sign-up is closed" \
  '[[ "$(curl -s -o /dev/null -w "%{http_code}" --max-time 15 -X POST -H "content-type: application/json" --data "{}" "$url/api/auth/sign-up/email")" == 404 ]]'
check "images need a session" \
  '[[ "$(curl -s -o /dev/null -w "%{http_code}" --max-time 15 "$url/api/cookie-types/0199f0aa-1234-7abc-8def-0123456789ab/image")" == 401 ]]'

if [[ -n "$ip" ]]; then
  for port in 3000 5432; do
    check "port $port is closed to the internet" \
      "! nc -z -w 4 $ip $port >/dev/null 2>&1"
  done
fi

if ((failures > 0)); then
  echo "✘ $failures check(s) failed."
  exit 1
fi
echo "✔ All checks passed."
