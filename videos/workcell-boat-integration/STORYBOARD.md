---
format: 1920x1080
duration: 24s
message: "Workcell makes Boat sandboxes portable, bounded, recoverable, and verifiable"
arc: "Jet-ski hook → Official reveal → Workcell explained → Sandbox controls → Install proof → Launch payoff"
audience: "developers running coding agents and CI workloads in cloud sandboxes"
mode: autonomous
music: host
captions: false
---

## Video direction

Palette and type come only from `frame.md`. The golden retriever and jet ski are the carrier; each world is entered through its wake, flag, or course marker. Reveals hit in hard chunks with a short anticipation and sharp settle; the water and dither may remain alive during holds, but titles and UI stay locked. Frame 3 contains the deliberate held read before Frame 4's install/payoff. Never front-load then freeze, never let every element float independently, and never use generic cards or an invented product UI.

## Frame 1 — Workcell × Boat

- status: animated
- src: compositions/frames/01-launch.html
- duration: 6s
- transition_in: cut
- scene: The golden retriever jet-ski hero tears across the moonlit ocean and the spray reveals the official integration lockup.
- poster: 3.2s
- reads: golden retriever on jet ski with Boat flag (0.0–1.0s); `WORKCELL × BOAT` (1.0–2.4s); `OFFICIAL INTEGRATION` (2.4–6.0s)
- sound: jet-ski engine rise and spray at open; integration title lands on the first strong synth hit
- type: hook_reveal
- persuasion: product + provider instantly legible
- blueprint: titlecard-reveal (Adapt)
- asset_candidates: assets/images/golden-retriever-jetski.webp; assets/logos/boat-mark.svg
- focal: assets/images/golden-retriever-jetski.webp
- roles: golden-retriever-jetski = background hero; boat-mark = composited flag mark
- sfx: engine-rise, water-spray, impact

Adapt: keep the titlecard's hero/title reveal; the spray acts as the wipe and the official mark rides the flag.

Scene 1 (0.0–1.0s): full-bleed hero plate enters from left with a fast lateral streak, water-level camera and layered foreground spray; the official cobalt Boat mark is perspective-skewed onto the white flag and stays attached.
Scene 2 (1.0–2.4s): a navy plate claims the right 46%; `WORKCELL × BOAT` assembles in two hard chunks with a stepped pixel shadow, asymmetric 54/46 layout.
Scene 3 (2.4–6.0s): `OFFICIAL INTEGRATION` locks below in an ice HUD rail; a selection bracket flashes once around `BOAT`, then the composition holds sharp while water shimmer continues.

## Frame 2 — One contract

- status: animated
- src: compositions/frames/02-contract.html
- duration: 6s
- transition_in: wake-wipe
- scene: The jet-ski wake becomes one portable workload lane while Boat is selected as the provider.
- poster: 3.0s
- reads: `ONE WORKLOAD CONTRACT` (0.0–1.8s); workload token travels through Workcell (1.8–3.8s); `ANY SANDBOX. SAME RULES.` and Boat selected (3.8–6.0s)
- sound: groove opens; two course-marker pops and a provider-selection click
- type: explanation
- persuasion: portability without hand-wavy abstraction
- blueprint: spatial-pan-stations (Adapt)
- asset_candidates: assets/logos/boat-mark.svg
- focal: animated workload token and course
- roles: boat-mark = selected provider station
- sfx: marker-pop, selection-click

Adapt: keep the pan-through-stations signature; the stations are Workcell contract, provider selection, and receipt rather than generic locations.

Scene 1 (0.0–1.8s): `ONE WORKLOAD CONTRACT` slams across the top third; below, a white workload capsule forms from the prior frame's spray in a layered-depth ocean course.
Scene 2 (1.8–3.8s): camera pans with the capsule through a cobalt `WORKCELL` gate; three labels stamp onto it one by one: `POLICY`, `LIMITS`, `ARTIFACTS`.
Scene 3 (3.8–6.0s): Boat's official mark is selected in a bracketed provider station; `ANY SANDBOX. SAME RULES.` lands full-width and holds as the capsule exits right.

