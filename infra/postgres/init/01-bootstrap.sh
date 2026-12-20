#!/usr/bin/env bash
set -Eeuo pipefail

# This script runs only when the PostgreSQL data directory is initialized.
# Passwords are passed through environment variables and quoted by psql.
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'
\getenv app_password ORBE_DB_APP_PASSWORD
\getenv keycloak_password KEYCLOAK_DB_PASSWORD

SELECT 'CREATE ROLE orbe_owner NOLOGIN' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'orbe_owner') \gexec
SELECT 'CREATE ROLE orbe_identity_owner NOLOGIN BYPASSRLS' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'orbe_identity_owner') \gexec
SELECT format('CREATE ROLE orbe_app LOGIN PASSWORD %L', :'app_password') WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'orbe_app') \gexec
SELECT format('CREATE ROLE keycloak LOGIN PASSWORD %L', :'keycloak_password') WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'keycloak') \gexec
SELECT 'CREATE DATABASE keycloak OWNER keycloak' WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'keycloak') \gexec

GRANT CONNECT ON DATABASE orbe TO orbe_owner, orbe_app;
GRANT CREATE ON DATABASE orbe TO orbe_owner;
SQL
