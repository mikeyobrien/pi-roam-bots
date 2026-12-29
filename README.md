# Bots

`pi-roam-bots` brings proactive AI coworker bots natively to **Pi Roam `1.11.0`**.

Named coworker bots (`Chief`, `Scout`, `Closer`, `Writer`, `Keeper`, plus custom bots) check in read-only across your workspaces, route work through real Pi Roam sessions, respect calm attention budgets and Chief Rollup mode, and surface structured inline approval cards with transparent `"Why?"` traces before taking any external action.

## Features

- **Durable coworker roster:** SQLite-backed bots (`bots`, `bot_topics`, `bot_proactive_items`, `bot_approval_cards`, `bot_feedback`, `bot_attention_settings`, `bot_check_runs`) with idempotent 5-bot and 5-topic seeding per workspace, full CRUD, custom persona/model/thinking tier, pause/resume/archive, and deterministic ordering.
- **Real Pi Roam sessions:** Binds bots to real Pi Roam `SessionWorkspace` / `SessionControl` sessions with idempotent message dispatch and transparent failure handling (never fabricated replies).
- **Strict read-only proactivity:** Source adapters (`pi_sessions`, `pi_requests`, `pi_docs`, opt-in `demo_fixtures`) are enforced `readOnly: true` at runtime before scanning, deduplicated for 24 hours, and serialized per workspace.
- **Calm attention budgets:** Configurable `maxPingsPerHour`, timezone-aware quiet hours (including midnight wrap), and `Chief Rollup` batching while keeping urgent human approvals visible in `Waiting`.
- **Fail-closed inline approvals & `"Why?"` traces:** Human-only (`principal.kind === "person"`) approval cards (`Send`, `Edit`, `Skip`, `Cancel`) backed by native `BotApprovalRequest`, optimistic concurrency, append-only audit trails, 1-tap `Useful`/`Not useful` sensitivity feedback (`+8`/`-12`), and inspectable trace popovers.
- **Native Pi Roam UI:** `appView` (`roambots.app`), `thingPage` (`roambots.roster`), `CodingRailSections` entry, session `sidePart`, expressive animated SVG avatars (respecting `prefers-reduced-motion`), responsive 3-pane / 2-pane / single-pane layouts styled with `--semantic-*` tokens (light + dark), and keyboard shortcuts (`Cmd/Ctrl+K`, `J`/`K`, `A`/`S`, `Esc`).

## Requirements

- Node.js `>= 26.15.1` (see `.node-version`)
- Pi Roam `1.11.0`

## Install in Pi Roam

```sh
pi-roam plugin install /path/to/pi-roam-bots
```

Or add the folder on Pi Roam's **Plugins** page and click **Apply**.

## Development & Verification

```sh
npm install --ignore-scripts
npm run check
npm test
npm run test:page
```

- `npm run check` runs `tsc -p .`, `biome check --error-on-warnings .`, and `pi-roam plugin check .`.
- `npm test` runs domain, server (`kindServer`), proactivity, and hygiene tests.
- `npm run test:page` runs `pageStandIns` UI tests covering the workspace, avatars, approval cards, Control Center, keyboard shortcuts, ticks, dark mode, and mobile/foldable viewports.

## Try a Dry-Run or Demo Check-In

Open **Control Center** in the Bots workspace and click **Run dry-run** to preview emitted, rolled-up, suppressed, and deduped counts without mutating items, approval cards, or unread badges. Click **Load demo signals** (in an empty thread or Control Center) to populate deterministic sample pings and a waiting approval card via `triggerCheckIn({ dryRun: false, includeDemo: true })`.

## Architecture & Specification

See [`SPEC.md`](./SPEC.md) for the full schema, RPC contract, attention budget rules, approval state machine, and UI blueprint.

## License

[MIT](./LICENSE)
