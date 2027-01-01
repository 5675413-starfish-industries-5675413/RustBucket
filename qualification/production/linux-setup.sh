#!/usr/bin/env bash
# Run inside a disposable checkout, under an unprivileged account.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
if [[ $# != 2 || ! $1 = /* || ! $2 = /* ]]; then
  echo "Usage: bash qualification/production/linux-setup.sh /absolute/new-study /absolute/archives" >&2
  exit 2
fi
test ! -e "$1"
test -f "$2/sql.tgz"
test -f "$2/typedoc.tgz"
node qualification/production/host.mjs
test ! -e node_modules
test ! -e .venv
npm ci --no-fund --no-audit
cargo fetch --locked
python3 -m venv .venv
.venv/bin/python -m pip install -r bench/report/requirements.txt
make verify test-bench test-report test-migration-scope
node qualification/production/prepare.mjs "$1" "$2"
