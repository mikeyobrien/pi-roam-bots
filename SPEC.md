# `pi-roam-bots` Specification (Pi Roam `1.11.0`)

`pi-roam-bots` (`roambots`) is an open-source **Pi Roam `1.11.0`** plugin that brings proactive AI coworker bots natively into Pi Roam — combining the warmth and clarity of named coworker threads with **real Pi Roam session backing**, **strict read-only proactivity**, **ADHD-friendly attention budgets & Chief Rollup**, **native Pi Roam approval requests**, and **transparent `"Why did this bot ping me?"` traces**.

---

## 1. Product Vision & How `pi-roam-bots` Surpasses OpenBot

Baseline parity cues inspired by proactive agent coworker UX:
- Named coworker bots (`Chief` / Chief of staff, `Scout` / Research, `Closer` / Sales, `Writer` / Content, `Keeper` / Operations, plus `+ New bot`) with expressive rounded-square animated avatars.
- Left roster with `All` / `Unread` / `Waiting for you` triage, search, unread badges, concise preview snippets, timestamps, and an unread `"NEW"` divider in threads.
- Structured inline **Approval Cards** (`Waiting for you` amber badge, `To` / `Subject` / payload or action diff, `Skip` / `Cancel` / `Send` / `Edit`).
- **Proactivity Control Center** (`Topics` · `Follow-ups` · `Alerts` · `Sources` · `Attention`): master toggle, per-topic toggles with crisp single-line examples (`Deadlines`, `Replies`, `Next steps`, `Conflicts`, `Ideas`).

Where `pi-roam-bots` **surpasses** OpenBot:
1. **Real Native Session Backing (No Fake Chat):** Every bot binds to a real Pi Roam `SessionWorkspace` (`@earendil-works/pi-roam/v1/sessions`) and dispatches replies via `SessionControl.send`, preserving full transcript history, tools, models, and permissions.
2. **ADHD-Friendly Attention Budget & Chief Rollup:** Quiet hours (timezone-aware), max pings/hour cap, per-topic priority (`urgent` | `normal` | `digest`), and a one-click **Chief Rollup** toggle that calmly batches non-urgent pings into Chief's brief while still surfacing urgent `Waiting for you` approval cards immediately.
3. **Strict Read-Only Proactivity & Fail-Closed Approvals:** Proactive check-ins ONLY read authorized sources; they never send, post, or mutate externally without an explicit human approval transition backed by Pi Roam's native `request` system (`principal.kind === "person"`).
4. **1-Tap Feedback Loop & `"Why?"` Trace:** Every proactive ping carries a structured trace record (`source`, `topic`, `signal`, `score`, `budgetDecision`, `policySnapshot`, `excerptHash`). Users tap `Useful` / `Not useful` in one click to adapt per-bot/per-topic sensitivity scores deterministically, and inspect `"Why did this bot ping me?"` inline at any time.
5. **Deterministic Live Dry-Run / Trigger Check-In:** Users and tests can run `triggerCheckIn({ dryRun: true | false })` to preview exactly which pings would fire, be batched into Chief Rollup, be deduplicated, or be suppressed by quiet hours / hourly cap / sensitivity threshold — with zero LLM cost and zero side effects.
6. **Keyboard-First & 100% Native Pi Roam Theme:** Supports both light and dark themes via Pi Roam's `--semantic-*` CSS custom properties, full keyboard triage (`Cmd/Ctrl+K`, `J`/`K`, `A`/`S`, `Esc`), and responsive layouts across desktop, foldable (`712x844`), and mobile (`390x844`).

---

## 2. Verified Pi Roam `1.11.0` SDK Boundaries

