// Unit tests for pure M2 domain algorithms: SHA-256, dedupe, quiet hours, sensitivity, attention budget, Chief Rollup, and approval state machine.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import { epochOf } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	buildDefaultAttentionRow,
	buildDefaultBotRows,
	buildDefaultTopicRows,
	computeApprovalTransition,
	computeDedupeKey,
	evaluateBatch,
	evaluateCandidate,
	formatCheckRunSummary,
	getHourInTimezone,
	isInQuietHours,
	nextSensitivityForVerdict,
	normalizeTitle,
	type ProactiveCandidate,
	parseApprovalAudit,
	sensitivityThreshold,
	sha256Hex,
} from "../domain.ts";
import type { ApprovalCardRow, AttentionRow, BotRow, TopicRow } from "../tables.ts";

const WS = ids.workspace("domain-ws");
const BASE_NOW = Date.UTC(2026, 4, 15, 14, 0, 0); // 2026-05-15 14:00:00 UTC

function makeSeedState(): { bots: BotRow[]; topics: TopicRow[]; settings: AttentionRow } {
	const now = epochOf(BASE_NOW);
	return {
		bots: buildDefaultBotRows(WS, now),
		topics: buildDefaultTopicRows(WS, now),
		settings: buildDefaultAttentionRow(WS, now),
	};
}

function makeCandidate(overrides: Partial<ProactiveCandidate> = {}): ProactiveCandidate {
	return {
		botId: "scout",
		topicId: "replies",
		kind: "question",
		title: "Did Maya approve the budget?",
		body: "No reply yet after 24 hours.",
		sourceAdapter: "pi_sessions",
		sourceRef: "thread-1",
		excerpt: "Waiting on Maya's approval",
		signal: "unanswered_thread",
		score: 70,
		priority: "normal",
		...overrides,
	};
}

function makeWaitingCard(overrides: Partial<ApprovalCardRow> = {}): ApprovalCardRow {
	const now = epochOf(BASE_NOW);
	return {
		workspace: WS,
		cardId: "card-1",
		botId: "closer",
		itemId: "item-1",
		linkedRequestId: "req-1",
		actionKind: "email_send",
		title: "Send Q2 quote",
		targetLabel: "To",
		targetValue: "maya@acme.example",
		subject: "Q2 Quote",
		body: "Attached is the Q2 quote.",
		diffText: "",
		status: "waiting",
		version: 1,
		editedSubject: "",
		editedBody: "",
		decidedBy: "",
		decidedAt: 0,
		decisionNote: "",
		auditJson: JSON.stringify([{ at: BASE_NOW, actor: "server", from: "created", to: "waiting", note: "created" }]),
		createdAt: now,
		updatedAt: now,
		...overrides,
	};
}

