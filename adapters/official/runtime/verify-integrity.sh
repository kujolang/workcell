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
verify "runtime/protocol.mjs" "31c5887eda1d29a1a73e1e248025a8c6ca91caf7a6081356ab309e2ce6e32fe7"
verify "runtime/providers.mjs" "16ee2fe2c50586468981eebe52e58b085e572991114de944be054f40568787f4"
verify "package.json" "d204c260104007d7f2beb7cf0a1b7fdbd5fdc827d0f834621671b20eeb1ccd3a"
verify "npm-shrinkwrap.json" "9704073640c18e1425c0838ea4a138d9fff2d70f0a7ce4bb55b93ea392132a4c"
verify "runtime/verify-dependencies.mjs" "f1a0a4281116850cb1a18e8176fa8436ca2ec4d352c52f1126c8d34f449766dc"
verify "runtime/dependencies.sha256" "70896e67d70207e4bc865074d7a3fa652e05339d055da9cd1859dd54ad3f8575"
verify "runtime/dependencies.files.gz.b64" "77a4b4becf213704285cfa1f37e8433d12a86255d65d857900575ab0b212fcd7"
node "$ROOT/runtime/verify-dependencies.mjs" "$ROOT"