Strict third-party plugin rules (verified against `@earendil-works/pi-roam@1.11.0`):
- **Plugin manifest (`plugin.json`):** `name: "roambots"`, `version` synced with `package.json`, `icon: "smart_toy"`, `requires: ["pi.sessions", "pi.transcript"]`, `$schema: "https://pi.dev/schemas/pi-roam-plugin.schema.json"`.
- **Package layout (`package.json`):** `"type": "module"`, `exports: { "./contract": "./contract.ts" }`, `engines: { "node": ">=26.15.1" }`, `@earendil-works/pi-roam` strictly in `peerDependencies` (`^1.11.0`) and `devDependencies` (`1.11.0`), **zero** runtime `dependencies` (never declare React, React DOM, or Elanor).
- **Allowed imports:** Exclusively `@earendil-works/pi-roam/v1`, `@earendil-works/pi-roam/v1/server`, `@earendil-works/pi-roam/v1/sessions`, `@earendil-works/pi-roam/v1/web`, `@earendil-works/pi-roam/v1/web/coding`, `@earendil-works/pi-roam/v1/web/transcript`, `@earendil-works/pi-roam/v1/testing`, and `@earendil-works/pi-roam/v1/testing/page`.
- **Forbidden imports:** Never import `@earendil-works/chord/*` directly, never import host-internal `@earendil-works/elanor-react`, and never hardcode machine-local paths in config or tests.
- **Verified host surfaces used:**
  - `plugin("roambots")` (`@earendil-works/pi-roam/v1`) for `thing`, `request`, `table`, `app`, `view`, `messages`, `local`, `remote`, `id`.
  - `thingServer`, `serveRequestTypes`, `raiseAsServer`, `makeWorkspace`, `makeThing`, `callerKey`, `openNodeSqliteDatabase` (`@earendil-works/pi-roam/v1/server`).
  - `SessionWorkspace`, `SessionControl`, `SessionStart`, `ConversationChoice`, `SessionPresence` (`@earendil-works/pi-roam/v1/sessions`).
  - `appView`, `thingPage`, `useHeld`, `useAction`, `useMessages`, `useCommand`, `useRoute`, `SmartToyIcon`, `ChatBubbleIcon`, `ForumIcon`, `InboxIcon`, `ErrorLine` (`@earendil-works/pi-roam/v1/web`).
  - `CodingRailSections` (`@earendil-works/pi-roam/v1/web/coding`) for quick access to the Bots workspace from Pi Roam's sidebar rail.
  - `SessionParts` / `sidePart` (`@earendil-works/pi-roam/v1/web/transcript`) optional compact pane launcher for jumping between a bot's active session and its inbox.
- **Scheduling reality on `1.11.0`:** Pi Roam `1.11.0` does **not** ship a built-in cron/scheduler plugin. Periodic check-ins MUST use an owned timer inside the server facet that aborts cleanly on shutdown/`ctx.signal` (with no overlapping runs via per-workspace mutex) and is paired with the deterministic `triggerCheckIn` RPC.
- **Theme tokens (`--semantic-*`):** Style strictly via CSS Modules referencing Pi Roam's real tokens (`--semantic-color-background-canvas`, `--semantic-color-background-surface`, `--semantic-color-background-fill-primary`, `--semantic-color-background-fill-primary-hover`, `--semantic-color-background-fill-secondary`, `--semantic-color-background-fill-secondary-warning`, `--semantic-color-background-fill-ghost-neutral-hover`, `--semantic-color-background-fill-selected`, `--semantic-color-border-primary`, `--semantic-color-border-secondary`, `--semantic-color-border-warning`, `--semantic-color-text-primary`, `--semantic-color-text-secondary`, `--semantic-color-text-warning`, `--semantic-color-text-positive`, `--semantic-color-text-negative`, `--semantic-color-focus-ring`, `--semantic-dimension-radius-small|medium|large|full`, `--semantic-dimension-space-gap-x-small|small|medium|large`, `--semantic-dimension-space-padding-small|medium|large`, `--semantic-font-family-ui`, `--semantic-font-family-code`, `--semantic-typography-ui-primary|secondary|tertiary`, `--semantic-font-weight-ui-emphasis|regular|selected`). Provide clean fallback values so both standalone `pageStandIns` and full light/dark Pi Roam themes render sharply.

---

## 3. Architecture & File Layout

Keep files focused, readable, and modular (`contract.ts` remains data-only with zero server/DOM imports):