describe("M2 domain: hashing, dedupe, sensitivity, and quiet hours", () => {
	it("computes FIPS 180-4 SHA-256 identical to node:crypto across ASCII, UTF-8, and multi-block inputs", () => {
		const samples = ["", "abc", "pi-roam-bots", "🚀 Überprüfung — café", "x".repeat(250)];
		for (const sample of samples) {
			const expected = createHash("sha256").update(sample, "utf8").digest("hex");
			assert.equal(sha256Hex(sample), expected, `mismatch for sample length ${sample.length}`);
		}
	});

	it("normalizes titles and computes collision-resistant dedupe keys", () => {
		assert.equal(normalizeTitle("  Quote   Due\tAt 3  "), "quote due at 3");
		const keyA = computeDedupeKey({
			botId: "closer",
			topicId: "deadlines",
			sourceAdapter: "demo_fixtures",
			sourceRef: "ref-1",
			title: "  Quote  Due ",
		});
		const keyB = computeDedupeKey({
			botId: "closer",
			topicId: "deadlines",
			sourceAdapter: "demo_fixtures",
			sourceRef: "ref-1",
			title: "quote due",
		});
		assert.equal(keyA, keyB);

		// Field boundary separation prevents ("a", "bc") === ("ab", "c") collisions.
		const keySplit1 = computeDedupeKey({
			botId: "a",
			topicId: "bc",
			sourceAdapter: "s",
			sourceRef: "r",
			title: "t",
		});
		const keySplit2 = computeDedupeKey({
			botId: "ab",
			topicId: "c",
			sourceAdapter: "s",
			sourceRef: "r",
			title: "t",
		});
		assert.notEqual(keySplit1, keySplit2);
	});

	it("maps sensitivity to threshold and applies asymmetric clamped feedback deltas (+8 / -12)", () => {
		assert.equal(sensitivityThreshold(50), 50);
		assert.equal(sensitivityThreshold(80), 20);
		assert.equal(sensitivityThreshold(100), 10);
		assert.equal(sensitivityThreshold(1), 95);

		assert.equal(nextSensitivityForVerdict(50, "useful"), 58);
		assert.equal(nextSensitivityForVerdict(50, "not_useful"), 38);
		assert.equal(nextSensitivityForVerdict(92, "useful"), 95);
		assert.equal(nextSensitivityForVerdict(15, "not_useful"), 10);
	});

	it("evaluates timezone-aware quiet hours including midnight wrap and invalid TZ fallback", () => {
		const midnightWrap = { quietHoursEnabled: true, quietStartHour: 22, quietEndHour: 8, timezone: "UTC" };
		assert.equal(isInQuietHours(Date.UTC(2026, 4, 15, 21, 59), midnightWrap), false);
		assert.equal(isInQuietHours(Date.UTC(2026, 4, 15, 22, 0), midnightWrap), true);
		assert.equal(isInQuietHours(Date.UTC(2026, 4, 15, 23, 30), midnightWrap), true);
		assert.equal(isInQuietHours(Date.UTC(2026, 4, 16, 0, 15), midnightWrap), true);
		assert.equal(isInQuietHours(Date.UTC(2026, 4, 16, 7, 59), midnightWrap), true);
		assert.equal(isInQuietHours(Date.UTC(2026, 4, 16, 8, 0), midnightWrap), false);

		const daytime = { quietHoursEnabled: true, quietStartHour: 9, quietEndHour: 17, timezone: "UTC" };
		assert.equal(isInQuietHours(Date.UTC(2026, 4, 15, 8, 59), daytime), false);
		assert.equal(isInQuietHours(Date.UTC(2026, 4, 15, 9, 0), daytime), true);
		assert.equal(isInQuietHours(Date.UTC(2026, 4, 15, 16, 59), daytime), true);
		assert.equal(isInQuietHours(Date.UTC(2026, 4, 15, 17, 0), daytime), false);

		// America/New_York in May is UTC-4: 03:00 UTC == 23:00 EDT (inside 22->8 quiet hours)
		const nyQuiet = { quietHoursEnabled: true, quietStartHour: 22, quietEndHour: 8, timezone: "America/New_York" };
		assert.equal(isInQuietHours(Date.UTC(2026, 4, 15, 3, 0), nyQuiet), true);
		assert.equal(isInQuietHours(Date.UTC(2026, 4, 15, 14, 0), nyQuiet), false);

		// Invalid timezone safely falls back to UTC without throwing
		const fallback = getHourInTimezone(Date.UTC(2026, 4, 15, 23, 0), "Invalid/Zone");
		assert.equal(fallback.effectiveTimezone, "UTC");
		assert.equal(fallback.hour, 23);
		assert.equal(isInQuietHours(Date.UTC(2026, 4, 15, 23, 0), { ...midnightWrap, timezone: "Invalid/Zone" }), true);
	});
});

