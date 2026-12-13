#!/usr/bin/env bash
# CP17 guest browsing on a REAL, throwaway PostgreSQL server (never a hosted project).
# Starts Postgres in a temp directory, then runs tests/guestBrowsing.db.test.ts against it: the test
# replays every repository migration, the proposals guest browsing builds on, then guest_browsing.sql
# (twice), and checks guests, signed-in people, admins, blocks, direct anon access and the rollback.
# Needs Postgres 15+ server binaries (initdb, pg_ctl) with the contrib extensions, and node.
#   PG_BIN=/usr/lib/postgresql/16/bin supabase/tests/guest-browsing/run.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/../../.." && pwd)"
PG_BIN="${PG_BIN:-$(dirname "$(command -v pg_ctl || echo /usr/lib/postgresql/16/bin/pg_ctl)")}"
port="${PGPORT_TEST:-55433}"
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
GUEST_PG_URL="postgres://postgres@127.0.0.1:$port/postgres" npx vitest run tests/guestBrowsing.db.test.ts --reporter=verbose