```text
plugin.ts                # roamBotsPlugin = plugin("roambots")
messages.ts              # EN + DE user-facing copy (minimal, zero taglines)
contract.ts              # Shared schemas, BotsRosterKind, BotApprovalRequest, RPC shapes
tables.ts                # Durable SQLite tables (version: 1 base definitions)
domain.ts                # Pure state machines, dedupe, attention budget, Chief rollup, scoring
sources.ts               # Read-only source adapter interface + built-in Pi Roam adapters
server.ts                # Server facet: Durable store, CRUD, session binding, check-ins, approvals
components/
  BotAvatar.tsx          # Expressive animated rounded-square SVG avatar component
  BotRoster.tsx          # Left roster with All/Unread/Waiting pills, search, Chief Rollup toggle
  BotThread.tsx          # Active bot thread, NEW divider, ping bubbles, Why trace, composer
  ApprovalCard.tsx       # Structured inline approval card (Send / Edit / Skip / Cancel)
  ControlCenter.tsx      # Proactivity Control Center (Topics/Follow-ups/Alerts/Sources/Attention)
bots.module.css          # Native --semantic-* CSS Module (light + dark, responsive, reduced-motion)
web.tsx                  # Web facet: appView, thingPage, CodingRailSections, keyboard shortcuts
test/
  smoke.test.mjs         # Pure Node stdlib hygiene, manifest, license, open-source scan
  domain.test.ts         # Unit tests: state machines, budget, quiet hours, Chief rollup, scoring
  server.test.ts         # Durable SQLite + kindServer integration tests (persistence, auth, CRUD)
  proactivity.test.ts    # Read-only scan, dedupe, dry-run, feedback, approval fail-closed tests
  bots-view.test.tsx     # Page stand-ins UI tests (roster, thread, approval card, control center, a11y)
```

---

## 4. Durable SQLite Schema (`tables.ts`, all `version: 1`)

All SQLite persistence uses Pi Roam's Chord table API (`roamBotsPlugin.table(...)` / `self.table(...)` / `self.tx(...)`). No raw interpolated SQL anywhere. Every table stores opaque IDs and scalar/JSON columns without wire-level regex constraints (per `docs/data.md`).

1. **`bots`** — key: `["workspace", "botId"]`, indexes: `by_workspace_order: ["workspace", "sortOrder", "botId"]`, `by_workspace_slug: ["workspace", "slug"]`
   - `workspace: str()`, `botId: str()`, `slug: str()`, `name: str()`, `role: str()`
   - `persona: str()` (custom `AGENTS.md` / persona instructions)
   - `color: str()`, `avatarStyle: str()` (`"chief" | "scout" | "closer" | "writer" | "keeper" | "custom"`)
   - `modelId: str()`, `thinkingTier: str()` (`"low" | "medium" | "high" | ""`)
   - `status: str()` (`"active" | "paused" | "archived"`)
   - `boundSessionId: str()` (real Pi Roam `SessionId` when linked, `""` before first bind)
   - `proactivityOverride: str()` (`"inherit" | "on" | "off"`)
   - `sortOrder: int()`, `unreadCount: int()`, `lastReadAt: EpochMs`, `lastActivityAt: EpochMs`, `createdAt: EpochMs`, `updatedAt: EpochMs`

2. **`bot_topics`** — key: `["workspace", "topicId"]`, indexes: `by_workspace: ["workspace", "sortOrder", "topicId"]`
   - `workspace: str()`, `topicId: str()` (`"deadlines" | "replies" | "next_steps" | "conflicts" | "ideas"` + custom)
   - `label: str()`, `example: str()`, `category: str()` (`"topics" | "follow_ups" | "alerts"`)
   - `enabled: bool()`, `priority: str()` (`"urgent" | "normal" | "digest"`)
   - `sensitivity: int()` (`1..100`, default `50`; adjusted deterministically by feedback)
   - `sortOrder: int()`, `updatedAt: EpochMs`

3. **`bot_proactive_items`** — key: `["workspace", "itemId"]`, indexes: `by_bot_created: ["workspace", "botId", "createdAt", "itemId"]`, `by_dedupe: ["workspace", "dedupeKey", "itemId"]`, `by_rollup: ["workspace", "rolledUp", "createdAt", "itemId"]`
   - `workspace: str()`, `itemId: str()`, `botId: str()`, `topicId: str()`
   - `kind: str()` (`"question" | "update" | "draft" | "brief"`)
   - `title: str()`, `body: str()`, `sourceAdapter: str()`, `sourceRef: str()`, `excerpt: str()`, `dedupeKey: str()`
   - `priority: str()` (`"urgent" | "normal" | "digest"`)
   - `score: int()` (`0..100`), `rolledUp: bool()`, `readAt: int()` (`0` = unread, else epoch ms)
   - `traceJson: str()` (structured `"Why did this bot ping me?"` trace: `{ source, topic, signal, score, threshold, budgetDecision, rollupApplied, policySnapshot, excerptSha256, checkedAt }`)
   - `createdAt: EpochMs`