describe("M2 domain: attention budget, Chief Rollup, and trace builder", () => {
	it("enforces ordered suppression rules: master off, paused bot, disabled topic, and sensitivity threshold", () => {
		const { bots, topics, settings } = makeSeedState();
		const botsById = new Map(bots.map((b) => [b.botId, b]));
		const topicsById = new Map(topics.map((t) => [t.topicId, t]));

		const masterOff = evaluateCandidate({
			candidate: makeCandidate({ priority: "urgent", score: 99 }),
			botsById,
			topicsById,
			settings: { ...settings, masterEnabled: false },
			rollupTargetBotId: "chief",
			recentEmittedInHour: 0,
			nowMs: BASE_NOW,
			isDuplicate: false,
		});
		assert.equal(masterOff.disposition, "suppress");
		assert.equal(masterOff.reason, "proactivity_off");

		const pausedBots = new Map(botsById);
		pausedBots.set("scout", { ...botsById.get("scout")!, status: "paused" });
		const pausedRes = evaluateCandidate({
			candidate: makeCandidate(),
			botsById: pausedBots,
			topicsById,
			settings,
			rollupTargetBotId: "chief",
			recentEmittedInHour: 0,
			nowMs: BASE_NOW,
			isDuplicate: false,
		});
		assert.equal(pausedRes.disposition, "suppress");
		assert.equal(pausedRes.reason, "proactivity_off");

		const disabledTopic = evaluateCandidate({
			candidate: makeCandidate({ topicId: "ideas", score: 90 }),
			botsById,
			topicsById,
			settings,
			rollupTargetBotId: "chief",
			recentEmittedInHour: 0,
			nowMs: BASE_NOW,
			isDuplicate: false,
		});
		assert.equal(disabledTopic.disposition, "suppress");
		assert.equal(disabledTopic.reason, "topic_disabled");

		const lowScore = evaluateCandidate({
			candidate: makeCandidate({ score: 42 }),
			botsById,
			topicsById,
			settings,
			rollupTargetBotId: "chief",
			recentEmittedInHour: 0,
			nowMs: BASE_NOW,
			isDuplicate: false,
		});
		assert.equal(lowScore.disposition, "suppress");
		assert.equal(lowScore.reason, "below_sensitivity_threshold");
		assert.equal(lowScore.trace.threshold, 50);
		assert.equal(lowScore.trace.score, 42);
		assert.equal(lowScore.trace.excerptSha256, sha256Hex("Waiting on Maya's approval"));
	});

	it("applies hourly cap live within a batch, deduplicates intra-batch repeats, and keeps urgent pings unblocked", () => {
		const { bots, topics, settings } = makeSeedState();
		const batch = evaluateBatch({
			candidates: [
				makeCandidate({ sourceRef: "r1", title: "Normal ping 1", priority: "normal" }),
				makeCandidate({ sourceRef: "r1", title: "  normal  ping 1 ", priority: "normal" }), // intra-batch duplicate
				makeCandidate({ sourceRef: "r2", title: "Normal ping 2", priority: "normal" }),
				makeCandidate({
					botId: "closer",
					topicId: "deadlines",
					sourceRef: "r3",
					title: "Urgent quote",
					priority: "urgent",
					score: 88,
				}),
			],
			bots,
			topics,
			settings: { ...settings, maxPingsPerHour: 1, chiefRollupEnabled: false },
			initialRecentEmittedInHour: 0,
			existingDedupeKeys: new Set(),
			nowMs: BASE_NOW,
		});

		assert.equal(batch.emittedCount, 2); // Normal ping 1 + Urgent quote
		assert.equal(batch.dedupedCount, 1); // duplicate of Normal ping 1
		assert.equal(batch.suppressedCount, 1); // Normal ping 2 hit hourly cap
		assert.deepEqual(
			batch.dispositions.map((d) => ({ disposition: d.disposition, reason: d.reason })),
			[
				{ disposition: "emit", reason: "emitted" },
				{ disposition: "dedupe", reason: "deduped" },
				{ disposition: "suppress", reason: "hourly_cap" },
				{ disposition: "emit", reason: "emitted" },
			],
		);
	});

	it("routes non-urgent pings into Chief Rollup briefs while emitting urgent items directly", () => {
		const { bots, topics, settings } = makeSeedState();
		const batch = evaluateBatch({
			candidates: [
				makeCandidate({ botId: "scout", sourceRef: "s1", title: "Follow up", priority: "normal" }),
				makeCandidate({
					botId: "writer",
					topicId: "next_steps",
					sourceRef: "s2",
					title: "Checklist",
					priority: "normal",
				}),
				makeCandidate({
					botId: "closer",
					topicId: "deadlines",
					sourceRef: "s3",
					title: "Urgent approval",
					priority: "urgent",
					score: 90,
				}),
			],
			bots,
			topics,
			settings: {
				...settings,
				chiefRollupEnabled: true,
				quietHoursEnabled: true,
				quietStartHour: 22,
				quietEndHour: 8,
			},
			initialRecentEmittedInHour: 0,
			existingDedupeKeys: new Set(),
			nowMs: Date.UTC(2026, 4, 15, 23, 30), // quiet hours
		});

		assert.equal(batch.rolledUpCount, 2);
		assert.equal(batch.emittedCount, 1);
		assert.equal(batch.evaluations[0]!.targetBotId, "chief");
		assert.equal(batch.evaluations[0]!.itemKind, "brief");
		assert.equal(batch.evaluations[0]!.trace.rollupApplied, true);
		assert.equal(batch.evaluations[0]!.reason, "quiet_hours_rollup");
		assert.equal(batch.evaluations[2]!.targetBotId, "closer");
		assert.equal(batch.evaluations[2]!.rolledUp, false);
		assert.equal(batch.evaluations[2]!.reason, "emitted");
	});

	it("keeps serialized check-run summaries valid JSON and strictly bounded under 20 KiB", () => {
		const many = Array.from({ length: 500 }, (_, i) => ({
			title: `Candidate signal #${i} with a longer description payload`,
			topicId: "replies",
			disposition: "emit" as const,
			reason: "emitted" as const,
		}));
		const summary = formatCheckRunSummary(many);
		assert.ok(Buffer.byteLength(summary, "utf8") <= 18_000);
		const parsed = JSON.parse(summary) as unknown[];
		assert.ok(Array.isArray(parsed) && parsed.length > 0 && parsed.length < 500);
	});
});

