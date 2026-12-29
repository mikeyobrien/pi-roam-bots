// Page stand-in UI tests for `roambots` (`web.tsx` + `components/*`).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	epochOf,
	invalid,
	type JsonValue,
} from "@earendil-works/pi-roam/v1";
import { INPUT_ENTRY } from "@earendil-works/pi-roam/v1/harness";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { PageView, usePageView, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { SessionParts } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor, within } from "@testing-library/dom";
import type {
	ApprovalCardItem,
	AttentionData,
	BotItem,
	CheckRunItem,
	ProactiveItem,
	TopicItem,
} from "../components/types.ts";
import { BotsApp, BotsRosterKind, BotsRosterView } from "../contract.ts";
import {
	buildDefaultAttentionRow,
	buildDefaultBotRows,
	buildDefaultTopicRows,
	type ProactiveTrace,
} from "../domain.ts";
import botsWeb from "../web.tsx";

const pi = ids.workspace("pi");
const roster = ids.thing("r1", BotsRosterKind);
const BASE_NOW = 1_750_000_000_000;

function Page() {
	return <PageView current page={usePageView()} />;
}

interface FixtureOptions {
	readonly address?: string;
	readonly ticks?: readonly string[];
	readonly colorScheme?: "light" | "dark";
	readonly language?: string;
	readonly viewport?: { readonly width: number; readonly height: number; readonly phone: boolean };
	readonly builtIns?: readonly ("things" | "transcript" | "coding" | "mentions" | "preferences")[];
	readonly refuseApproval?: boolean;
	readonly refuseSend?: boolean;
}

interface FixtureHandle {
	readonly page: PageStandIns;
	readonly calls: {
		readonly markBotRead: Array<{ botId: string }>;
		readonly sendBotMessage: Array<{ botId: string; text: string; requestId: string }>;
		readonly submitPingFeedback: Array<{ itemId: string; verdict: string }>;
		readonly decideApprovalCard: Array<{
			cardId: string;
			decision: string;
			expectedVersion: number;
			editedSubject?: string;
			editedBody?: string;
		}>;
		readonly updateAttention: Array<Record<string, unknown>>;
		readonly updateTopic: Array<Record<string, unknown>>;
		readonly updateBot: Array<Record<string, unknown>>;
		readonly createBot: Array<Record<string, unknown>>;
		readonly triggerCheckIn: Array<Record<string, unknown>>;
	};
}

function makeSampleTrace(): string {
	const trace: ProactiveTrace = {
		source: "pi_sessions",
		topic: "deadlines",
		signal: "quote_deadline_soon",
		score: 84,
		threshold: 50,
		budgetDecision: "emitted",
		rollupApplied: false,
		policySnapshot: {
			masterEnabled: true,
			chiefRollupEnabled: false,
			maxPingsPerHour: 4,
			recentEmittedInHour: 1,
			quietHoursEnabled: false,
			inQuietHours: false,
			timezone: "UTC",
			topicEnabled: true,
			topicSensitivity: 50,
			botStatus: "active",
			botProactivityOverride: "inherit",
		},
		excerptSha256: "abc123",
		checkedAt: BASE_NOW - 60_000,
	};
	return JSON.stringify(trace);
}