4. **`bot_approval_cards`** — key: `["workspace", "cardId"]`, indexes: `by_bot_status: ["workspace", "botId", "status", "cardId"]`, `by_status: ["workspace", "status", "createdAt", "cardId"]`
   - `workspace: str()`, `cardId: str()`, `botId: str()`, `itemId: str()`
   - `linkedRequestId: str()` (native Pi Roam `request` ID from `raiseAsServer` when wired)
   - `actionKind: str()` (`"email_send" | "message_send" | "doc_edit" | "task_create" | "session_dispatch" | "custom"`)
   - `title: str()`, `targetLabel: str()`, `targetValue: str()`, `subject: str()`, `body: str()`, `diffText: str()`
   - `status: str()` (`"waiting" | "approved" | "edited" | "skipped" | "cancelled"`)
   - `version: int()` (optimistic concurrency guard; increments on every state change)
   - `editedSubject: str()`, `editedBody: str()`
   - `decidedBy: str()`, `decidedAt: int()`, `decisionNote: str()`, `auditJson: str()` (append-only JSON array of `{ at, actor, from, to, note }`)
   - `createdAt: EpochMs`, `updatedAt: EpochMs`

5. **`bot_feedback`** — key: `["workspace", "feedbackId"]`, indexes: `by_bot_topic: ["workspace", "botId", "topicId", "createdAt", "feedbackId"]`
   - `workspace: str()`, `feedbackId: str()`, `itemId: str()`, `botId: str()`, `topicId: str()`
   - `verdict: str()` (`"useful" | "not_useful"`)
   - `actor: str()`, `previousSensitivity: int()`, `nextSensitivity: int()`, `createdAt: EpochMs`

6. **`bot_attention_settings`** — key: `["workspace"]`
   - `workspace: str()`, `masterEnabled: bool()`, `chiefRollupEnabled: bool()`
   - `maxPingsPerHour: int()` (`0..60`, default `4`)
   - `quietHoursEnabled: bool()`, `quietStartHour: int()` (`0..23`, default `22`), `quietEndHour: int()` (`0..23`, default `8`)
   - `timezone: str()` (IANA TZ string, default `"UTC"`)
   - `enabledSourcesJson: str()` (JSON array of `{ id, label, enabled, readOnly: true }`)
   - `checkIntervalSeconds: int()` (`0` = manual only, else `>= 30`, default `0` in tests / `300` in live)
   - `updatedAt: EpochMs`

7. **`bot_check_runs`** — key: `["workspace", "runId"]`, indexes: `by_workspace_started: ["workspace", "startedAt", "runId"]`
   - `workspace: str()`, `runId: str()`, `dryRun: bool()`, `trigger: str()` (`"manual" | "timer" | "demo"`)
   - `scannedSources: int()`, `candidatesFound: int()`, `emittedCount: int()`, `rolledUpCount: int()`, `suppressedCount: int()`, `dedupedCount: int()`
   - `summaryJson: str()` (compact per-candidate disposition list, bounded `< 20 KiB`)
   - `startedAt: EpochMs`, `finishedAt: EpochMs`

---

## 5. Seeded Roster & Domain Rules

### Default Seeded Bots (idempotent on first roster init per workspace)
| Slug | Name | Role | Color | Default Avatar Style |
| --- | --- | --- | --- | --- |
| `chief` | `Chief` | `Chief of staff` | `#7E8BFF` (periwinkle) | `chief` |
| `scout` | `Scout` | `Research` | `#34D399` (mint) | `scout` |
| `closer` | `Closer` | `Sales` | `#F87171` (coral) | `closer` |
| `writer` | `Writer` | `Content` | `#FBBF24` (amber gold) | `writer` |
| `keeper` | `Keeper` | `Operations` | `#E879F9` (orchid) | `keeper` |

