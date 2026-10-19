#!/usr/bin/env bash
# Backs up the HARU database and the cookie type images (docs/OPERATIONS.md).
#
#   scripts/backup.sh [output-folder]      default: backups/
#
# Reads DATABASE_URL and IMAGE_STORAGE_DIR from the environment, or else from .env. On the
# server (HARU_COMPOSE_FILE set) it dumps the Compose database instead (scripts/pg-common.sh). Writes
# backups/haru-<UTC time>/ with database.dump (pg_dump custom format), images.tar.gz and
# SHA256SUMS. Backups hold business data: keep them private and copy them off this machine.
set -euo pipefail
source "$(dirname "$0")/pg-common.sh"
umask 077

out_root="${1:-$ROOT_DIR/backups}"
use_target_database "$(env_value DATABASE_URL)"
images="$(image_dir)"

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
target="$out_root/haru-$stamp"
[[ ! -e "$target" ]] || die "$target already exists."
mkdir -p "$target"
finished=""
trap '[[ -n "$finished" ]] || { rm -rf "$target"; echo "✘ Backup failed; nothing was kept." >&2; }' EXIT

echo "Backing up database \"${PGDATABASE}\" on ${PGHOST}…"
pg_tool pg_dump --format=custom --no-owner --no-privileges >"$target/database.dump"
# A custom-format dump starts with PGDMP; anything else means the dump didn't happen.
[[ "$(head -c 5 "$target/database.dump")" == "PGDMP" ]] || die "pg_dump did not write a dump."

if [[ -d "$images" ]]; then
  tar -czf "$target/images.tar.gz" -C "$images" .
else
  # No images yet: an empty archive keeps every backup the same shape.
  tar -czf "$target/images.tar.gz" -T /dev/null
fi

(cd "$target" && sha256_file database.dump images.tar.gz >SHA256SUMS)
finished=1
echo "✔ Backup written to $target"
