# Pi Roam `1.11.0` SDK Quick Reference

Factual API cheat sheet extracted from `@earendil-works/pi-roam@1.11.0` so builders do not need to scan `node_modules/@earendil-works/pi-roam`.

## Allowed Package Imports

- `@earendil-works/pi-roam/v1` — core plugin maker, schemas, errors, queries, context, IDs, `defineFacet`, `Translations`
- `@earendil-works/pi-roam/v1/server` — `thingServer`, `workspaceServer`, `serveRequestTypes`, `raiseAsServer`, `makeThing`, `makeWorkspace`, `setRowFacts`, `openNodeSqliteDatabase`, `callerKey`, `callerOfPrincipal`, `Things`, `uuidv7`
- `@earendil-works/pi-roam/v1/sessions` — `SessionWorkspace`, `SessionControl`, `SessionStart`, `ConversationChoice`
- `@earendil-works/pi-roam/v1/web` — `appView`, `thingPage`, `workspacePage`, `useHeld`, `useAction`, `useMessages`, `useRoute`, `useCommand`, `ErrorLine`, `PageView`, `usePageView`, icons (`SmartToyIcon`, `ChatBubbleIcon`, `ForumIcon`, `InboxIcon`, `AddIcon`, `CheckIcon`, `CloseIcon`, `EditIcon`, `SearchIcon`, `SettingsIcon`, `WarningIcon`, `InfoIcon`, `RefreshIcon`, `ArchiveIcon`, `ArrowBackIcon`, `ChevronLeftIcon`, `ChevronRightIcon`, `KeyboardCommandKeyIcon`, `Send` not an icon — use SVG or `ReplyIcon`)
- `@earendil-works/pi-roam/v1/web/coding` — `CodingRailSections`, `CodingRailRows`, `CodingRailActions`, `RailRowView`
- `@earendil-works/pi-roam/v1/web/transcript` — `SessionParts` (`slot: "header" | ...`, `part: plugin.id(...)`, `component`)
- `@earendil-works/pi-roam/v1/testing` — `kindServer`, `testServer`, `testHarness`, `ids`, `within`
- `@earendil-works/pi-roam/v1/testing/page` — `pageStandIns`, `standIn`, `standInValue`
- Never import `@earendil-works/chord/*` or `@earendil-works/elanor-react` directly.

## Core Plugin & Contract Pattern (`contract.ts`, data-only)

```ts
import { admin, bool, editor, int, lit, method, obj, opt, participant, str, union, viewer } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { roamBotsPlugin } from "./plugin.ts";

export const BotsView = roamBotsPlugin.view("roster");
export const BotsApp = roamBotsPlugin.app("app");

export const BotsRosterKind = roamBotsPlugin.thing("roster", {
	version: 1,
	make: { atLeast: editor },
	state: { botCount: int() }, // add live snapshot fields here
	methods: {
		// method(inputSchema, optionalOutputSchema)
		createBot: method(obj({ name: str({ max: 80 }) }), obj({ botId: str() })),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["botCount"], atLeast: viewer },
		write: { label: messages.message("tickWrite"), gives: ["read", "createBot"], atLeast: participant },
	},
});

export const BotApprovalRequest = roamBotsPlugin.request("approval", {
	version: 1,
	input: obj({ title: str({ max: 200 }), body: str({ max: 4000 }) }),
	answer: obj({ allow: bool(), note: opt(str({ max: 500 })) }),
	answeredBy: { atLeast: participant },
	raisedBy: "server",
	notice: false,
	title: messages.message("approvalTitle"),
	describe: ({ title }) => title,
	waiting: "Waiting for approval",
});
```

- Roles (ascending): `viewer`, `participant`, `editor`, `admin`, `owner`.
- Error helpers from `/v1`: `invalid("args" | "state", message)`, `forbidden(message)`, `notFound(message)`, `conflict(message)`.
- Watch helper from `/v1`: `await until(ref.field!, (v) => predicate(v), within("label", ctx))`.
- Use opaque `str()` columns (no regex bounds on stored table columns).

## Durable SQLite Tables & Server Facet (`server.ts`)

```ts
import { defineFacet, eq, query, str, int, bool, EpochMs } from "@earendil-works/pi-roam/v1";
import { raiseAsServer, serveRequestTypes, thingServer } from "@earendil-works/pi-roam/v1/server";

const Bots = roamBotsPlugin.table("bots", {
	version: 1,
	columns: { workspace: str(), botId: str(), name: str(), sortOrder: int(), updatedAt: EpochMs },
	key: ["workspace", "botId"],
	indexes: { by_workspace_order: ["workspace", "sortOrder", "botId"] },
});

// Inside host.serve(BotsStore, (_params, self) => { ... }) OR inside thingServer:
const bots = self.table(Bots);
// Live query:
const rows = self.query(bots, query(Bots).where((row) => eq(row.workspace, workspace)), 200);
// Or derived state:
self.derive([rows], ([list]) => list.length);
// Transactional write:
await self.tx(async (tx) => {
	tx.put(bots, { workspace, botId, name, sortOrder, updatedAt });
	tx.delete(bots, { workspace, botId });
	return null;
}, ctx);
```

