#!/usr/bin/env sh
set -eu

ROOT="${1:-$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)}"

hash_file() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | awk '{print $1}'
  else
    echo "WorkCell adapter integrity check requires sha256sum or shasum" >&2
    exit 70
  fi
}

verify() {
  relative="$1"
  expected="$2"
  file="$ROOT/$relative"
  if [ ! -f "$file" ] || [ "$(hash_file "$file")" != "$expected" ]; then
    echo "WorkCell adapter integrity check failed: $relative" >&2
    exit 70
  fi
}

verify "runtime/adapter.mjs" "37a2f18269f61e4062f30ffe3d364d45f97abfaae16a6c1423e135a276af4779"
verify "runtime/protocol.mjs" "65c95cb52334542bc5d896a3d5d25a2634abc10e2a538fc83ac782de159fa08d"
verify "runtime/providers.mjs" "33e4a1cb873ae85616f2b4b11019dddec6d8e52b7d09a78d840493651c1bf50c"
verify "package.json" "6fd0475f906ef3f7592f18809a45ff69895d0e78e056bfa93026627232e17d1c"
verify "npm-shrinkwrap.json" "b1712c389dac75d8f74bec73570bbab4d7c7c0ba8f363e9a847c31dcf162fce0"
verify "runtime/verify-dependencies.mjs" "f1a0a4281116850cb1a18e8176fa8436ca2ec4d352c52f1126c8d34f449766dc"
verify "runtime/dependencies.sha256" "12c8aeebce103cc601ad9993d4c0e5ed05ec71a292e3f522f4f5014d82188362"
verify "runtime/dependencies.files.gz.b64" "3a0917b38ee18d988ec03fea9c59b0232c3e0c68bb0974cdb12040be241e18cb"
node "$ROOT/runtime/verify-dependencies.mjs" "$ROOT"