### Default Seeded Topics
| Topic ID | Label | Example | Category | Default Enabled | Priority |
| --- | --- | --- | --- | --- | --- |
| `deadlines` | `Deadlines` | `Quote is due at 3. Want a draft?` | `topics` | `true` | `urgent` |
| `replies` | `Replies` | `Did Maya approve the budget?` | `follow_ups` | `true` | `normal` |
| `next_steps` | `Next steps` | `Want a checklist for launch?` | `topics` | `true` | `normal` |
| `conflicts` | `Conflicts` | `Two reviews overlap Friday at 11.` | `alerts` | `true` | `urgent` |
| `ideas` | `Ideas` | `Save suggestions without alerts.` | `topics` | `false` | `digest` |

### Native Pi Roam Session Backing
- Each bot stores `boundSessionId`.
- `ensureBotSession(botId)` binds an existing valid `SessionWorkspace` or creates one via `makeWorkspace` (passing the bot's name, model choice, and persona summary) when running on a full Pi Roam host.
- `sendBotMessage(botId, text, requestId)`:
  1. Verifies caller has at least `participant` access and bot is not `archived`.
  2. Clears unread divider cursor cleanly (`markBotRead`).
  3. Calls `ensureBotSession(botId)` and dispatches `text` via `SessionControl.send` using a caller-supplied `requestId` for idempotency.
  4. When running in unit/integration `kindServer` tests where `SessionControl` is stubbed or absent, fails transparently with a clean structured result or uses an injected `SessionAdapter` passed to the server factory — **never** silently fabricating fake assistant messages as if a real session ran.

### Strict Read-Only Proactivity Engine
- Source adapters implement:
  ```ts
  export interface ProactiveSourceAdapter {
  	readonly id: string;
  	readonly label: string;
  	readonly readOnly: true; // enforced in type & runtime check
  	scan(input: SourceScanInput, ctx: Ctx): Promise<readonly ProactiveCandidate[]>;
  }
  ```
- Built-in adapters:
  1. `pi_sessions` (read-only scan of recent workspace session titles/unanswered activity/pending notes)
  2. `pi_requests` (read-only scan of open waiting requests needing attention)
  3. `pi_docs` (read-only adapter hook for workspace docs/deadlines metadata; no-op when docs plugin absent)
  4. `demo_fixtures` (opt-in deterministic sample signals enabled ONLY when explicitly requested in `triggerCheckIn({ includeDemo: true })` so demos work without external accounts and real scans never invent noise)
- **Runtime safety invariant:** Any adapter whose `readOnly !== true` is rejected before `scan()`. Proactive scans NEVER call `SessionControl.send`, never mutate external state, and never auto-approve any card.
- **Deduplication:** `dedupeKey = sha256(botId + topicId + sourceAdapter + sourceRef + normalizedTitle)`. Existing matching item within 24 hours is skipped (`dedupedCount += 1`).

### Attention Budget & Chief Rollup Algorithm (Pure, Deterministic in `domain.ts`)
Evaluate every non-deduped candidate in order:
1. If `!settings.masterEnabled` or bot `proactivityOverride === "off"` or bot `status !== "active"` -> `suppress("proactivity_off")`.
2. If `!topic.enabled` -> `suppress("topic_disabled")`.
3. Effective threshold = `clamp(100 - topic.sensitivity, 10, 95)` (default sensitivity `50` -> threshold `50`). Wait: higher sensitivity = **more** willing to ping (lower score threshold). If `candidate.score < threshold` -> `suppress("below_sensitivity_threshold")`.
4. Quiet hours check (using `Intl.DateTimeFormat` in `settings.timezone`, wrapping cleanly across midnight, e.g. `22:00 -> 08:00`, invalid TZ falls back to `"UTC"`):
   - If in quiet hours and `candidate.priority !== "urgent"` -> `rollup` into Chief brief (if `chiefRollupEnabled`) or `suppress("quiet_hours")`.
5. Hourly cap check (`recentEmittedInLastHour` excluding rolled-up digest items):
   - If `recentEmitted >= settings.maxPingsPerHour` and `candidate.priority !== "urgent"` -> `rollup` into Chief brief (if `chiefRollupEnabled`) or `suppress("hourly_cap")`.
6. If `settings.chiefRollupEnabled` and `candidate.priority !== "urgent"` -> `rollup` into Chief's calm brief (`rolledUp = true`, `botId = chief.botId`, `kind = "brief"`, incrementing Chief's unread only once per brief batch).
7. Otherwise -> `emit` directly to target bot (`unreadCount += 1`, `lastActivityAt = now`).
8. **Crucial invariant:** Urgent `ApprovalCard` items (`status === "waiting"`) ALWAYS remain visible in the `Waiting for you` triage filter even during quiet hours, hourly cap, or Chief Rollup mode.

