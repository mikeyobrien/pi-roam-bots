# pi-roam-bots

Pi Roam `1.11.0` plugin: proactive AI coworker bots with calm attention budgets, Chief rollup, inline approvals, and ping traces.

## Stack & Layout
- Node `>= 26.15.1` (`.node-version`), ESM (`"type": "module"`), source-published TypeScript (`@earendil-works/pi-roam` peer + devDep only; zero runtime `dependencies`).
- `plugin.ts` — `roamBotsPlugin = plugin("roambots")` namespace maker.
- `contract.ts` — shared data-only contracts, schemas, kinds, requests, and RPCs (`./contract` export).
- `messages.ts` — English and German UI copy via `roamBotsPlugin.messages(...)`.
- `server.ts` — Durable SQLite tables, bot CRUD, session backing, read-only check-in engine, approval state machine, attention budget.
- `web.tsx` — `appView`, `thingPage`, `CodingRailSections` entry, animated SVG avatars, responsive coworker workspace, Proactivity Control Center.
- `test/*.test.ts` — server & `kindServer` tests (`@earendil-works/pi-roam/v1/testing`).
- `test/*.test.tsx` — page stand-in UI tests (`@earendil-works/pi-roam/v1/testing/page`).
- `test/*.test.mjs` — pure Node hygiene & manifest tests.

## Commands
- `npm run format` — `biome check --write .`
- `npm run typecheck` — `tsc -p .`
- `npm run check` — `tsc -p . && biome check --error-on-warnings . && pi-roam plugin check .`
- `npm test` — runs `test/*.test.ts` and `test/*.test.mjs` via `node --test` with `@earendil-works/pi-roam/v1/testing/register`
- `npm run test:page` — runs `test/*.test.tsx` via `node --test` with `@earendil-works/pi-roam/v1/testing/page`

## Rules
- Read `SPEC.md` and `PI_ROAM_SDK.md` before editing (avoid scanning `node_modules/@earendil-works/pi-roam` unless a single symbol is missing).
- Third-party plugin boundary only: import exclusively from `@earendil-works/pi-roam/v1*` (never direct `@earendil-works/chord/*` or host-internal `@earendil-works/elanor-react`).
- Every table/document change after initial release bumps its version with `evolveTable` / `migrate`; never mutate a shipped schema in place.
- Read-only proactive scans ONLY: external writes/sends require an explicit human-approved card (`principal.kind === "person"`).
- Never add skips/suppressions, hardcoded secrets, private paths/hostnames, SQL interpolation, or unescaped HTML interpolation.
