# WorkCell + Boat: current integration plan

Reviewed **2026-12-27** against Workcell `4cf50db` (1.3.1), Kujo 1.11.0 at `82c79a67849d8b8c1ddf6998df3a64dea2c7aadc`, Boat's current public documentation and OpenAPI, `@boatdev/sdk@1.17.0`, and the Boat founder's September 30 answers supplied by the user. This supersedes conflicting provider facts in the [September 5 Box research](../box-adapter/README.md) and the September 30 Boat review. [Source hashes](source-index.json) identify the reviewed inputs. No Boat adapter implementation or live certification exists in this repository yet.

## Current position

Proceed with an **offline experimental external adapter** in `adapters/official`, followed by credential-gated live certification. Keep Workcell on the trusted controller host. Use one run-owned Boat VM and a pinned, digest-verified worker that supervises the requested OCI workload. Boat provides the VM, control plane, files, command transport and optional network policy. Workcell owns the exact workload contract, policy resolution, image and workspace identities, bounded evidence, verification, recovery and cleanup.

The worker remains necessary. Boat commands still accept a shell command string rather than structured argv, environment and stdin. The worker must validate a closed request, invoke Docker without caller-controlled shell interpolation, enforce the negotiated OCI controls and persist terminal state. A Boat saved snapshot may accelerate toolchain preparation later, but it cannot substitute for the workload image digest.

## What changed since September

| Area | Current evidence | Integration consequence |
| --- | --- | --- |
| Workcell baseline | 1.3.1 on Kujo 1.11.0. Recent hardening binds local execution to the prepared image, enforces complete byte counts and artifact writes, bounds archive expansion, redacts adapter errors before byte limits and uses host-owned Git metadata. | Rebase the implementation prompt and tests on 1.3.1. Boat results must satisfy the tighter protocol, log and archive checks. The alpha portable contract IDs remain unchanged. |
| Boat SDK | npm and Python are 1.17.0; npm integrity is `sha512-vrgflbAuz0OmtzGpMlt9gurch2jw9GfwngIO+9jRBSBgwyWOCaOYoIYhUvw5t0Qzx0z+YRFY3Hftd8H+iEUKFA==`. | The old 1.4.0 pin is obsolete. Review the generated client and OpenAPI diff, then pin 1.17.0 exactly if used. |
| Ownership | Create and fork accept up to 20 labels; list supports repeated exact `label=key=value` filters and returns labels. | Put the Workcell run ID and nonce in the create request atomically. Existing intent-only recovery can inventory an unknown create by both labels, so a new mutating recovery operation may not be needed. Pagination and organization scope still require tests. |
| Create recovery | The 24-hour same-account/key/body idempotency contract remains public. | Persist the canonical request and key before create; retry only the identical request. Labels provide cleanup discovery after the retry window or a controller crash. |
| Command lifecycle | Detached commands now have byte-offset polling, reconnectable streaming and `DELETE /sandboxes/{id}/commands/{processId}`; Boat sends TERM, then KILL after five seconds. Command submission is never retried automatically and a direct 502 may mean it ran. | Use a detached fixed worker entrypoint, persist its process ID, and implement exact cancellation. Keep the worker's terminal record because ambiguous submission still cannot be blindly replayed. |
| Network policy | Create/fork now accept outbound `open`/`deny`/allowlist and inbound `open`/`boat-only`; the API reports enforcement status. | Provider-level isolation is available, closing the old API gap. A new account needs the $500 plan and an `evals` or custom key with `network.write`. The $20 certification lane must report provider network controls unsupported and rely only on the inner OCI boundary. |
| Disposable storage | Create accepts `snapshots: false`; stopping then erases the disk and resume/fork are unavailable. Monitoring can also be disabled, but doing so removes command history, processes and metrics. | Use `snapshots: false` for the first disposable, no-secret certification. Keep monitoring on initially because Workcell needs command status and logs. Permanently delete after collection. |
| Machine types | Current create schema and SDK expose `small`, `default`, `large` and `xlarge`. | The earlier OpenAPI/SDK mismatch is closed. Initial certification still uses `small`; profile validation may expose other sizes only with plan-aware capability evidence. |
| Retention | Automatic stopped-sandbox data is guaranteed for at least 14 days, not forever. Saved snapshots have no scheduled expiry but require a $100+ plan for new accounts and may incur overage. | Do not describe stopped sandboxes as permanent preservation. Snapshot-backed Workcell preservation remains a separate lifecycle milestone. |
| Pricing and trial | A new account gets a seven-day, card-required trial: 25 aggregate hours, two concurrent sandboxes, two-hour maximum TTL, and no new saved snapshots. Feature gates now start at $100 for saved snapshots/large, $250 for xlarge/webhooks, and $500 for network controls/ZDR/customer-held keys. | The trial or $20 plan is enough for the disposable small-sandbox smoke, but not provider-level network-deny certification on a new account. Query `GET /limits?include=features` during preflight. |

