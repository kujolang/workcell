# Boat launch video

The current 26.5-second cut lives in `index.html`. Run `npm ci`, then
`npm run render -- --fps 30 --quality delivery --output renders/workcell-boat-v2.mp4`.
The four unmounted HTML compositions and original storyboard document the first cut.

Brian reads `narration.txt` with ElevenLabs `eleven_v4`. The mix uses the original
score and leaves a pause before the install card. Use `launch.vtt` with the mixed
video. The example assumes a configured Boat profile and an installed Workcell CLI.
The receipt illustrates a successful run. Confirm live certification before launch.

## Original cut

- Final composition: 24 seconds, 1920×1080, 30 fps.
- Launch framing intentionally speaks from the future verified release state; do not publish before live certification and release promotion are complete.
- HyperFrames check `312a59aa-d99e-4c73-86d4-2716015001ec`: passed with zero lint, runtime, layout, or audio errors. The remaining overlap warning is the intentional 0.6-second scene crossfade.
- Review snapshots: all four story beats, transition seams, phone-width reductions, payoff, and end card inspected.
- Delivery render: `renders/workcell-boat-official-integration-launch.mp4` (local launch artifact, intentionally ignored by Git).
- Render verification: 24.0 seconds, 1920×1080, 30 fps, audio present.