describe("M2 domain: fail-closed approval card state machine", () => {
	it("transitions waiting -> approved / edited / skipped / cancelled with append-only audit trail", () => {
		const card = makeWaitingCard();

		const approved = computeApprovalTransition({
			card,
			decision: "approved",
			expectedVersion: 1,
			actor: "person-alice",
			note: "Looks good",
			nowMs: BASE_NOW + 1000,
		});
		assert.equal(approved.nextStatus, "approved");
		assert.equal(approved.nextVersion, 2);
		assert.equal(approved.shouldExecute, true);
		const approvedAudit = parseApprovalAudit(approved.auditJson);
		assert.equal(approvedAudit.length, 2);
		assert.equal(approvedAudit[0]!.to, "waiting");
		assert.equal(approvedAudit[1]!.to, "approved");
		assert.equal(approvedAudit[1]!.actor, "person-alice");

		const edited = computeApprovalTransition({
			card,
			decision: "edited",
			expectedVersion: 1,
			actor: "person-alice",
			editedSubject: "Updated Q2 Quote",
			editedBody: "Updated pricing attached.",
			note: "Adjusted tone",
			nowMs: BASE_NOW + 2000,
		});
		assert.equal(edited.nextStatus, "edited");
		assert.equal(edited.shouldExecute, true);
		assert.equal(edited.resolvedSubject, "Updated Q2 Quote");
		assert.equal(edited.resolvedBody, "Updated pricing attached.");
		const editedAudit = parseApprovalAudit(edited.auditJson);
		assert.match(editedAudit[1]!.diff ?? "", /- Subject: Q2 Quote/);
		assert.match(editedAudit[1]!.diff ?? "", /\+ Subject: Updated Q2 Quote/);

		const skipped = computeApprovalTransition({
			card,
			decision: "skipped",
			expectedVersion: 1,
			actor: "person-alice",
			nowMs: BASE_NOW + 3000,
		});
		assert.equal(skipped.nextStatus, "skipped");
		assert.equal(skipped.shouldExecute, false);

		const cancelled = computeApprovalTransition({
			card,
			decision: "cancelled",
			expectedVersion: 1,
			actor: "person-alice",
			nowMs: BASE_NOW + 4000,
		});
		assert.equal(cancelled.nextStatus, "cancelled");
		assert.equal(cancelled.shouldExecute, false);
	});

	it("rejects stale expectedVersion, terminal-state transitions, and empty/malformed edits", () => {
		const waiting = makeWaitingCard();
		assert.throws(
			() =>
				computeApprovalTransition({
					card: waiting,
					decision: "approved",
					expectedVersion: 2,
					actor: "person-alice",
					nowMs: BASE_NOW + 1000,
				}),
			/Stale approval card version/,
		);

		assert.throws(
			() =>
				computeApprovalTransition({
					card: waiting,
					decision: "edited",
					expectedVersion: 1,
					actor: "person-alice",
					nowMs: BASE_NOW + 1000,
				}),
			/requires editedSubject or editedBody/,
		);

		assert.throws(
			() =>
				computeApprovalTransition({
					card: waiting,
					decision: "edited",
					expectedVersion: 1,
					actor: "person-alice",
					editedBody: "   ",
					nowMs: BASE_NOW + 1000,
				}),
			/at least 1 character/,
		);

		const settled = makeWaitingCard({ status: "approved", version: 2 });
		assert.throws(
			() =>
				computeApprovalTransition({
					card: settled,
					decision: "cancelled",
					expectedVersion: 2,
					actor: "person-alice",
					nowMs: BASE_NOW + 1000,
				}),
			/already in terminal state/,
		);
	});
});
