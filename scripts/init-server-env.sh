#!/usr/bin/env bash
# Creates the server's .env for docker-compose.prod.yml with new random secrets (M12,
# docs/DEPLOYMENT.md). Prints no secret. Refuses to overwrite an existing .env.
#
#   bash scripts/init-server-env.sh https://admin.haruinternational.com
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077

url="${1:-}"
[[ "$url" =~ ^https://[a-z0-9.-]+$ ]] || {
  echo "✘ Usage: bash scripts/init-server-env.sh https://your.domain" >&2
  exit 1
}
[[ ! -e .env ]] || {
  echo "✘ .env already exists; nothing was changed. (Keep it: it holds the database password.)" >&2
  exit 1
}

cat >.env <<ENV
# HARU Admin production settings. Never commit or share this file.
HARU_COMPOSE_FILE=docker-compose.prod.yml
POSTGRES_PASSWORD=$(openssl rand -hex 32)
BETTER_AUTH_SECRET=$(openssl rand -base64 32)
BETTER_AUTH_URL=$url
ENV
chmod 600 .env
echo "✔ Created .env for $url (secrets generated, not shown). Keep a copy in a password manager."
