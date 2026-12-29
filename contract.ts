// Shared data-only contract for `roambots`: roster views, RPC shapes, ticks, and approval requests.

import {
	admin,
	arr,
	bool,
	editor,
	int,
	method,
	obj,
	oneOf,
	opt,
	participant,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { roamBotsPlugin } from "./plugin.ts";
import { ApprovalCardRow, AttentionRow, BotRow, CheckRunRow, ProactiveItemRow, TopicRow } from "./tables.ts";

/** Roster view identifier (`roambots.roster`). */
export const BotsRosterView = roamBotsPlugin.view("roster");

/** Full workspace app (`roambots.app`). */
export const BotsApp = roamBotsPlugin.app("app");

const BotView = obj({
	workspace: str(),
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
	lastReadAt: int(),
	lastActivityAt: int(),
	createdAt: int(),
	updatedAt: int(),
});

const TopicView = obj({
	workspace: str(),
	topicId: str(),
	label: str(),
	example: str(),
	category: str(),
	enabled: bool(),
	priority: str(),
	sensitivity: int(),
	sortOrder: int(),
	updatedAt: int(),
});

const ProactiveItemView = obj({
	workspace: str(),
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
	createdAt: int(),
});

const ApprovalCardView = obj({
	workspace: str(),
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
	createdAt: int(),
	updatedAt: int(),
});

const AttentionView = obj({
	workspace: str(),
	masterEnabled: bool(),
	chiefRollupEnabled: bool(),
	maxPingsPerHour: int(),
	quietHoursEnabled: bool(),
	quietStartHour: int(),
	quietEndHour: int(),
	timezone: str(),
	enabledSourcesJson: str(),
	checkIntervalSeconds: int(),
	updatedAt: int(),
});

const CheckRunView = obj({
	workspace: str(),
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
	startedAt: int(),
	finishedAt: int(),
});

const CheckInResult = obj({
	runId: str(),
	dryRun: bool(),
	emittedCount: int(),
	rolledUpCount: int(),
	suppressedCount: int(),
	dedupedCount: int(),
	candidatesFound: int(),
	scannedSources: int(),
	dispositions: arr(obj({ title: str(), topicId: str(), disposition: str(), reason: str() })),
});

const ThinkingTier = oneOf("low", "medium", "high", "");
const AvatarStyle = oneOf("chief", "scout", "closer", "writer", "keeper", "custom");
const ProactivityOverride = oneOf("inherit", "on", "off");
const Priority = oneOf("urgent", "normal", "digest");
const BotStatus = oneOf("active", "paused", "archived");

/** Workspace-scoped bot roster kind (`roambots.roster`). */
export const BotsRosterKind = roamBotsPlugin.thing("roster", {
	version: 1,
	make: { atLeast: editor },
	state: {
		botCount: int(),
		bots: arr(BotView),
		topics: arr(TopicView),
		proactiveItems: arr(ProactiveItemView),
		approvalCards: arr(ApprovalCardView),
		attention: AttentionView,
		recentRuns: arr(CheckRunView),
		unreadTotal: int(),
		waitingCount: int(),
	},
	methods: {
		createBot: method(
			obj({
				name: str({ min: 1, max: 80 }),
				role: str({ max: 80 }),
				persona: opt(str({ max: 4000 })),
				modelId: opt(str({ max: 200 })),
				thinkingTier: opt(ThinkingTier),
				color: opt(str({ max: 64 })),
				avatarStyle: opt(AvatarStyle),
				proactivityOverride: opt(ProactivityOverride),
			}),
			obj({ botId: str(), slug: str() }),
		),
		updateBot: method(
			obj({
				botId: str({ min: 1, max: 80 }),
				name: opt(str({ min: 1, max: 80 })),
				role: opt(str({ max: 80 })),
				persona: opt(str({ max: 4000 })),
				modelId: opt(str({ max: 200 })),
				thinkingTier: opt(ThinkingTier),
				color: opt(str({ max: 64 })),
				avatarStyle: opt(AvatarStyle),
				proactivityOverride: opt(ProactivityOverride),
			}),
			obj({ botId: str() }),
		),
		setBotStatus: method(
			obj({ botId: str({ min: 1, max: 80 }), status: BotStatus }),
			obj({ botId: str(), status: str() }),
		),
		reorderBots: method(obj({ botIds: arr(str({ max: 80 }), { max: 200 }) }), obj({ ordered: int() })),
		updateTopic: method(
			obj({
				topicId: str({ min: 1, max: 80 }),
				label: opt(str({ min: 1, max: 80 })),
				example: opt(str({ max: 200 })),
				enabled: opt(bool()),
				priority: opt(Priority),
				sensitivity: opt(int({ min: 1, max: 100 })),
			}),
			obj({ topicId: str(), enabled: bool(), priority: str(), sensitivity: int() }),
		),
		updateAttention: method(
			obj({
				masterEnabled: opt(bool()),
				chiefRollupEnabled: opt(bool()),
				maxPingsPerHour: opt(int({ min: 0, max: 60 })),
				quietHoursEnabled: opt(bool()),
				quietStartHour: opt(int({ min: 0, max: 23 })),
				quietEndHour: opt(int({ min: 0, max: 23 })),
				timezone: opt(str({ max: 64 })),
				enabledSourcesJson: opt(str({ max: 4000 })),
				checkIntervalSeconds: opt(int({ min: 0, max: 86400 })),
			}),
			obj({ updated: bool(), checkIntervalSeconds: int() }),
		),
		markBotRead: method(
			obj({ botId: str({ min: 1, max: 80 }) }),
			obj({ botId: str(), unreadCount: int(), lastReadAt: int() }),
		),
		sendBotMessage: method(
			obj({
				botId: str({ min: 1, max: 80 }),
				text: str({ min: 1, max: 8000 }),
				requestId: str({ min: 1, max: 128 }),
			}),
			obj({ sessionId: str(), requestId: str(), duplicate: bool() }),
		),
		ensureBotSession: method(obj({ botId: str({ min: 1, max: 80 }) }), obj({ sessionId: str(), reused: bool() })),
		triggerCheckIn: method(
			obj({ dryRun: opt(bool()), includeDemo: opt(bool()), nowMs: opt(int({ min: 0 })) }),
			CheckInResult,
		),
		submitPingFeedback: method(
			obj({ itemId: str({ min: 1, max: 80 }), verdict: oneOf("useful", "not_useful") }),
			obj({ feedbackId: str(), previousSensitivity: int(), nextSensitivity: int() }),
		),
		decideApprovalCard: method(
			obj({
				cardId: str({ min: 1, max: 80 }),
				decision: oneOf("approved", "edited", "skipped", "cancelled"),
				expectedVersion: int({ min: 1 }),
				editedSubject: opt(str({ max: 400 })),
				editedBody: opt(str({ max: 8000 })),
				note: opt(str({ max: 500 })),
			}),
			obj({ cardId: str(), status: str(), version: int(), linkedRequestId: str(), executed: bool() }),
		),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: [
				"botCount",
				"bots",
				"topics",
				"proactiveItems",
				"approvalCards",
				"attention",
				"recentRuns",
				"unreadTotal",
				"waitingCount",
			],
			atLeast: viewer,
		},
		interact: {
			label: messages.message("tickInteract"),
			gives: ["read", "sendBotMessage", "markBotRead", "submitPingFeedback", "triggerCheckIn"],
			atLeast: participant,
		},
		approve: {
			label: messages.message("tickApprove"),
			for: "people",
			gives: ["read", "decideApprovalCard"],
			atLeast: participant,
		},
		manage: {
			label: messages.message("tickManage"),
			for: "people",
			gives: [
				"read",
				"createBot",
				"updateBot",
				"setBotStatus",
				"reorderBots",
				"updateTopic",
				"updateAttention",
				"ensureBotSession",
			],
			atLeast: editor,
		},
	},
});

/** Native Pi Roam approval request raised when a card waits for a person. */
export const BotApprovalRequest = roamBotsPlugin.request("approval", {
	version: 1,
	input: obj({ cardId: str({ max: 80 }), title: str({ max: 200 }), body: str({ max: 4000 }) }),
	answer: obj({ allow: bool(), note: opt(str({ max: 500 })) }),
	answeredBy: { atLeast: participant },
	notice: false,
	title: messages.message("approvalTitle"),
	describe: ({ title }) => title,
	waiting: "Waiting for you",
});

export { ApprovalCardRow, AttentionRow, BotRow, CheckRunRow, ProactiveItemRow, TopicRow };
export { admin, editor, participant };
