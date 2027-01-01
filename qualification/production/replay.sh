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
  report="$usage/sensitivity.json"
  node qualification/production/gate.mjs replay "$root" "$study" "$key" \
    "$usage/session" "$(field "$pins" session)" "$(field "$pins" capture)" \
    "$costs" "$(field "$pins" costs)" > "$report.tmp"
  pin=$(node -p 'require("node:crypto").createHash("sha256").update(require("node:fs").readFileSync(process.argv[1])).digest("hex")' "$report.tmp")
  python3 qualification/production/audit.py "$root" "$usage/session" "$costs" "$report.tmp" "$study" "$pin"
  echo "$key $pin"
  mv "$report.tmp" "$usage/sensitivity-$pin.json"
done