## Frame 3 — Why sandbox users need it

- status: animated
- src: compositions/frames/03-controls.html
- duration: 6s
- transition_in: capsule-match-cut
- scene: Four Workcell control buoys transform a rough sandbox course into a clean verified lane.
- poster: 4.5s
- reads: `SANDBOXES SHOULD LEAVE` (0.0–1.4s); `RECEIPTS — NOT SURPRISES` (1.4–2.7s); policy/evidence/recovery/cleanup select in sequence (2.7–5.2s); verified lane holds (5.2–6.0s)
- sound: four distinct selection pops; music briefly thins under the held read
- type: need_proof
- persuasion: concrete reasons instead of a feature list
- blueprint: grid-card-assemble (Adapt)
- asset_candidates: assets/logos/boat-mark.svg
- focal: four arcade control buoys
- roles: boat-mark = provider anchor at finish line
- sfx: selection-pop x4

Adapt: retain the sequential assemble and selection burst; controls are physical buoys on one course, not four equal floating cards.

Scene 1 (0.0–1.4s): rough wave strips crowd the bottom half while `SANDBOXES SHOULD LEAVE` lands upper-left; the workload capsule wobbles between unmarked hazards.
Scene 2 (1.4–2.7s): `RECEIPTS — NOT SURPRISES` slams to dominant scale; the word `RECEIPTS` turns white and the course straightens.
Scene 3 (2.7–5.2s): `POLICY`, `EVIDENCE`, `RECOVERY`, and `CLEANUP` buoys rise one at a time along an S-curve; each selection emits a brief radial pixel burst and connects to the workload lane.
Scene 4 (5.2–6.0s): all four controls remain locked and readable; Boat mark waits at the finish while the frame deliberately holds.

## Frame 4 — Install, select Boat, run

- status: animated
- src: compositions/frames/04-install.html
- duration: 6s
- transition_in: flag-wipe
- scene: Two real terminal commands execute, a verified receipt lands, and the retriever jumps the jet ski through the final lockup.
- poster: 4.7s
- reads: install command (0.0–1.6s); run command (1.6–3.3s); `VERIFIED` receipt and `INSTALL. SELECT BOAT. RUN.` (3.3–4.6s); repository end card (4.6–6.0s)
- sound: terminal ticks; short riser into jet-ski jump impact; clean end sting
- type: proof_payoff_cta
- persuasion: exact real commands make adoption tangible
- blueprint: compose
- asset_candidates: assets/images/golden-retriever-jetski.webp; assets/logos/boat-mark.svg; assets/logos/boat-wordmark.svg
- focal: real terminal commands, then dog/flag payoff
- roles: golden-retriever-jetski = payoff hero; boat-mark and boat-wordmark = official integration lockup
- sfx: terminal-ticks, riser, jump-impact, end-sting

Compose: typewriter proof transforms into the end lockup; the verified receipt is the cause of the jet-ski payoff.

Scene 1 (0.0–1.6s): large navy terminal fills 86% of frame; `npm ci --prefix adapters/official` types on behind a block caret in mono.
Scene 2 (1.6–3.3s): second command types across two lines: `workcell run … --profile boat` and `--manifest …/boat/manifest.json --summary`; a compact JSON verdict resolves to `verified`.
Scene 3 (3.3–4.6s): terminal compresses into a white `VERIFIED` receipt chip; `INSTALL. SELECT BOAT. RUN.` slams in as the retriever and jet ski punch through the right edge with a spray burst.
Scene 4 (4.6–6.0s): official Boat mark and `WORKCELL × BOAT` assemble center; `OFFICIAL INTEGRATION` and `github.com/kujolang/workcell` hold over a calm navy ocean field for the end sting.