async function mountFixture(options: FixtureOptions = {}): Promise<FixtureHandle> {
	const now = epochOf(BASE_NOW);
	const initialBots: BotItem[] = buildDefaultBotRows(pi, now).map((bot) => {
		if (bot.botId === "chief") {
			return { ...bot, unreadCount: 1, lastReadAt: BASE_NOW - 120_000, lastActivityAt: BASE_NOW - 30_000 };
		}
		if (bot.botId === "closer") {
			return { ...bot, unreadCount: 2, lastReadAt: BASE_NOW - 300_000, lastActivityAt: BASE_NOW - 10_000 };
		}
		if (bot.botId === "keeper") {
			return {
				...bot,
				status: "paused",
				unreadCount: 0,
				lastReadAt: BASE_NOW - 600_000,
				lastActivityAt: BASE_NOW - 600_000,
			};
		}
		return {
			...bot,
			lastReadAt: Number(bot.lastReadAt),
			lastActivityAt: Number(bot.lastActivityAt),
			createdAt: Number(bot.createdAt),
			updatedAt: Number(bot.updatedAt),
		};
	});

	const initialTopics: TopicItem[] = buildDefaultTopicRows(pi, now).map((topic) => ({
		...topic,
		updatedAt: Number(topic.updatedAt),
	}));

	const initialItems: ProactiveItem[] = [
		{
			workspace: pi,
			itemId: "item-read-1",
			botId: "chief",
			topicId: "next_steps",
			kind: "update",
			title: "Morning brief ready",
			body: "Three items lined up for review.",
			sourceAdapter: "pi_sessions",
			sourceRef: "sess-1",
			excerpt: "Morning brief",
			dedupeKey: "k-1",
			priority: "normal",
			score: 62,
			rolledUp: false,
			readAt: BASE_NOW - 150_000,
			traceJson: makeSampleTrace(),
			createdAt: BASE_NOW - 180_000,
		},
		{
			workspace: pi,
			itemId: "item-unread-1",
			botId: "chief",
			topicId: "deadlines",
			kind: "question",
			title: "Quote is due at 3",
			body: "Want me to prepare the Q3 pricing reply?",
			sourceAdapter: "pi_sessions",
			sourceRef: "sess-2",
			excerpt: "Quote due at 3",
			dedupeKey: "k-2",
			priority: "urgent",
			score: 84,
			rolledUp: false,
			readAt: 0,
			traceJson: makeSampleTrace(),
			createdAt: BASE_NOW - 30_000,
		},
		{
			workspace: pi,
			itemId: "item-closer-1",
			botId: "closer",
			topicId: "replies",
			kind: "draft",
			title: "Follow up with Acme",
			body: "Drafted a short note for Dana.",
			sourceAdapter: "pi_requests",
			sourceRef: "req-1",
			excerpt: "Follow up with Acme",
			dedupeKey: "k-3",
			priority: "urgent",
			score: 90,
			rolledUp: false,
			readAt: 0,
			traceJson: makeSampleTrace(),
			createdAt: BASE_NOW - 10_000,
		},
	];

	const initialCards: ApprovalCardItem[] = [
		{
			workspace: pi,
			cardId: "card-1",
			botId: "closer",
			itemId: "item-closer-1",
			linkedRequestId: "req-card-1",
			actionKind: "email_send",
			title: "Send quote follow-up",
			targetLabel: "To",
			targetValue: "dana@example.com",
			subject: "Q3 quote check-in",
			body: "Hi Dana, checking if the Q3 numbers look good.",
			diffText: "+ Updated unit price tier to 500 seats",
			status: "waiting",
			version: 1,
			editedSubject: "",
			editedBody: "",
			decidedBy: "",
			decidedAt: 0,
			decisionNote: "",
			auditJson: "[]",
			createdAt: BASE_NOW - 10_000,
			updatedAt: BASE_NOW - 10_000,
		},
	];

	const defaultAttentionRow = buildDefaultAttentionRow(pi, now);
	const initialAttention: AttentionData = {
		...defaultAttentionRow,
		updatedAt: Number(defaultAttentionRow.updatedAt),
	};

	const initialRuns: CheckRunItem[] = [
		{
			workspace: pi,
			runId: "run-0",
			dryRun: true,
			trigger: "manual",
			scannedSources: 3,
			candidatesFound: 4,
			emittedCount: 1,
			rolledUpCount: 1,
			suppressedCount: 1,
			dedupedCount: 1,
			summaryJson: "[]",
			startedAt: BASE_NOW - 45_000,
			finishedAt: BASE_NOW - 44_000,
		},
	];

	const botsVal = standInValue<BotItem[]>(initialBots);
	const topicsVal = standInValue<TopicItem[]>(initialTopics);
	const itemsVal = standInValue<ProactiveItem[]>(initialItems);
	const cardsVal = standInValue<ApprovalCardItem[]>(initialCards);
	const attentionVal = standInValue<AttentionData>(initialAttention);
	const runsVal = standInValue<CheckRunItem[]>(initialRuns);
	const botCountVal = standInValue<number>(initialBots.length);
	const unreadTotalVal = standInValue<number>(initialBots.reduce((acc, b) => acc + b.unreadCount, 0));
	const waitingCountVal = standInValue<number>(initialCards.filter((c) => c.status === "waiting").length);

	const calls: FixtureHandle["calls"] = {
		markBotRead: [],
		sendBotMessage: [],
		submitPingFeedback: [],
		decideApprovalCard: [],
		updateAttention: [],
		updateTopic: [],
		updateBot: [],
		createBot: [],
		triggerCheckIn: [],
	};

	const recomputeCounts = () => {
		botCountVal.set(botsVal.value.filter((b) => b.status !== "archived").length);
		unreadTotalVal.set(botsVal.value.reduce((acc, b) => acc + b.unreadCount, 0));
		waitingCountVal.set(cardsVal.value.filter((c) => c.status === "waiting").length);
	};

	const page = await pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [
					{
						thing: roster,
						kind: BotsRosterKind.name,
						name: "Bots",
						ticks: options.ticks ?? ["read", "interact", "approve", "manage"],
					},
				],
			},
			serve: [
				standIn(BotsRosterKind, ({ self }) => ({
					botCount: () => botCountVal.watch(self),
					bots: () => botsVal.watch(self),
					topics: () => topicsVal.watch(self),
					proactiveItems: () => itemsVal.watch(self),
					approvalCards: () => cardsVal.watch(self),
					attention: () => attentionVal.watch(self),
					recentRuns: () => runsVal.watch(self),
					unreadTotal: () => unreadTotalVal.watch(self),
					waitingCount: () => waitingCountVal.watch(self),
					createBot: async (args) => {
						calls.createBot.push(args as Record<string, unknown>);
						const botId = `bot-${botsVal.value.length + 1}`;
						const slug = args.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
						const created: BotItem = {
							workspace: pi,
							botId,
							slug,
							name: args.name,
							role: args.role,
							persona: args.persona ?? "",
							color: args.color ?? "#7E8BFF",
							avatarStyle: args.avatarStyle ?? "custom",
							modelId: args.modelId ?? "",
							thinkingTier: args.thinkingTier ?? "",
							status: "active",
							boundSessionId: "",
							proactivityOverride: args.proactivityOverride ?? "inherit",
							sortOrder: botsVal.value.length,
							unreadCount: 0,
							lastReadAt: BASE_NOW,
							lastActivityAt: BASE_NOW,
							createdAt: BASE_NOW,
							updatedAt: BASE_NOW,
						};
						botsVal.set([...botsVal.value, created]);
						recomputeCounts();
						return { botId, slug };
					},
					updateBot: async (args) => {
						calls.updateBot.push(args as Record<string, unknown>);
						botsVal.set(
							botsVal.value.map((bot) =>
								bot.botId === args.botId
									? {
											...bot,
											name: args.name ?? bot.name,
											role: args.role ?? bot.role,
											proactivityOverride: args.proactivityOverride ?? bot.proactivityOverride,
										}
									: bot,
							),
						);
						return { botId: args.botId };
					},
					setBotStatus: async (args) => {
						botsVal.set(
							botsVal.value.map((bot) => (bot.botId === args.botId ? { ...bot, status: args.status } : bot)),
						);
						recomputeCounts();
						return { botId: args.botId, status: args.status };
					},
					reorderBots: async (args) => ({ ordered: args.botIds.length }),
					updateTopic: async (args) => {
						calls.updateTopic.push(args as Record<string, unknown>);
						let updatedTopic: TopicItem | undefined;
						topicsVal.set(
							topicsVal.value.map((topic) => {
								if (topic.topicId !== args.topicId) return topic;
								updatedTopic = {
									...topic,
									enabled: args.enabled ?? topic.enabled,
									priority: args.priority ?? topic.priority,
									sensitivity: args.sensitivity ?? topic.sensitivity,
								};
								return updatedTopic;
							}),
						);
						return {
							topicId: args.topicId,
							enabled: updatedTopic?.enabled ?? true,
							priority: updatedTopic?.priority ?? "normal",
							sensitivity: updatedTopic?.sensitivity ?? 50,
						};
					},
					updateAttention: async (args) => {
						calls.updateAttention.push(args as Record<string, unknown>);
						attentionVal.set({
							...attentionVal.value,
							masterEnabled: args.masterEnabled ?? attentionVal.value.masterEnabled,
							chiefRollupEnabled: args.chiefRollupEnabled ?? attentionVal.value.chiefRollupEnabled,
							maxPingsPerHour: args.maxPingsPerHour ?? attentionVal.value.maxPingsPerHour,
							quietHoursEnabled: args.quietHoursEnabled ?? attentionVal.value.quietHoursEnabled,
							quietStartHour: args.quietStartHour ?? attentionVal.value.quietStartHour,
							quietEndHour: args.quietEndHour ?? attentionVal.value.quietEndHour,
							timezone: args.timezone ?? attentionVal.value.timezone,
							enabledSourcesJson: args.enabledSourcesJson ?? attentionVal.value.enabledSourcesJson,
							checkIntervalSeconds: args.checkIntervalSeconds ?? attentionVal.value.checkIntervalSeconds,
						});
						return { updated: true, checkIntervalSeconds: attentionVal.value.checkIntervalSeconds };
					},
					markBotRead: async (args) => {
						calls.markBotRead.push({ botId: args.botId });
						botsVal.set(
							botsVal.value.map((bot) =>
								bot.botId === args.botId ? { ...bot, unreadCount: 0, lastReadAt: BASE_NOW } : bot,
							),
						);
						itemsVal.set(
							itemsVal.value.map((item) =>
								item.botId === args.botId && item.readAt === 0 ? { ...item, readAt: BASE_NOW } : item,
							),
						);
						recomputeCounts();
						return { botId: args.botId, unreadCount: 0, lastReadAt: BASE_NOW };
					},
					sendBotMessage: async (args) => {
						calls.sendBotMessage.push({
							botId: args.botId,
							text: args.text,
							requestId: args.requestId,
						});
						if (options.refuseSend) {
							throw invalid("args", "Session unavailable");
						}
						return { sessionId: "sess-bound-1", requestId: args.requestId, duplicate: false };
					},
					ensureBotSession: async (args) => {
						botsVal.set(
							botsVal.value.map((bot) =>
								bot.botId === args.botId ? { ...bot, boundSessionId: "sess-bound-1" } : bot,
							),
						);
						return { sessionId: "sess-bound-1", reused: false };
					},
					triggerCheckIn: async (args) => {
						calls.triggerCheckIn.push(args as Record<string, unknown>);
						return {
							runId: "run-dry-1",
							dryRun: Boolean(args.dryRun),
							emittedCount: 2,
							rolledUpCount: 1,
							suppressedCount: 3,
							dedupedCount: 1,
							candidatesFound: 7,
							scannedSources: 3,
							dispositions: [],
						};
					},
					submitPingFeedback: async (args) => {
						calls.submitPingFeedback.push({ itemId: args.itemId, verdict: args.verdict });
						return {
							feedbackId: "fb-1",
							previousSensitivity: 50,
							nextSensitivity: args.verdict === "useful" ? 58 : 38,
						};
					},
					decideApprovalCard: async (args) => {
						calls.decideApprovalCard.push({
							cardId: args.cardId,
							decision: args.decision,
							expectedVersion: args.expectedVersion,
							editedSubject: args.editedSubject,
							editedBody: args.editedBody,
						});
						if (options.refuseApproval) {
							throw invalid("args", "Stale approval version");
						}
						cardsVal.set(
							cardsVal.value.map((card) =>
								card.cardId === args.cardId
									? {
											...card,
											status: args.decision,
											version: card.version + 1,
											editedSubject: args.editedSubject ?? card.editedSubject,
											editedBody: args.editedBody ?? card.editedBody,
										}
									: card,
							),
						);
						recomputeCounts();
						return {
							cardId: args.cardId,
							status: args.decision,
							version: args.expectedVersion + 1,
							linkedRequestId: "req-card-1",
							executed: args.decision === "approved" || args.decision === "edited",
						};
					},
				})),
			],
			builtIns: options.builtIns ?? ["things", "transcript", "coding", "mentions", "preferences"],
			facets: [{ name: "roambots", facet: botsWeb }],
			address: options.address ?? `/w/${pi}/t/${roster}?view=${BotsRosterView}`,
			colorScheme: options.colorScheme ?? "light",
			language: options.language,
			viewport: options.viewport,
		},
		context,
	);
	page.render(<Page />);
	return { page, calls };
}

