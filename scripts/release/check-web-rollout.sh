#!/usr/bin/env bash
# Checks that a frontend rollout commit changes nothing on the backend side of `main`:
#   - supabase/functions, supabase/config.toml, drizzle/, .lovable/ and the generated Supabase client files
#     are byte-identical to origin/main (no function is added, changed or re-configured; Lovable's migration
#     journal and types are untouched);
#   - nothing under supabase/ or drizzle/ is deleted;
#   - supabase/migrations only gains the six recorded copies of migrations already applied in production
#     (drizzle 0006-0011), each the same SQL as its drizzle file apart from blank lines and whitespace;
#   - package.json keeps Lovable's two dev-server plugins.
# Read-only: it never changes the repository, the database or Lovable.
#   bash scripts/release/check-web-rollout.sh [commit]   (default HEAD)
set -euo pipefail
REV="${1:-HEAD}"
git fetch -q origin main
fail=0
say() { printf '%s\n' "$*"; }
bad() { printf 'FAIL: %s\n' "$*"; fail=1; }

for p in supabase/functions supabase/config.toml drizzle .lovable src/integrations/supabase/client.ts src/integrations/supabase/types.ts src/integrations/supabase/previewAuthStorage.ts; do
  if [ -n "$(git diff --name-only origin/main "$REV" -- "$p")" ]; then bad "$p differs from origin/main"; else say "ok: $p identical to origin/main"; fi
done

deleted=$(git diff --name-only --diff-filter=D origin/main "$REV" -- supabase drizzle)
[ -z "$deleted" ] && say "ok: nothing under supabase/ or drizzle/ deleted" || bad "deleted: $deleted"

expected="20261029120000_custom_list_items_owner_check.sql:0006
20261030120000_list_visibility_and_anonymous_discovery.sql:0007
20261109120000_discovery_places.sql:0008
20261109180000_custom_list_images_owner_folder.sql:0009
20261111120000_photo_records_owner_check.sql:0010
20261122120000_lists_v2_owner_fields.sql:0011"
added=$(git diff --name-only --diff-filter=AM origin/main "$REV" -- supabase/migrations | sed 's#supabase/migrations/##' | sort)
allowed=$(printf '%s\n' "$expected" | cut -d: -f1 | sort)
extra=$(comm -23 <(printf '%s\n' "$added" | sed '/^$/d') <(printf '%s\n' "$allowed"))
[ -z "$extra" ] && say "ok: supabase/migrations gains only the six recorded copies" || bad "unexpected migration files: $extra"
while IFS=: read -r file n; do
  printf '%s\n' "$added" | grep -qx "$file" || continue
  d=$(git ls-tree --name-only "$REV" drizzle/migrations/ | grep "/${n}_.*\.sql$")
  if diff -B -w <(git show "$REV:supabase/migrations/$file" | tr -d '\r') <(git show "$REV:$d" | tr -d '\r') >/dev/null; then
    say "ok: $file = $d (same SQL)"
  else bad "$file is not the same SQL as $d"; fi
done <<< "$expected"

for plugin in @lovable.dev/vite-plugin-dev-server-bridge @lovable.dev/vite-plugin-hmr-gate; do
  git show "$REV:package.json" | grep -q "\"$plugin\"" && say "ok: package.json keeps $plugin" || bad "package.json lost $plugin"
done

[ "$fail" = 0 ] && say "WEB ROLLOUT CHECK: OK" || { say "WEB ROLLOUT CHECK: FAILED"; exit 1; }
