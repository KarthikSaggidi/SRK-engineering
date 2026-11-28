#!/bin/sh
set -eu
: "${DATABASE_URL:?DATABASE_URL is required}"
: "${AUTH_SECRET:?AUTH_SECRET is required}"
: "${APP_URL:?APP_URL is required}"
if [ "${#AUTH_SECRET}" -lt 32 ]; then echo 'AUTH_SECRET must contain at least 32 characters.' >&2; exit 1; fi
case "$AUTH_SECRET" in REPLACE_*|CHANGE_ME*) echo 'Replace the example AUTH_SECRET before deployment.' >&2; exit 1;; esac
case "$APP_URL" in https://*) ;; *) echo 'Production APP_URL must use HTTPS.' >&2; exit 1;; esac
npm run db:migrate
npm run db:seed
exec node server.js