let activePage: PageStandIns | null = null;
afterEach(async () => {
	if (activePage !== null) {
		const closing = activePage;
		activePage = null;
		await closing.close(context);
	}
});

describe("roambots web UI (M3)", () => {
	it("filters roster by All, Unread, Waiting, and live search", async () => {
		const fixture = await mountFixture();
		activePage = fixture.page;
		const { page } = fixture;

		await page.screen.findByRole("option", { name: /Chief/ });
		assert.equal(document.querySelectorAll("[data-bot-row]").length, 5);

		await page.user.click(page.screen.getByRole("button", { name: /^Unread/ }));
		await waitFor(() => assert.equal(document.querySelectorAll("[data-bot-row]").length, 2));
		assert.ok(document.querySelector('[data-bot-row="chief"]') !== null);
		assert.ok(document.querySelector('[data-bot-row="closer"]') !== null);

		await page.user.click(page.screen.getByRole("button", { name: /^Waiting/ }));
		await waitFor(() => assert.equal(document.querySelectorAll("[data-bot-row]").length, 1));
		assert.ok(document.querySelector('[data-bot-row="closer"]') !== null);

		await page.user.click(page.screen.getByRole("button", { name: /^All/ }));
		const search = page.screen.getByRole("searchbox", { name: "Search bots" });
		await page.user.type(search, "Research");
		await waitFor(() => assert.equal(document.querySelectorAll("[data-bot-row]").length, 1));
		assert.ok(document.querySelector('[data-bot-row="scout"]') !== null);
		assert.deepEqual(page.errors, []);
	});

	it("renders distinct animated SVG avatar states (unread, waiting, idle, paused)", async () => {
		const fixture = await mountFixture();
		activePage = fixture.page;
		const { page } = fixture;

		await page.screen.findByRole("option", { name: /Chief/ });
		const chiefAvatar = document.querySelector('[data-bot-row="chief"] [data-bot-avatar]');
		const scoutAvatar = document.querySelector('[data-bot-row="scout"] [data-bot-avatar]');
		const closerAvatar = document.querySelector('[data-bot-row="closer"] [data-bot-avatar]');
		const keeperAvatar = document.querySelector('[data-bot-row="keeper"] [data-bot-avatar]');

		assert.equal(chiefAvatar?.getAttribute("data-avatar-state"), "unread");
		assert.equal(scoutAvatar?.getAttribute("data-avatar-state"), "idle");
		assert.equal(closerAvatar?.getAttribute("data-avatar-state"), "waiting");
		assert.equal(keeperAvatar?.getAttribute("data-avatar-state"), "paused");
		assert.ok(closerAvatar?.querySelector("[data-avatar-waiting-badge]") !== null);
		assert.ok(chiefAvatar?.querySelector("[data-avatar-unread-badge]") !== null);
		assert.deepEqual(page.errors, []);
	});

	it("shows NEW divider above first unread ping and clears unread via markBotRead on bot switch", async () => {
		const fixture = await mountFixture();
		activePage = fixture.page;
		const { page, calls } = fixture;

		await waitFor(() => {
			const thread = document.querySelector('[data-roambots-thread="chief"]') as HTMLElement | null;
			assert.ok(thread !== null);
			within(thread).getByText("Quote is due at 3");
		});
		const unreadEntry = document.querySelector('[data-proactive-entry="item-unread-1"]');
		const readEntry = document.querySelector('[data-proactive-entry="item-read-1"]');
		assert.ok(unreadEntry?.querySelector('[data-new-divider="true"]') !== null, "NEW divider on first unread item");
		assert.equal(readEntry?.querySelector('[data-new-divider="true"]'), null, "no NEW divider on read item");

		await page.user.click(page.screen.getByRole("option", { name: /Closer/ }));
		await waitFor(() => assert.equal(calls.markBotRead.length, 1));
		assert.equal(calls.markBotRead[0]?.botId, "closer");
		assert.ok(
			document.querySelector('[data-proactive-entry="item-closer-1"] [data-new-divider="true"]') !== null,
			"NEW divider stays visible during the visit after marking read",
		);
		assert.deepEqual(page.errors, []);
	});

	it("submits Useful/Not useful feedback and opens/closes Why? trace popover", async () => {
		const fixture = await mountFixture();
		activePage = fixture.page;
		const { page, calls } = fixture;

		await waitFor(() => {
			const el = document.querySelector('[data-proactive-item="item-unread-1"]') as HTMLElement | null;
			assert.ok(el !== null);
		});
		const unreadCard = document.querySelector('[data-proactive-item="item-unread-1"]') as HTMLElement;
		await page.user.click(within(unreadCard).getByRole("button", { name: "Useful" }));
		await waitFor(() => assert.equal(calls.submitPingFeedback.length, 1));
		assert.deepEqual(calls.submitPingFeedback[0], { itemId: "item-unread-1", verdict: "useful" });

		await page.user.click(within(unreadCard).getByRole("button", { name: "Why?" }));
		const popover = await waitFor(() => {
			const el = document.querySelector('[data-why-popover="item-unread-1"]');
			assert.ok(el !== null);
			return el;
		});
		assert.match(popover.textContent ?? "", /pi_sessions/);
		assert.match(popover.textContent ?? "", /deadlines/);
		assert.match(popover.textContent ?? "", /84 \/ 50/);
		assert.match(popover.textContent ?? "", /emitted/);

		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.equal(document.querySelector('[data-why-popover="item-unread-1"]') === null, true));
		assert.deepEqual(page.errors, []);
	});

	it("approves, edits, skips, and cancels inline Approval Cards", async () => {
		const fixture = await mountFixture();
		activePage = fixture.page;
		const { page, calls } = fixture;

		await page.user.click(await page.screen.findByRole("option", { name: /Closer/ }));
		const card = await waitFor(() => {
			const el = document.querySelector('[data-approval-card="card-1"]') as HTMLElement | null;
			assert.ok(el !== null);
			return el;
		});
		assert.equal(card.querySelector('[data-approval-badge="waiting"]')?.textContent, "Waiting for you");
		assert.match(card.textContent ?? "", /dana@example\.com/);
		assert.match(card.textContent ?? "", /Updated unit price tier/);

		// Enter Edit mode and submit edited payload.
		await page.user.click(within(card).getByRole("button", { name: "Edit" }));
		const subjectInput = within(card).getByRole("textbox", { name: "Subject" });
		await page.user.clear(subjectInput);
		await page.user.type(subjectInput, "Revised Q3 quote");
		await page.user.click(within(card).getByRole("button", { name: "Save & send" }));

		await waitFor(() => assert.equal(calls.decideApprovalCard.length, 1));
		assert.equal(calls.decideApprovalCard[0]?.decision, "edited");
		assert.equal(calls.decideApprovalCard[0]?.expectedVersion, 1);
		assert.equal(calls.decideApprovalCard[0]?.editedSubject, "Revised Q3 quote");
		await waitFor(() => assert.equal(card.getAttribute("data-approval-status"), "edited"));
		assert.equal(card.querySelector('[data-approval-badge="edited"]')?.textContent, "Edited & sent");
		assert.deepEqual(page.errors, []);
	});

	it("displays ErrorLine when an approval decision is refused by the server", async () => {
		const fixture = await mountFixture({ refuseApproval: true });
		activePage = fixture.page;
		const { page } = fixture;

		await page.user.click(await page.screen.findByRole("option", { name: /Closer/ }));
		const card = await waitFor(() => {
			const el = document.querySelector('[data-approval-card="card-1"]') as HTMLElement | null;
			assert.ok(el !== null);
			return el;
		});
		await page.user.click(within(card).getByRole("button", { name: "Send" }));

		await waitFor(() => assert.ok(card.querySelector("[data-error-line]") !== null));
		assert.equal(card.getAttribute("data-approval-status"), "waiting");
		assert.deepEqual(page.errors, []);
	});

	it("navigates Proactivity Control Center tabs, toggles Chief Rollup, and runs dry-run preview", async () => {
		const fixture = await mountFixture();
		activePage = fixture.page;
		const { page, calls } = fixture;

		await page.screen.findByRole("option", { name: /Chief/ });

		// Toggle Chief Rollup directly from roster bar.
		const rollupSwitch = document.querySelector("[data-chief-rollup-toggle]") as HTMLElement;
		await page.user.click(rollupSwitch);
		await waitFor(() => assert.equal(calls.updateAttention.length, 1));
		assert.deepEqual(calls.updateAttention[0], { chiefRollupEnabled: true });

		// Open Control Center.
		const rosterPane = document.querySelector("[data-roambots-roster]") as HTMLElement;
		await page.user.click(within(rosterPane).getByRole("button", { name: "Control Center" }));
		const drawer = await waitFor(() => {
			const el = document.querySelector("[data-control-center]") as HTMLElement | null;
			assert.ok(el !== null);
			return el;
		});

		// Verify Topics tab shows Deadlines example and toggles topic.
		assert.match(drawer.textContent ?? "", /Quote is due at 3\. Want a draft\?/);
		await page.user.click(within(drawer).getByRole("switch", { name: "Deadlines" }));
		await waitFor(() => assert.equal(calls.updateTopic.length, 1));
		assert.deepEqual(calls.updateTopic[0], { topicId: "deadlines", enabled: false });

		// Switch to Follow-ups, Alerts, Sources, and Attention tabs.
		await page.user.click(within(drawer).getByRole("tab", { name: "Follow-ups" }));
		assert.match(drawer.textContent ?? "", /Did Maya approve the budget\?/);

		await page.user.click(within(drawer).getByRole("tab", { name: "Alerts" }));
		assert.match(drawer.textContent ?? "", /Two reviews overlap Friday at 11\./);

		await page.user.click(within(drawer).getByRole("tab", { name: "Sources" }));
		assert.ok(drawer.querySelectorAll("[data-read-only-badge]").length >= 3);

		await page.user.click(within(drawer).getByRole("tab", { name: "Attention" }));
		await page.user.click(within(drawer).getByRole("button", { name: "Increase max pings" }));
		await waitFor(() => assert.equal(drawer.querySelector("[data-max-pings-value]")?.textContent, "5"));
		assert.ok(drawer.querySelector("[data-recent-runs]") !== null);

		// Run live dry-run preview.
		await page.user.click(within(drawer).getByRole("button", { name: "Run dry-run" }));
		const preview = await waitFor(() => {
			const el = drawer.querySelector("[data-dry-run-preview]");
			assert.ok(el !== null);
			return el;
		});
		assert.match(preview.textContent ?? "", /Emit:\s*2/);
		assert.match(preview.textContent ?? "", /Rollup:\s*1/);
		assert.match(preview.textContent ?? "", /Suppressed:\s*3/);
		assert.match(preview.textContent ?? "", /Deduped:\s*1/);
		assert.deepEqual(page.errors, []);
	});

	it("supports keyboard shortcuts (Cmd/Ctrl+K, J/K, A/S, Esc) and ignores them in text inputs", async () => {
		const fixture = await mountFixture();
		activePage = fixture.page;
		const { page, calls } = fixture;

		await page.screen.findByRole("option", { name: /Chief/ });
		assert.equal(document.querySelector('[data-bot-row="chief"]')?.getAttribute("data-selected"), "true");

		// J moves selection down to Scout, J again to Closer (which has waiting card-1).
		await page.user.keyboard("j");
		await waitFor(() =>
			assert.equal(document.querySelector('[data-bot-row="scout"]')?.getAttribute("data-selected"), "true"),
		);
		await page.user.keyboard("j");
		await waitFor(() =>
			assert.equal(document.querySelector('[data-bot-row="closer"]')?.getAttribute("data-selected"), "true"),
		);

		// Focus composer input and type 'a' and 'k' — must NOT approve or navigate away!
		const composerInput = page.screen.getByRole("textbox", { name: "Message bot" });
		await page.user.click(composerInput);
		await page.user.keyboard("ak");
		assert.equal(calls.decideApprovalCard.length, 0);
		assert.equal(document.querySelector('[data-bot-row="closer"]')?.getAttribute("data-selected"), "true");

		// Blur input and press 's' to skip card-1.
		composerInput.blur();
		await page.user.keyboard("s");
		await waitFor(() => assert.equal(calls.decideApprovalCard.length, 1));
		assert.equal(calls.decideApprovalCard[0]?.decision, "skipped");

		// Ctrl+K focuses search input.
		await page.user.keyboard("{Control>}k{/Control}");
		assert.equal(document.activeElement, page.screen.getByRole("searchbox", { name: "Search bots" }));
		assert.deepEqual(page.errors, []);
	});

	it("dispatches composer replies, surfaces send errors, and creates a new bot", async () => {
		const fixture = await mountFixture();
		activePage = fixture.page;
		const { page, calls } = fixture;

		await page.screen.findByRole("option", { name: /Chief/ });
		const input = page.screen.getByRole("textbox", { name: "Message bot" });
		await page.user.type(input, "Summarize Q3 blockers");
		await page.user.click(page.screen.getByRole("button", { name: "Send" }));

		await waitFor(() => assert.equal(calls.sendBotMessage.length, 1));
		assert.equal(calls.sendBotMessage[0]?.botId, "chief");
		assert.equal(calls.sendBotMessage[0]?.text, "Summarize Q3 blockers");
		assert.equal((input as HTMLInputElement).value, "");

		// Create a new bot via + New bot.
		await page.user.click(page.screen.getByRole("button", { name: "+ New bot" }));
		await page.user.type(page.screen.getByRole("textbox", { name: "Name" }), "Triage");
		await page.user.type(page.screen.getByRole("textbox", { name: "Role" }), "Support");
		await page.user.click(page.screen.getByRole("button", { name: "Create" }));

		await waitFor(() => assert.equal(calls.createBot.length, 1));
		await page.screen.findByRole("option", { name: /Triage/ });
		assert.deepEqual(page.errors, []);
	});

	it("enforces read-only ticks cleanly and hides view when access is revoked", async () => {
		const fixture = await mountFixture({ ticks: ["read"] });
		activePage = fixture.page;
		const { page } = fixture;

		await page.screen.findByRole("option", { name: /Chief/ });
		assert.equal(page.screen.queryByRole("button", { name: "+ New bot" }), null);
		assert.equal(page.screen.queryByRole("button", { name: "Useful" }), null);
		assert.equal(page.screen.queryByRole("button", { name: "Pause" }), null);

		await page.user.click(page.screen.getByRole("option", { name: /Closer/ }));
		await waitFor(() => assert.ok(document.querySelector('[data-approval-card="card-1"]') !== null));
		const card = document.querySelector('[data-approval-card="card-1"]') as HTMLElement;
		assert.equal(within(card).queryByRole("button", { name: "Send" }), null);

		page.behavior.setTicks(roster, []);
		await waitFor(() => assert.equal(document.querySelector("[data-roambots-workspace]") === null, true));
		assert.deepEqual(page.errors, []);
	});

	it("renders cleanly via BotsApp in dark mode and supports mobile/foldable viewports", async () => {
		const fixture = await mountFixture({
			address: `/w/${pi}?app=${BotsApp}`,
			colorScheme: "dark",
			viewport: { width: 390, height: 844, phone: true },
		});
		activePage = fixture.page;
		const { page } = fixture;

		await page.screen.findByRole("option", { name: /Chief/ });
		const workspace = document.querySelector("[data-roambots-workspace]") as HTMLElement;
		assert.equal(workspace.getAttribute("data-mobile-view"), "roster");

		await page.user.click(page.screen.getByRole("option", { name: /Scout/ }));
		assert.equal(workspace.getAttribute("data-mobile-view"), "thread");

		await page.user.click(page.screen.getByRole("button", { name: "Back" }));
		assert.equal(workspace.getAttribute("data-mobile-view"), "roster");

		// Switch to foldable viewport (712x844) and verify Control Center opens without errors.
		page.behavior.setViewport({ width: 712, height: 844, phone: false }, "dark");
		const rosterPane = document.querySelector("[data-roambots-roster]") as HTMLElement;
		await page.user.click(within(rosterPane).getByRole("button", { name: "Control Center" }));
		await waitFor(() => assert.ok(document.querySelector("[data-control-center]") !== null));
		assert.deepEqual(page.errors, []);
	});

	it("handles Approval Card Cancel and composer send refusal with ErrorLine", async () => {
		const fixture = await mountFixture({ refuseSend: true });
		activePage = fixture.page;
		const { page, calls } = fixture;

		await page.user.click(await page.screen.findByRole("option", { name: /Closer/ }));
		const card = await waitFor(() => {
			const el = document.querySelector('[data-approval-card="card-1"]') as HTMLElement | null;
			assert.ok(el !== null);
			return el;
		});
		await page.user.click(within(card).getByRole("button", { name: "Cancel" }));
		await waitFor(() => assert.equal(calls.decideApprovalCard.length, 1));
		assert.equal(calls.decideApprovalCard[0]?.decision, "cancelled");
		await waitFor(() => assert.equal(card.getAttribute("data-approval-status"), "cancelled"));
		assert.equal(card.querySelector('[data-approval-badge="cancelled"]')?.textContent, "Cancelled");

		// Refused send keeps user input and shows ErrorLine on composer.
		const composer = document.querySelector("[data-roambots-composer]") as HTMLElement;
		const input = within(composer).getByRole("textbox", { name: "Message bot" });
		await page.user.type(input, "Check status");
		await page.user.click(within(composer).getByRole("button", { name: "Send" }));
		await waitFor(() => assert.ok(composer.querySelector("[data-error-line]") !== null));
		assert.equal((input as HTMLInputElement).value, "Check status");
		assert.deepEqual(page.errors, []);
	});

	it("supports A keyboard shortcut to approve waiting card and Esc to close Edit mode and Control Center", async () => {
		const fixture = await mountFixture();
		activePage = fixture.page;
		const { page, calls } = fixture;

		await page.user.click(await page.screen.findByRole("option", { name: /Closer/ }));
		const card = await waitFor(() => {
			const el = document.querySelector('[data-approval-card="card-1"]') as HTMLElement | null;
			assert.ok(el !== null);
			return el;
		});

		// Open Control Center and Edit mode; first Esc closes Edit mode, second Esc closes Control Center.
		const rosterPane = document.querySelector("[data-roambots-roster]") as HTMLElement;
		await page.user.click(within(rosterPane).getByRole("button", { name: "Control Center" }));
		await waitFor(() => assert.ok(document.querySelector("[data-control-center]") !== null));

		await page.user.click(within(card).getByRole("button", { name: "Edit" }));
		await waitFor(() => assert.ok(document.querySelector('[data-approval-edit-form="card-1"]') !== null));

		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.equal(document.querySelector('[data-approval-edit-form="card-1"]') === null, true));
		assert.ok(document.querySelector("[data-control-center]") !== null);

		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.equal(document.querySelector("[data-control-center]") === null, true));

		// Press 'a' to approve the waiting card.
		await page.user.keyboard("a");
		await waitFor(() => assert.equal(calls.decideApprovalCard.length, 1));
		assert.equal(calls.decideApprovalCard[0]?.decision, "approved");
		await waitFor(() => assert.equal(card.getAttribute("data-approval-status"), "approved"));
		assert.deepEqual(page.errors, []);
	});

	it("renders German localization (de) and toggles Pause/Resume on a bot", async () => {
		const fixture = await mountFixture({ language: "de" });
		activePage = fixture.page;
		const { page } = fixture;

		await page.screen.findByText("NEU");
		assert.ok(page.screen.getAllByRole("button", { name: "Warum?" }).length >= 2);
		assert.ok(page.screen.getByRole("button", { name: "Pausieren" }) !== null);

		await page.user.click(page.screen.getByRole("button", { name: "Pausieren" }));
		await page.screen.findByRole("button", { name: "Fortsetzen" });
		assert.equal(
			document.querySelector('[data-bot-row="chief"] [data-bot-avatar]')?.getAttribute("data-avatar-state"),
			"paused",
		);
		assert.deepEqual(page.errors, []);
	});

	it("renders live user bubble, thinking indicator, assistant reply, and honest no-model / error notices in BotThread", async () => {
		const session = ids.session("sess-chief-chat");
		const agentThing = ids.thing("agent-chief", AgentKind);
		const now = epochOf(BASE_NOW);
		const initialBots: BotItem[] = buildDefaultBotRows(pi, now).map((bot) =>
			bot.botId === "chief"
				? { ...bot, boundSessionId: session, unreadCount: 0, lastReadAt: BASE_NOW, lastActivityAt: BASE_NOW }
				: {
						...bot,
						lastReadAt: Number(bot.lastReadAt),
						lastActivityAt: Number(bot.lastActivityAt),
						createdAt: Number(bot.createdAt),
						updatedAt: Number(bot.updatedAt),
					},
		);
		const botsVal = standInValue<BotItem[]>(initialBots);
		const topicsVal = standInValue<TopicItem[]>(
			buildDefaultTopicRows(pi, now).map((topic) => ({ ...topic, updatedAt: Number(topic.updatedAt) })),
		);
		const itemsVal = standInValue<ProactiveItem[]>([]);
		const cardsVal = standInValue<ApprovalCardItem[]>([]);
		const defaultAttention = buildDefaultAttentionRow(pi, now);
		const attentionVal = standInValue<AttentionData>({
			...defaultAttention,
			updatedAt: Number(defaultAttention.updatedAt),
		});
		const runsVal = standInValue<CheckRunItem[]>([]);
		const botCountVal = standInValue<number>(initialBots.length);
		const unreadTotalVal = standInValue<number>(0);
		const waitingCountVal = standInValue<number>(0);
		const viewVal = standInValue<JsonValue>({ entries: [], docs: { "pi.live": {} } });
		const modelsCompleteVal = standInValue<boolean>(true);
		const providersVal = standInValue<string[]>([]);
		const conversationsVal = standInValue<JsonValue>({
			rows: [
				{
					conversation: "1",
					name: "main",
					model: null,
					location: null,
					run: { kind: "idle" },
					lastActivityAt: BASE_NOW,
				},
			],
			moreAfter: false,
		});
		const listedProvidersVal = standInValue<JsonValue>({ rows: [], moreAfter: false });

		function SidePaneProbe() {
			const parts = useRegistry(SessionParts);
			const sideEntry = parts?.find((part) => part.slot === "side" && part.part.includes("roambots"));
			if (sideEntry === undefined || sideEntry.slot !== "side") return null;
			const SideComponent = sideEntry.component;
			return <SideComponent session={session} conversation={"1" as never} piece={[]} onPiece={() => {}} />;
		}

		const page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					things: [
						{
							thing: roster,
							kind: BotsRosterKind.name,
							name: "Bots",
							ticks: ["read", "interact", "approve", "manage"],
						},
					],
					children: [
						{
							workspace: session,
							kind: SessionWorkspace.name,
							name: "Chief",
							things: [{ thing: agentThing, kind: AgentKind.name, name: "Agent", ticks: ["read", "send"] }],
						},
					],
				},
				serve: [
					standIn(BotsRosterKind, ({ self }) => ({
						botCount: () => botCountVal.watch(self),
						bots: () => botsVal.watch(self),
						topics: () => topicsVal.watch(self),
						proactiveItems: () => itemsVal.watch(self),
						approvalCards: () => cardsVal.watch(self),
						attention: () => attentionVal.watch(self),
						recentRuns: () => runsVal.watch(self),
						unreadTotal: () => unreadTotalVal.watch(self),
						waitingCount: () => waitingCountVal.watch(self),
						createBot: async () => ({ botId: "b", slug: "b" }),
						updateBot: async (args) => ({ botId: args.botId }),
						setBotStatus: async (args) => ({ botId: args.botId, status: args.status }),
						reorderBots: async (args) => ({ ordered: args.botIds.length }),
						updateTopic: async (args) => ({
							topicId: args.topicId,
							enabled: true,
							priority: "normal",
							sensitivity: 50,
						}),
						updateAttention: async () => ({ updated: true, checkIntervalSeconds: 0 }),
						markBotRead: async (args) => ({ botId: args.botId, unreadCount: 0, lastReadAt: BASE_NOW }),
						sendBotMessage: async (args) => ({
							sessionId: session,
							requestId: args.requestId,
							duplicate: false,
						}),
						ensureBotSession: async () => ({ sessionId: session, reused: true }),
						triggerCheckIn: async () => ({
							runId: "r",
							dryRun: false,
							emittedCount: 0,
							rolledUpCount: 0,
							suppressedCount: 0,
							dedupedCount: 0,
							candidatesFound: 0,
							scannedSources: 0,
							dispositions: [],
						}),
						submitPingFeedback: async () => ({
							feedbackId: "f",
							previousSensitivity: 50,
							nextSensitivity: 50,
						}),
						decideApprovalCard: async (args) => ({
							cardId: args.cardId,
							status: args.decision,
							version: args.expectedVersion + 1,
							linkedRequestId: "",
							executed: false,
						}),
					})),
					standIn(AgentKind, ({ self }) => ({
						conversations: conversationsVal.watch(self) as never,
						model: standInValue(null).watch(self),
						location: standInValue(null).watch(self),
						settings: standInValue({ rows: [], moreAfter: false }).watch(self) as never,
						main: standInValue("1").watch(self) as never,
						subagents: standInValue({ rows: [], moreAfter: false }).watch(self) as never,
						archivedSubagents: standInValue({ rows: [], moreAfter: false }).watch(self) as never,
						setModel: async () => null,
						moveLocation: async () => null,
						setCompaction: async () => null,
						setMain: async () => null,
						addAgent: async () => null,
						setTools: async () => null,
						archiveAgent: async () => null,
					})),
					{
						serve: (host) => {
							host.serve(
								SessionModels,
								(_params, _principal, _admitted, self) => ({
									complete: modelsCompleteVal.watch(self),
									providers: providersVal.watch(self) as never,
									listed: listedProvidersVal.watch(self) as never,
									definition: async () => null,
									list: async () => [],
									typed: async () => [],
								}),
								{ admit: () => constant(allow({})) },
							);
						},
					},
					{
						session,
						serve: (host) => {
							host.serve(
								AgentConversation,
								(_params, _principal, _admitted, self) => ({
									view: () => viewVal.watch(self),
									returned: () => standInValue([]).watch(self),
									entries: async () => ({ items: [], more: false }),
									image: async () => new Uint8Array(),
									submit: async () => null,
									withdraw: async () => "gone" as const,
									take: async () => false,
									abort: async () => null,
									compact: async () => null,
									cancelCompaction: async () => null,
								}),
								{ admit: () => constant(allow({ granted: ["read", "send"] })) },
							);
						},
					},
				],
				builtIns: ["things", "transcript", "coding", "mentions", "preferences"],
				facets: [{ name: "roambots", facet: botsWeb }],
				address: `/w/${pi}/t/${roster}?view=${BotsRosterView}`,
			},
			context,
		);
		activePage = page;
		page.render(<Page />);

		// 1. Honest no-model banner appears when SessionModels reports complete=true and providers=[].
		await waitFor(() => assert.ok(document.querySelector('[data-no-model-notice="true"]') !== null), {
			timeout: 1500,
		});
		assert.match(
			document.querySelector('[data-no-model-notice="true"]')?.textContent ?? "",
			/No model provider configured on this Pi\./,
		);

		// 2. Sending a message renders the real user bubble immediately (never vanishes into a black hole).
		const composer = document.querySelector("[data-roambots-composer]") as HTMLElement;
		const input = within(composer).getByRole("textbox", { name: "Message bot" });
		await page.user.type(input, "Status check?");
		await page.user.click(within(composer).getByRole("button", { name: "Send" }));

		await waitFor(
			() => {
				const userBubbles = document.querySelectorAll('[data-chat-role="user"]');
				assert.equal(userBubbles.length, 1);
				assert.match(userBubbles[0]?.textContent ?? "", /Status check\?/);
			},
			{ timeout: 1500 },
		);

		// 3. Configure a provider, show live thinking indicator while the backing session runs, then deliver real reply.
		const liveNow = Date.now();
		providersVal.set(["prov-local"]);
		viewVal.set({
			entries: [
				{
					id: 1,
					kind: INPUT_ENTRY,
					data: { author: { kind: "person", person: "p-1", name: "Alex" } },
					model: [
						{
							role: "user",
							timestamp: liveNow + 500,
							content: [
								{ type: "text", text: "<sender>Alex</sender>" },
								{ type: "text", text: "Status check?" },
							],
						},
					],
				},
			],
			docs: { "pi.live": { run: { taskId: 1 } } },
		});
		await waitFor(
			() => {
				assert.ok(document.querySelector('[data-thinking-indicator="true"]') !== null);
				assert.equal(document.querySelector('[data-no-model-notice="true"]'), null);
				// Optimistic bubble must reconcile with committed entry so only ONE user bubble renders.
				assert.equal(document.querySelectorAll('[data-chat-role="user"]').length, 1);
			},
			{ timeout: 1500 },
		);

		viewVal.set({
			entries: [
				{
					id: 1,
					kind: INPUT_ENTRY,
					data: { author: { kind: "person", person: "p-1", name: "Alex" } },
					model: [
						{
							role: "user",
							timestamp: liveNow + 500,
							content: [
								{ type: "text", text: "<sender>Alex</sender>" },
								{ type: "text", text: "Status check?" },
							],
						},
					],
				},
				{
					id: 2,
					kind: "pi.assistant",
					model: [
						{
							role: "assistant",
							timestamp: liveNow + 1500,
							stopReason: "stop",
							content: [{ type: "text", text: "All green. One approval waiting on Closer." }],
						},
					],
				},
			],
			docs: { "pi.live": {} },
		});
		for (let i = 0; i < 60; i += 1) {
			if (
				document.querySelector('[data-thinking-indicator="true"]') === null &&
				document.querySelectorAll('[data-chat-role="assistant"]').length === 1
			) {
				break;
			}
			await new Promise((resolve) => setTimeout(resolve, 25));
		}
		assert.equal(document.querySelector('[data-thinking-indicator="true"]'), null);
		const assistantBubbles = document.querySelectorAll('[data-chat-role="assistant"]');
		assert.equal(assistantBubbles.length, 1);
		assert.match(assistantBubbles[0]?.textContent ?? "", /All green\. One approval waiting on Closer\./);

		// 4. Honest run failure notice renders when backing session reports a failure.
		viewVal.set({
			entries: [],
			docs: { "pi.live": { runFailure: { reason: "provider_error", detail: "Upstream 502" } } },
		});
		conversationsVal.set({
			rows: [
				{
					conversation: "1",
					name: "main",
					model: null,
					location: null,
					run: { kind: "failed", reason: "provider_error", detail: "Upstream 502" },
					lastActivityAt: BASE_NOW + 3000,
				},
			],
			moreAfter: false,
		});
		await waitFor(
			() => {
				const notice = document.querySelector('[data-run-failure-notice="true"]');
				assert.ok(notice !== null);
				assert.match(notice.textContent ?? "", /provider_error: Upstream 502/);
			},
			{ timeout: 1500 },
		);

		// 5. BotsSidePane in the child session points to the parent roster workspace, never the child session.
		page.render(<SidePaneProbe />);
		await waitFor(
			() => {
				const openBtn = document.querySelector("[data-roambots-open-parent]");
				assert.ok(openBtn !== null);
				assert.equal(openBtn.getAttribute("data-roambots-open-parent"), pi);
				assert.ok(document.querySelector('[data-roambots-side-bot="chief"]') !== null);
			},
			{ timeout: 1500 },
		);
		assert.deepEqual(page.errors, []);
	});
});