Sources: [API](https://docs.boat.dev/api/v1), [OpenAPI](https://docs.boat.dev/openapi/boat-v1.yaml), [SDK](https://docs.boat.dev/sdks/typescript), [key scopes](https://docs.boat.dev/api-keys/scopes), [network policy](https://docs.boat.dev/network-policy), [snapshots](https://docs.boat.dev/snapshots), [retention](https://docs.boat.dev/data-retention), [pricing](https://docs.boat.dev/pricing), [trial](https://docs.boat.dev/free-trial).

## Provider guarantees and remaining limitations

1. **Unknown-create ownership is now representable.** Send immutable Workcell run-ID and nonce labels in the same create request and inventory by both labels. Inventory must traverse every page, remain in the same account/organization scope and reject missing, duplicate or mismatched ownership. A cancelled create is reported once and may then disappear; an empty complete inventory therefore means there is no remaining owned resource, not that execution succeeded.
2. **Create/fork retry remains bounded.** Retry the exact account, `Idempotency-Key` and canonical body. Handle `idempotency_in_progress`, reject `idempotency_key_reused`, and never change the body under the same key. The adapter should do bounded in-call retry; Workcell recovery remains cleanup-oriented rather than a hidden resume of execution.
3. **Delete replay still needs live certification.** The founder confirmed that repeating DELETE for the same sandbox ID returns the same deletion operation. Current public deletion docs still describe acceptance and polling but do not state that replay guarantee. Persist the sandbox and operation IDs, preserve `X-Ascii-Confirm-Delete`, replay only the exact target and poll to `completed`. A 404 or empty sandbox list alone is not proof that stored data was erased.
4. **Immutable launch selection remains the provider gap.** Saved snapshots expose an immutable `snapshotId`, but create still accepts the mutable saved-snapshot name or a share code, not the immutable ID. Post-create origin evidence does not close the selection race. Keep reusable-template mode experimental and use fresh `noEnv` sandboxes in the first certification.
5. **Structured workload invocation remains a Workcell responsibility.** Boat's command API is a shell-string transport. Invoke only a fixed worker command. Exact argv, environment, working directory, image digest, resource limits, read-only root, PID limits and artifact policy belong inside the worker/OCI boundary.
6. **Provider network controls are plan-dependent.** When available, request the exact policy at create and wait for `enforced`. Otherwise advertise only the Docker control actually observed. `noEnv` removes inherited credentials; it does not deny networking.
7. **Remote preservation remains unimplemented.** The portable coordinator still performs normal destruction before recording preservation. Do not make `destroy` mean stop or archive. A later provider-neutral retention change must record the snapshot identity, retention deadline, cleanup owner, reconstruction limits and eventual deletion proof.
8. **No account means no live claim.** Fixtures can validate request construction, state machines, error handling and protocol behavior. Only the real account can establish key scopes, plan features, VM behavior, Docker controls, cancellation, cost, deletion replay and complete cleanup.

## Current repository state

What exists now:

- provider-neutral external adapter protocol and recovery journals;
- official E2B, Vercel Sandbox and Daytona adapters with offline conformance;
- Boat/Box architecture research and a refreshed local-only implementation prompt;
- Workcell contracts needed for ownership, cancellation, collection, export, cleanup and evidence.

What does **not** exist now:

- a `boat` manifest or executable wrapper;
- Boat code in `adapters/official/runtime`;
- a pinned Boat SDK dependency or direct HTTP client;
- the in-VM worker;
- Boat fixtures, protocol tests or credential-gated live tests;
- Boat operator documentation under `docs/providers`;
- any live-certified Boat capability or release artifact.

## Implementation milestones

| Milestone | Deliverable and exit gate |
| --- | --- |
| M0: research refresh | **Complete.** Current Workcell/Kujo baselines, Boat OpenAPI/docs, SDK 1.17.0, feature gates and source hashes are recorded. Founder answers remain preserved as direct confirmation. |
| M1: offline adapter | Add the Boat manifest/wrapper, exact dependency pin or reviewed direct client, strict profile, durable state ledger and deterministic fake transport. Cover atomic labels, pagination, lost create response, expired idempotency, cancelled create, delete replay, scope/plan failures, partial transfer and setup failure. No account required. |
| M2: disposable execution | Add the digest-verified worker, exact OCI invocation, workspace/image verification, detached command lifecycle, cancellation, bounded logs/artifacts and unconditional deletion. Default to `small`, `noEnv: true`, `snapshots: false`, short TTL and no task secrets. |
| M3a: baseline live certification | On the trial or $20 plan, use one harmless small sandbox. Certify key scope, create/retry, labels/inventory, worker readiness, Docker controls, cancellation, export, usage and repeated DELETE cleanup. Report provider-level network controls unsupported unless `GET /limits` says otherwise. |
| M3b: enhanced network certification | Only with the network-controls feature, create with outbound `deny` and inbound `boat-only`, verify `enforced`, test allowed Boat control traffic and denied workload traffic, then clean up. Do not make this a prerequisite for the baseline adapter. |
| M4: retention extension | Add provider-neutral retain/snapshot semantics, use saved snapshots only with immutable-selection caveats, verify bounded evidence retrieval, retention expiry and later deletion. This is separate from disposable execution. |

The best next step is M1. The current API closes enough of the earlier ownership and cancellation gaps to build the offline adapter without changing the Workcell protocol first. The one provider question still worth sending Boat is whether create can accept an immutable saved-snapshot ID, or whether such a selector now has a committed delivery target.

## Founder clarification retained

On 2026-09-30 the user supplied Boat's founder response:

1. Create and fork recover by retrying the same `Idempotency-Key`; the retry returns the same sandbox.
2. Re-send DELETE for the sandbox ID; it returns the same deletion operation.
3. Atomic immutable snapshot/environment selection was not available and was on the roadmap.

The first answer remains publicly documented. The second remains a testable direct contract rather than an explicit public replay guarantee. The third remains unresolved in the current create schema.

## Evidence boundary

This refresh used current public documentation, OpenAPI, npm/PyPI package metadata and local Workcell source. It did not use a Boat account, API key, billable sandbox or live provider call. Provider documents are claims until live certification records the observed behavior. Offline adapter success will not certify isolation, retention, billing or cleanup on Boat.
