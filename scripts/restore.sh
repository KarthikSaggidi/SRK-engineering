#!/usr/bin/env bash
set -euo pipefail
umask 077
: "${DATABASE_URL:?Export the destination DATABASE_URL}"
backup_dir="${1:?Usage: RESTORE_CONFIRMED=yes scripts/restore.sh /private/backup/directory}"
if [[ "${RESTORE_CONFIRMED:-no}" != yes ]]; then
  printf 'Restore replaces the destination database. Stop the app, verify the destination, then set RESTORE_CONFIRMED=yes.\n' >&2
  exit 1
fi
(cd "$backup_dir" && shasum -a 256 -c SHA256SUMS)
node "$(dirname "$0")/pg-env.mjs" pg_restore --clean --if-exists --no-owner --no-acl --exit-on-error --dbname=__FROM_ENV__ "$backup_dir/database.dump"
if [[ -f "$backup_dir/uploads.tar.gz" ]]; then
  upload_root="${STORAGE_LOCAL_PATH:-./storage}"
  mkdir -p "$upload_root"
  tar -xzf "$backup_dir/uploads.tar.gz" -C "$upload_root"
  chmod 700 "$upload_root"
fi
printf 'Restore complete. Run health, login, historical PDF and balance checks before reopening access.\n'
