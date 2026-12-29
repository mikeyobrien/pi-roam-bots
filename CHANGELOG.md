# Changelog

## [0.1.0]

- Added durable SQLite bot roster (`tables.ts`, `contract.ts`, `server.ts`) with idempotent 5-bot (`Chief`, `Scout`, `Closer`, `Writer`, `Keeper`) and 5-topic seeding, full CRUD, pause/resume/archive, reordering, and real Pi Roam `SessionWorkspace` / `SessionControl` session backing.
- Added strict `readOnly: true` proactivity engine (`domain.ts`, `sources.ts`, `server.ts`) with SHA-256 deduplication, per-workspace check-in mutex, deterministic dry-run and opt-in demo check-ins, timezone-aware quiet hours across midnight, hourly ping caps, Chief Rollup batching, `"Why?"` traces, and 1-tap `Useful`/`Not useful` sensitivity feedback.
- Added fail-closed human-only (`principal.kind === "person"`) inline Approval Cards wired to native `BotApprovalRequest` via `raiseAsServer`, optimistic concurrency (`expectedVersion`), edit diffs, and append-only audit logs.
- Added native Pi Roam web workspace (`web.tsx`, `components/*`, `bots.module.css`, `messages.ts`) with `appView`, `thingPage`, `CodingRailSections`, session `sidePart`, animated rounded-square SVG avatars (`prefers-reduced-motion` aware), responsive desktop/foldable/mobile layouts using `--semantic-*` tokens (light + dark), Proactivity Control Center, and keyboard shortcuts (`Cmd/Ctrl+K`, `J`/`K`, `A`/`S`, `Esc`).
- Added comprehensive unit, `kindServer` persistence/security, proactivity, `pageStandIns` UI, and open-source hygiene test suites.
