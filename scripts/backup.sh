#!/usr/bin/env bash
set -euo pipefail
umask 077
: "${DATABASE_URL:?Export DATABASE_URL before running backup}"
backup_root="${BACKUP_DIRECTORY:-./backups}"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
backup_dir="$backup_root/$stamp"
mkdir -p "$backup_dir"
node "$(dirname "$0")/pg-env.mjs" pg_dump --format=custom --compress=9 --no-owner --file="$backup_dir/database.dump"
if [[ "${STORAGE_PROVIDER:-local}" == local ]]; then
  upload_root="${STORAGE_LOCAL_PATH:-./storage}"
  mkdir -p "$upload_root"
  tar -cf - -C "$upload_root" . | gzip -9 > "$backup_dir/uploads.tar.gz"
else
  printf 'S3 objects require bucket versioning and an independently scheduled replicated bucket backup.\n' > "$backup_dir/S3-RESTORE-NOTE.txt"
fi
(cd "$backup_dir" && shasum -a 256 ./* > SHA256SUMS)
printf 'Backup complete: %s\n' "$backup_dir"
