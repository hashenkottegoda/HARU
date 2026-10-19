#!/usr/bin/env bash
# Daily backup on the server (M12, docs/DEPLOYMENT.md): scripts/backup.sh, then a copy to
# off-site storage with rclone (remote "haru-offsite", e.g. a private Cloudflare R2 bucket).
# Keeps 7 days of backups on the server and 35 days off-site. Run by cron; safe to run by hand.
#
#   bash scripts/offsite-backup.sh
set -euo pipefail
cd "$(dirname "$0")/.."
remote="${HARU_OFFSITE:-haru-offsite:haru-backups}"

command -v rclone >/dev/null || {
  echo "✘ rclone is not installed (docs/DEPLOYMENT.md, step 7)." >&2
  exit 1
}

bash scripts/backup.sh
latest="$(ls -d backups/haru-* | sort | tail -n 1)"
rclone copy "$latest" "$remote/$(basename "$latest")"
# The copy must match, file for file, before anything old is removed.
rclone check "$latest" "$remote/$(basename "$latest")" --one-way
echo "✔ Copied $(basename "$latest") off-site to $remote"

find backups -maxdepth 1 -name 'haru-*' -type d -mtime +7 -exec rm -rf {} +
rclone delete "$remote" --min-age 35d
rclone rmdirs "$remote" --leave-root
