# Boat provider

Status: **experimental, verified offline only**. Adapter version `0.1.0` targets
`workcell-backend/v1alpha1`, Workcell 1.3.1, and the Boat OpenAPI retrieved on
2026-12-27. No live provider behavior is claimed until the dedicated account and
credential gates pass.

Boat is an external adapter. Workcell core remains provider-neutral. The trusted
host adapter creates and deletes one Boat sandbox, installs the integrity-pinned
worker, and keeps the Boat key on the host. The worker runs the requested OCI
image as a restricted Docker container inside the Boat VM.

## Install and profile

Install the official adapter package with `npm ci --prefix adapters/official`
and select `adapters/official/boat/manifest.json`. The implementation uses a
small direct OpenAPI client instead of `@boatdev/sdk@1.17.0`: this preserves
explicit redirect rejection, bounded bodies, and exact recovery headers. The
reviewed SDK version and integrity remain recorded in the Boat research index.

```json
{
  "backend": "boat",
  "credential_ref": "env:BOAT_API_KEY",
  "adapter_options": {
    "boat": {
      "endpoint": "https://boat.dev/api/v1",
      "type": "small",
      "ttl_seconds": 600,
      "no_env": true,
      "snapshots": false,
      "monitoring": true,
      "org": "personal",
      "state_dir": "/absolute/operator-owned/workcell-boat-state"
    }
  }
}
```

The state directory must be a dedicated, non-symlink, mode-0700 directory. Its
mode-0600 ledgers contain ownership, canonical request hashes, idempotency keys,
Boat IDs, and deletion status, but never credentials or workload secrets.

Use a new scoped, expiring key. Verify the exact actions in the account before
live use; the expected minimum is sandbox create/read/delete-own, exec, and file
read/write. The adapter does not create or rotate keys. `network.write` is not
needed for the baseline lane and is currently a $500-plan feature for new
accounts.

## Supported boundary

The disposable lane requires `small`, a finite TTL, `noEnv: true`,
`snapshots: false`, monitoring on, and a fresh sandbox. The worker enforces exact
argv, Docker CPU/memory/PID limits, non-root identity, read-only container root,
tmpfs, dropped capabilities, no-new-privileges, private IPC, and
`--network none`. It verifies the uploaded worker and workspace digests, bounds
logs and transfers, records terminal state atomically, collects a NUL-safe Git
delta, and builds declared-only artifact archives.

Version 0.1.0 deliberately caps each workspace archive and artifact archive at
the Boat file API's 5 MiB limit. Signed-URL chunking is not enabled until its
redirect/origin and partial-transfer behavior has dedicated live evidence.

Those controls apply to the inner workload container. The outer Boat VM remains
writable and normally networked. `noEnv` withholds inherited account credentials;
it does not deny networking. Provider-level network policy, metadata blocking,
region placement, stable IP, tenant isolation, and compliance are unsupported or
unobserved in the baseline lane.

Create uses atomic run-ID and nonce labels plus Boat's `Idempotency-Key`. The
same canonical body/key can recover a lost response for the documented 24-hour
window. Inventory is read-only, follows label-filtered cursor pages, joins
results to the local ledger, and reports incomplete on ambiguity.

Destroy permanently deletes the exact sandbox with
`X-Ascii-Confirm-Delete`, persists the returned operation, and polls it to
`completed`. Boat's founder confirmed that replaying DELETE returns the same
operation, but this remains an experimental claim until the live lost-response
test records it. Archive, TTL, 404, or an empty sandbox list is not deletion
proof.

Named snapshots and environments are excluded because their selectors are
mutable; immutable selection is on Boat's roadmap. Stopped sandbox data has an
at-least-14-day provider retention guarantee, not permanent preservation. New
saved snapshots require the $100 plan. The $20 plan is sufficient for the
intended baseline only after the account's actual entitlements are observed;
ambassador credits are billing credit, not proof of plan features.

## Verification and live gate

Offline fixture certification requires no account:

```sh
tests/live_certification.sh boat --fixture
```

Live execution additionally requires both `WORKCELL_LIVE_AUTHORIZED=1` and
`WORKCELL_LIVE_BOAT=1`, `BOAT_API_KEY`, a reviewed external profile file, actual
plan/region metadata, a spend ceiling, and a mode-0700 evidence directory outside
the checkout. The harness caps the first smoke at one small sandbox, ten-minute
TTL, 120 seconds runtime, 10 MiB upload/download, and 256 KiB logs. It always
attempts permanent cleanup. Fixture evidence is not live or security evidence.

If cleanup is uncertain, retain the ledger and evidence, inspect the exact
sandbox and deletion-operation IDs, replay DELETE only for that owned sandbox,
and poll its recorded operation to `completed` before claiming zero resources.
