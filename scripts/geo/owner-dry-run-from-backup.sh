#!/usr/bin/env bash
# CP26.1: the owner's own geographic dry run from an AUTHORIZED PROTECTED BACKUP - on this Mac only.
#
#   PG_BIN=$(brew --prefix postgresql@16)/bin \
#   scripts/geo/owner-dry-run-from-backup.sh <backup file> <owner-id file> <output folder>
#
#   <backup file>    the protected backup (pg_dump custom format, or a plain .sql dump)
#   <owner-id file>  a file in the protected folder holding the owner's account id (one uuid) - never typed
#                    into a command line or a chat
#   <output folder>  a new folder inside the protected backup folder (not in the repository)
#
# What happens:
#   1. A throwaway Postgres starts in a private temporary folder, listening on 127.0.0.1 only.
#   2. The backup is restored into it (its files stay where they are; nothing is uploaded anywhere).
#   3. scripts/geo/owner-dry-run.ts exports ONLY the owner's eligible items in a read-only session and runs
#      the rules-only dry run (no AI, no network). Other accounts' rows never leave the throwaway database.
#   4. The throwaway Postgres and its restored copy are deleted, whatever happened.
# Output: export.json, report.md/json (counts only), proposals.json, review.md (the owner's own item names
# and proposals, for the owner to read) - all 0600 in the output folder. Only counts are printed.
# Nothing is written to production, and nothing is applied: applying needs separate PM and owner approval.
set -euo pipefail
umask 077
[ $# -eq 3 ] || { echo "usage: $0 <backup file> <owner-id file> <output folder>" >&2; exit 2; }
backup="$1"; owner_file="$2"; out="$3"
repo="$(cd "$(dirname "$0")/../.." && pwd)"
[ -r "$backup" ] || { echo "backup not readable" >&2; exit 2; }
[ -r "$owner_file" ] || { echo "owner-id file not readable" >&2; exit 2; }
case "$(cd "$(dirname "$out")" 2>/dev/null && pwd)/$(basename "$out")/" in
  "$repo"/*) echo "refused: the output folder is inside the repository" >&2; exit 2 ;;
esac

PG_BIN="${PG_BIN:-$(dirname "$(command -v pg_ctl || echo /usr/lib/postgresql/16/bin/pg_ctl)")}"
port="${PGPORT_RESTORE:-55440}"
dir="$(mktemp -d)"
as_pg() { if [ "$(id -u)" = 0 ]; then su postgres -c "$*"; else bash -c "$*"; fi; }
if [ "$(id -u)" = 0 ]; then chmod 755 "$dir"; chown postgres "$dir"; fi
cleanup() { as_pg "'$PG_BIN/pg_ctl' -D '$dir/data' -m immediate stop" >/dev/null 2>&1 || true; rm -rf "$dir"; }
trap cleanup EXIT

as_pg "'$PG_BIN/initdb' -D '$dir/data' -A trust -U postgres" >/dev/null
as_pg "'$PG_BIN/pg_ctl' -D '$dir/data' -o '-p $port -k $dir -c listen_addresses=127.0.0.1' -l '$dir/log' -w start" >/dev/null
url="postgres://postgres@127.0.0.1:$port/restore"
"$PG_BIN/createdb" -h 127.0.0.1 -p "$port" -U postgres restore
# Roles a Supabase dump refers to, so the restore doesn't stop on them (they have no login and no data).
"$PG_BIN/psql" -X -q -h 127.0.0.1 -p "$port" -U postgres -d restore -c \
  "DO \$\$ DECLARE r text; BEGIN FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role','supabase_admin','authenticator','supabase_auth_admin','supabase_storage_admin'] LOOP IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('CREATE ROLE %I NOLOGIN', r); END IF; END LOOP; END \$\$;" >/dev/null

echo "Restoring the backup into a throwaway local Postgres (127.0.0.1:$port)..."
if "$PG_BIN/pg_restore" -l "$backup" >/dev/null 2>&1; then
  "$PG_BIN/pg_restore" --no-owner --no-privileges -h 127.0.0.1 -p "$port" -U postgres -d restore "$backup" >"$dir/restore.log" 2>&1 || true
else
  "$PG_BIN/psql" -X -q -h 127.0.0.1 -p "$port" -U postgres -d restore -f "$backup" >"$dir/restore.log" 2>&1 || true
fi
# The restore must at least have produced the tables the export reads.
"$PG_BIN/psql" -X -A -t -h 127.0.0.1 -p "$port" -U postgres -d restore -c \
  "SELECT count(*) FROM (VALUES ('public.custom_lists'),('public.custom_list_items'),('public.custom_list_owner_settings'),('public.custom_list_item_owner_values'),('public.restaurants')) t(n) WHERE to_regclass(n) IS NULL" \
  | grep -qx 0 || { echo "the backup did not restore the tables the dry run needs (see nothing printed: the log is deleted)" >&2; exit 1; }
if [ "$("$PG_BIN/psql" -X -A -t -h 127.0.0.1 -p "$port" -U postgres -d restore -c "SELECT to_regclass('public.restaurant_owner_values') IS NULL")" = t ]; then
  # Before release step 4, My Restaurants has no Cuisine table: an empty stand-in, so the export still runs.
  "$PG_BIN/psql" -X -q -h 127.0.0.1 -p "$port" -U postgres -d restore -c \
    "CREATE TABLE public.restaurant_owner_values (restaurant_id uuid PRIMARY KEY, user_id uuid, \"values\" jsonb NOT NULL DEFAULT '{}', updated_at timestamptz NOT NULL DEFAULT now())" >/dev/null
fi

cd "$repo"
PSQL="$PG_BIN/psql" npx tsx scripts/geo/owner-dry-run.ts --db "$url" --owner-file "$owner_file" --out "$out"
echo "Done. The throwaway database is being deleted; the results are in the output folder."
