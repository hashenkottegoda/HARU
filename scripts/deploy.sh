#!/usr/bin/env bash
# Builds and (re)starts HARU (the admin and the public site) on the server (docs/DEPLOYMENT.md).
#
#   bash scripts/deploy.sh            # first start, or after `git pull`
#
# Takes a backup first when HARU is already running, builds both images, applies migrations
# (the `migrate` service) and starts both apps, then waits until both answer. The other sites on
# the server are not touched.
set -euo pipefail
cd "$(dirname "$0")/.."

compose=(docker compose -f docker-compose.prod.yml)
[[ -f .env ]] || {
  echo "✘ No .env. Run: bash scripts/init-server-env.sh https://your.domain" >&2
  exit 1
}
grep -q '^HARU_COMPOSE_FILE=docker-compose.prod.yml$' .env || {
  echo "✘ .env must contain HARU_COMPOSE_FILE=docker-compose.prod.yml" >&2
  exit 1
}

# The app runs as uid 1000 and writes images here; Docker would create it as root.
mkdir -p storage/cookie-images

if "${compose[@]}" ps --status running db 2>/dev/null | grep -q db; then
  echo "Taking a backup before updating…"
  bash scripts/backup.sh
fi

echo "Building the app and public site images (a few minutes)…"
"${compose[@]}" build app site
echo "Applying database migrations and starting…"
"${compose[@]}" up -d --remove-orphans

for _ in $(seq 1 60); do
  if curl -fsS -o /dev/null http://127.0.0.1:3000/login 2>/dev/null &&
    curl -fsS -o /dev/null http://127.0.0.1:3001/ 2>/dev/null; then
    echo "✔ HARU Admin and the public site are running."
    "${compose[@]}" ps
    exit 0
  fi
  sleep 2
done
echo "✘ HARU didn't answer within 2 minutes. Recent logs:" >&2
"${compose[@]}" logs --tail 60 migrate app site >&2
exit 1