### Feedback Sensitivity Loop
- Tapping `Useful` on a ping item: `nextSensitivity = clamp(prev + 8, 10, 95)`.
- Tapping `Not useful` on a ping item: `nextSensitivity = clamp(prev - 12, 10, 95)` (asymmetric penalty so annoying pings quiet down faster than useful pings ramp up!).
- Every feedback event writes an immutable `bot_feedback` row with actor, previous sensitivity, next sensitivity, and timestamp, immediately affecting subsequent check-ins and showing in the `"Why?"` trace popover.

### Approval Card State Machine (Fail-Closed + Optimistic Concurrency)
States: `waiting` | `approved` | `edited` | `skipped` | `cancelled`.

Allowed transitions (every other transition throws `invalid("state", ...)`):
- `waiting` -> `approved` (requires `principal.kind === "person"`, exact `expectedVersion`, optional note)
- `waiting` -> `edited` (requires `principal.kind === "person"`, exact `expectedVersion`, non-empty validated `editedSubject`/`editedBody`, executes with the edited payload and logs diff)
- `waiting` -> `skipped` (requires `principal.kind === "person"`, exact `expectedVersion`)
- `waiting` -> `cancelled` (requires `principal.kind === "person"`, exact `expectedVersion`)
- Terminal states (`approved`, `edited`, `skipped`, `cancelled`) accept NO further transitions (replay with same `requestId`? return idempotent conflict/reject cleanly; never double-execute!).

Security invariants:
- Server checks `ctx.principal.kind === "person"` on every approval decision (`forbidden` for agents/automation!).
- `BotApprovalRequest` registered via `roamBotsPlugin.request("approval", { version: 1, answeredBy: { atLeast: participant }, raisedBy: "server", ... })` and `serveRequestTypes(self, [BotApprovalRequest])` so approvals participate natively in Pi Roam's Inbox/request model.
- Approval card execution invokes only an explicitly wired executor callback for the card's `actionKind` (defaulting to a safe recorded audit log entry when no external adapter is configured — never arbitrary shell/HTTP execution!).
- Every mutation validates string bounds (UTF-16 well-formed, no `\0`, bounded length) and checks `expectedVersion`.

---

## 6. UI, Animation, Responsiveness & Keyboard UX (`web.tsx` + `components/`)

### Surfaces
- **`appView`:** `roambots.app` ("Bots", `SmartToyIcon`), dedicated full coworker workspace inside Pi Roam.
- **`thingPage`:** `BotsRosterKind` (`roambots.roster`) for workspace-scoped access & embedding.
- **`CodingRailSections`:** Compact `"Bots"` rail item showing live unread / waiting count badge and jumping straight into `roambots.app`.
- **Optional `sidePart`:** Quick compact drawer inside a coding session to jump to its bound bot thread.

### Expressive Animated SVG Avatars (`BotAvatar.tsx`)
Custom rounded-square SVG avatars (inspired by lively coworker marks — crisp solid hue fill, soft top highlight, two expressive eyes, zero external image deps):
- `idle`: subtle slow natural blink every ~4.5s
- `scanning`: gentle vertical/scale pulse + soft scanning dot
- `unread`: energetic slight tilt + bottom-right numeric unread badge (`1..99+`)
- `waiting`: warm amber attention halo ring + attentive eyes + clock badge
- `paused`: relaxed half-closed sleepy eyes, desaturated tint
- Respects `@media (prefers-reduced-motion: reduce)` by disabling CSS keyframe animations while preserving distinct static poses!

### Responsive Breakpoints
- **Desktop (`>= 1024px`):** 3-pane layout — Roster (`280px`) | Active Bot Thread (`flex: 1`) | Control Center drawer/panel (`340px`, toggleable) or modal.
- **Foldable (`712px–1023px`, test at `712x844`):** 2-pane layout — Roster (`248px`) | Active Bot Thread (`flex: 1`), Control Center opens as a clean slide-over sheet.
- **Mobile (`<= 711px`, test at `390x844`):** Single-pane stack — Roster view <-> Thread view (with crisp Back button) <-> Control Center sheet. Zero horizontal overflow (`scrollWidth <= clientWidth`), hit targets `>= 36px` (critical controls `>= 44px`).

