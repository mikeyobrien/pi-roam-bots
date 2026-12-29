// Server facet for `roambots`: durable SQLite store, seeded 5-bot roster, CRUD, proactivity engine, approvals, and native Pi Roam session backing.

import {
	and,
	BACKGROUND_CONTEXT,
	type Caller,
	ChordError,
	type Context,
	type Ctx,
	defineFacet,
	type EpochMs,
	epochOf,
	eq,
	type Facet,
	forbidden,
	gte,
	type Implementation,
	invalid,
	type PersonId,
	type PiRoamPrincipal,
	query,
	type Reference,
	type SessionId,
	until,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import {
	makeWorkspace,
	raiseAsServer,
	ServerRuntime,
	serveRequestTypes,
	Things,
	thingServer,
	uuidv7,
	WorkspaceKindOf,
} from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { BotApprovalRequest, BotsRosterKind } from "./contract.ts";
import {
	allocateUniqueSlug,
	buildDefaultAttentionRow,
	buildDefaultBotRows,
	buildDefaultTopicRows,
	computeApprovalTransition,
	computeDedupeKey,
	DEDUPE_WINDOW_MS,
	DEFAULT_BOT_COLOR,
	evaluateBatch,
	formatCheckRunSummary,
	HOURLY_WINDOW_MS,
	nextSensitivityForVerdict,
	type ProactiveCandidate,
	parseEnabledSourcesJson,
	slugifyBotName,
	validateCheckInterval,
	validateColor,
	validateEnabledSourcesJson,
	validateText,
	validateTimezone,
} from "./domain.ts";
import { roamBotsPlugin } from "./plugin.ts";
import { assertReadOnlyAdapter, DEFAULT_SOURCE_ADAPTERS, type ProactiveSourceAdapter } from "./sources.ts";
import {
	type ApprovalCardRow,
	type AttentionRow,
	BotApprovalCards,
	BotAttentionSettings,
	BotCheckRuns,
	BotFeedback,
	BotProactiveItems,
	type BotRow,
	Bots,
	BotsStore,
	BotTopics,
	type CheckRunRow,
	type FeedbackRow,
	type ProactiveItemRow,
	type TopicRow,
} from "./tables.ts";

export interface BotSessionCreateInput {
	readonly workspace: WorkspaceId;
	readonly bot: BotRow;
	readonly caller: Caller;
}

export interface BotSessionSendInput {
	readonly workspace: WorkspaceId;
	readonly botId: string;
	readonly sessionId: SessionId;
	readonly text: string;
	readonly requestId: string;
	readonly caller: Caller;
}

/** Adapter bridging bots to real Pi Roam sessions (injectable in tests; never fakes assistant replies). */
export interface SessionAdapter {
	isSessionValid?(sessionId: SessionId, workspace: WorkspaceId, ctx: Ctx): Promise<boolean>;
	createSession(input: BotSessionCreateInput, ctx: Ctx): Promise<SessionId>;
	sendMessage(input: BotSessionSendInput, ctx: Ctx): Promise<void>;
}

export interface ApprovalExecutionInput {
	readonly workspace: WorkspaceId;
	readonly card: ApprovalCardRow;
	readonly subject: string;
	readonly body: string;
	readonly decidedBy: string;
}

export type ApprovalExecutor = (input: ApprovalExecutionInput, ctx: Ctx) => Promise<void>;

export interface BotsServerOptions {
	readonly sessionAdapter?: SessionAdapter;
	readonly sourceAdapters?: readonly ProactiveSourceAdapter[];
	readonly approvalExecutors?: Readonly<Record<string, ApprovalExecutor>>;
	readonly now?: () => number;
	readonly isSessionWorkspace?: (workspace: WorkspaceId, ctx: Context) => Promise<boolean>;
}

const BOT_COLUMNS = [
	"workspace",
	"botId",
	"slug",
	"name",
	"role",
	"persona",
	"color",
	"avatarStyle",
	"modelId",
	"thinkingTier",
	"status",
	"boundSessionId",
	"proactivityOverride",
	"sortOrder",
	"unreadCount",
	"lastReadAt",
	"lastActivityAt",
	"createdAt",
	"updatedAt",
] as const;

const TOPIC_COLUMNS = [
	"workspace",
	"topicId",
	"label",
	"example",
	"category",
	"enabled",
	"priority",
	"sensitivity",
	"sortOrder",
	"updatedAt",
] as const;

const PROACTIVE_ITEM_COLUMNS = [
	"workspace",
	"itemId",
	"botId",
	"topicId",
	"kind",
	"title",
	"body",
	"sourceAdapter",
	"sourceRef",
	"excerpt",
	"dedupeKey",
	"priority",
	"score",
	"rolledUp",
	"readAt",
	"traceJson",
	"createdAt",
] as const;

const APPROVAL_CARD_COLUMNS = [
	"workspace",
	"cardId",
	"botId",
	"itemId",
	"linkedRequestId",
	"actionKind",
	"title",
	"targetLabel",
	"targetValue",
	"subject",
	"body",
	"diffText",
	"status",
	"version",
	"editedSubject",
	"editedBody",
	"decidedBy",
	"decidedAt",
	"decisionNote",
	"auditJson",
	"createdAt",
	"updatedAt",
] as const;

const ATTENTION_COLUMNS = [
	"workspace",
	"masterEnabled",
	"chiefRollupEnabled",
	"maxPingsPerHour",
	"quietHoursEnabled",
	"quietStartHour",
	"quietEndHour",
	"timezone",
	"enabledSourcesJson",
	"checkIntervalSeconds",
	"updatedAt",
] as const;

const CHECK_RUN_COLUMNS = [
	"workspace",
	"runId",
	"dryRun",
	"trigger",
	"scannedSources",
	"candidatesFound",
	"emittedCount",
	"rolledUpCount",
	"suppressedCount",
	"dedupedCount",
	"summaryJson",
	"startedAt",
	"finishedAt",
] as const;

const MAX_SENT_REQUEST_CACHE = 2000;

function notFoundError(message: string): ChordError {
	return new ChordError({ code: "gone", message });
}

/** Fail-closed guard requiring a human (`person`) caller for approval card decisions. */
export function assertHumanCaller(caller: Caller): PersonId {
	if (caller.kind !== "person") {
		throw forbidden("Only a person may decide an approval card");
	}
	return caller.person;
}

/** Creates the default native Pi Roam session adapter backed by `SessionWorkspace` and `SessionControl`. */
function createDefaultPiRoamSessionAdapter(
	getServerHost: () => {
		root<T>(fn: (serverCtx: Ctx<PiRoamPrincipal>) => Promise<T>, ctx: Ctx<PiRoamPrincipal>): Promise<T>;
	},
): SessionAdapter {
	return {
		async createSession({ workspace, bot, caller }, ctx) {
			const things = await ctx.get(Things, {});
			const by =
				caller.kind === "person"
					? ({ kind: "person", person: caller.person } as const)
					: ({ kind: "plugin", plugin: roamBotsPlugin.name } as const);
			const created = await makeWorkspace(
				things,
				SessionWorkspace,
				{
					workspace,
					name: bot.name,
					input: { nameFromFirstMessage: false },
					by,
				},
				ctx,
			);
			return created.workspace as unknown as SessionId;
		},
		async sendMessage({ sessionId, text, requestId, caller }, ctx) {
			const author =
				caller.kind === "person"
					? ({ kind: "person", person: caller.person, name: "Person" } as const)
					: ({ kind: "plugin", plugin: roamBotsPlugin.name, name: "Bots" } as const);
			// SessionControl admits the server principal only; invoke it via ServerRuntime.host.root while keeping caller author.
			await getServerHost().root(
				async (serverCtx) => {
					const control = await serverCtx.get(SessionControl, { session: sessionId });
					try {
						await control.send({ text, author, requestId, whenBusy: "followUp" }, serverCtx);
					} finally {
						control.release();
					}
				},
				ctx as Ctx<PiRoamPrincipal>,
			);
		},
	};
}

function sortBots(rows: readonly BotRow[]): BotRow[] {
	return [...rows].sort((a, b) => a.sortOrder - b.sortOrder || a.botId.localeCompare(b.botId));
}

function sortTopics(rows: readonly TopicRow[]): TopicRow[] {
	return [...rows].sort((a, b) => a.sortOrder - b.sortOrder || a.topicId.localeCompare(b.topicId));
}

function sortProactiveItems(rows: readonly ProactiveItemRow[]): ProactiveItemRow[] {
	return [...rows].sort((a, b) => a.createdAt - b.createdAt || a.itemId.localeCompare(b.itemId));
}

function sortApprovalCards(rows: readonly ApprovalCardRow[]): ApprovalCardRow[] {
	return [...rows].sort((a, b) => b.createdAt - a.createdAt || a.cardId.localeCompare(b.cardId));
}

function sortCheckRuns(rows: readonly CheckRunRow[]): CheckRunRow[] {
	return [...rows].sort((a, b) => b.startedAt - a.startedAt || a.runId.localeCompare(b.runId));
}

/** Creates the `roambots` server facet with optional test adapters and clock injection. */
export function createBotsServer(options: BotsServerOptions = {}): Facet<PiRoamPrincipal> {
	const configuredAdapters = options.sourceAdapters ?? DEFAULT_SOURCE_ADAPTERS;
	const approvalExecutors = options.approvalExecutors ?? {};
	const nowMs = (): number => (options.now ? options.now() : Date.now());
	const nowEpoch = (): EpochMs => epochOf(nowMs());
	const isSessionWorkspaceCheck = async (workspace: WorkspaceId, ctx: Context): Promise<boolean> => {
		if (options.isSessionWorkspace !== undefined) {
			return options.isSessionWorkspace(workspace, ctx);
		}
		return false;
	};
	const sentRequests = new Map<string, string>();
	const workspaceLocks = new Map<string, Promise<void>>();
	const workspaceTimers = new Map<
		string,
		{ handle: ReturnType<typeof setTimeout>; controller: AbortController; intervalSeconds: number }
	>();

	async function withWorkspaceLock<T>(workspace: WorkspaceId, fn: () => Promise<T>): Promise<T> {
		const previous = workspaceLocks.get(workspace) ?? Promise.resolve();
		let release!: () => void;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		const tail = previous.then(() => gate);
		workspaceLocks.set(workspace, tail);
		await previous;
		try {
			return await fn();
		} finally {
			release();
			if (workspaceLocks.get(workspace) === tail) {
				workspaceLocks.delete(workspace);
			}
		}
	}

	function clearWorkspaceTimer(workspace: WorkspaceId): void {
		const existing = workspaceTimers.get(workspace);
		if (existing !== undefined) {
			existing.controller.abort();
			clearTimeout(existing.handle);
			workspaceTimers.delete(workspace);
		}
	}

	function recordSentRequest(key: string, sessionId: string): void {
		if (sentRequests.size >= MAX_SENT_REQUEST_CACHE) {
			const oldestKey = sentRequests.keys().next().value;
			if (oldestKey !== undefined) sentRequests.delete(oldestKey);
		}
		sentRequests.set(key, sessionId);
	}

	function selectSourceAdapters(enabledSourcesJson: string, includeDemo: boolean): readonly ProactiveSourceAdapter[] {
		const configured = parseEnabledSourcesJson(enabledSourcesJson);
		const enabledById = new Map(configured.map((entry) => [entry.id, entry.enabled]));
		const selected: ProactiveSourceAdapter[] = [];
		for (const adapter of configuredAdapters) {
			// Enforce strict read-only invariant before any adapter can be considered or scanned.
			assertReadOnlyAdapter(adapter);
			if (adapter.id === "demo_fixtures") {
				if (includeDemo) selected.push(adapter);
				continue;
			}
			const explicit = enabledById.get(adapter.id);
			if (explicit === undefined || explicit === true) {
				selected.push(adapter);
			}
		}
		return selected;
	}

	async function runCheckInForWorkspace(
		workspace: WorkspaceId,
		store: Reference<typeof BotsStore>,
		things: Reference<typeof Things>,
		params: {
			readonly dryRun: boolean;
			readonly includeDemo: boolean;
			readonly trigger: "manual" | "timer" | "demo";
			readonly overrideNowMs?: number;
		},
		ctx: Context,
	) {
		return withWorkspaceLock(workspace, async () => {
			const startedAtMs = params.overrideNowMs ?? nowMs();
			const startedAt = epochOf(startedAtMs);
			const snapshot = await store.getWorkspaceSnapshot({ workspace, now: startedAt }, ctx);
			const selectedAdapters = selectSourceAdapters(snapshot.attention.enabledSourcesJson, params.includeDemo);

			const candidates: ProactiveCandidate[] = [];
			for (const adapter of selectedAdapters) {
				assertReadOnlyAdapter(adapter);
				const scanned = await adapter.scan(
					{
						workspace,
						bots: snapshot.bots,
						topics: snapshot.topics,
						nowMs: startedAtMs,
						includeDemo: params.includeDemo,
						things,
					},
					ctx,
				);
				for (const candidate of scanned) {
					candidates.push(candidate);
				}
			}

			const dedupeSince = epochOf(Math.max(0, startedAtMs - DEDUPE_WINDOW_MS));
			const existingDedupeKeys = new Set<string>();
			const checkedKeys = new Set<string>();
			for (const candidate of candidates) {
				const key = computeDedupeKey({
					botId: candidate.botId,
					topicId: candidate.topicId,
					sourceAdapter: candidate.sourceAdapter,
					sourceRef: candidate.sourceRef,
					title: candidate.title,
				});
				if (checkedKeys.has(key)) continue;
				checkedKeys.add(key);
				const duplicate = await store.findDuplicate({ workspace, dedupeKey: key, since: dedupeSince }, ctx);
				if (duplicate !== null) {
					existingDedupeKeys.add(key);
				}
			}

			const hourSince = epochOf(Math.max(0, startedAtMs - HOURLY_WINDOW_MS));
			const recentEmittedInHour = await store.countRecentEmitted({ workspace, since: hourSince }, ctx);

			const batch = evaluateBatch({
				candidates,
				bots: snapshot.bots,
				topics: snapshot.topics,
				settings: snapshot.attention,
				initialRecentEmittedInHour: recentEmittedInHour,
				existingDedupeKeys,
				nowMs: startedAtMs,
			});

			if (!params.dryRun) {
				let chiefRollupUnreadIncremented = false;
				for (const evaluation of batch.evaluations) {
					if (evaluation.disposition !== "emit" && evaluation.disposition !== "rollup") continue;
					const itemId = uuidv7();
					const incrementUnread = evaluation.disposition === "emit" ? true : !chiefRollupUnreadIncremented;
					if (evaluation.disposition === "rollup") {
						chiefRollupUnreadIncremented = true;
					}
					await store.appendProactiveItem(
						{
							workspace,
							botId: evaluation.targetBotId,
							rolledUp: evaluation.rolledUp,
							incrementUnread,
							now: startedAt,
							item: {
								itemId,
								botId: evaluation.targetBotId,
								topicId: evaluation.candidate.topicId,
								kind: evaluation.itemKind,
								title: evaluation.candidate.title,
								body: evaluation.candidate.body,
								sourceAdapter: evaluation.candidate.sourceAdapter,
								sourceRef: evaluation.candidate.sourceRef,
								excerpt: evaluation.candidate.excerpt,
								dedupeKey: evaluation.dedupeKey,
								priority: evaluation.effectivePriority,
								score: evaluation.score,
								rolledUp: evaluation.rolledUp,
								traceJson: JSON.stringify(evaluation.trace),
								createdAt: startedAt,
							},
						},
						ctx,
					);

					if (evaluation.candidate.approval !== undefined) {
						const approval = evaluation.candidate.approval;
						const cardId = uuidv7();
						await store.createApprovalCard(
							{
								workspace,
								card: {
									cardId,
									botId: evaluation.candidate.botId,
									itemId,
									linkedRequestId: "",
									actionKind: approval.actionKind,
									title: approval.title,
									targetLabel: approval.targetLabel,
									targetValue: approval.targetValue,
									subject: approval.subject,
									body: approval.body,
									diffText: approval.diffText ?? "",
									createdAt: startedAt,
									updatedAt: startedAt,
								},
							},
							ctx,
						);
						try {
							const raised = await raiseAsServer(
								things,
								BotApprovalRequest,
								{
									workspace,
									input: {
										cardId,
										title: approval.title.slice(0, 200),
										body: approval.body.slice(0, 4000),
									},
									why: `Approval requested: ${approval.title}`.slice(0, 200),
									by: { kind: "plugin", plugin: roamBotsPlugin.name, name: "Bots" },
									key: cardId,
								},
								ctx,
							);
							await store.updateCardLinkedRequest(
								{ workspace, cardId, requestId: raised.request, now: startedAt },
								ctx,
							);
						} catch {
							// Native Things request bridge unavailable in minimal harnesses; card remains durably waiting.
						}
					}
				}
			}

			const finishedAt = epochOf(params.overrideNowMs ?? nowMs());
			const runId = uuidv7();
			await store.recordCheckRun(
				{
					workspace,
					runId,
					dryRun: params.dryRun,
					trigger: params.trigger,
					scannedSources: selectedAdapters.length,
					candidatesFound: candidates.length,
					emittedCount: batch.emittedCount,
					rolledUpCount: batch.rolledUpCount,
					suppressedCount: batch.suppressedCount,
					dedupedCount: batch.dedupedCount,
					summaryJson: formatCheckRunSummary(batch.dispositions),
					startedAt,
					finishedAt,
				},
				ctx,
			);

			return {
				runId,
				dryRun: params.dryRun,
				emittedCount: batch.emittedCount,
				rolledUpCount: batch.rolledUpCount,
				suppressedCount: batch.suppressedCount,
				dedupedCount: batch.dedupedCount,
				candidatesFound: candidates.length,
				scannedSources: selectedAdapters.length,
				dispositions: [...batch.dispositions],
			};
		});
	}

	function syncWorkspaceTimer(
		workspace: WorkspaceId,
		store: Reference<typeof BotsStore>,
		things: Reference<typeof Things>,
		intervalSeconds: number,
	): void {
		const existing = workspaceTimers.get(workspace);
		if (
			existing !== undefined &&
			existing.intervalSeconds === intervalSeconds &&
			!existing.controller.signal.aborted
		) {
			return;
		}
		clearWorkspaceTimer(workspace);
		if (intervalSeconds < 30) return;

		const controller = new AbortController();
		const scheduleNext = () => {
			if (controller.signal.aborted) return;
			const handle = setTimeout(async () => {
				if (controller.signal.aborted) return;
				const timerCtx = withAbortSignal(controller.signal, BACKGROUND_CONTEXT);
				try {
					await runCheckInForWorkspace(
						workspace,
						store,
						things,
						{ dryRun: false, includeDemo: false, trigger: "timer" },
						timerCtx,
					);
				} catch {
					// Timer aborts or transient store errors during shutdown are ignored cleanly.
				}
				if (!controller.signal.aborted) {
					scheduleNext();
				}
			}, intervalSeconds * 1000);
			handle.unref?.();
			workspaceTimers.set(workspace, { handle, controller, intervalSeconds });
		};
		scheduleNext();
	}

	return defineFacet((host, self) => {
		host.serve(BotsStore, (_params, storeSelf) => {
			const botsTable = storeSelf.table(Bots);
			const topicsTable = storeSelf.table(BotTopics);
			const itemsTable = storeSelf.table(BotProactiveItems);
			const cardsTable = storeSelf.table(BotApprovalCards);
			const feedbackTable = storeSelf.table(BotFeedback);
			const attentionTable = storeSelf.table(BotAttentionSettings);
			const runsTable = storeSelf.table(BotCheckRuns);

			type StoreTx = Parameters<Parameters<typeof storeSelf.tx>[0]>[0];

			async function ensureSeededInTx(tx: StoreTx, workspace: WorkspaceId, now: EpochMs): Promise<boolean> {
				const existing = await tx.get(attentionTable, { workspace });
				if (existing !== undefined) return false;
				for (const bot of buildDefaultBotRows(workspace, now)) {
					tx.put(botsTable, bot);
				}
				for (const topic of buildDefaultTopicRows(workspace, now)) {
					tx.put(topicsTable, topic);
				}
				tx.put(attentionTable, buildDefaultAttentionRow(workspace, now));
				return true;
			}

			async function listWorkspaceBotsInTx(tx: StoreTx, workspace: WorkspaceId): Promise<BotRow[]> {
				const result: BotRow[] = [];
				for await (const row of tx.rows(
					botsTable,
					query(Bots).where((r) => eq(r.workspace, workspace)),
				)) {
					result.push(row);
				}
				return sortBots(result);
			}

			const impl: Implementation<typeof BotsStore> = {
				bots: storeSelf.queries(
					botsTable,
					{ map: (row) => row, reads: BOT_COLUMNS },
					{
						ofWorkspace: ({ workspace }: { workspace: WorkspaceId }) =>
							query(Bots)
								.where((r) => eq(r.workspace, workspace))
								.orderBy((r) => r.sortOrder, "asc"),
					},
				),
				topics: storeSelf.queries(
					topicsTable,
					{ map: (row) => row, reads: TOPIC_COLUMNS },
					{
						ofWorkspace: ({ workspace }: { workspace: WorkspaceId }) =>
							query(BotTopics)
								.where((r) => eq(r.workspace, workspace))
								.orderBy((r) => r.sortOrder, "asc"),
					},
				),
				proactiveItems: storeSelf.queries(
					itemsTable,
					{ map: (row) => row, reads: PROACTIVE_ITEM_COLUMNS },
					{
						ofWorkspace: ({ workspace }: { workspace: WorkspaceId }) =>
							query(BotProactiveItems)
								.where((r) => eq(r.workspace, workspace))
								.orderBy((r) => r.createdAt, "asc"),
					},
				),
				approvalCards: storeSelf.queries(
					cardsTable,
					{ map: (row) => row, reads: APPROVAL_CARD_COLUMNS },
					{
						ofWorkspace: ({ workspace }: { workspace: WorkspaceId }) =>
							query(BotApprovalCards)
								.where((r) => eq(r.workspace, workspace))
								.orderBy((r) => r.createdAt, "desc"),
					},
				),
				attention: storeSelf.queries(
					attentionTable,
					{ map: (row) => row, reads: ATTENTION_COLUMNS },
					{
						ofWorkspace: ({ workspace }: { workspace: WorkspaceId }) =>
							query(BotAttentionSettings).where((r) => eq(r.workspace, workspace)),
					},
				),
				recentRuns: storeSelf.queries(
					runsTable,
					{ map: (row) => row, reads: CHECK_RUN_COLUMNS },
					{
						ofWorkspace: ({ workspace }: { workspace: WorkspaceId }) =>
							query(BotCheckRuns)
								.where((r) => eq(r.workspace, workspace))
								.orderBy((r) => r.startedAt, "desc"),
					},
				),
				allAttention: storeSelf.queries(
					attentionTable,
					{ map: (row) => row, reads: ATTENTION_COLUMNS },
					{ all: (_args: Record<string, never>) => query(BotAttentionSettings) },
				),
				ensureSeeded: ({ workspace, now }, ctx) => storeSelf.tx((tx) => ensureSeededInTx(tx, workspace, now), ctx),
				createBot: (args, ctx) =>
					storeSelf.tx(async (tx) => {
						await ensureSeededInTx(tx, args.workspace, args.now);
						const existing = await listWorkspaceBotsInTx(tx, args.workspace);
						const existingSlugs = new Set(existing.map((b) => b.slug));
						const slug = allocateUniqueSlug(args.baseSlug, existingSlugs);
						const maxOrder = existing.reduce((max, b) => Math.max(max, b.sortOrder), -1);
						const row: BotRow = {
							workspace: args.workspace,
							botId: args.botId,
							slug,
							name: args.name,
							role: args.role,
							persona: args.persona,
							color: args.color,
							avatarStyle: args.avatarStyle,
							modelId: args.modelId,
							thinkingTier: args.thinkingTier,
							status: args.status,
							boundSessionId: "",
							proactivityOverride: args.proactivityOverride,
							sortOrder: maxOrder + 1,
							unreadCount: 0,
							lastReadAt: args.now,
							lastActivityAt: args.now,
							createdAt: args.now,
							updatedAt: args.now,
						};
						tx.put(botsTable, row);
						return row;
					}, ctx),
				updateBot: (args, ctx) =>
					storeSelf.tx(async (tx) => {
						await ensureSeededInTx(tx, args.workspace, args.now);
						const current = await tx.get(botsTable, { workspace: args.workspace, botId: args.botId });
						if (current === undefined) throw notFoundError(`Bot not found: ${args.botId}`);
						const updated: BotRow = {
							...current,
							name: args.name ?? current.name,
							role: args.role ?? current.role,
							persona: args.persona ?? current.persona,
							color: args.color ?? current.color,
							avatarStyle: args.avatarStyle ?? current.avatarStyle,
							modelId: args.modelId ?? current.modelId,
							thinkingTier: args.thinkingTier ?? current.thinkingTier,
							proactivityOverride: args.proactivityOverride ?? current.proactivityOverride,
							updatedAt: args.now,
						};
						tx.update(
							botsTable,
							{ workspace: args.workspace, botId: args.botId },
							{
								name: updated.name,
								role: updated.role,
								persona: updated.persona,
								color: updated.color,
								avatarStyle: updated.avatarStyle,
								modelId: updated.modelId,
								thinkingTier: updated.thinkingTier,
								proactivityOverride: updated.proactivityOverride,
								updatedAt: updated.updatedAt,
							},
						);
						return updated;
					}, ctx),
				setBotStatus: ({ workspace, botId, status, now }, ctx) =>
					storeSelf.tx(async (tx) => {
						await ensureSeededInTx(tx, workspace, now);
						const current = await tx.get(botsTable, { workspace, botId });
						if (current === undefined) throw notFoundError(`Bot not found: ${botId}`);
						tx.update(botsTable, { workspace, botId }, { status, updatedAt: now });
						return { ...current, status, updatedAt: now };
					}, ctx),
				reorderBots: ({ workspace, botIds, now }, ctx) =>
					storeSelf.tx(async (tx) => {
						await ensureSeededInTx(tx, workspace, now);
						const existing = await listWorkspaceBotsInTx(tx, workspace);
						const byId = new Map(existing.map((b) => [b.botId, b]));
						const seen = new Set<string>();
						const orderedIds: string[] = [];
						for (const id of botIds) {
							if (seen.has(id)) throw invalid("args", `duplicate botId in reorderBots: ${id}`);
							if (!byId.has(id)) throw notFoundError(`Bot not found: ${id}`);
							seen.add(id);
							orderedIds.push(id);
						}
						for (const bot of existing) {
							if (!seen.has(bot.botId)) orderedIds.push(bot.botId);
						}
						for (let index = 0; index < orderedIds.length; index++) {
							const id = orderedIds[index]!;
							const row = byId.get(id)!;
							if (row.sortOrder !== index) {
								tx.update(botsTable, { workspace, botId: id }, { sortOrder: index, updatedAt: now });
							}
						}
						return orderedIds.length;
					}, ctx),
				updateTopic: (args, ctx) =>
					storeSelf.tx(async (tx) => {
						await ensureSeededInTx(tx, args.workspace, args.now);
						const current = await tx.get(topicsTable, { workspace: args.workspace, topicId: args.topicId });
						if (current === undefined) throw notFoundError(`Topic not found: ${args.topicId}`);
						const updated: TopicRow = {
							...current,
							label: args.label ?? current.label,
							example: args.example ?? current.example,
							enabled: args.enabled ?? current.enabled,
							priority: args.priority ?? current.priority,
							sensitivity: args.sensitivity ?? current.sensitivity,
							updatedAt: args.now,
						};
						tx.update(
							topicsTable,
							{ workspace: args.workspace, topicId: args.topicId },
							{
								label: updated.label,
								example: updated.example,
								enabled: updated.enabled,
								priority: updated.priority,
								sensitivity: updated.sensitivity,
								updatedAt: updated.updatedAt,
							},
						);
						return updated;
					}, ctx),
				updateAttention: (args, ctx) =>
					storeSelf.tx(async (tx) => {
						await ensureSeededInTx(tx, args.workspace, args.now);
						const current =
							(await tx.get(attentionTable, { workspace: args.workspace })) ??
							buildDefaultAttentionRow(args.workspace, args.now);
						const updated: AttentionRow = {
							...current,
							masterEnabled: args.masterEnabled ?? current.masterEnabled,
							chiefRollupEnabled: args.chiefRollupEnabled ?? current.chiefRollupEnabled,
							maxPingsPerHour: args.maxPingsPerHour ?? current.maxPingsPerHour,
							quietHoursEnabled: args.quietHoursEnabled ?? current.quietHoursEnabled,
							quietStartHour: args.quietStartHour ?? current.quietStartHour,
							quietEndHour: args.quietEndHour ?? current.quietEndHour,
							timezone: args.timezone ?? current.timezone,
							enabledSourcesJson: args.enabledSourcesJson ?? current.enabledSourcesJson,
							checkIntervalSeconds: args.checkIntervalSeconds ?? current.checkIntervalSeconds,
							updatedAt: args.now,
						};
						tx.put(attentionTable, updated);
						return updated;
					}, ctx),
				markBotRead: ({ workspace, botId, now }, ctx) =>
					storeSelf.tx(async (tx) => {
						await ensureSeededInTx(tx, workspace, now);
						const current = await tx.get(botsTable, { workspace, botId });
						if (current === undefined) throw notFoundError(`Bot not found: ${botId}`);
						tx.update(botsTable, { workspace, botId }, { unreadCount: 0, lastReadAt: now, updatedAt: now });
						for await (const item of tx.rows(
							itemsTable,
							query(BotProactiveItems).where((r) =>
								and(eq(r.workspace, workspace), eq(r.botId, botId), eq(r.readAt, 0)),
							),
						)) {
							tx.update(itemsTable, { workspace, itemId: item.itemId }, { readAt: now });
						}
						return { ...current, unreadCount: 0, lastReadAt: now, updatedAt: now };
					}, ctx),
				touchBotActivity: ({ workspace, botId, now }, ctx) =>
					storeSelf.tx(async (tx) => {
						await ensureSeededInTx(tx, workspace, now);
						const current = await tx.get(botsTable, { workspace, botId });
						if (current === undefined) throw notFoundError(`Bot not found: ${botId}`);
						tx.update(botsTable, { workspace, botId }, { lastActivityAt: now, updatedAt: now });
						return { ...current, lastActivityAt: now, updatedAt: now };
					}, ctx),
				setBoundSession: ({ workspace, botId, sessionId, now }, ctx) =>
					storeSelf.tx(async (tx) => {
						await ensureSeededInTx(tx, workspace, now);
						const current = await tx.get(botsTable, { workspace, botId });
						if (current === undefined) throw notFoundError(`Bot not found: ${botId}`);
						tx.update(botsTable, { workspace, botId }, { boundSessionId: sessionId, updatedAt: now });
						return { ...current, boundSessionId: sessionId, updatedAt: now };
					}, ctx),
				getBot: async ({ workspace, botId }, ctx) => (await botsTable.get({ workspace, botId }, ctx)) ?? null,
				getCard: async ({ workspace, cardId }, ctx) => (await cardsTable.get({ workspace, cardId }, ctx)) ?? null,
				getWorkspaceSnapshot: ({ workspace, now }, ctx) =>
					storeSelf.tx(async (tx) => {
						await ensureSeededInTx(tx, workspace, now);
						const bots = await listWorkspaceBotsInTx(tx, workspace);
						const topics: TopicRow[] = [];
						for await (const row of tx.rows(
							topicsTable,
							query(BotTopics).where((r) => eq(r.workspace, workspace)),
						)) {
							topics.push(row);
						}
						const attention =
							(await tx.get(attentionTable, { workspace })) ?? buildDefaultAttentionRow(workspace, now);
						return { bots, topics: sortTopics(topics), attention };
					}, ctx),
				getWorkspaceSnapshotReadOnly: ({ workspace, now }, ctx) =>
					storeSelf.tx(async (tx) => {
						const bots = await listWorkspaceBotsInTx(tx, workspace);
						const topics: TopicRow[] = [];
						for await (const row of tx.rows(
							topicsTable,
							query(BotTopics).where((r) => eq(r.workspace, workspace)),
						)) {
							topics.push(row);
						}
						const attention =
							(await tx.get(attentionTable, { workspace })) ?? buildDefaultAttentionRow(workspace, now);
						return { bots, topics: sortTopics(topics), attention };
					}, ctx),
				findRosterWorkspaceBySession: async ({ sessionId }, ctx) => {
					if (sessionId === "") return null;
					const page = await botsTable.page(
						query(Bots).where((r) => eq(r.boundSessionId, sessionId)),
						1,
						ctx,
					);
					return page.items[0]?.workspace ?? null;
				},
				listFeedback: async ({ workspace }, ctx) => {
					const rows: FeedbackRow[] = [];
					const page = await feedbackTable.page(
						query(BotFeedback)
							.where((r) => eq(r.workspace, workspace))
							.orderBy((r) => r.createdAt, "asc"),
						500,
						ctx,
					);
					for (const item of page.items) rows.push(item);
					return rows;
				},
				appendProactiveItem: ({ workspace, item, botId, incrementUnread, now }, ctx) =>
					storeSelf.tx(async (tx) => {
						await ensureSeededInTx(tx, workspace, now);
						const bot = await tx.get(botsTable, { workspace, botId });
						if (bot === undefined) throw notFoundError(`Bot not found: ${botId}`);
						tx.put(itemsTable, {
							workspace,
							itemId: item.itemId,
							botId: item.botId,
							topicId: item.topicId,
							kind: item.kind,
							title: item.title,
							body: item.body,
							sourceAdapter: item.sourceAdapter,
							sourceRef: item.sourceRef,
							excerpt: item.excerpt,
							dedupeKey: item.dedupeKey,
							priority: item.priority,
							score: item.score,
							rolledUp: item.rolledUp,
							readAt: 0,
							traceJson: item.traceJson,
							createdAt: item.createdAt,
						});
						tx.update(
							botsTable,
							{ workspace, botId },
							{
								unreadCount: incrementUnread ? bot.unreadCount + 1 : bot.unreadCount,
								lastActivityAt: now,
								updatedAt: now,
							},
						);
						return null;
					}, ctx),
				createApprovalCard: ({ workspace, card }, ctx) =>
					storeSelf.tx(async (tx) => {
						await ensureSeededInTx(tx, workspace, card.createdAt);
						const bot = await tx.get(botsTable, { workspace, botId: card.botId });
						if (bot === undefined) throw notFoundError(`Bot not found: ${card.botId}`);
						const row: ApprovalCardRow = {
							workspace,
							cardId: card.cardId,
							botId: card.botId,
							itemId: card.itemId,
							linkedRequestId: card.linkedRequestId,
							actionKind: card.actionKind,
							title: card.title,
							targetLabel: card.targetLabel,
							targetValue: card.targetValue,
							subject: card.subject,
							body: card.body,
							diffText: card.diffText,
							status: "waiting",
							version: 1,
							editedSubject: "",
							editedBody: "",
							decidedBy: "",
							decidedAt: 0,
							decisionNote: "",
							auditJson: JSON.stringify([
								{
									at: card.createdAt,
									actor: "server",
									from: "created",
									to: "waiting",
									note: "created",
								},
							]),
							createdAt: card.createdAt,
							updatedAt: card.updatedAt,
						};
						tx.put(cardsTable, row);
						return row;
					}, ctx),
				decideApprovalCard: (args, ctx) =>
					storeSelf.tx(async (tx) => {
						await ensureSeededInTx(tx, args.workspace, args.now);
						const current = await tx.get(cardsTable, { workspace: args.workspace, cardId: args.cardId });
						if (current === undefined) throw notFoundError(`Approval card not found: ${args.cardId}`);
						const transition = computeApprovalTransition({
							card: current,
							decision: args.decision,
							expectedVersion: args.expectedVersion,
							actor: args.decidedBy,
							editedSubject: args.editedSubject,
							editedBody: args.editedBody,
							note: args.note,
							nowMs: args.now,
						});
						const updated: ApprovalCardRow = {
							...current,
							status: transition.nextStatus,
							version: transition.nextVersion,
							editedSubject: transition.editedSubject,
							editedBody: transition.editedBody,
							decidedBy: args.decidedBy,
							decidedAt: args.now,
							decisionNote: transition.note,
							auditJson: transition.auditJson,
							updatedAt: args.now,
						};
						tx.update(
							cardsTable,
							{ workspace: args.workspace, cardId: args.cardId },
							{
								status: updated.status,
								version: updated.version,
								editedSubject: updated.editedSubject,
								editedBody: updated.editedBody,
								decidedBy: updated.decidedBy,
								decidedAt: updated.decidedAt,
								decisionNote: updated.decisionNote,
								auditJson: updated.auditJson,
								updatedAt: updated.updatedAt,
							},
						);
						return updated;
					}, ctx),
				submitFeedback: ({ workspace, feedbackId, itemId, verdict, actor, now }, ctx) =>
					storeSelf.tx(async (tx) => {
						await ensureSeededInTx(tx, workspace, now);
						const item = await tx.get(itemsTable, { workspace, itemId });
						if (item === undefined) throw notFoundError(`Proactive item not found: ${itemId}`);
						const topic = await tx.get(topicsTable, { workspace, topicId: item.topicId });
						if (topic === undefined) throw notFoundError(`Topic not found: ${item.topicId}`);
						const previousSensitivity = topic.sensitivity;
						const nextSensitivity = nextSensitivityForVerdict(previousSensitivity, verdict);
						tx.put(feedbackTable, {
							workspace,
							feedbackId,
							itemId,
							botId: item.botId,
							topicId: item.topicId,
							verdict,
							actor,
							previousSensitivity,
							nextSensitivity,
							createdAt: now,
						});
						tx.update(
							topicsTable,
							{ workspace, topicId: topic.topicId },
							{ sensitivity: nextSensitivity, updatedAt: now },
						);
						return { feedbackId, previousSensitivity, nextSensitivity };
					}, ctx),
				recordCheckRun: (args, ctx) =>
					storeSelf.tx(async (tx) => {
						tx.put(runsTable, args);
						return null;
					}, ctx),
				findDuplicate: async ({ workspace, dedupeKey, since }, ctx) => {
					const page = await itemsTable.page(
						query(BotProactiveItems).where((r) =>
							and(eq(r.workspace, workspace), eq(r.dedupeKey, dedupeKey), gte(r.createdAt, since)),
						),
						1,
						ctx,
					);
					return page.items[0] ?? null;
				},
				countRecentEmitted: ({ workspace, since }, ctx) =>
					itemsTable.count(
						query(BotProactiveItems).where((r) =>
							and(eq(r.workspace, workspace), eq(r.rolledUp, false), gte(r.createdAt, since)),
						),
						ctx,
					),
				updateCardLinkedRequest: ({ workspace, cardId, requestId, now }, ctx) =>
					storeSelf.tx(async (tx) => {
						const current = await tx.get(cardsTable, { workspace, cardId });
						if (current === undefined) return null;
						tx.update(cardsTable, { workspace, cardId }, { linkedRequestId: requestId, updatedAt: now });
						return null;
					}, ctx),
			};
			return impl;
		});

		serveRequestTypes(self, [BotApprovalRequest]);

		thingServer(host, BotsRosterKind, {
			making: async ({ workspace }, ctx) => {
				if (options.isSessionWorkspace !== undefined) {
					if (await options.isSessionWorkspace(workspace, ctx)) {
						throw invalid("args", "Bot rosters cannot be created inside a session workspace");
					}
				} else {
					try {
						const ref = await ctx.get(WorkspaceKindOf, { workspace });
						const kind = await until(ref.kind, () => true, ctx);
						if (kind === SessionWorkspace.name) {
							throw invalid("args", "Bot rosters cannot be created inside a session workspace");
						}
					} catch (error) {
						if (error instanceof ChordError) throw error;
					}
				}
				const store = await ctx.get(BotsStore, {});
				await store.ensureSeeded({ workspace, now: nowEpoch() }, ctx);
			},
			implement: ({ workspace, caller, self: thingSelf }) => {
				const store = thingSelf.get(BotsStore, {});
				const things = thingSelf.get(Things, {});
				const runtimeRef = thingSelf.registry(ServerRuntime);
				const sessionAdapter =
					options.sessionAdapter ?? createDefaultPiRoamSessionAdapter(() => runtimeRef.value.host);
				const workspaceKindRef = thingSelf.get(WorkspaceKindOf, { workspace });

				async function isThisWorkspaceASession(ctx: Context): Promise<boolean> {
					if (await isSessionWorkspaceCheck(workspace, ctx)) return true;
					try {
						const kind = await until(workspaceKindRef.kind, () => true, ctx);
						return kind === SessionWorkspace.name;
					} catch {
						return false;
					}
				}

				async function assertNotSessionWorkspace(ctx: Context): Promise<void> {
					if (await isThisWorkspaceASession(ctx)) {
						throw invalid("args", "Bot rosters live in the parent workspace, not a session workspace");
					}
					const parent = await store.findRosterWorkspaceBySession({ sessionId: workspace }, ctx);
					if (parent !== null && parent !== workspace) {
						throw invalid("args", "Bot rosters live in the parent workspace, not a session workspace");
					}
				}

				// Idempotently seed real roster workspaces during activation; never seed child session workspaces.
				thingSelf.open(
					async (ctx) => {
						if (await isThisWorkspaceASession(ctx)) {
							return true;
						}
						const parent = await store.findRosterWorkspaceBySession({ sessionId: workspace }, ctx);
						if (parent !== null && parent !== workspace) {
							return true;
						}
						const snapshot = await store.getWorkspaceSnapshot({ workspace, now: nowEpoch() }, ctx);
						syncWorkspaceTimer(workspace, store, things, snapshot.attention.checkIntervalSeconds);
						return true;
					},
					() => {
						clearWorkspaceTimer(workspace);
					},
				);

				let botsLive: ReturnType<typeof readBots> | undefined;
				const readBots = () => thingSelf.liveQuery(store.bots.ofWorkspace, { workspace }, { first: 200 });
				const getBotsLive = () => {
					botsLive ??= readBots();
					return botsLive;
				};

				let topicsLive: ReturnType<typeof readTopics> | undefined;
				const readTopics = () => thingSelf.liveQuery(store.topics.ofWorkspace, { workspace }, { first: 100 });
				const getTopicsLive = () => {
					topicsLive ??= readTopics();
					return topicsLive;
				};

				let itemsLive: ReturnType<typeof readItems> | undefined;
				const readItems = () =>
					thingSelf.liveQuery(store.proactiveItems.ofWorkspace, { workspace }, { first: 500 });
				const getItemsLive = () => {
					itemsLive ??= readItems();
					return itemsLive;
				};

				let cardsLive: ReturnType<typeof readCards> | undefined;
				const readCards = () => thingSelf.liveQuery(store.approvalCards.ofWorkspace, { workspace }, { first: 200 });
				const getCardsLive = () => {
					cardsLive ??= readCards();
					return cardsLive;
				};

				let attentionLive: ReturnType<typeof readAttention> | undefined;
				const readAttention = () => thingSelf.liveQuery(store.attention.ofWorkspace, { workspace }, { first: 1 });
				const getAttentionLive = () => {
					attentionLive ??= readAttention();
					return attentionLive;
				};

				let runsLive: ReturnType<typeof readRuns> | undefined;
				const readRuns = () => thingSelf.liveQuery(store.recentRuns.ofWorkspace, { workspace }, { first: 50 });
				const getRunsLive = () => {
					runsLive ??= readRuns();
					return runsLive;
				};

				async function ensureSessionForBot(
					botIdRaw: string,
					ctx: Ctx,
				): Promise<{ sessionId: string; reused: boolean }> {
					await assertNotSessionWorkspace(ctx);
					const botId = validateText(botIdRaw, "botId", { min: 1, max: 80, trim: true });
					await store.ensureSeeded({ workspace, now: nowEpoch() }, ctx);
					const bot = await store.getBot({ workspace, botId }, ctx);
					if (bot === null) throw notFoundError(`Bot not found: ${botId}`);
					if (bot.status === "archived") {
						throw invalid("args", "Cannot bind a session for an archived bot");
					}
					if (bot.boundSessionId !== "") {
						const existingId = bot.boundSessionId as SessionId;
						const valid = sessionAdapter.isSessionValid
							? await sessionAdapter.isSessionValid(existingId, workspace, ctx)
							: true;
						if (valid) {
							return { sessionId: bot.boundSessionId, reused: true };
						}
					}
					const sessionId = await sessionAdapter.createSession({ workspace, bot, caller }, ctx);
					await store.setBoundSession({ workspace, botId, sessionId, now: nowEpoch() }, ctx);
					return { sessionId, reused: false };
				}

				return {
					botCount: () => thingSelf.derive([getBotsLive()], ([{ rows }]) => rows.length),
					bots: () => thingSelf.derive([getBotsLive()], ([{ rows }]) => sortBots(rows)),
					topics: () => thingSelf.derive([getTopicsLive()], ([{ rows }]) => sortTopics(rows)),
					proactiveItems: () => thingSelf.derive([getItemsLive()], ([{ rows }]) => sortProactiveItems(rows)),
					approvalCards: () => thingSelf.derive([getCardsLive()], ([{ rows }]) => sortApprovalCards(rows)),
					attention: () =>
						thingSelf.derive(
							[getAttentionLive()],
							([{ rows }]) => rows[0] ?? buildDefaultAttentionRow(workspace, epochOf(0)),
						),
					recentRuns: () => thingSelf.derive([getRunsLive()], ([{ rows }]) => sortCheckRuns(rows)),
					unreadTotal: () =>
						thingSelf.derive([getBotsLive()], ([{ rows }]) =>
							rows.reduce((sum, bot) => sum + (bot.status === "archived" ? 0 : bot.unreadCount), 0),
						),
					waitingCount: () =>
						thingSelf.derive(
							[getCardsLive()],
							([{ rows }]) => rows.filter((card) => card.status === "waiting").length,
						),

					createBot: async (input, ctx) => {
						await assertNotSessionWorkspace(ctx);
						const name = validateText(input.name, "name", { min: 1, max: 80, trim: true });
						const role = validateText(input.role, "role", { min: 0, max: 80, trim: true });
						const persona =
							input.persona !== undefined
								? validateText(input.persona, "persona", { min: 0, max: 4000, trim: false })
								: "";
						const modelId =
							input.modelId !== undefined
								? validateText(input.modelId, "modelId", { min: 0, max: 200, trim: true })
								: "";
						const color = input.color !== undefined ? validateColor(input.color) : DEFAULT_BOT_COLOR;
						const botId = uuidv7();
						const created = await store.createBot(
							{
								workspace,
								botId,
								baseSlug: slugifyBotName(name),
								name,
								role,
								persona,
								color,
								avatarStyle: input.avatarStyle ?? "custom",
								modelId,
								thinkingTier: input.thinkingTier ?? "",
								status: "active",
								proactivityOverride: input.proactivityOverride ?? "inherit",
								now: nowEpoch(),
							},
							ctx,
						);
						return { botId: created.botId, slug: created.slug };
					},

					updateBot: async (input, ctx) => {
						await assertNotSessionWorkspace(ctx);
						const botId = validateText(input.botId, "botId", { min: 1, max: 80, trim: true });
						const updated = await store.updateBot(
							{
								workspace,
								botId,
								now: nowEpoch(),
								name:
									input.name !== undefined
										? validateText(input.name, "name", { min: 1, max: 80, trim: true })
										: undefined,
								role:
									input.role !== undefined
										? validateText(input.role, "role", { min: 0, max: 80, trim: true })
										: undefined,
								persona:
									input.persona !== undefined
										? validateText(input.persona, "persona", { min: 0, max: 4000, trim: false })
										: undefined,
								modelId:
									input.modelId !== undefined
										? validateText(input.modelId, "modelId", { min: 0, max: 200, trim: true })
										: undefined,
								thinkingTier: input.thinkingTier,
								color: input.color !== undefined ? validateColor(input.color) : undefined,
								avatarStyle: input.avatarStyle,
								proactivityOverride: input.proactivityOverride,
							},
							ctx,
						);
						return { botId: updated.botId };
					},

					setBotStatus: async (input, ctx) => {
						await assertNotSessionWorkspace(ctx);
						const botId = validateText(input.botId, "botId", { min: 1, max: 80, trim: true });
						const updated = await store.setBotStatus(
							{ workspace, botId, status: input.status, now: nowEpoch() },
							ctx,
						);
						return { botId: updated.botId, status: updated.status };
					},

					reorderBots: async (input, ctx) => {
						await assertNotSessionWorkspace(ctx);
						const botIds = input.botIds.map((id) => validateText(id, "botId", { min: 1, max: 80, trim: true }));
						const ordered = await store.reorderBots({ workspace, botIds, now: nowEpoch() }, ctx);
						return { ordered };
					},

					updateTopic: async (input, ctx) => {
						await assertNotSessionWorkspace(ctx);
						const topicId = validateText(input.topicId, "topicId", { min: 1, max: 80, trim: true });
						const updated = await store.updateTopic(
							{
								workspace,
								topicId,
								now: nowEpoch(),
								label:
									input.label !== undefined
										? validateText(input.label, "label", { min: 1, max: 80, trim: true })
										: undefined,
								example:
									input.example !== undefined
										? validateText(input.example, "example", { min: 0, max: 200, trim: true })
										: undefined,
								enabled: input.enabled,
								priority: input.priority,
								sensitivity: input.sensitivity,
							},
							ctx,
						);
						return {
							topicId: updated.topicId,
							enabled: updated.enabled,
							priority: updated.priority,
							sensitivity: updated.sensitivity,
						};
					},

					updateAttention: async (input, ctx) => {
						await assertNotSessionWorkspace(ctx);
						const timezone = input.timezone !== undefined ? validateTimezone(input.timezone) : undefined;
						const enabledSourcesJson =
							input.enabledSourcesJson !== undefined
								? validateEnabledSourcesJson(input.enabledSourcesJson)
								: undefined;
						const checkIntervalSeconds =
							input.checkIntervalSeconds !== undefined
								? validateCheckInterval(input.checkIntervalSeconds)
								: undefined;
						const updated = await store.updateAttention(
							{
								workspace,
								now: nowEpoch(),
								masterEnabled: input.masterEnabled,
								chiefRollupEnabled: input.chiefRollupEnabled,
								maxPingsPerHour: input.maxPingsPerHour,
								quietHoursEnabled: input.quietHoursEnabled,
								quietStartHour: input.quietStartHour,
								quietEndHour: input.quietEndHour,
								timezone,
								enabledSourcesJson,
								checkIntervalSeconds,
							},
							ctx,
						);
						syncWorkspaceTimer(workspace, store, things, updated.checkIntervalSeconds);
						return { updated: true, checkIntervalSeconds: updated.checkIntervalSeconds };
					},

					markBotRead: async (input, ctx) => {
						await assertNotSessionWorkspace(ctx);
						const botId = validateText(input.botId, "botId", { min: 1, max: 80, trim: true });
						const updated = await store.markBotRead({ workspace, botId, now: nowEpoch() }, ctx);
						return { botId: updated.botId, unreadCount: updated.unreadCount, lastReadAt: updated.lastReadAt };
					},

					ensureBotSession: (input, ctx) => ensureSessionForBot(input.botId, ctx),

					sendBotMessage: async (input, ctx) => {
						await assertNotSessionWorkspace(ctx);
						const botId = validateText(input.botId, "botId", { min: 1, max: 80, trim: true });
						const text = validateText(input.text, "text", { min: 1, max: 8000, trim: true });
						const requestId = validateText(input.requestId, "requestId", { min: 1, max: 128, trim: true });

						await store.ensureSeeded({ workspace, now: nowEpoch() }, ctx);
						const bot = await store.getBot({ workspace, botId }, ctx);
						if (bot === null) throw notFoundError(`Bot not found: ${botId}`);
						if (bot.status === "archived") {
							throw invalid("args", "Cannot send message to an archived bot");
						}

						const dedupeKey = `${workspace}:${botId}:${requestId}`;
						const existingSession = sentRequests.get(dedupeKey);
						if (existingSession !== undefined) {
							return { sessionId: existingSession, requestId, duplicate: true };
						}

						const ts = nowEpoch();
						await store.markBotRead({ workspace, botId, now: ts }, ctx);
						const { sessionId } = await ensureSessionForBot(botId, ctx);
						await sessionAdapter.sendMessage(
							{
								workspace,
								botId,
								sessionId: sessionId as SessionId,
								text,
								requestId,
								caller,
							},
							ctx,
						);
						await store.touchBotActivity({ workspace, botId, now: ts }, ctx);
						recordSentRequest(dedupeKey, sessionId);
						return { sessionId, requestId, duplicate: false };
					},

					triggerCheckIn: async (input, ctx) => {
						await assertNotSessionWorkspace(ctx);
						const dryRun = input.dryRun ?? false;
						const includeDemo = input.includeDemo ?? false;
						const overrideNowMs = input.nowMs;
						return runCheckInForWorkspace(
							workspace,
							store,
							things,
							{
								dryRun,
								includeDemo,
								trigger: includeDemo ? "demo" : "manual",
								overrideNowMs,
							},
							ctx,
						);
					},

					submitPingFeedback: async (input, ctx) => {
						await assertNotSessionWorkspace(ctx);
						const itemId = validateText(input.itemId, "itemId", { min: 1, max: 80, trim: true });
						const actor = caller.kind === "person" ? caller.person : caller.kind;
						return store.submitFeedback(
							{
								workspace,
								feedbackId: uuidv7(),
								itemId,
								verdict: input.verdict,
								actor,
								now: nowEpoch(),
							},
							ctx,
						);
					},

					decideApprovalCard: async (input, ctx) => {
						await assertNotSessionWorkspace(ctx);
						const personId = assertHumanCaller(caller);
						const cardId = validateText(input.cardId, "cardId", { min: 1, max: 80, trim: true });
						const editedSubject =
							input.editedSubject !== undefined
								? validateText(input.editedSubject, "editedSubject", { min: 1, max: 400, trim: true })
								: undefined;
						const editedBody =
							input.editedBody !== undefined
								? validateText(input.editedBody, "editedBody", { min: 1, max: 8000, trim: true })
								: undefined;
						const note =
							input.note !== undefined
								? validateText(input.note, "note", { min: 0, max: 500, trim: true })
								: undefined;

						const updated = await store.decideApprovalCard(
							{
								workspace,
								cardId,
								decision: input.decision,
								expectedVersion: input.expectedVersion,
								editedSubject,
								editedBody,
								decidedBy: personId,
								note,
								now: nowEpoch(),
							},
							ctx,
						);

						let executed = false;
						if (updated.status === "approved" || updated.status === "edited") {
							const executor = approvalExecutors[updated.actionKind];
							if (executor !== undefined) {
								const resolvedSubject =
									updated.status === "edited" && updated.editedSubject !== ""
										? updated.editedSubject
										: updated.subject;
								const resolvedBody =
									updated.status === "edited" && updated.editedBody !== "" ? updated.editedBody : updated.body;
								await executor(
									{
										workspace,
										card: updated,
										subject: resolvedSubject,
										body: resolvedBody,
										decidedBy: personId,
									},
									ctx,
								);
								executed = true;
							}
						}

						return {
							cardId: updated.cardId,
							status: updated.status,
							version: updated.version,
							linkedRequestId: updated.linkedRequestId,
							executed,
						};
					},
				};
			},
		});
	});
}

export default createBotsServer();
