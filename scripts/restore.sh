#!/usr/bin/env bash
# Restores a backup made by scripts/backup.sh (docs/OPERATIONS.md).
#
#   scripts/restore.sh <backup-folder> [--yes]
#
# The target database is RESTORE_DATABASE_URL if set, otherwise DATABASE_URL (environment, or
# else .env); on the server, RESTORE_DATABASE_NAME in the Compose container (default haru).
# Images go to RESTORE_IMAGE_DIR if set, otherwise IMAGE_STORAGE_DIR; images that are already
# there are moved aside, not deleted. Restore into an empty database, or into the database the
# backup came from: tables are replaced by the backup's copies in one transaction, so a failed
# restore leaves the database as it was. Stop the app while restoring.
set -euo pipefail
source "$(dirname "$0")/pg-common.sh"
umask 077

backup="${1:-}"
[[ -n "$backup" && -d "$backup" ]] || die "Usage: scripts/restore.sh <backup-folder> [--yes]"
backup="$(cd "$backup" && pwd)"
assume_yes="${2:-}"
[[ -z "$assume_yes" || "$assume_yes" == "--yes" ]] || die "Unknown option $assume_yes"

for file in database.dump images.tar.gz SHA256SUMS; do
  [[ -f "$backup/$file" ]] || die "$backup has no $file: is it a backup folder?"
done
(cd "$backup" && check_sha256 SHA256SUMS) || die "The backup's checksums don't match; it is damaged."

target_url="$(env_value RESTORE_DATABASE_URL)"
[[ -n "$target_url" ]] || target_url="$(env_value DATABASE_URL)"
# On the server (HARU_COMPOSE_FILE set) the target is a database in the Compose container:
# RESTORE_DATABASE_NAME, default haru.
use_target_database "$target_url" "$(env_value RESTORE_DATABASE_NAME)"
images="$(env_value RESTORE_IMAGE_DIR)"
if [[ -n "$images" ]]; then
  [[ "$images" = /* ]] || images="$ROOT_DIR/$images"
else
  images="$(image_dir)"
fi

echo "This replaces the data in database \"${PGDATABASE}\" on ${PGHOST} with the backup"
echo "$backup, and the images in $images."
if [[ "$assume_yes" != "--yes" ]]; then
  read -r -p "Type the database name to continue: " answer
  [[ "$answer" == "${PGDATABASE}" ]] || die "Cancelled. Nothing was changed."
fi

# Images are unpacked and checked before the database is touched, so a damaged archive changes
# nothing. Only folders and regular files are kept: a link could point outside the folder.
mkdir -p "$(dirname "$images")"
staging="$(mktemp -d "${images%/}.restore.XXXXXX")"
trap 'rm -rf "$staging"' EXIT
tar -xzf "$backup/images.tar.gz" -C "$staging" ||
  die "The images archive couldn't be unpacked. Nothing was changed."
if [[ -n "$(find "$staging" ! -type f ! -type d -print -quit)" ]]; then
  die "The images archive holds links or special files, so it isn't trusted. Nothing was changed."
fi

pg_tool pg_restore --dbname="${PGDATABASE}" --clean --if-exists --no-owner --no-privileges \
  --single-transaction --exit-on-error <"$backup/database.dump" ||
  die "The database restore failed and was rolled back. Images were not touched."

if [[ -d "$images" ]] && [[ -n "$(ls -A "$images")" ]]; then
  aside="${images%/}.before-restore-$(date -u +%Y%m%dT%H%M%SZ)"
  mv "$images" "$aside"
  echo "Moved the existing images to $aside"
else
  rm -rf "$images"
fi
mv "$staging" "$images"
trap - EXIT

echo "✔ Restored $backup into \"${PGDATABASE}\" and $images"
echo "  Next: run pnpm health, then start the app."
