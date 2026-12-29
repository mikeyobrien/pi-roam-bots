// M2 integration tests: strict read-only proactivity engine, dedupe, dry-run, quiet hours, Chief Rollup, fail-closed approvals, feedback sensitivity loop, traces, and SQLite reload.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { type Caller, BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { ids, type KindServer, kindServer, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { BotsRosterKind } from "../contract.ts";
import {
	DEDUPE_WINDOW_MS,
	type ProactiveCandidate,
	type ProactiveTrace,
	parseApprovalAudit,
	sha256Hex,
} from "../domain.ts";
import { roamBotsPlugin } from "../plugin.ts";
import {
	type ApprovalExecutionInput,
	assertHumanCaller,
	type BotsServerOptions,
	createBotsServer,
	type SessionAdapter,
} from "../server.ts";
import { DEFAULT_SOURCE_ADAPTERS, type ProactiveSourceAdapter } from "../sources.ts";
import { BotsStore } from "../tables.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const BASE_TIME = Date.UTC(2026, 4, 15, 14, 0, 0); // 14:00 UTC (outside default 22..8 quiet hours)

async function startProactivityServer(options: BotsServerOptions = {}): Promise<KindServer<typeof BotsRosterKind>> {
	return kindServer(
		{ name: roamBotsPlugin.name, root: ROOT, server: createBotsServer(options) },
		BotsRosterKind,
		context,
	);
}

