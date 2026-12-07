#!/usr/bin/env bash
# Runs every supabase/tests/[0-9]*.sql against the linked project.
# Each file is one transaction that ends in ROLLBACK: no rows are kept and no
# Storage files are touched. Prints PASS/FAIL per file and overall.
#
# Needs: psql, `supabase link` done (supabase/.temp/pooler-url), and
# SUPABASE_DB_PASSWORD in the environment or in .env.local.
set -uo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
tests_dir="$root/supabase/tests"

if [[ -z "${SUPABASE_DB_PASSWORD:-}" && -f "$root/.env.local" ]]; then
  SUPABASE_DB_PASSWORD="$(grep -E '^SUPABASE_DB_PASSWORD=' "$root/.env.local" | head -1 | cut -d= -f2-)"
fi
: "${SUPABASE_DB_PASSWORD:?set SUPABASE_DB_PASSWORD or add it to .env.local}"
export PGPASSWORD="$SUPABASE_DB_PASSWORD"

db_url="${DATABASE_URL:-$(cat "$root/supabase/.temp/pooler-url" 2>/dev/null)}"
[[ -n "$db_url" ]] || { echo "no database url: run supabase link first" >&2; exit 2; }

total_ok=0; total_fail=0; failed_files=()
for f in "$tests_dir"/[0-9]*.sql; do
  name="$(basename "$f")"
  out="$(cd "$tests_dir" && psql "$db_url" -X -q -f "$f" 2>&1)"
  status=$?
  ok=$(grep -c '^ok ' <<<"$out")
  fail=$(grep -c '^not ok ' <<<"$out")
  if [[ $status -ne 0 || $fail -ne 0 || $ok -eq 0 ]]; then
    echo "FAIL $name ($ok passed, $fail failed, psql exit $status)"
    grep -v -e '^ok ' -e '^$' <<<"$out" | sed 's/^/    /'
    failed_files+=("$name")
  else
    echo "PASS $name ($ok assertions)"
  fi
  [[ -n "${VERBOSE:-}" ]] && grep '^ok ' <<<"$out" | sed 's/^/    /'
  total_ok=$((total_ok + ok)); total_fail=$((total_fail + fail))
done

echo
if [[ ${#failed_files[@]} -eq 0 ]]; then
  echo "PASS all files ($total_ok assertions)"
else
  echo "FAIL ${#failed_files[@]} file(s): ${failed_files[*]} ($total_ok passed, $total_fail failed)"
  exit 1
fi
