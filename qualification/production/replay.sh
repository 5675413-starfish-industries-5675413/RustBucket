#!/usr/bin/env bash
# Rehearsals only. Verify existing private counters without launching more jobs.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
root=${1:?supply the study path}
study=${2:?supply the independent study SHA-256}
costs=examples/migration/economics/costs.json
field() {
  node -p 'JSON.parse(require("node:fs").readFileSync(process.argv[1]))[process.argv[2]]' "$1" "$2"
}
for key in sql typedoc; do
  usage="$root/usage-$key"
  pins="$usage/summary.json"
  report=$(mktemp "$usage/sensitivity.XXXXXXXX")
  node qualification/production/gate.mjs replay "$root" "$study" "$key" \
    "$usage/session" "$(field "$pins" session)" "$(field "$pins" capture)" \
    "$costs" "$(field "$pins" costs)" > "$report"
  pin=$(node -p 'require("node:crypto").createHash("sha256").update(require("node:fs").readFileSync(process.argv[1])).digest("hex")' "$report")
  python3 qualification/production/audit.py "$root" "$usage/session" "$costs" "$report" "$study" "$pin"
  mv "$report" "$usage/sensitivity-$pin.json"
  echo "$key $pin"
done