describe("M2: strict read-only proactivity engine, approvals, attention budget & traces", () => {
	it("rejects non-readOnly source adapters at runtime BEFORE scan() executes and never calls SessionAdapter during check-ins", async () => {
		let badScanCalled = false;
		let sessionSendCalled = false;
		const badAdapter = {
			id: "mutating_adapter",
			label: "Mutating",
			readOnly: false,
			async scan() {
				badScanCalled = true;
				return [];
			},
		} as unknown as ProactiveSourceAdapter;

		const spySessionAdapter: SessionAdapter = {
			async createSession() {
				return ids.session("s-unused");
			},
			async sendMessage() {
				sessionSendCalled = true;
			},
		};

		const k = await startProactivityServer({
			sourceAdapters: [badAdapter],
			sessionAdapter: spySessionAdapter,
			now: () => BASE_TIME,
		});
		try {
			const person = await k.person("Alice");
			const roster = await k.thingIn(k.pi);
			await k.role(k.pi, roster, { kind: "person", person: person.person }, "participant");

			await k.holding(person, k.pi, roster, async (ref, ctx) => {
				await until(ref.botCount!, (c) => c === 5, within("seeded", ctx));
				await refused(ref.triggerCheckIn!({ dryRun: false, includeDemo: false }, ctx), "invalid");
				assert.equal(badScanCalled, false, "non-readOnly adapter scan() must NEVER be called");
				assert.equal(sessionSendCalled, false, "proactive scan must NEVER send session messages");
			});
		} finally {
			await k.close();
		}
	});

	it("keeps live scans quiet when includeDemo is false and leaves all items, cards, and unread counts untouched during dryRun", async () => {
		const k = await startProactivityServer({ now: () => BASE_TIME });
		try {
			const person = await k.person("Bob");
			const roster = await k.thingIn(k.pi);
			await k.role(k.pi, roster, { kind: "person", person: person.person }, "participant");

			await k.holding(person, k.pi, roster, async (ref, ctx) => {
				await until(ref.botCount!, (c) => c === 5, within("seeded", ctx));

				// Real check-in without demo signals never invents fake noise
				const realRun = await ref.triggerCheckIn!({ dryRun: false, includeDemo: false }, ctx);
				assert.equal(realRun.candidatesFound, 0);
				assert.equal(realRun.emittedCount, 0);

				// Dry-run with includeDemo previews exact dispositions without writing proactive items, cards, or unread counts
				const preview = await ref.triggerCheckIn!({ dryRun: true, includeDemo: true, nowMs: BASE_TIME }, ctx);
				assert.equal(preview.dryRun, true);
				assert.equal(preview.candidatesFound, 5);
				assert.equal(preview.emittedCount, 4); // 2 urgent + 2 normal
				assert.equal(preview.suppressedCount, 1); // disabled "ideas" topic
				assert.equal(preview.rolledUpCount, 0);
				assert.equal(preview.dedupedCount, 0);
				assert.equal(preview.dispositions.length, 5);

				const runs = await until(ref.recentRuns!, (r) => r.length >= 2, within("recorded runs", ctx));
				assert.equal(
					runs.some((r) => r.runId === preview.runId && r.dryRun === true),
					true,
				);

				const items = await until(ref.proactiveItems!, (list) => list.length === 0, within("no items", ctx));
				assert.equal(items.length, 0);
				const cards = await until(ref.approvalCards!, (list) => list.length === 0, within("no cards", ctx));
				assert.equal(cards.length, 0);
				const unread = await until(ref.unreadTotal!, (n) => n === 0, within("zero unread", ctx));
				assert.equal(unread, 0);
			});
		} finally {
			await k.close();
		}
	});

	it("emits demo signals with full Why trace, raises native BotApprovalRequest, and deduplicates for 24 hours", async () => {
		let now = BASE_TIME;
		const k = await startProactivityServer({ now: () => now });
		try {
			const person = await k.person("Clara");
			const roster = await k.thingIn(k.pi);
			await k.role(k.pi, roster, { kind: "person", person: person.person }, "participant");

			await k.holding(person, k.pi, roster, async (ref, ctx) => {
				await until(ref.botCount!, (c) => c === 5, within("seeded", ctx));

				const first = await ref.triggerCheckIn!({ dryRun: false, includeDemo: true, nowMs: now }, ctx);
				assert.equal(first.emittedCount, 4);
				assert.equal(first.suppressedCount, 1);
				assert.equal(first.dedupedCount, 0);

				const items = await until(ref.proactiveItems!, (list) => list.length === 4, within("4 items", ctx));
				const cards = await until(ref.approvalCards!, (list) => list.length === 1, within("1 card", ctx));
				const waiting = await until(ref.waitingCount!, (n) => n === 1, within("1 waiting", ctx));
				assert.equal(waiting, 1);

				// Verify native Pi Roam BotApprovalRequest was raised via raiseAsServer
				const card = cards[0]!;
				assert.equal(card.status, "waiting");
				assert.equal(card.version, 1);
				assert.equal(card.botId, "closer");
				assert.ok(card.linkedRequestId.length > 0, "ApprovalCard should link to native BotApprovalRequest");

				// Verify structured "Why?" trace JSON integrity
				const quoteItem = items.find((i) => i.topicId === "deadlines")!;
				const trace = JSON.parse(quoteItem.traceJson) as ProactiveTrace;
				assert.equal(trace.source, "demo_fixtures");
				assert.equal(trace.topic, "deadlines");
				assert.equal(trace.signal, "deadline_imminent_with_draft");
				assert.equal(trace.score, 88);
				assert.equal(trace.threshold, 50);
				assert.equal(trace.budgetDecision, "emitted");
				assert.equal(trace.rollupApplied, false);
				assert.equal(trace.excerptSha256, sha256Hex(quoteItem.excerpt));
				assert.equal(trace.checkedAt, now);
				assert.equal(trace.policySnapshot.masterEnabled, true);

				// Second check-in 1 hour later deduplicates all 4 emitted items
				now += 60 * 60 * 1000;
				const second = await ref.triggerCheckIn!({ dryRun: false, includeDemo: true, nowMs: now }, ctx);
				assert.equal(second.emittedCount, 0);
				assert.equal(second.dedupedCount, 4);
				assert.equal(second.suppressedCount, 1);
				const stillCards = await until(
					ref.approvalCards!,
					(list) => list.length === 1,
					within("no dup cards", ctx),
				);
				assert.equal(stillCards.length, 1);

				// Advancing past 24h dedupe window allows fresh emission
				now = BASE_TIME + DEDUPE_WINDOW_MS + 1000;
				const third = await ref.triggerCheckIn!({ dryRun: false, includeDemo: true, nowMs: now }, ctx);
				assert.equal(third.emittedCount, 4);
				assert.equal(third.dedupedCount, 0);
			});
		} finally {
			await k.close();
		}
	});

	it("enforces quiet hours across midnight, hourly cap, and Chief Rollup while keeping urgent approvals visible", async () => {
		const k = await startProactivityServer({ now: () => BASE_TIME });
		try {
			const editor = await k.person("Dana");
			const roster = await k.thingIn(k.pi);
			await k.role(k.pi, roster, { kind: "person", person: editor.person }, "editor");

			await k.holding(editor, k.pi, roster, async (ref, ctx) => {
				await until(ref.botCount!, (c) => c === 5, within("seeded", ctx));

				// 1) Quiet hours (22:00..08:00 UTC) without Chief Rollup: non-urgent suppressed, urgent + approval emitted
				await ref.updateAttention!(
					{
						quietHoursEnabled: true,
						quietStartHour: 22,
						quietEndHour: 8,
						timezone: "UTC",
						chiefRollupEnabled: false,
					},
					ctx,
				);
				const nightDryRun = await ref.triggerCheckIn!(
					{ dryRun: true, includeDemo: true, nowMs: Date.UTC(2026, 4, 15, 23, 30) },
					ctx,
				);
				assert.equal(nightDryRun.emittedCount, 2); // closer deadline (urgent) + keeper conflict (urgent)
				assert.equal(nightDryRun.suppressedCount, 3); // 2 normal quiet_hours + 1 disabled ideas
				assert.equal(nightDryRun.dispositions.filter((d) => d.reason === "quiet_hours").length, 2);

				// 2) Hourly cap = 1 (outside quiet hours, no Chief Rollup): normal pings capped, urgent still emits
				await ref.updateAttention!(
					{ quietHoursEnabled: false, maxPingsPerHour: 1, chiefRollupEnabled: false },
					ctx,
				);
				const cappedDryRun = await ref.triggerCheckIn!({ dryRun: true, includeDemo: true, nowMs: BASE_TIME }, ctx);
				assert.equal(cappedDryRun.emittedCount, 2); // 2 urgent items
				assert.equal(cappedDryRun.dispositions.filter((d) => d.reason === "hourly_cap").length, 2);

				// 3) Chief Rollup enabled during quiet hours: 2 non-urgent items roll up into Chief brief, incrementing Chief unread ONCE, while urgent ApprovalCard stays Waiting!
				await ref.updateAttention!(
					{
						quietHoursEnabled: true,
						quietStartHour: 22,
						quietEndHour: 8,
						chiefRollupEnabled: true,
						maxPingsPerHour: 1,
					},
					ctx,
				);
				const rollupLive = await ref.triggerCheckIn!(
					{ dryRun: false, includeDemo: true, nowMs: Date.UTC(2026, 4, 16, 1, 15) }, // 01:15 UTC (post-midnight quiet hours)
					ctx,
				);
				assert.equal(rollupLive.emittedCount, 2);
				assert.equal(rollupLive.rolledUpCount, 2);
				assert.equal(rollupLive.suppressedCount, 1);

				const items = await until(ref.proactiveItems!, (list) => list.length === 4, within("rollup items", ctx));
				const rolledUp = items.filter((i) => i.rolledUp);
				assert.equal(rolledUp.length, 2);
				assert.ok(rolledUp.every((i) => i.botId === "chief" && i.kind === "brief"));

				// Chief's unreadCount incremented ONLY ONCE for the 2-item brief batch!
				const bots = await until(
					ref.bots!,
					(rows) => rows.find((b) => b.botId === "chief")?.unreadCount === 1,
					within("chief unread once", ctx),
				);
				assert.equal(bots.find((b) => b.botId === "chief")!.unreadCount, 1);
				assert.equal(bots.find((b) => b.botId === "closer")!.unreadCount, 1);
				assert.equal(bots.find((b) => b.botId === "keeper")!.unreadCount, 1);
				assert.equal(bots.find((b) => b.botId === "scout")!.unreadCount, 0);

				// Urgent ApprovalCard remains visible in Waiting triage even during quiet hours + Chief Rollup!
				const waiting = await until(ref.waitingCount!, (n) => n === 1, within("urgent approval visible", ctx));
				assert.equal(waiting, 1);
			});
		} finally {
			await k.close();
		}
	});

	it("serializes concurrent triggerCheckIn calls with a per-workspace mutex so no duplicates are written", async () => {
		let activeScans = 0;
		let maxConcurrentScans = 0;
		const slowAdapter: ProactiveSourceAdapter = {
			id: "slow_feed",
			label: "Slow feed",
			readOnly: true,
			async scan() {
				activeScans += 1;
				maxConcurrentScans = Math.max(maxConcurrentScans, activeScans);
				await new Promise((resolve) => setTimeout(resolve, 40));
				activeScans -= 1;
				return [
					{
						botId: "scout",
						topicId: "replies",
						kind: "question",
						title: "Concurrent mutex signal",
						body: "Should only be emitted once even under parallel check-ins.",
						sourceAdapter: "slow_feed",
						sourceRef: "mutex-1",
						excerpt: "mutex check",
						signal: "parallel_probe",
						score: 75,
						priority: "normal",
					},
				];
			},
		};

		const k = await startProactivityServer({ sourceAdapters: [slowAdapter], now: () => BASE_TIME });
		try {
			const person = await k.person("Evan");
			const roster = await k.thingIn(k.pi);
			await k.role(k.pi, roster, { kind: "person", person: person.person }, "participant");

			await k.holding(person, k.pi, roster, async (ref, ctx) => {
				await until(ref.botCount!, (c) => c === 5, within("seeded", ctx));
				const [r1, r2] = await Promise.all([
					ref.triggerCheckIn!({ dryRun: false, includeDemo: false, nowMs: BASE_TIME }, ctx),
					ref.triggerCheckIn!({ dryRun: false, includeDemo: false, nowMs: BASE_TIME }, ctx),
				]);
				assert.equal(maxConcurrentScans, 1, "per-workspace mutex must prevent overlapping scans");
				assert.equal(r1.emittedCount + r2.emittedCount, 1);
				assert.equal(r1.dedupedCount + r2.dedupedCount, 1);

				const items = await until(ref.proactiveItems!, (list) => list.length === 1, within("single item", ctx));
				assert.equal(items.length, 1);
			});
		} finally {
			await k.close();
		}
	});

	it("enforces fail-closed human-only approvals, optimistic concurrency, single execution, edit diffs, skip/cancel, and safe no-executor fallback", async () => {
		const executions: ApprovalExecutionInput[] = [];
		let candidateSeq = 0;
		const approvalFeed: ProactiveSourceAdapter = {
			id: "approval_feed",
			label: "Approval feed",
			readOnly: true,
			async scan(): Promise<readonly ProactiveCandidate[]> {
				candidateSeq += 1;
				const actionKind = candidateSeq === 4 ? "doc_edit" : "email_send";
				return [
					{
						botId: "closer",
						topicId: "deadlines",
						kind: "draft",
						title: `Approval batch #${candidateSeq}`,
						body: "Ready for review.",
						sourceAdapter: "approval_feed",
						sourceRef: `approval-${candidateSeq}`,
						excerpt: `draft ${candidateSeq}`,
						signal: "draft_ready",
						score: 90,
						priority: "urgent",
						approval: {
							actionKind,
							title: `Execute action #${candidateSeq}`,
							targetLabel: "To",
							targetValue: "partner@acme.example",
							subject: `Subject #${candidateSeq}`,
							body: `Original body #${candidateSeq}`,
						},
					},
				];
			},
		};

		const k = await startProactivityServer({
			sourceAdapters: [approvalFeed],
			approvalExecutors: {
				email_send: async (input) => {
					executions.push(input);
				},
			},
			now: () => BASE_TIME,
		});
		try {
			const human = await k.person("Fiona");
			const roster = await k.thingIn(k.pi);
			await k.role(k.pi, roster, { kind: "person", person: human.person }, "participant");

			// 1) Non-person guard: even an Editor-role agent/worker in its own workspace is denied `approve` / `decideApprovalCard`
			const agentSession = ids.session("agent-bot");
			const agentWorkspace = await k.workspace(agentSession);
			const agentRoster = await k.thingIn(agentWorkspace);
			const workerPrincipal = { kind: "worker", session: agentSession } as const;
			const workerGranted = await k.granted(workerPrincipal, agentWorkspace, agentRoster);
			assert.equal(workerGranted.includes("interact"), true);
			assert.equal(workerGranted.includes("decideApprovalCard"), false);
			assert.equal(workerGranted.includes("approve"), false);
			await k.holding(workerPrincipal, agentWorkspace, agentRoster, async (ref) => {
				assert.equal(ref.decideApprovalCard, undefined);
				assert.equal(ref.createBot, undefined);
			});

			for (const nonPerson of [
				{ kind: "agent", session: ids.session("agent-bot") } as unknown as Caller,
				{ kind: "server" } as unknown as Caller,
			]) {
				assert.throws(
					() => assertHumanCaller(nonPerson),
					(err: unknown) => err instanceof Error && err.message.includes("Only a person"),
				);
			}

			// 2) Human approval lifecycle: approve, stale version, double-decision, edit, skip, cancel, no-executor fallback
			await k.holding(human, k.pi, roster, async (ref, ctx) => {
				await until(ref.botCount!, (c) => c === 5, within("seeded", ctx));

				// Card #1: approve + stale version rejection + double-decision rejection
				await ref.triggerCheckIn!({ dryRun: false, includeDemo: false, nowMs: BASE_TIME }, ctx);
				const cards1 = await until(ref.approvalCards!, (list) => list.length === 1, within("card 1", ctx));
				const card1 = cards1[0]!;
				await refused(
					ref.decideApprovalCard!({ cardId: card1.cardId, decision: "approved", expectedVersion: 99 }, ctx),
					"invalid",
				);

				const approved = await ref.decideApprovalCard!(
					{ cardId: card1.cardId, decision: "approved", expectedVersion: 1, note: "Ship it" },
					ctx,
				);
				assert.equal(approved.status, "approved");
				assert.equal(approved.version, 2);
				assert.equal(approved.executed, true);
				assert.ok(approved.linkedRequestId.length > 0);
				assert.equal(executions.length, 1);
				assert.equal(executions[0]!.subject, "Subject #1");
				assert.equal(executions[0]!.decidedBy, human.person);

				// Double-decision with old or new version is refused and never re-executes!
				await refused(
					ref.decideApprovalCard!({ cardId: card1.cardId, decision: "approved", expectedVersion: 1 }, ctx),
					"invalid",
				);
				await refused(
					ref.decideApprovalCard!({ cardId: card1.cardId, decision: "skipped", expectedVersion: 2 }, ctx),
					"invalid",
				);
				assert.equal(executions.length, 1);

				// Card #2: edited -> executes with edited payload and records diff in append-only audit trail
				await ref.triggerCheckIn!({ dryRun: false, includeDemo: false, nowMs: BASE_TIME + 1000 }, ctx);
				const cards2 = await until(ref.approvalCards!, (list) => list.length === 2, within("card 2", ctx));
				const card2 = cards2.find((c) => c.status === "waiting")!;
				await refused(
					ref.decideApprovalCard!({ cardId: card2.cardId, decision: "edited", expectedVersion: 1 }, ctx),
					"invalid",
				);
				const edited = await ref.decideApprovalCard!(
					{
						cardId: card2.cardId,
						decision: "edited",
						expectedVersion: 1,
						editedSubject: "Refined Subject #2",
						editedBody: "Refined body copy for partner.",
						note: "Tightened wording",
					},
					ctx,
				);
				assert.equal(edited.status, "edited");
				assert.equal(edited.executed, true);
				assert.equal(executions.length, 2);
				assert.equal(executions[1]!.subject, "Refined Subject #2");
				assert.equal(executions[1]!.body, "Refined body copy for partner.");

				const updatedCards2 = await until(
					ref.approvalCards!,
					(list) => list.find((c) => c.cardId === card2.cardId)?.status === "edited",
					within("edited card persisted", ctx),
				);
				const audit2 = parseApprovalAudit(updatedCards2.find((c) => c.cardId === card2.cardId)!.auditJson);
				assert.equal(audit2.length, 2);
				assert.equal(audit2[0]!.to, "waiting");
				assert.equal(audit2[1]!.to, "edited");
				assert.match(audit2[1]!.diff ?? "", /\+ Subject: Refined Subject #2/);

				// Card #3: skipped -> does NOT execute
				await ref.triggerCheckIn!({ dryRun: false, includeDemo: false, nowMs: BASE_TIME + 2000 }, ctx);
				const cards3 = await until(ref.approvalCards!, (list) => list.length === 3, within("card 3", ctx));
				const card3 = cards3.find((c) => c.status === "waiting")!;
				const skipped = await ref.decideApprovalCard!(
					{ cardId: card3.cardId, decision: "skipped", expectedVersion: 1, note: "Not needed" },
					ctx,
				);
				assert.equal(skipped.status, "skipped");
				assert.equal(skipped.executed, false);
				assert.equal(executions.length, 2);

				// Card #4: doc_edit has NO wired executor -> safe audit-only fallback (executed === false)
				await ref.triggerCheckIn!({ dryRun: false, includeDemo: false, nowMs: BASE_TIME + 3000 }, ctx);
				const cards4 = await until(ref.approvalCards!, (list) => list.length === 4, within("card 4", ctx));
				const card4 = cards4.find((c) => c.status === "waiting")!;
				const noExec = await ref.decideApprovalCard!(
					{ cardId: card4.cardId, decision: "approved", expectedVersion: 1 },
					ctx,
				);
				assert.equal(noExec.status, "approved");
				assert.equal(noExec.executed, false);
				assert.equal(executions.length, 2);
			});
		} finally {
			await k.close();
		}
	});

	it("updates sensitivity via 1-tap feedback to gate future check-ins and persists all M2 state across SQLite reload", async () => {
		let round = 0;
		const scoredFeed: ProactiveSourceAdapter = {
			id: "scored_feed",
			label: "Scored feed",
			readOnly: true,
			async scan() {
				round += 1;
				return [
					{
						botId: "scout",
						topicId: "replies",
						kind: "question",
						title: `Borderline follow-up #${round}`,
						body: "Medium-confidence reply nudge.",
						sourceAdapter: "scored_feed",
						sourceRef: `borderline-${round}`,
						excerpt: `excerpt-${round}`,
						signal: "medium_confidence_nudge",
						score: 58,
						priority: "normal",
					},
				];
			},
		};

		const k = await startProactivityServer({
			sourceAdapters: [...DEFAULT_SOURCE_ADAPTERS, scoredFeed],
			now: () => BASE_TIME,
		});
		try {
			const person = await k.person("Grace");
			const roster = await k.thingIn(k.pi);
			await k.role(k.pi, roster, { kind: "person", person: person.person }, "participant");

			let firstItemId = "";
			await k.holding(person, k.pi, roster, async (ref, ctx) => {
				await until(ref.botCount!, (c) => c === 5, within("seeded", ctx));

				// Round 1: default sensitivity=50 -> threshold=50 -> score=58 emits!
				const r1 = await ref.triggerCheckIn!({ dryRun: false, includeDemo: false, nowMs: BASE_TIME }, ctx);
				assert.equal(r1.emittedCount, 1);
				const items = await until(ref.proactiveItems!, (list) => list.length === 1, within("first ping", ctx));
				firstItemId = items[0]!.itemId;

				// 1-tap "Not useful": sensitivity 50 -> 38 (threshold becomes 62)
				const fb1 = await ref.submitPingFeedback!({ itemId: firstItemId, verdict: "not_useful" }, ctx);
				assert.equal(fb1.previousSensitivity, 50);
				assert.equal(fb1.nextSensitivity, 38);

				// Round 2: same score=58 is now < threshold=62 -> suppressed!
				const r2 = await ref.triggerCheckIn!({ dryRun: false, includeDemo: false, nowMs: BASE_TIME + 1000 }, ctx);
				assert.equal(r2.emittedCount, 0);
				assert.equal(r2.suppressedCount, 1);
				assert.equal(r2.dispositions[0]!.reason, "below_sensitivity_threshold");

				// 1-tap "Useful": sensitivity 38 -> 46 (asymmetric +8 vs -12)
				const fb2 = await ref.submitPingFeedback!({ itemId: firstItemId, verdict: "useful" }, ctx);
				assert.equal(fb2.previousSensitivity, 38);
				assert.equal(fb2.nextSensitivity, 46);

				// Missing item feedback fails cleanly with gone
				await refused(ref.submitPingFeedback!({ itemId: "missing-item", verdict: "useful" }, ctx), "gone");
			});

			// Reload server and verify durable SQLite persistence of proactiveItems, checkRuns, updated sensitivity, and feedback rows
			await k.reload();

			await k.holding(person, k.pi, roster, async (ref, ctx) => {
				const items = await until(ref.proactiveItems!, (list) => list.length === 1, within("reloaded items", ctx));
				assert.equal(items[0]!.itemId, firstItemId);

				const runs = await until(ref.recentRuns!, (list) => list.length === 2, within("reloaded runs", ctx));
				assert.equal(runs.length, 2);

				const topics = await until(
					ref.topics!,
					(list) => list.find((t) => t.topicId === "replies")?.sensitivity === 46,
					within("reloaded sensitivity", ctx),
				);
				assert.equal(topics.find((t) => t.topicId === "replies")!.sensitivity, 46);
			});

			// Verify bot_feedback rows persisted in SQLite store across reload
			const store = await k.host.get(BotsStore, {}, context);
			const feedbackRows = await store.listFeedback({ workspace: k.pi }, context);
			assert.equal(feedbackRows.length, 2);
			assert.deepEqual(
				feedbackRows.map((row) => ({
					verdict: row.verdict,
					prev: row.previousSensitivity,
					next: row.nextSensitivity,
				})),
				[
					{ verdict: "not_useful", prev: 50, next: 38 },
					{ verdict: "useful", prev: 38, next: 46 },
				],
			);
		} finally {
			await k.close();
		}
	});

	it("respects disabled sources, supports card cancellation, isolates proactive state per workspace, and tears down periodic timers cleanly", async () => {
		let customScans = 0;
		const toggleableSource: ProactiveSourceAdapter = {
			id: "pi_docs",
			label: "Docs",
			readOnly: true,
			async scan() {
				customScans += 1;
				return [
					{
						botId: "keeper",
						topicId: "conflicts",
						kind: "update",
						title: "Docs deadline conflict",
						body: "Spec review overlaps with release train.",
						sourceAdapter: "pi_docs",
						sourceRef: `doc-conflict-${customScans}`,
						excerpt: "spec review conflict",
						signal: "doc_overlap",
						score: 85,
						priority: "urgent",
						approval: {
							actionKind: "task_create",
							title: "Create reschedule task",
							targetLabel: "Board",
							targetValue: "Ops",
							subject: "Reschedule spec review",
							body: "Move spec review to 14:00.",
						},
					},
				];
			},
		};

		const k = await startProactivityServer({ sourceAdapters: [toggleableSource], now: () => BASE_TIME });
		try {
			const wsA = k.pi;
			const wsB = await k.workspace(ids.session("tenant-m2-b"));
			const editorA = await k.person("Hannah", wsA);
			const editorB = await k.person("Ivan", wsB);
			const rosterA = await k.thingIn(wsA);
			const rosterB = await k.thingIn(wsB);
			await k.role(wsA, rosterA, { kind: "person", person: editorA.person }, "editor");
			await k.role(wsB, rosterB, { kind: "person", person: editorB.person }, "editor");

			await k.holding(editorA, wsA, rosterA, async (refA, ctxA) => {
				await until(refA.botCount!, (c) => c === 5, within("wsA seeded", ctxA));

				// Disable pi_docs -> scan is skipped completely
				await refA.updateAttention!(
					{
						enabledSourcesJson: JSON.stringify([
							{ id: "pi_docs", label: "Docs", enabled: false, readOnly: true },
						]),
					},
					ctxA,
				);
				const skippedRun = await refA.triggerCheckIn!(
					{ dryRun: false, includeDemo: false, nowMs: BASE_TIME },
					ctxA,
				);
				assert.equal(skippedRun.scannedSources, 0);
				assert.equal(customScans, 0);

				// Re-enable pi_docs and enable periodic timer (>=30s) -> timer arms and cleans up on close
				await refA.updateAttention!(
					{
						enabledSourcesJson: JSON.stringify([{ id: "pi_docs", label: "Docs", enabled: true, readOnly: true }]),
						checkIntervalSeconds: 60,
					},
					ctxA,
				);
				const liveRun = await refA.triggerCheckIn!({ dryRun: false, includeDemo: false, nowMs: BASE_TIME }, ctxA);
				assert.equal(liveRun.emittedCount, 1);
				assert.equal(customScans, 1);

				// Cancel the created waiting approval card
				const cards = await until(refA.approvalCards!, (list) => list.length === 1, within("wsA card", ctxA));
				const cancelled = await refA.decideApprovalCard!(
					{ cardId: cards[0]!.cardId, decision: "cancelled", expectedVersion: 1, note: "Resolved manually" },
					ctxA,
				);
				assert.equal(cancelled.status, "cancelled");
				assert.equal(cancelled.executed, false);
				await until(refA.waitingCount!, (n) => n === 0, within("wsA waiting cleared", ctxA));
			});

			// Workspace B remains strictly isolated with zero items, cards, or runs from Workspace A
			await k.holding(editorB, wsB, rosterB, async (refB, ctxB) => {
				await until(refB.botCount!, (c) => c === 5, within("wsB seeded", ctxB));
				const itemsB = await until(refB.proactiveItems!, (list) => list.length === 0, within("wsB no items", ctxB));
				const cardsB = await until(refB.approvalCards!, (list) => list.length === 0, within("wsB no cards", ctxB));
				const runsB = await until(refB.recentRuns!, (list) => list.length === 0, within("wsB no runs", ctxB));
				assert.equal(itemsB.length, 0);
				assert.equal(cardsB.length, 0);
				assert.equal(runsB.length, 0);
			});
		} finally {
			await k.close();
		}
	});
});
