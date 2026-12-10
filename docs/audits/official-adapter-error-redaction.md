# Official adapter error redaction

The official E2B, Vercel Sandbox, and Daytona adapters now redact provider errors before applying the 2,048-character output limit. Redaction covers the configured credential and workload secret values in their raw and base64 forms. Error codes, protocol fields, and the length limit are preserved.

Adapter verification used the default-branch baseline `bae338f37bc1090b1e2023bc8dc424ac9bed4b39` and local fixtures on Node 26.12.1. The suite passed 30 tests at baseline and 31 after the change. The added test uses synthetic credentials. The adapter integrity manifest was regenerated and verified.

Commands run from `adapters/official`:

- `npm ci --ignore-scripts --no-audit`
- `npm run integrity:update`
- `npm run integrity:check`
- `npm test`

The bundled node-tar advisories remain open. This change preserves the package graph.

The follow-up keeps combined stdout and stderr within the requested UTF-8 byte budget. A character that would exceed the limit is omitted, preserving a valid prefix. The unused bytes can be applied to stderr. The truncation flag records omitted output. The full adapter suite passed all 32 tests after this change, and the regenerated package integrity metadata passed verification.
