// Strict read-only proactive source adapters and runtime guard for `roambots`.

import { type Context, invalid, type Reference, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { Things } from "@earendil-works/pi-roam/v1/server";
import { type ProactiveCandidate, validateText } from "./domain.ts";
import type { BotRow, TopicRow } from "./tables.ts";

export interface SourceScanInput {
	readonly workspace: WorkspaceId;
	readonly bots: readonly BotRow[];
	readonly topics: readonly TopicRow[];
	readonly nowMs: number;
	readonly includeDemo: boolean;
	readonly things?: Reference<typeof Things>;
}

/**
 * Contract for proactive source adapters.
 * Every adapter MUST be strictly read-only (`readOnly: true`, verified both at compile time and runtime).
 */
export interface ProactiveSourceAdapter {
	readonly id: string;
	readonly label: string;
	readonly readOnly: true;
	scan(input: SourceScanInput, ctx: Context): Promise<readonly ProactiveCandidate[]>;
}

/**
 * Runtime safety guard invoked BEFORE any adapter's `scan()` method runs.
 * Rejects any adapter that does not strictly declare `readOnly === true`.
 */
export function assertReadOnlyAdapter(adapter: ProactiveSourceAdapter): void {
	if (typeof adapter !== "object" || adapter === null) {
		throw invalid("args", "Source adapter must be an object");
	}
	const record = adapter as unknown as Record<string, unknown>;
	if (typeof record.id !== "string" || typeof record.label !== "string") {
		throw invalid("args", "Source adapter must provide string id and label");
	}
	validateText(record.id, "adapter.id", { min: 1, max: 64, trim: true });
	validateText(record.label, "adapter.label", { min: 1, max: 80, trim: true });
	if (record.readOnly !== true) {
		throw invalid("args", `Refused non-read-only source adapter "${record.id}": readOnly must be true`);
	}
	if (typeof record.scan !== "function") {
		throw invalid("args", `Source adapter "${record.id}" must implement scan()`);
	}
}

/** Built-in read-only adapter scanning bound Pi Roam session facts (`Things.factsOf`). */
export const piSessionsAdapter: ProactiveSourceAdapter = {
	id: "pi_sessions",
	label: "Sessions",
	readOnly: true,
	async scan(input, ctx) {
		const boundBots = input.bots.filter((bot) => bot.status === "active" && bot.boundSessionId !== "");
		if (boundBots.length === 0 || input.things === undefined) return [];
		const sessionRows = boundBots.map((bot) => bot.boundSessionId as unknown as WorkspaceId);
		let facts: Awaited<ReturnType<Reference<typeof Things>["factsOf"]>>;
		try {
			facts = await input.things.factsOf({ rows: sessionRows }, ctx);
		} catch {
			return [];
		}
		const botBySession = new Map<string, BotRow>(boundBots.map((bot) => [bot.boundSessionId, bot]));
		const candidates: ProactiveCandidate[] = [];
		for (const fact of facts) {
			if (fact.attention !== "needs-you" && fact.attention !== "failed") continue;
			const sessionId = fact.row as unknown as SessionId;
			const bot = botBySession.get(sessionId);
			if (bot === undefined) continue;
			const isFailed = fact.attention === "failed";
			candidates.push({
				botId: bot.botId,
				topicId: isFailed ? "conflicts" : "replies",
				kind: isFailed ? "update" : "question",
				title: isFailed ? `${bot.name} session hit an error` : `${bot.name} is waiting on a reply`,
				body: isFailed
					? `Session ${sessionId} reported a failure at ${new Date(fact.touchedAt).toISOString()}.`
					: `Session ${sessionId} has an unanswered turn waiting for your input.`,
				sourceAdapter: "pi_sessions",
				sourceRef: `${sessionId}:${fact.attention}:${fact.touchedAt}`,
				excerpt: `${bot.name} (${sessionId}): ${fact.attention}`,
				signal: isFailed ? "session_failed" : "session_needs_you",
				score: isFailed ? 85 : 68,
				priority: isFailed ? "urgent" : "normal",
			});
		}
		return candidates;
	},
};

/** Built-in read-only adapter scanning open workspace attention state via `Things.factsOf`. */
export const piRequestsAdapter: ProactiveSourceAdapter = {
	id: "pi_requests",
	label: "Requests",
	readOnly: true,
	async scan(input, ctx) {
		if (input.things === undefined) return [];
		let facts: Awaited<ReturnType<Reference<typeof Things>["factsOf"]>>;
		try {
			facts = await input.things.factsOf({ rows: [input.workspace] }, ctx);
		} catch {
			return [];
		}
		const chiefBot = input.bots.find((b) => (b.botId === "chief" || b.slug === "chief") && b.status === "active");
		if (chiefBot === undefined) return [];
		const candidates: ProactiveCandidate[] = [];
		for (const fact of facts) {
			if (fact.attention !== "needs-you") continue;
			candidates.push({
				botId: chiefBot.botId,
				topicId: "replies",
				kind: "question",
				title: "Workspace has a waiting request",
				body: `Workspace activity at ${new Date(fact.touchedAt).toISOString()} needs your attention.`,
				sourceAdapter: "pi_requests",
				sourceRef: `${input.workspace}:${fact.touchedAt}`,
				excerpt: `workspace=${input.workspace} attention=${fact.attention}`,
				signal: "workspace_request_waiting",
				score: 74,
				priority: "normal",
			});
		}
		return candidates;
	},
};

/** Built-in read-only docs/deadlines adapter hook (no-op when no docs plugin is present). */
export const piDocsAdapter: ProactiveSourceAdapter = {
	id: "pi_docs",
	label: "Docs",
	readOnly: true,
	async scan() {
		return [];
	},
};

/**
 * Opt-in deterministic demo signals enabled ONLY when `triggerCheckIn({ includeDemo: true })` is requested.
 * Real check-ins (`includeDemo: false`) never emit synthetic demo noise.
 */
export const demoFixturesAdapter: ProactiveSourceAdapter = {
	id: "demo_fixtures",
	label: "Demo fixtures",
	readOnly: true,
	async scan(input) {
		if (!input.includeDemo) return [];
		return [
			{
				botId: "closer",
				topicId: "deadlines",
				kind: "draft",
				title: "Quote is due at 3. Ready to send draft?",
				body: "Drafted the Q2 renewal quote for Maya ahead of today's 3 PM deadline.",
				sourceAdapter: "demo_fixtures",
				sourceRef: "demo:deadline:q2-quote",
				excerpt: "Maya requested the final Q2 quote before 15:00.",
				signal: "deadline_imminent_with_draft",
				score: 88,
				priority: "urgent",
				approval: {
					actionKind: "email_send",
					title: "Send Q2 renewal quote",
					targetLabel: "To",
					targetValue: "maya@acme.example",
					subject: "Q2 Proposal & Updated Pricing",
					body: "Hi Maya,\n\nSharing the updated Q2 proposal ahead of the 3 PM cutoff. Let me know if you want any adjustments.\n\nBest,\nTeam",
					diffText: "+ Total: $24,000 / year\n+ Net-30 terms",
				},
			},
			{
				botId: "scout",
				topicId: "replies",
				kind: "question",
				title: "Did Maya approve the Q2 budget?",
				body: "No reply yet on the budget thread opened yesterday afternoon.",
				sourceAdapter: "demo_fixtures",
				sourceRef: "demo:reply:maya-budget",
				excerpt: "Thread: Q2 Budget Sign-off — waiting 26h for response.",
				signal: "unanswered_thread_24h",
				score: 72,
				priority: "normal",
			},
			{
				botId: "writer",
				topicId: "next_steps",
				kind: "draft",
				title: "Want a checklist for Friday's launch?",
				body: "Release notes are drafted; missing final QA sign-off and changelog entry.",
				sourceAdapter: "demo_fixtures",
				sourceRef: "demo:next-steps:launch-checklist",
				excerpt: "Release v0.1 checklist: notes ready, QA pending.",
				signal: "milestone_next_steps",
				score: 64,
				priority: "normal",
			},
			{
				botId: "keeper",
				topicId: "conflicts",
				kind: "update",
				title: "Two reviews overlap Friday at 11.",
				body: "Security review and sprint demo are both scheduled for Friday 11:00.",
				sourceAdapter: "demo_fixtures",
				sourceRef: "demo:conflict:friday-11",
				excerpt: "Calendar overlap: Security review vs Sprint demo (Fri 11:00).",
				signal: "calendar_overlap_detected",
				score: 82,
				priority: "urgent",
			},
			{
				botId: "writer",
				topicId: "ideas",
				kind: "update",
				title: "Turn launch notes into a short changelog post",
				body: "Saved as a low-noise digest suggestion when Ideas is enabled.",
				sourceAdapter: "demo_fixtures",
				sourceRef: "demo:idea:changelog-post",
				excerpt: "Idea: publish concise v0.1 release highlights.",
				signal: "digest_suggestion",
				score: 55,
				priority: "digest",
			},
		];
	},
};

/** Default built-in read-only source adapters. */
export const DEFAULT_SOURCE_ADAPTERS: readonly ProactiveSourceAdapter[] = [
	piSessionsAdapter,
	piRequestsAdapter,
	piDocsAdapter,
	demoFixturesAdapter,
];
