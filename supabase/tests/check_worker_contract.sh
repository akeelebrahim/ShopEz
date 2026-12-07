#!/usr/bin/env bash
# ===========================================================
# Does the worker call the database the database expects?
# ===========================================================
#
# The worker reaches Postgres through PostgREST, which matches RPC arguments
# BY NAME. A renamed parameter or a dropped column is therefore a silent
# production failure: the code compiles, the tests pass, and the call fails
# at runtime against the real database. Neither tsc nor Vitest can see it,
# because neither knows the schema.
#
# This reads the RPC names, argument names and selected columns straight out
# of worker/src/supabase-store.ts and checks each against a database that has
# the migrations applied.
#
# Usage, against a DISPOSABLE local Postgres with 001-004 applied:
#
#   supabase/tests/check_worker_contract.sh "host=/tmp/pg port=5444 dbname=t004 user=postgres"
#
# Never point it at a Supabase project: it only reads, but a production
# connection string does not belong in a shell history.

set -euo pipefail

CONN="${1:-}"
if [[ -z "$CONN" ]]; then
  echo "usage: $0 <psql connection string>" >&2
  exit 2
fi

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
STORE="$ROOT/worker/src/supabase-store.ts"
FAILED=0

q() { psql "$CONN" -tAq -c "$1"; }

echo "== RPC functions the worker calls =="
while read -r fn; do
  [[ -z "$fn" ]] && continue
  # Existence and arguments are asked separately: a function that takes no
  # arguments has an empty argument list, which must not read as absent.
  exists="$(q "SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
               WHERE n.nspname = 'public' AND p.proname = '$fn'")"
  if [[ "$exists" == "0" ]]; then
    echo "  MISSING  $fn — no such function"
    FAILED=1
  else
    args="$(q "SELECT COALESCE(string_agg(pg_get_function_arguments(p.oid), ' | '), '')
               FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
               WHERE n.nspname = 'public' AND p.proname = '$fn'")"
    echo "  ok       $fn($args)"
  fi
done < <(grep -oE "rpc\('[a-z_]+'" "$STORE" | sed "s/rpc('//;s/'//" | sort -u)

echo
echo "== Named arguments the worker sends =="
# Every p_* key in the file must exist as a parameter of some public function.
while read -r arg; do
  [[ -z "$arg" ]] && continue
  found="$(q "SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND '$arg' = ANY(p.proargnames)")"
  if [[ "$found" == "0" ]]; then
    echo "  MISSING  $arg — no public function takes this argument"
    FAILED=1
  else
    echo "  ok       $arg"
  fi
done < <(grep -oE "^\s+p_[a-z_]+:" "$STORE" | tr -d ' :' | sort -u)

echo
echo "== Columns the worker selects from product_sources =="
# The .select(...) list only: the table name on the from() line is skipped.
COLS="$(grep -A3 "from('product_sources')" "$STORE" | grep -v "from(" | grep -oE "'[a-z_, ]+'" | tr -d "'" | tr ',' '\n' | tr -d ' ' | sort -u)"
for col in $COLS; do
  [[ -z "$col" ]] && continue
  found="$(q "SELECT count(*) FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'product_sources' AND column_name = '$col'")"
  if [[ "$found" == "0" ]]; then
    echo "  MISSING  product_sources.$col"
    FAILED=1
  else
    echo "  ok       product_sources.$col"
  fi
done

echo
if [[ "$FAILED" == "0" ]]; then
  echo "WORKER CONTRACT OK"
else
  echo "WORKER CONTRACT BROKEN" >&2
  exit 1
fi
