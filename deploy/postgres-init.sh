#!/bin/sh
set -eu
: "${SRK_RUNTIME_PASSWORD:?Provide a separate application database password}"
psql --set=ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'
\getenv runtime_password SRK_RUNTIME_PASSWORD
\getenv application_database POSTGRES_DB
CREATE ROLE srk LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD :'runtime_password';
ALTER DATABASE :"application_database" OWNER TO srk;
GRANT USAGE, CREATE ON SCHEMA public TO srk;
SQL