### Active Bot Thread (`BotThread.tsx` + `ApprovalCard.tsx`)
- Clean header: Bot avatar + Name + Role + model/thinking chip + session link + Pause/Control Center toggle.
- Horizontal **`NEW`** divider rendered strictly above the first unread proactive ping item since `lastReadAt`.
- Proactive ping bubble: timestamp, concise title/body, compact **`Useful`** / **`Not useful`** buttons, and **`Why?`** popover displaying trace fields (Source, Topic, Signal Score vs Threshold, Budget Decision, Rollup status, Check Timestamp).
- Inline **Approval Card**:
  - Header with action title + amber **`Waiting for you`** badge (or settled badge: `Sent`, `Edited & sent`, `Skipped`, `Cancelled`).
  - Structured key/value rows (`To`, `Subject`, body or monospaced `diffText`).
  - Inline edit mode when clicking **`Edit`** (subject + body inputs, `Save & send` / `Cancel edit`).
  - Crisp action bar: `Skip` · `Cancel` · `Edit` · primary `Send`.
- Quick reply composer at bottom wired to `sendBotMessage(botId, text, requestId)`.

### Proactivity Control Center (`ControlCenter.tsx`)
- Top master **`Proactivity`** toggle + **`Chief Rollup`** calm-mode toggle + **`Run dry-run`** test button (shows exact live preview counts: would emit / rolled up / suppressed / deduped).
- Tabs: **`Topics`** · **`Follow-ups`** · **`Alerts`** · **`Sources`** · **`Attention`**.
  - `Topics` / `Follow-ups` / `Alerts`: icon badge, crisp title, single-line concrete example, priority chip (`Urgent` / `Normal` / `Digest`), sensitivity score readout, toggle.
  - `Sources`: read-only source adapters with explicit `Read-only` badge + enable toggle.
  - `Attention`: `Max pings / hour` stepper, `Quiet hours` toggle + start/end hour pickers + timezone selector, per-bot override table (`Inherit` / `On` / `Off`).

### Keyboard Shortcuts
- `Cmd/Ctrl+K`: quick bot jump / search focus
- `J` / `K`: move selection down / up in Roster (ignored when focused in text inputs!)
- `A` / `S`: approve / skip the active waiting Approval Card (ignored when focused in text inputs!)
- `Esc`: close Control Center sheet, `"Why?"` popover, Edit mode, or mobile modal

### Copy Discipline (Strict Anti-Slop)
- Zero taglines, marketing fluff, or multi-sentence helper walls.
- Labels stay crisp (`All`, `Unread`, `Waiting`, `Chief Rollup`, `Useful`, `Not useful`, `Why?`, `Send`, `Edit`, `Skip`, `Cancel`).
- Never claim `"Connected"` or `"Sent"` unless the underlying action actually succeeded.

---

## 7. Milestones (4 Crisp Slices for Software Factory)

### M1 — Durable Bot Roster, Personas & Native Session Backing
- Add `tables.ts` (`bots`, `bot_topics`, `bot_proactive_items`, `bot_approval_cards`, `bot_feedback`, `bot_attention_settings`, `bot_check_runs`).
- Expand `contract.ts` with bot CRUD, roster snapshot, topic/attention schemas, `BotApprovalRequest`.
- Seed default 5-bot roster (`Chief`, `Scout`, `Closer`, `Writer`, `Keeper`) and 5 default topics idempotently per workspace.
- Implement full bot CRUD (`create`, `update`, `pause`, `resume`, `archive`, `reorder`, custom persona/`AGENTS.md`, model + thinking tier, color, avatar style).
- Implement `ensureBotSession` and `sendBotMessage` against Pi Roam `SessionWorkspace` / `SessionControl` with an injectable adapter interface for clean tests.
- Add unit + `kindServer` persistence tests verifying seeding, idempotency, CRUD, validation bounds, and restart persistence via SQLite file reopen.

