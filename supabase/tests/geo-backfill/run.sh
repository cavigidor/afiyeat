#!/usr/bin/env bash
# CP26.1 geographic backfill races on a REAL, throwaway PostgreSQL server (never a hosted project).
# Starts Postgres in a temp directory, runs tests/cp26GeoBackfill.pg.test.ts against it (two connections:
# the person and the backfill), then removes it. Needs Postgres 15+ server binaries and node.
#   PG_BIN=/usr/lib/postgresql/16/bin supabase/tests/geo-backfill/run.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/../../.." && pwd)"
PG_BIN="${PG_BIN:-$(dirname "$(command -v pg_ctl || echo /usr/lib/postgresql/16/bin/pg_ctl)")}"
port="${PGPORT_TEST:-55434}"
dir="$(mktemp -d)"
chmod 755 "$dir"

as_pg() { if [ "$(id -u)" = 0 ]; then su postgres -c "$*"; else bash -c "$*"; fi; }
[ "$(id -u)" = 0 ] && chown postgres "$dir"
cleanup() { as_pg "'$PG_BIN/pg_ctl' -D '$dir/data' -m immediate stop" >/dev/null 2>&1 || true; rm -rf "$dir"; }
trap cleanup EXIT

as_pg "'$PG_BIN/initdb' -D '$dir/data' -A trust -U postgres" >/dev/null
as_pg "'$PG_BIN/pg_ctl' -D '$dir/data' -o '-p $port -k $dir -c listen_addresses=127.0.0.1' -l '$dir/log' -w start" >/dev/null
echo "Postgres $("$PG_BIN/postgres" --version | awk '{print $3}') on 127.0.0.1:$port (temporary)"

cd "$repo"
export CP26_PG_URL="postgres://postgres@127.0.0.1:$port/postgres" PSQL="$PG_BIN/psql"
# The races seed the database; the owner-only dry run then reads it (in that order).
npx vitest run tests/cp26GeoBackfill.pg.test.ts --reporter=verbose
npx vitest run tests/cp26OwnerDryRun.test.ts --reporter=verbose

# The owner workflow from a backup, end to end: dump this synthetic database the way a backup is taken,
# then run scripts/geo/owner-dry-run-from-backup.sh on the dump (its own throwaway Postgres, owner only).
work="$(mktemp -d)"; chmod 700 "$work"
as_pg "'$PG_BIN/pg_dump' -Fc -h 127.0.0.1 -p $port -U postgres -f '$dir/synthetic.backup' postgres"
cp "$dir/synthetic.backup" "$work/synthetic.backup"
printf '7e000000-0000-4000-8000-0000000000f1' > "$work/owner-id"
if [ "$(id -u)" = 0 ]; then chown -R postgres "$work"; fi
as_pg "cd '$repo' && PG_BIN='$PG_BIN' PGPORT_RESTORE=$((port + 1)) scripts/geo/owner-dry-run-from-backup.sh '$work/synthetic.backup' '$work/owner-id' '$work/dry-run'"
ls "$work/dry-run"
grep -q 'Owner-only dry run' "$work/dry-run/report.md" && ! grep -q 'Their Sassicaia' "$work/dry-run/export.json" && echo "backup workflow: ok (owner only)"
rm -rf "$work"