- `self.table(TableDef)` and `self.tx(...)` are available inside `host.serve(localContract, (_params, self) => ...)` and `thingServer(..., { implement: ({ thing, workspace, caller, granted, self }) => ... })`.
- Calling `serveRequestTypes(self, [BotApprovalRequest])` registers request types on the server facet (`defineFacet((host, self) => { ... })`).
- Raising a server request:
  ```ts
  await raiseAsServer(thingsRef, BotApprovalRequest, {
  	workspace,
  	input: { title, body },
  	why: "Approval requested",
  	by: { kind: "server" },
  	key: cardId,
  }, ctx);
  ```
- Inspecting caller principal in `thingServer`: `caller` is `{ kind: "person", person }` | `{ kind: "agent", ... }` | `{ kind: "server" }` (check `caller.kind === "person"` for fail-closed human-only approvals; throw `forbidden(...)` otherwise).
- Creating a Pi Roam session workspace as server code:
  ```ts
  import { makeWorkspace } from "@earendil-works/pi-roam/v1/server";
  import { SessionWorkspace, SessionControl } from "@earendil-works/pi-roam/v1/sessions";
  const { workspace: sessionId } = await makeWorkspace(thingsRef, SessionWorkspace, {
  	workspace: parentWorkspaceId,
  	name: botName,
  	input: { nameFromFirstMessage: false },
  	by: { kind: "person", person: caller.person },
  }, ctx);
  ```
- `SessionControl` (`remote` keyed by `{ session: SessionId }`) has `send(ServerInput)`, `answer({ conversation?, entries? })`, `stop({ conversation? })`.
- `pi-roam` `1.11.0` has no built-in cron scheduler: use an owned timer cleared on `ctx.signal` / server stop plus an explicit `triggerCheckIn` RPC.
- `plugin.local("store", { version: 1, params: {}, members: { ... } })` keeps store logic cleanly reusable from `thingServer` via `self.get(Store, {})` and across restarts when backed by SQLite in `kindServer` / live Pi Roam.

## Web Facet (`web.tsx`)

```tsx
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { appView, SmartToyIcon, thingPage, type ThingViewProps, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";

export default defineFacet((_host, self) => {
	thingPage(self, BotsRosterKind, {
		title: messages.message("kindTitle"),
		icon: SmartToyIcon,
		views: [{ id: BotsView, title: messages.message("view"), area: "main", component: BotsScreen, read: ["botCount"] }],
	});
	appView(self, { id: BotsApp, title: messages.message("kindTitle"), icon: SmartToyIcon, component: BotsAppScreen });
	self.contribute(CodingRailSections, [BOTS_RAIL_SECTION]);
	self.contribute(Translations, messages.translations);
});
```

- `ThingViewProps<typeof BotsRosterKind, ["botCount", ...]>` gives `{ held }` where `held.data` holds subscribed state fields and `held.can.<tick>` holds tick-gated methods (`undefined` when caller lacks that tick).
- `useAction(held)` gives `{ pending, error, run((ctx) => held.can.write.someMethod(args, ctx)) }`. Render errors with `<ErrorLine text={action.error} />`.
- `CodingRailSection`: `{ slot: "body", part: roamBotsPlugin.id("bots"), title: messages.message("kindTitle"), order: 20, component: BotsRailSection }`.

## Testing (`test/*.test.ts` and `test/*.test.tsx`)

- Server test (`kindServer`):
  ```ts
  const k = await kindServer({ name: roamBotsPlugin.name, root: ROOT, server: botsServer }, BotsRosterKind, context);
  const alice = await k.person("Alice");
  const roster = await k.thingIn(k.pi);
  await k.role(k.pi, roster, { kind: "person", person: alice.person }, "participant");
  await k.holding(alice, k.pi, roster, async (ref, ctx) => {
  	await until(ref.botCount!, (c) => c === 5, within("seeded", ctx));
  });
  await k.close();
  ```
- Page stand-in test (`pageStandIns`, `.test.tsx`):
  ```tsx
  const pi = ids.workspace("pi");
  const roster = ids.thing("r1", BotsRosterKind);
  const page = await pageStandIns({
  	tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root", things: [{ thing: roster, kind: BotsRosterKind.name, name: "Bots", ticks: ["read", "write"] }] },
  	serve: [standIn(BotsRosterKind, ({ self }) => ({ botCount: () => count.watch(self), /* methods */ }))],
  	builtIns: ["things", "transcript", "mentions", "preferences"],
  	facets: [{ name: "roambots", facet: botsWeb }],
  	address: `/w/${pi}/t/${roster}?view=${BotsView}`,
  }, context);
  page.render(<PageView current page={usePageView()} />); // wrap in function Page()
  ```
- Notice `npm run check` runs `tsc -p . && biome check --error-on-warnings . && pi-roam plugin check .`.
- `README.md` H1 MUST match `plugin.json`'s `"title": "Bots"` (`# Bots`).
- Keep `AGENTS.md` <= 50 lines and zero `it.skip`/`test.skip`/`@ts-ignore`/`@ts-nocheck`/`any`.
