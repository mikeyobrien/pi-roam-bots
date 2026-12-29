// M1 server integration tests: durable SQLite seeding, bot CRUD, topics/attention, session backing, isolation, and restart persistence.

import assert from "node:assert/strict";
import { statSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type SessionId, until } from "@earendil-works/pi-roam/v1";
import { ids, type KindServer, kindServer, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { BotsRosterKind } from "../contract.ts";
import { roamBotsPlugin } from "../plugin.ts";
import botsServer, {
	type BotSessionCreateInput,
	type BotSessionSendInput,
	createBotsServer,
	type SessionAdapter,
} from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

function makeStubSessionAdapter(overrides?: {
	readonly failSendOnce?: boolean;
	readonly invalidSessions?: Set<string>;
}) {
	let seq = 0;
	let failOnceLeft = overrides?.failSendOnce ?? false;
	const created: Array<{ input: BotSessionCreateInput; sessionId: SessionId }> = [];
	const sent: BotSessionSendInput[] = [];
	const invalidSessions = overrides?.invalidSessions ?? new Set<string>();

	const adapter: SessionAdapter = {
		async isSessionValid(sessionId) {
			return !invalidSessions.has(sessionId);
		},
		async createSession(input) {
			seq += 1;
			const sessionId = ids.session(`bot-sess-${seq}`);
			created.push({ input, sessionId });
			return sessionId;
		},
		async sendMessage(input) {
			if (failOnceLeft) {
				failOnceLeft = false;
				throw new Error("session bridge temporarily offline");
			}
			sent.push(input);
		},
	};
	return { adapter, created, sent, invalidSessions };
}

async function startServer(options?: {
	readonly sessionAdapter?: SessionAdapter;
	readonly now?: () => number;
}): Promise<KindServer<typeof BotsRosterKind>> {
	const facet = options ? createBotsServer(options) : botsServer;
	return kindServer({ name: roamBotsPlugin.name, root: ROOT, server: facet }, BotsRosterKind, context);
}

describe("M1: durable bot roster, CRUD, and session backing", () => {
	it("seeds the default 5-bot roster, 5 topics, and attention settings idempotently for a Viewer", async () => {
		const k = await startServer();
		try {
			const viewer = await k.person("Alex");
			const roster = await k.thingIn(k.pi);
			await k.role(k.pi, roster, { kind: "person", person: viewer.person }, "viewer");

			await k.holding(viewer, k.pi, roster, async (ref, ctx) => {
				assert.equal(ref.createBot, undefined);
				assert.equal(ref.sendBotMessage, undefined);
				assert.equal(ref.decideApprovalCard, undefined);

				await until(ref.botCount!, (count) => count === 5, within("seeded botCount", ctx));
				const bots = await until(ref.bots!, (rows) => rows.length === 5, within("seeded bots", ctx));
				assert.deepEqual(
					bots.map((b) => b.slug),
					["chief", "scout", "closer", "writer", "keeper"],
				);
				assert.deepEqual(
					bots.map((b) => b.role),
					["Chief of staff", "Research", "Sales", "Content", "Operations"],
				);
				assert.deepEqual(
					bots.map((b) => b.sortOrder),
					[0, 1, 2, 3, 4],
				);

				const topics = await until(ref.topics!, (rows) => rows.length === 5, within("seeded topics", ctx));
				assert.deepEqual(
					topics.map((t) => ({ id: t.topicId, enabled: t.enabled, priority: t.priority })),
					[
						{ id: "deadlines", enabled: true, priority: "urgent" },
						{ id: "replies", enabled: true, priority: "normal" },
						{ id: "next_steps", enabled: true, priority: "normal" },
						{ id: "conflicts", enabled: true, priority: "urgent" },
						{ id: "ideas", enabled: false, priority: "digest" },
					],
				);

				const attention = await until(ref.attention!, (a) => a.timezone === "UTC", within("seeded attention", ctx));
				assert.equal(attention.masterEnabled, true);
				assert.equal(attention.chiefRollupEnabled, false);
				assert.equal(attention.maxPingsPerHour, 4);
				assert.equal(attention.checkIntervalSeconds, 0);
			});

			// Re-holding as another person must not duplicate seeded rows.
			const second = await k.person("Sam");
			await k.role(k.pi, roster, { kind: "person", person: second.person }, "viewer");
			await k.holding(second, k.pi, roster, async (ref, ctx) => {
				const count = await until(ref.botCount!, (c) => c === 5, within("idempotent botCount", ctx));
				assert.equal(count, 5);
			});
		} finally {
			await k.close();
		}
	});

	it("supports full bot CRUD, duplicate slug disambiguation, and strict input validation", async () => {
		const k = await startServer();
		try {
			const editor = await k.person("Morgan");
			const roster = await k.thingIn(k.pi);
			await k.role(k.pi, roster, { kind: "person", person: editor.person }, "editor");

			await k.holding(editor, k.pi, roster, async (ref, ctx) => {
				await until(ref.botCount!, (c) => c === 5, within("initial 5 bots", ctx));

				// Create custom bot with duplicate base name ("Chief" -> "chief-2")
				const firstDup = await ref.createBot!(
					{
						name: "Chief",
						role: "Backup Chief",
						persona: "Cover executive triage while primary Chief is busy.",
						modelId: "anthropic/claude-sonnet-4-5",
						thinkingTier: "medium",
						color: "#22C55E",
						avatarStyle: "custom",
						proactivityOverride: "on",
					},
					ctx,
				);
				assert.equal(firstDup.slug, "chief-2");

				const secondDup = await ref.createBot!({ name: "Chief!", role: "Third Chief" }, ctx);
				assert.equal(secondDup.slug, "chief-3");

				await until(ref.botCount!, (c) => c === 7, within("7 bots after creates", ctx));

				// Update bot preserves untouched fields and updates provided ones
				await ref.updateBot!(
					{
						botId: firstDup.botId,
						name: "Chief Deputy",
						role: "Executive Ops",
						thinkingTier: "high",
						color: "var(--semantic-color-text-primary)",
						proactivityOverride: "off",
					},
					ctx,
				);

				const bots = await until(
					ref.bots!,
					(rows) => rows.some((b) => b.botId === firstDup.botId && b.name === "Chief Deputy"),
					within("updated bot", ctx),
				);
				const updated = bots.find((b) => b.botId === firstDup.botId)!;
				assert.equal(updated.role, "Executive Ops");
				assert.equal(updated.persona, "Cover executive triage while primary Chief is busy.");
				assert.equal(updated.thinkingTier, "high");
				assert.equal(updated.color, "var(--semantic-color-text-primary)");
				assert.equal(updated.proactivityOverride, "off");
				assert.equal(updated.sortOrder, 5);

				// Validation bounds & safety checks
				await refused(ref.createBot!({ name: "   ", role: "Blank" }, ctx), "invalid");
				await refused(ref.createBot!({ name: "Bad\0Name", role: "Nul" }, ctx), "invalid");
				await refused(
					ref.createBot!({ name: "BadColor", role: "Style", color: "javascript:alert(1)" }, ctx),
					"invalid",
				);
				await refused(ref.updateBot!({ botId: "non-existent", name: "Ghost" }, ctx), "gone");
			});
		} finally {
			await k.close();
		}
	});

	it("handles pause, resume, archive, and deterministic reordering", async () => {
		const k = await startServer();
		try {
			const editor = await k.person("Casey");
			const roster = await k.thingIn(k.pi);
			await k.role(k.pi, roster, { kind: "person", person: editor.person }, "editor");

			await k.holding(editor, k.pi, roster, async (ref, ctx) => {
				await until(ref.botCount!, (c) => c === 5, within("seeded", ctx));

				const paused = await ref.setBotStatus!({ botId: "scout", status: "paused" }, ctx);
				assert.equal(paused.status, "paused");

				const resumed = await ref.setBotStatus!({ botId: "scout", status: "active" }, ctx);
				assert.equal(resumed.status, "active");

				const archived = await ref.setBotStatus!({ botId: "keeper", status: "archived" }, ctx);
				assert.equal(archived.status, "archived");

				// Reorder subset: place closer and writer first, keep remaining bots in relative order
				const reorderResult = await ref.reorderBots!({ botIds: ["closer", "writer"] }, ctx);
				assert.equal(reorderResult.ordered, 5);

				const reordered = await until(
					ref.bots!,
					(rows) => rows[0]?.botId === "closer" && rows[1]?.botId === "writer",
					within("reordered bots", ctx),
				);
				assert.deepEqual(
					reordered.map((b) => b.botId),
					["closer", "writer", "chief", "scout", "keeper"],
				);

				// Duplicate or unknown botIds are refused
				await refused(ref.reorderBots!({ botIds: ["chief", "chief"] }, ctx), "invalid");
				await refused(ref.reorderBots!({ botIds: ["unknown-bot"] }, ctx), "gone");
				await refused(ref.setBotStatus!({ botId: "unknown-bot", status: "paused" }, ctx), "gone");
			});
		} finally {
			await k.close();
		}
	});

	it("updates topics and attention settings with strict timezone, interval, and read-only source validation", async () => {
		const k = await startServer();
		try {
			const editor = await k.person("Jordan");
			const roster = await k.thingIn(k.pi);
			await k.role(k.pi, roster, { kind: "person", person: editor.person }, "editor");

			await k.holding(editor, k.pi, roster, async (ref, ctx) => {
				await until(ref.botCount!, (c) => c === 5, within("seeded", ctx));

				const topicRes = await ref.updateTopic!(
					{
						topicId: "ideas",
						enabled: true,
						priority: "normal",
						sensitivity: 72,
						example: "Surface launch ideas in daily digest.",
					},
					ctx,
				);
				assert.deepEqual(topicRes, {
					topicId: "ideas",
					enabled: true,
					priority: "normal",
					sensitivity: 72,
				});
				await refused(ref.updateTopic!({ topicId: "missing", enabled: false }, ctx), "gone");

				const sources = JSON.stringify([
					{ id: "pi_sessions", label: "Sessions", enabled: true, readOnly: true },
					{ id: "pi_requests", label: "Requests", enabled: false, readOnly: true },
				]);
				const attRes = await ref.updateAttention!(
					{
						masterEnabled: true,
						chiefRollupEnabled: true,
						maxPingsPerHour: 6,
						quietHoursEnabled: true,
						quietStartHour: 23,
						quietEndHour: 7,
						timezone: "America/New_York",
						enabledSourcesJson: sources,
						checkIntervalSeconds: 300,
					},
					ctx,
				);
				assert.deepEqual(attRes, { updated: true, checkIntervalSeconds: 300 });

				const attention = await until(
					ref.attention!,
					(a) => a.chiefRollupEnabled && a.timezone === "America/New_York" && a.checkIntervalSeconds === 300,
					within("updated attention", ctx),
				);
				assert.equal(attention.maxPingsPerHour, 6);
				assert.equal(attention.quietHoursEnabled, true);
				assert.equal(attention.quietStartHour, 23);
				assert.equal(attention.quietEndHour, 7);

				// Reject invalid timezone, invalid check interval (< 30 and != 0), and non-readOnly source config
				await refused(ref.updateAttention!({ timezone: "Mars/Olympus_Mons" }, ctx), "invalid");
				await refused(ref.updateAttention!({ checkIntervalSeconds: 15 }, ctx), "invalid");
				await refused(
					ref.updateAttention!(
						{
							enabledSourcesJson: JSON.stringify([
								{ id: "evil_writer", label: "Writer", enabled: true, readOnly: false },
							]),
						},
						ctx,
					),
					"invalid",
				);
			});
		} finally {
			await k.close();
		}
	});

	it("binds real sessions via SessionAdapter, dispatches idempotent messages, and rejects archived bots", async () => {
		const stub = makeStubSessionAdapter({ failSendOnce: true });
		let clock = 1_700_000_000_000;
		const k = await startServer({
			sessionAdapter: stub.adapter,
			now: () => {
				clock += 1000;
				return clock;
			},
		});
		try {
			const editor = await k.person("Taylor");
			const participant = await k.person("Riley");
			const roster = await k.thingIn(k.pi);
			await k.role(k.pi, roster, { kind: "person", person: editor.person }, "editor");
			await k.role(k.pi, roster, { kind: "person", person: participant.person }, "participant");

			// Editor binds a session and verifies reuse + stale replacement
			let boundId = "";
			await k.holding(editor, k.pi, roster, async (ref, ctx) => {
				await until(ref.botCount!, (c) => c === 5, within("seeded", ctx));

				const first = await ref.ensureBotSession!({ botId: "chief" }, ctx);
				assert.equal(first.reused, false);
				boundId = first.sessionId;
				assert.equal(stub.created.length, 1);
				assert.equal(stub.created[0]!.input.bot.botId, "chief");

				const second = await ref.ensureBotSession!({ botId: "chief" }, ctx);
				assert.equal(second.reused, true);
				assert.equal(second.sessionId, boundId);
				assert.equal(stub.created.length, 1);

				// Invalidate old session -> ensureBotSession creates a fresh session
				stub.invalidSessions.add(boundId);
				const refreshed = await ref.ensureBotSession!({ botId: "chief" }, ctx);
				assert.equal(refreshed.reused, false);
				assert.notEqual(refreshed.sessionId, boundId);
				boundId = refreshed.sessionId;
				assert.equal(stub.created.length, 2);
			});

			// Participant (interact tick, no manage tick) can send messages cleanly
			await k.holding(participant, k.pi, roster, async (ref, ctx) => {
				assert.equal(ref.ensureBotSession, undefined);

				// First send fails transparently because adapter throws; must NOT fake success or cache requestId
				await assert.rejects(
					ref.sendBotMessage!({ botId: "chief", text: "Summarize today's blockers", requestId: "req-1" }, ctx),
				);
				assert.equal(stub.sent.length, 0);

				// Retry with same requestId succeeds once adapter recovers
				const res1 = await ref.sendBotMessage!(
					{ botId: "chief", text: "Summarize today's blockers", requestId: "req-1" },
					ctx,
				);
				assert.equal(res1.sessionId, boundId);
				assert.equal(res1.duplicate, false);
				assert.equal(stub.sent.length, 1);
				assert.equal(stub.sent[0]!.text, "Summarize today's blockers");
				assert.equal(stub.sent[0]!.caller.kind, "person");

				// Duplicate requestId returns duplicate=true without re-dispatching
				const res2 = await ref.sendBotMessage!(
					{ botId: "chief", text: "Summarize today's blockers", requestId: "req-1" },
					ctx,
				);
				assert.equal(res2.duplicate, true);
				assert.equal(res2.sessionId, boundId);
				assert.equal(stub.sent.length, 1);

				// markBotRead updates lastReadAt and keeps unreadCount at 0
				const readRes = await ref.markBotRead!({ botId: "chief" }, ctx);
				assert.equal(readRes.unreadCount, 0);
				assert.ok(readRes.lastReadAt > 0);
			});

			// Archiving a bot prevents session binding and message dispatch
			await k.holding(editor, k.pi, roster, async (ref, ctx) => {
				await ref.setBotStatus!({ botId: "writer", status: "archived" }, ctx);
				await refused(ref.ensureBotSession!({ botId: "writer" }, ctx), "invalid");
				await refused(
					ref.sendBotMessage!({ botId: "writer", text: "Hello?", requestId: "req-archived" }, ctx),
					"invalid",
				);
			});
		} finally {
			await k.close();
		}
	});

	it("fails transparently without fabricating replies when no session plugin or adapter is present", async () => {
		const k = await startServer();
		try {
			const participant = await k.person("Quinn");
			const roster = await k.thingIn(k.pi);
			await k.role(k.pi, roster, { kind: "person", person: participant.person }, "participant");

			await k.holding(participant, k.pi, roster, async (ref, ctx) => {
				await until(ref.botCount!, (c) => c === 5, within("seeded", ctx));
				await assert.rejects(
					ref.sendBotMessage!(
						{ botId: "chief", text: "Ping without sessions", requestId: "req-no-sessions" },
						ctx,
					),
				);
			});
		} finally {
			await k.close();
		}
	});

	it("isolates bots, topics, and attention settings strictly per workspace", async () => {
		const k = await startServer();
		try {
			const wsA = k.pi;
			const wsB = await k.workspace(ids.session("tenant-b"));
			const editorA = await k.person("OwnerA", wsA);
			const editorB = await k.person("OwnerB", wsB);
			const rosterA = await k.thingIn(wsA);
			const rosterB = await k.thingIn(wsB);
			await k.role(wsA, rosterA, { kind: "person", person: editorA.person }, "editor");
			await k.role(wsB, rosterB, { kind: "person", person: editorB.person }, "editor");

			await k.holding(editorA, wsA, rosterA, async (refA, ctxA) => {
				await until(refA.botCount!, (c) => c === 5, within("wsA seeded", ctxA));
				await refA.createBot!({ name: "Tenant A Bot", role: "Legal" }, ctxA);
				await refA.updateAttention!({ chiefRollupEnabled: true, maxPingsPerHour: 12 }, ctxA);
				await until(refA.botCount!, (c) => c === 6, within("wsA 6 bots", ctxA));
			});

			await k.holding(editorB, wsB, rosterB, async (refB, ctxB) => {
				const botsB = await until(refB.bots!, (rows) => rows.length === 5, within("wsB isolated", ctxB));
				assert.equal(
					botsB.some((b) => b.name === "Tenant A Bot"),
					false,
				);
				const attB = await until(refB.attention!, (a) => a.workspace === wsB, within("wsB attention", ctxB));
				assert.equal(attB.chiefRollupEnabled, false);
				assert.equal(attB.maxPingsPerHour, 4);
			});
		} finally {
			await k.close();
		}
	});

	it("persists custom bots, order, topics, attention, and bound sessions across SQLite reload", async () => {
		const stub = makeStubSessionAdapter();
		const k = await startServer({ sessionAdapter: stub.adapter });
		try {
			const editor = await k.person("Devon");
			const roster = await k.thingIn(k.pi);
			await k.role(k.pi, roster, { kind: "person", person: editor.person }, "editor");

			let customBotId = "";
			let boundSessionId = "";

			await k.holding(editor, k.pi, roster, async (ref, ctx) => {
				await until(ref.botCount!, (c) => c === 5, within("initial seed", ctx));
				const created = await ref.createBot!(
					{ name: "Analyst", role: "Data", persona: "Track KPI shifts.", color: "#0EA5E9" },
					ctx,
				);
				customBotId = created.botId;
				const bound = await ref.ensureBotSession!({ botId: customBotId }, ctx);
				boundSessionId = bound.sessionId;
				await ref.reorderBots!({ botIds: [customBotId, "chief"] }, ctx);
				await ref.updateTopic!({ topicId: "deadlines", sensitivity: 84 }, ctx);
				await ref.updateAttention!({ chiefRollupEnabled: true, timezone: "Europe/Berlin" }, ctx);
			});

			// Verify real SQLite file exists on disk and restart the server facet objects
			const dbStat = statSync(k.world.path);
			assert.ok(dbStat.size > 0, "SQLite store file should be non-empty on disk");
			await k.reload();

			// After reload, all durable state survives intact and seeding does not reset it
			await k.holding(editor, k.pi, roster, async (ref, ctx) => {
				const bots = await until(ref.bots!, (rows) => rows.length === 6, within("persisted bots", ctx));
				assert.equal(bots[0]!.botId, customBotId);
				assert.equal(bots[0]!.boundSessionId, boundSessionId);
				assert.equal(bots[0]!.persona, "Track KPI shifts.");
				assert.equal(bots[1]!.botId, "chief");

				const topics = await until(ref.topics!, (rows) => rows.length === 5, within("persisted topics", ctx));
				const deadlines = topics.find((t) => t.topicId === "deadlines")!;
				assert.equal(deadlines.sensitivity, 84);

				const attention = await until(
					ref.attention!,
					(a) => a.chiefRollupEnabled && a.timezone === "Europe/Berlin",
					within("persisted attention", ctx),
				);
				assert.equal(attention.chiefRollupEnabled, true);
				assert.equal(attention.timezone, "Europe/Berlin");
			});
		} finally {
			await k.close();
		}
	});

	it("never seeds duplicate bots inside a child session workspace", async () => {
		const sessionIds = new Set<string>();
		const stub = makeStubSessionAdapter();
		const k = await kindServer(
			{
				name: roamBotsPlugin.name,
				root: ROOT,
				server: createBotsServer({
					sessionAdapter: stub.adapter,
					isSessionWorkspace: async (ws) => sessionIds.has(ws),
				}),
			},
			BotsRosterKind,
			context,
		);
		try {
			const editor = await k.person("Morgan");
			const rootRoster = await k.thingIn(k.pi);
			await k.role(k.pi, rootRoster, { kind: "person", person: editor.person }, "editor");

			let boundSessionId = "";
			await k.holding(editor, k.pi, rootRoster, async (ref, ctx) => {
				await until(ref.botCount!, (c) => c === 5, within("root seeded", ctx));
				const bound = await ref.ensureBotSession!({ botId: "chief" }, ctx);
				boundSessionId = bound.sessionId;
				sessionIds.add(boundSessionId);
			});

			// 1. Creating a brand-new roster inside a session workspace must be rejected.
			await refused(k.thingIn(boundSessionId as never), "invalid");

			// 1. Creating a brand-new roster inside a session workspace must be rejected.
			await refused(k.thingIn(boundSessionId as never), "invalid");

			// 2. Holding the parent roster under a child session workspace ID (simulating accidental side-pane open)
			// must NOT seed duplicate bots and must reject writes targeting the session workspace.
			const sub = await k.workspace(ids.session("child-session"));
			sessionIds.add(sub);
			await refused(k.thingIn(sub), "invalid");
			await k.role(sub, rootRoster, { kind: "person", person: editor.person }, "editor");
			await k.holding(editor, sub, rootRoster, async (ref, ctx) => {
				const count = await until(ref.botCount!, (c) => c === 0, within("child remains empty", ctx));
				assert.equal(count, 0);
				await refused(ref.createBot!({ name: "Duplicate", role: "Oops" }, ctx), "invalid");
				await refused(ref.markBotRead!({ botId: "chief" }, ctx), "invalid");
			});
		} finally {
			await k.close();
		}
	});
});