### M2 — Strict Read-Only Proactivity Engine, Approval Cards, Attention Budget & Trace Loop
- Implement `domain.ts` (pure dedupe, quiet hours across midnight, hourly cap, Chief Rollup batching, sensitivity scoring, approval state machine, trace builder).
- Implement `sources.ts` (strict `readOnly: true` runtime guard + `pi_sessions`, `pi_requests`, `pi_docs`, opt-in `demo_fixtures`).
- Implement `triggerCheckIn({ dryRun, includeDemo })` with per-workspace mutex and `bot_check_runs` audit rows; dry-run writes ZERO proactive items or unread increments.
- Implement `decideApprovalCard({ cardId, decision, expectedVersion, editedSubject?, editedBody?, note? })` with strict `ctx.principal.kind === "person"` check, native `raiseAsServer` integration for `BotApprovalRequest`, optimistic concurrency, and append-only audit trail.
- Implement `submitPingFeedback({ itemId, verdict })` updating `bot_feedback` and `bot_topics.sensitivity`.
- Add thorough tests covering read-only enforcement, dedupe, quiet hours, hourly cap, Chief Rollup (while keeping urgent approvals visible), dry-run zero-side-effects, fail-closed agent approval denial, stale `expectedVersion` rejection, double-decision rejection, feedback asymmetry, and trace payload integrity.

### M3 — Coworker Workspace, Animated SVG Avatars & Proactivity Control Center
- Build `components/BotAvatar.tsx`, `BotRoster.tsx`, `BotThread.tsx`, `ApprovalCard.tsx`, `ControlCenter.tsx`, `bots.module.css`, and wire `web.tsx` (`appView`, `thingPage`, `CodingRailSections`, `sidePart`, keyboard shortcuts).
- Light + dark theme support using `--semantic-*` CSS custom properties.
- Responsive layouts verified for desktop, `712x844`, and `390x844` (plus `prefers-reduced-motion`).
- Add `test/bots-view.test.tsx` page stand-in tests covering roster filtering (`All`/`Unread`/`Waiting`), search, `"NEW"` divider, animated avatar state attributes, inline Approval Card (`Send`/`Edit`/`Skip`/`Cancel` + error display), `Useful`/`Not useful` + `"Why?"` trace popover, Proactivity Control Center tabs, dry-run preview readout, Chief Rollup toggle, and keyboard shortcuts (`J`/`K`, `A`/`S`, `Esc`, ignoring inputs).

### M4 — Open-Source Packaging, Full Verification (`>= 40` Tests) & Zero-Friction Install
- Ensure `npm run check` (`tsc -p .`, `biome check --error-on-warnings .`, `pi-roam plugin check .`) exits `0` with `[]` (`0` errors, `0` warnings; keep `README.md` H1 equal to `plugin.json`'s `title: "Bots"`).
- Ensure `npm test` + `npm run test:page` pass with **`>= 40` real, non-vacuous tests** (`0` skipped, `0` failed).
- Update `README.md` and `CHANGELOG.md` (`## [0.1.0]`) with clean install/dev/demo instructions.
- Confirm zero private paths, internal hostnames, or secrets anywhere in the repo, and zero stray temp/log files.

---

## 8. Acceptance & Anti-Slop Checklist
- [ ] `tsc -p .` exits `0` with zero `@ts-ignore` / `@ts-nocheck` / `any` escape hatches.
- [ ] `biome check --error-on-warnings .` exits `0`.
- [ ] `pi-roam plugin check . --json` outputs `[]` (`0` errors, `0` warnings).
- [ ] `npm test` and `npm run test:page` pass with `>= 40` real tests and `0` skipped tests.
- [ ] All 7 Durable SQLite tables persist cleanly across server close + reopen.
- [ ] Non-person (`agent` / `server`) calls to `decideApprovalCard` are rejected (`forbidden`).
- [ ] Non-`readOnly` source adapters are rejected at runtime before `scan()` executes.
- [ ] `dryRun: true` leaves `bot_proactive_items`, `unreadCount`, and `bot_approval_cards` untouched.
- [ ] Urgent `waiting` approvals remain visible in `Waiting` triage even when Chief Rollup / quiet hours / hourly cap are active.
- [ ] Zero private hostnames, home paths, tokens, or fake hardcoded runtime data in production code.
