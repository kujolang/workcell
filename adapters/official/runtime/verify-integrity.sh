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

verify "runtime/adapter.mjs" "10a253b396d31f8e7f4099809fa5eecb347ae031370a0c698bbecc85dcf74873"
verify "runtime/protocol.mjs" "cb3baecf65928019780633ef10f9f21b604e57483f58b9d1485d2244da58aad2"
verify "runtime/providers.mjs" "16ee2fe2c50586468981eebe52e58b085e572991114de944be054f40568787f4"
verify "runtime/boat.mjs" "20b485597440ea6cc85ca0aa23ee0420583201299fd85b0553894b4298ddb282"
verify "runtime/boat-worker.py" "d50097d2408feb9bc27a84d5f6654a9db2d99984015cee38ac41b24de54ac875"
verify "package.json" "62546125212cadc3bc8dc459162936b4fdd253c5bdf428a5a9f501b1a817061b"
verify "npm-shrinkwrap.json" "9704073640c18e1425c0838ea4a138d9fff2d70f0a7ce4bb55b93ea392132a4c"
verify "runtime/verify-dependencies.mjs" "f1a0a4281116850cb1a18e8176fa8436ca2ec4d352c52f1126c8d34f449766dc"
verify "runtime/dependencies.sha256" "70896e67d70207e4bc865074d7a3fa652e05339d055da9cd1859dd54ad3f8575"
verify "runtime/dependencies.files.gz.b64" "77a4b4becf213704285cfa1f37e8433d12a86255d65d857900575ab0b212fcd7"
node "$ROOT/runtime/verify-dependencies.mjs" "$ROOT"
