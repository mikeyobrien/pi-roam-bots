// Durable SQLite tables for `roambots` (`version: 1`) and the local store contract that owns them.

import {
	arr,
	bool,
	EpochMs,
	int,
	method,
	nul,
	obj,
	oneOf,
	opt,
	queries,
	type Static,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { roamBotsPlugin } from "./plugin.ts";

/** A bot as stored. */
export const BotRow = obj({
	workspace: WorkspaceId,
	botId: str(),
	slug: str(),
	name: str(),
	role: str(),
	persona: str(),
	color: str(),
	avatarStyle: str(),
	modelId: str(),
	thinkingTier: str(),
	status: str(),
	boundSessionId: str(),
	proactivityOverride: str(),
	sortOrder: int(),
	unreadCount: int(),
	lastReadAt: EpochMs,
	lastActivityAt: EpochMs,
	createdAt: EpochMs,
	updatedAt: EpochMs,
});
export type BotRow = Static<typeof BotRow>;

/** A topic as stored. */
export const TopicRow = obj({
	workspace: WorkspaceId,
	topicId: str(),
	label: str(),
	example: str(),
	category: str(),
	enabled: bool(),
	priority: str(),
	sensitivity: int(),
	sortOrder: int(),
	updatedAt: EpochMs,
});
export type TopicRow = Static<typeof TopicRow>;

/** A proactive ping item as stored. */
export const ProactiveItemRow = obj({
	workspace: WorkspaceId,
	itemId: str(),
	botId: str(),
	topicId: str(),
	kind: str(),
	title: str(),
	body: str(),
	sourceAdapter: str(),
	sourceRef: str(),
	excerpt: str(),
	dedupeKey: str(),
	priority: str(),
	score: int(),
	rolledUp: bool(),
	readAt: int(),
	traceJson: str(),
	createdAt: EpochMs,
});
export type ProactiveItemRow = Static<typeof ProactiveItemRow>;

/** An approval card as stored. */
export const ApprovalCardRow = obj({
	workspace: WorkspaceId,
	cardId: str(),
	botId: str(),
	itemId: str(),
	linkedRequestId: str(),
	actionKind: str(),
	title: str(),
	targetLabel: str(),
	targetValue: str(),
	subject: str(),
	body: str(),
	diffText: str(),
	status: str(),
	version: int(),
	editedSubject: str(),
	editedBody: str(),
	decidedBy: str(),
	decidedAt: int(),
	decisionNote: str(),
	auditJson: str(),
	createdAt: EpochMs,
	updatedAt: EpochMs,
});
export type ApprovalCardRow = Static<typeof ApprovalCardRow>;

/** A feedback record as stored. */
export const FeedbackRow = obj({
	workspace: WorkspaceId,
	feedbackId: str(),
	itemId: str(),
	botId: str(),
	topicId: str(),
	verdict: str(),
	actor: str(),
	previousSensitivity: int(),
	nextSensitivity: int(),
	createdAt: EpochMs,
});
export type FeedbackRow = Static<typeof FeedbackRow>;

/** Attention settings as stored. */
export const AttentionRow = obj({
	workspace: WorkspaceId,
	masterEnabled: bool(),
	chiefRollupEnabled: bool(),
	maxPingsPerHour: int(),
	quietHoursEnabled: bool(),
	quietStartHour: int(),
	quietEndHour: int(),
	timezone: str(),
	enabledSourcesJson: str(),
	checkIntervalSeconds: int(),
	updatedAt: EpochMs,
});
export type AttentionRow = Static<typeof AttentionRow>;

/** A check-in run audit row as stored. */
export const CheckRunRow = obj({
	workspace: WorkspaceId,
	runId: str(),
	dryRun: bool(),
	trigger: str(),
	scannedSources: int(),
	candidatesFound: int(),
	emittedCount: int(),
	rolledUpCount: int(),
	suppressedCount: int(),
	dedupedCount: int(),
	summaryJson: str(),
	startedAt: EpochMs,
	finishedAt: EpochMs,
});
export type CheckRunRow = Static<typeof CheckRunRow>;

/** Durable bot roster rows. */
export const Bots = roamBotsPlugin.table("bots", {
	version: 1,
	columns: {
		workspace: WorkspaceId,
		botId: str(),
		slug: str(),
		name: str(),
		role: str(),
		persona: str(),
		color: str(),
		avatarStyle: str(),
		modelId: str(),
		thinkingTier: str(),
		status: str(),
		boundSessionId: str(),
		proactivityOverride: str(),
		sortOrder: int(),
		unreadCount: int(),
		lastReadAt: EpochMs,
		lastActivityAt: EpochMs,
		createdAt: EpochMs,
		updatedAt: EpochMs,
	},
	key: ["workspace", "botId"],
	indexes: {
		by_workspace_order: ["workspace", "sortOrder", "botId"],
		by_workspace_slug: ["workspace", "slug"],
	},
});

/** Durable proactivity topic rows. */
export const BotTopics = roamBotsPlugin.table("bot-topics", {
	version: 1,
	columns: {
		workspace: WorkspaceId,
		topicId: str(),
		label: str(),
		example: str(),
		category: str(),
		enabled: bool(),
		priority: str(),
		sensitivity: int(),
		sortOrder: int(),
		updatedAt: EpochMs,
	},
	key: ["workspace", "topicId"],
	indexes: { by_workspace: ["workspace", "sortOrder", "topicId"] },
});

/** Durable proactive ping items. */
export const BotProactiveItems = roamBotsPlugin.table("bot-proactive-items", {
	version: 1,
	columns: {
		workspace: WorkspaceId,
		itemId: str(),
		botId: str(),
		topicId: str(),
		kind: str(),
		title: str(),
		body: str(),
		sourceAdapter: str(),
		sourceRef: str(),
		excerpt: str(),
		dedupeKey: str(),
		priority: str(),
		score: int(),
		rolledUp: bool(),
		readAt: int(),
		traceJson: str(),
		createdAt: EpochMs,
	},
	key: ["workspace", "itemId"],
	indexes: {
		by_bot_created: ["workspace", "botId", "createdAt", "itemId"],
		by_dedupe: ["workspace", "dedupeKey", "itemId"],
		by_rollup: ["workspace", "rolledUp", "createdAt", "itemId"],
	},
});

/** Durable approval cards. */
export const BotApprovalCards = roamBotsPlugin.table("bot-approval-cards", {
	version: 1,
	columns: {
		workspace: WorkspaceId,
		cardId: str(),
		botId: str(),
		itemId: str(),
		linkedRequestId: str(),
		actionKind: str(),
		title: str(),
		targetLabel: str(),
		targetValue: str(),
		subject: str(),
		body: str(),
		diffText: str(),
		status: str(),
		version: int(),
		editedSubject: str(),
		editedBody: str(),
		decidedBy: str(),
		decidedAt: int(),
		decisionNote: str(),
		auditJson: str(),
		createdAt: EpochMs,
		updatedAt: EpochMs,
	},
	key: ["workspace", "cardId"],
	indexes: {
		by_bot_status: ["workspace", "botId", "status", "cardId"],
		by_status: ["workspace", "status", "createdAt", "cardId"],
	},
});

/** Durable feedback records. */
export const BotFeedback = roamBotsPlugin.table("bot-feedback", {
	version: 1,
	columns: {
		workspace: WorkspaceId,
		feedbackId: str(),
		itemId: str(),
		botId: str(),
		topicId: str(),
		verdict: str(),
		actor: str(),
		previousSensitivity: int(),
		nextSensitivity: int(),
		createdAt: EpochMs,
	},
	key: ["workspace", "feedbackId"],
	indexes: { by_bot_topic: ["workspace", "botId", "topicId", "createdAt", "feedbackId"] },
});

/** Durable attention settings. */
export const BotAttentionSettings = roamBotsPlugin.table("bot-attention-settings", {
	version: 1,
	columns: {
		workspace: WorkspaceId,
		masterEnabled: bool(),
		chiefRollupEnabled: bool(),
		maxPingsPerHour: int(),
		quietHoursEnabled: bool(),
		quietStartHour: int(),
		quietEndHour: int(),
		timezone: str(),
		enabledSourcesJson: str(),
		checkIntervalSeconds: int(),
		updatedAt: EpochMs,
	},
	key: ["workspace"],
	indexes: {},
});

/** Durable check-in audit runs. */
export const BotCheckRuns = roamBotsPlugin.table("bot-check-runs", {
	version: 1,
	columns: {
		workspace: WorkspaceId,
		runId: str(),
		dryRun: bool(),
		trigger: str(),
		scannedSources: int(),
		candidatesFound: int(),
		emittedCount: int(),
		rolledUpCount: int(),
		suppressedCount: int(),
		dedupedCount: int(),
		summaryJson: str(),
		startedAt: EpochMs,
		finishedAt: EpochMs,
	},
	key: ["workspace", "runId"],
	indexes: { by_workspace_started: ["workspace", "startedAt", "runId"] },
});

/** Store arguments for seeding one workspace's roster. */
const SeedArgs = obj({ workspace: WorkspaceId, now: EpochMs });

const BotCreateArgs = obj({
	workspace: WorkspaceId,
	botId: str(),
	baseSlug: str(),
	name: str(),
	role: str(),
	persona: str(),
	color: str(),
	avatarStyle: str(),
	modelId: str(),
	thinkingTier: str(),
	status: str(),
	proactivityOverride: str(),
	now: EpochMs,
});

const BotUpdateFields = {
	name: opt(str()),
	role: opt(str()),
	persona: opt(str()),
	color: opt(str()),
	avatarStyle: opt(str()),
	modelId: opt(str()),
	thinkingTier: opt(str()),
	proactivityOverride: opt(str()),
};

const TopicUpdateFields = {
	label: opt(str()),
	example: opt(str()),
	enabled: opt(bool()),
	priority: opt(str()),
	sensitivity: opt(int()),
};

const AttentionUpdateFields = {
	masterEnabled: opt(bool()),
	chiefRollupEnabled: opt(bool()),
	maxPingsPerHour: opt(int()),
	quietHoursEnabled: opt(bool()),
	quietStartHour: opt(int()),
	quietEndHour: opt(int()),
	timezone: opt(str()),
	enabledSourcesJson: opt(str()),
	checkIntervalSeconds: opt(int()),
};

const ProactiveItemInput = obj({
	itemId: str(),
	botId: str(),
	topicId: str(),
	kind: str(),
	title: str(),
	body: str(),
	sourceAdapter: str(),
	sourceRef: str(),
	excerpt: str(),
	dedupeKey: str(),
	priority: str(),
	score: int(),
	rolledUp: bool(),
	traceJson: str(),
	createdAt: EpochMs,
});

const ApprovalCardInput = obj({
	cardId: str(),
	botId: str(),
	itemId: str(),
	linkedRequestId: str(),
	actionKind: str(),
	title: str(),
	targetLabel: str(),
	targetValue: str(),
	subject: str(),
	body: str(),
	diffText: str(),
	createdAt: EpochMs,
	updatedAt: EpochMs,
});

const ApprovalDecisionArgs = obj({
	workspace: WorkspaceId,
	cardId: str(),
	decision: oneOf("approved", "edited", "skipped", "cancelled"),
	expectedVersion: int(),
	editedSubject: opt(str()),
	editedBody: opt(str()),
	decidedBy: str(),
	note: opt(str()),
	now: EpochMs,
});

const FeedbackArgs = obj({
	workspace: WorkspaceId,
	feedbackId: str(),
	itemId: str(),
	verdict: oneOf("useful", "not_useful"),
	actor: str(),
	now: EpochMs,
});

const CheckRunArgs = obj({
	workspace: WorkspaceId,
	runId: str(),
	dryRun: bool(),
	trigger: str(),
	scannedSources: int(),
	candidatesFound: int(),
	emittedCount: int(),
	rolledUpCount: int(),
	suppressedCount: int(),
	dedupedCount: int(),
	summaryJson: str(),
	startedAt: EpochMs,
	finishedAt: EpochMs,
});

/** The plugin's local store: all durable bot state and transactional writes. */
export const BotsStore = roamBotsPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		bots: queries(BotRow, { ofWorkspace: obj({ workspace: WorkspaceId }) }),
		topics: queries(TopicRow, { ofWorkspace: obj({ workspace: WorkspaceId }) }),
		proactiveItems: queries(ProactiveItemRow, { ofWorkspace: obj({ workspace: WorkspaceId }) }),
		approvalCards: queries(ApprovalCardRow, { ofWorkspace: obj({ workspace: WorkspaceId }) }),
		attention: queries(AttentionRow, { ofWorkspace: obj({ workspace: WorkspaceId }) }),
		recentRuns: queries(CheckRunRow, { ofWorkspace: obj({ workspace: WorkspaceId }) }),
		allAttention: queries(AttentionRow, { all: obj({}) }),
		ensureSeeded: method(SeedArgs, bool()),
		createBot: method(BotCreateArgs, BotRow),
		updateBot: method(obj({ workspace: WorkspaceId, botId: str(), now: EpochMs, ...BotUpdateFields }), BotRow),
		setBotStatus: method(
			obj({ workspace: WorkspaceId, botId: str(), status: oneOf("active", "paused", "archived"), now: EpochMs }),
			BotRow,
		),
		reorderBots: method(obj({ workspace: WorkspaceId, botIds: arr(str()), now: EpochMs }), int()),
		updateTopic: method(
			obj({ workspace: WorkspaceId, topicId: str(), now: EpochMs, ...TopicUpdateFields }),
			TopicRow,
		),
		updateAttention: method(obj({ workspace: WorkspaceId, now: EpochMs, ...AttentionUpdateFields }), AttentionRow),
		markBotRead: method(obj({ workspace: WorkspaceId, botId: str(), now: EpochMs }), BotRow),
		touchBotActivity: method(obj({ workspace: WorkspaceId, botId: str(), now: EpochMs }), BotRow),
		setBoundSession: method(obj({ workspace: WorkspaceId, botId: str(), sessionId: str(), now: EpochMs }), BotRow),
		getBot: method(obj({ workspace: WorkspaceId, botId: str() }), union([BotRow, nul()])),
		getCard: method(obj({ workspace: WorkspaceId, cardId: str() }), union([ApprovalCardRow, nul()])),
		getWorkspaceSnapshot: method(
			obj({ workspace: WorkspaceId, now: EpochMs }),
			obj({ bots: arr(BotRow), topics: arr(TopicRow), attention: AttentionRow }),
		),
		getWorkspaceSnapshotReadOnly: method(
			obj({ workspace: WorkspaceId, now: EpochMs }),
			obj({ bots: arr(BotRow), topics: arr(TopicRow), attention: AttentionRow }),
		),
		findRosterWorkspaceBySession: method(obj({ sessionId: str() }), union([WorkspaceId, nul()])),
		listFeedback: method(obj({ workspace: WorkspaceId }), arr(FeedbackRow)),
		appendProactiveItem: method(
			obj({
				workspace: WorkspaceId,
				item: ProactiveItemInput,
				botId: str(),
				rolledUp: bool(),
				incrementUnread: bool(),
				now: EpochMs,
			}),
			nul(),
		),
		createApprovalCard: method(obj({ workspace: WorkspaceId, card: ApprovalCardInput }), ApprovalCardRow),
		decideApprovalCard: method(ApprovalDecisionArgs, ApprovalCardRow),
		submitFeedback: method(
			FeedbackArgs,
			obj({ feedbackId: str(), previousSensitivity: int(), nextSensitivity: int() }),
		),
		recordCheckRun: method(CheckRunArgs, nul()),
		findDuplicate: method(
			obj({ workspace: WorkspaceId, dedupeKey: str(), since: EpochMs }),
			union([ProactiveItemRow, nul()]),
		),
		countRecentEmitted: method(obj({ workspace: WorkspaceId, since: EpochMs }), int()),
		updateCardLinkedRequest: method(
			obj({ workspace: WorkspaceId, cardId: str(), requestId: str(), now: EpochMs }),
			nul(),
		),
	},
});
