# Build `pi-roam-bots` (Pi Roam `1.11.0` Plugin)

Read `AGENTS.md`, `PI_ROAM_SDK.md`, and `SPEC.md` completely before editing code. Do NOT scan all of `node_modules/@earendil-works/pi-roam` — use `PI_ROAM_SDK.md` and only look up an individual `.d.ts` symbol if `tsc` asks for it. Start writing files right away!

Deliver `pi-roam-bots` cleanly across the 4 milestones defined in `SPEC.md`:
- **M1:** Durable SQLite bot roster (`bots`, `bot_topics`, `bot_proactive_items`, `bot_approval_cards`, `bot_feedback`, `bot_attention_settings`, `bot_check_runs`), seeded 5-bot roster (`Chief`, `Scout`, `Closer`, `Writer`, `Keeper`) + 5 topics, full bot CRUD, and native Pi Roam session backing (`SessionWorkspace` / `SessionControl` with an injectable adapter for clean tests).
- **M2:** Strict `readOnly: true` proactivity engine with deduplication, deterministic `triggerCheckIn({ dryRun, includeDemo })`, ADHD-friendly attention budget (quiet hours across midnight, max pings/hour, Chief Rollup keeping urgent approvals visible), fail-closed `decideApprovalCard` (`principal.kind === "person"`, optimistic concurrency, append-only audit trail, native `BotApprovalRequest` via `raiseAsServer`), and 1-tap `Useful`/`Not useful` feedback loop updating sensitivity + `"Why?"` trace records.
- **M3:** Native Pi Roam web surface (`appView`, `thingPage`, `CodingRailSections`, optional `sidePart`) with expressive animated rounded-square SVG avatars (`idle`, `scanning`, `unread`, `waiting`, `paused` + `prefers-reduced-motion`), responsive 3-pane desktop / 2-pane (`712x844`) / single-pane mobile (`390x844`) layout styled exclusively with `--semantic-*` CSS tokens (light + dark), inline Approval Cards (`Send`/`Edit`/`Skip`/`Cancel`), `"NEW"` divider, `"Why?"` trace popover, Proactivity Control Center (`Topics` · `Follow-ups` · `Alerts` · `Sources` · `Attention`), keyboard shortcuts (`Cmd/Ctrl+K`, `J`/`K`, `A`/`S`, `Esc`), and crisp copy with zero taglines.
- **M4:** Open-source polish (`README.md`, `CHANGELOG.md`, MIT `LICENSE`), zero private paths/hostnames/secrets, `>= 40` real passing tests (`0` skipped), and green `npm run check`, `npm test`, and `npm run test:page`.

## Rules
- Stay strictly within the Pi Roam `1.11.0` third-party plugin boundary (`@earendil-works/pi-roam/v1*` only; never import `@earendil-works/chord/*` or `@earendil-works/elanor-react` directly).
- Keep `test/smoke.test.mjs` green and add focused tests in `test/domain.test.ts`, `test/server.test.ts`, `test/proactivity.test.ts`, and `test/bots-view.test.tsx`.
- Emit `slice.passed` between completed milestones when later milestones remain; only emit `review.passed` + `LOOP_COMPLETE` once ALL 4 milestones, `>= 40` real tests, `npm run check`, `npm test`, and `npm run test:page` are green.
- Never weaken tests, add skips/suppressions, interpolate SQL or unescaped HTML, hardcode secrets, or leave stray temp/log files.
