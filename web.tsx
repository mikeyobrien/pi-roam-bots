// Web facet for `roambots`: coworker workspace, thingPage, appView, CodingRailSections, SessionParts sidePart, keyboard shortcuts.

import {
	defineFacet,
	type IdOf,
	PI_WORKSPACE,
	type SessionId,
	ThingKindsView,
	Translations,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ModelProvider, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import {
	AddThing,
	type AppProps,
	appView,
	ErrorLine,
	SmartToyIcon,
	type ThingViewProps,
	thingPage,
	useAction,
	useHeld,
	useLinks,
	useMessages,
	useThing,
	useThings,
	useWatch,
	useWorkspace,
	plugin as webPlugin,
} from "@earendil-works/pi-roam/v1/web";
import { type CodingRailSection, CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { useMainConversation, useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { SessionParts, type SidePartProps, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import styles from "./bots.module.css";
import { BotAvatar } from "./components/BotAvatar.tsx";
import { BotRoster } from "./components/BotRoster.tsx";
import { BotThread, type BotThreadProps } from "./components/BotThread.tsx";
import { ControlCenter } from "./components/ControlCenter.tsx";
import { parseSessionConversation } from "./components/session-transcript.ts";
import {
	type ApprovalCardItem,
	type BotItem,
	type ControlCenterTab,
	type DryRunPreview,
	formatUnreadCount,
	type OptimisticChatMessage,
	ROSTER_READ_FIELDS,
	type RosterFilter,
	type RosterHeld,
} from "./components/types.ts";
import { BotsApp, BotsRosterKind, BotsRosterView } from "./contract.ts";
import type {
	ApprovalDecision,
	AvatarStyleValue,
	FeedbackVerdict,
	ProactivityOverrideValue,
	TopicPriorityValue,
} from "./domain.ts";
import { messages } from "./messages.ts";
import { roamBotsPlugin } from "./plugin.ts";

const roamBotsWeb = webPlugin(roamBotsPlugin.name);

/** Compact side-pane token inside coding sessions to jump to workspace bots. */
export const BotsSidePart = roamBotsWeb.sidePart<undefined>("pane");

const BOTS_RAIL_SECTION: CodingRailSection = {
	slot: "body",
	part: roamBotsPlugin.id("rail"),
	title: messages.message("kindTitle"),
	order: 20,
	component: BotsRailSection,
};

export default defineFacet((_host, self) => {
	thingPage(self, BotsRosterKind, {
		title: messages.message("kindTitle"),
		icon: SmartToyIcon,
		views: [
			{
				id: BotsRosterView,
				title: messages.message("viewTitle"),
				area: "main",
				component: BotsThingScreen,
				read: ROSTER_READ_FIELDS,
			},
		],
	});
	appView(self, {
		id: BotsApp,
		title: messages.message("appTitle"),
		icon: SmartToyIcon,
		component: BotsAppScreen,
	});
	self.contribute(CodingRailSections, [BOTS_RAIL_SECTION]);
	self.contribute(SessionParts, [
		sidePart({
			token: BotsSidePart,
			title: messages.message("kindTitle"),
			icon: SmartToyIcon,
			component: BotsSidePane,
			opens: "menu",
			placement: "beside",
			tabs: "one",
		}),
	]);
	self.contribute(Translations, messages.translations);
});

function isEditableTarget(target: EventTarget | null): boolean {
	if (target === null || typeof target !== "object") return false;
	const el = target as HTMLElement;
	const tag = el.tagName?.toUpperCase();
	if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
	if (el.isContentEditable) return true;
	return false;
}

function makeMessageRequestId(): string {
	if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
		return crypto.randomUUID();
	}
	return `msg-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

const MODEL_CHECK_FIELDS = ["complete", "providers"] as const;
const KIND_FIELDS = ["kinds"] as const;
const NO_READ = [] as const;
const AGENT_RUN_FIELDS = ["conversations"] as const;
const SIDE_BOT_FIELDS = ["bots", "waitingCount"] as const;

function BotsThingScreen({ workspace, held }: ThingViewProps<typeof BotsRosterKind, typeof ROSTER_READ_FIELDS>) {
	return <BotsWorkspace workspace={workspace} held={held} />;
}

function BoundBotThread({
	sessionId,
	...threadProps
}: Omit<BotThreadProps, "sessionChat"> & { readonly sessionId: SessionId }) {
	const mainHold = useMainConversation(sessionId);
	const conversation = mainHold.kind === "ready" ? mainHold.main : undefined;
	const agentHold = useSessionAgent(sessionId, AGENT_RUN_FIELDS);
	const convHold = useHeld(
		AgentConversation,
		conversation === undefined ? undefined : { session: sessionId, conversation },
		NO_READ,
	);
	const view = useWatch(convHold.kind === "ready" ? convHold.held.can.read?.view : undefined);

	const sessionChat = useMemo(() => {
		const conversations = agentHold.kind === "ready" ? agentHold.held.data.conversations.rows : undefined;
		const matched =
			conversation !== undefined ? conversations?.find((c) => c.conversation === conversation) : undefined;
		return parseSessionConversation(view, matched?.run ?? null);
	}, [view, agentHold, conversation]);

	return <BotThread {...threadProps} sessionChat={sessionChat} />;
}

function BotsWorkspace({ workspace, held }: { readonly workspace: WorkspaceId; readonly held: RosterHeld }) {
	const links = useLinks();
	const action = useAction(held);

	const modelsHold = useHeld(SessionModels, { workspace, agents: "new" }, MODEL_CHECK_FIELDS);
	const noModelProvider =
		modelsHold.kind === "ready" &&
		modelsHold.held.data.complete === true &&
		modelsHold.held.data.providers.length === 0;
	const wsHold = useWorkspace(noModelProvider ? workspace : undefined, NO_READ);
	const makes = useWatch(wsHold.kind === "ready" ? wsHold.held.can.present?.makes : undefined);
	const kindsHold = useHeld(ThingKindsView, noModelProvider ? {} : undefined, KIND_FIELDS);
	const kindsData = kindsHold.kind === "ready" ? kindsHold.held.data.kinds : undefined;
	const canAddProvider =
		noModelProvider &&
		makes !== undefined &&
		kindsData !== undefined &&
		makes.some((kind) => kindsData[kind]?.implements === ModelProvider.name);
	const [addingProvider, setAddingProvider] = useState(false);

	const { botCount, bots, topics, proactiveItems, approvalCards, attention, recentRuns, unreadTotal, waitingCount } =
		held.data;

	const canInteract = held.can.interact !== undefined;
	const canApprove = held.can.approve !== undefined;
	const canManage = held.can.manage !== undefined;

	const [filter, setFilter] = useState<RosterFilter>("all");
	const [searchQuery, setSearchQuery] = useState("");
	const [selectedBotId, setSelectedBotId] = useState<string | null>(null);
	const [mobileView, setMobileView] = useState<"roster" | "thread">("roster");
	const [controlCenterOpen, setControlCenterOpen] = useState(false);
	const [controlCenterTab, setControlCenterTab] = useState<ControlCenterTab>("topics");
	const [newBotOpen, setNewBotOpen] = useState(false);
	const [openTraceItemId, setOpenTraceItemId] = useState<string | null>(null);
	const [editingCardId, setEditingCardId] = useState<string | null>(null);
	const [isScanning, setIsScanning] = useState(false);
	const [dryRunPreview, setDryRunPreview] = useState<DryRunPreview | null>(null);
	const [feedbackByItem, setFeedbackByItem] = useState<Map<string, FeedbackVerdict>>(() => new Map());
	const [seenDividerByBot, setSeenDividerByBot] = useState<Map<string, string>>(() => new Map());
	const [sendError, setSendError] = useState<string | undefined>(undefined);
	const [optimisticMessages, setOptimisticMessages] = useState<OptimisticChatMessage[]>([]);
	const [approvalErrorByCard, setApprovalErrorByCard] = useState<Map<string, string>>(() => new Map());

	const searchInputRef = useRef<HTMLInputElement | null>(null);

	const nonArchivedBots = useMemo(
		() => [...bots].filter((bot) => bot.status !== "archived").sort((a, b) => a.sortOrder - b.sortOrder),
		[bots],
	);

	const waitingByBot = useMemo(() => {
		const map = new Map<string, number>();
		for (const card of approvalCards) {
			if (card.status !== "waiting") continue;
			map.set(card.botId, (map.get(card.botId) ?? 0) + 1);
		}
		return map;
	}, [approvalCards]);

	const latestSnippetByBot = useMemo(() => {
		const latest = new Map<string, { readonly at: number; readonly text: string }>();
		for (const item of proactiveItems) {
			const prev = latest.get(item.botId);
			if (prev === undefined || item.createdAt >= prev.at) {
				latest.set(item.botId, { at: item.createdAt, text: item.title });
			}
		}
		for (const card of approvalCards) {
			if (card.status !== "waiting") continue;
			const prev = latest.get(card.botId);
			if (prev === undefined || card.updatedAt >= prev.at) {
				latest.set(card.botId, { at: card.updatedAt, text: card.title });
			}
		}
		const result = new Map<string, string>();
		for (const [botId, entry] of latest) {
			result.set(botId, entry.text);
		}
		return result;
	}, [proactiveItems, approvalCards]);

	const filteredBots = useMemo(() => {
		const q = searchQuery.trim().toLowerCase();
		return nonArchivedBots.filter((bot) => {
			if (filter === "unread" && bot.unreadCount <= 0) return false;
			if (filter === "waiting" && (waitingByBot.get(bot.botId) ?? 0) <= 0) return false;
			if (q !== "") {
				const snippet = latestSnippetByBot.get(bot.botId) ?? "";
				const haystack = `${bot.name} ${bot.role} ${snippet}`.toLowerCase();
				if (!haystack.includes(q)) return false;
			}
			return true;
		});
	}, [nonArchivedBots, filter, searchQuery, waitingByBot, latestSnippetByBot]);

	const activeBot: BotItem | null = useMemo(() => {
		if (selectedBotId !== null) {
			const foundInFiltered = filteredBots.find((b) => b.botId === selectedBotId);
			if (foundInFiltered !== undefined) return foundInFiltered;
			const foundInAll = nonArchivedBots.find((b) => b.botId === selectedBotId);
			if (foundInAll !== undefined && filter === "all" && searchQuery.trim() === "") return foundInAll;
		}
		return filteredBots[0] ?? nonArchivedBots[0] ?? null;
	}, [selectedBotId, filteredBots, nonArchivedBots, filter, searchQuery]);

	const activeBotItems = useMemo(() => {
		if (activeBot === null) return [];
		return proactiveItems
			.filter((item) => item.botId === activeBot.botId)
			.sort((a, b) => a.createdAt - b.createdAt || a.itemId.localeCompare(b.itemId));
	}, [activeBot, proactiveItems]);

	const activeBotCards = useMemo(() => {
		if (activeBot === null) return [];
		return approvalCards
			.filter((card) => card.botId === activeBot.botId)
			.sort((a, b) => a.createdAt - b.createdAt || a.cardId.localeCompare(b.cardId));
	}, [activeBot, approvalCards]);

	const firstUnreadItemId = useMemo(() => {
		if (activeBot === null) return null;
		const unreadItem = activeBotItems.find((item) => item.readAt === 0);
		if (unreadItem !== undefined) return unreadItem.itemId;
		const remembered = seenDividerByBot.get(activeBot.botId);
		if (remembered !== undefined && activeBotItems.some((item) => item.itemId === remembered)) {
			return remembered;
		}
		return null;
	}, [activeBot, activeBotItems, seenDividerByBot]);

	const handleSelectBot = useCallback(
		(botId: string) => {
			setSelectedBotId(botId);
			setMobileView("thread");
			setOpenTraceItemId(null);
			setEditingCardId(null);
			setSendError(undefined);

			const targetBot = nonArchivedBots.find((b) => b.botId === botId);
			if (targetBot !== undefined && targetBot.unreadCount > 0) {
				const targetItems = proactiveItems
					.filter((item) => item.botId === botId)
					.sort((a, b) => a.createdAt - b.createdAt || a.itemId.localeCompare(b.itemId));
				const firstUnread = targetItems.find((item) => item.readAt === 0);
				if (firstUnread !== undefined) {
					setSeenDividerByBot((prev) => {
						const next = new Map(prev);
						next.set(botId, firstUnread.itemId);
						return next;
					});
				}
				const interact = held.can.interact;
				if (interact !== undefined) {
					void action.overlap((ctx) => interact.markBotRead({ botId }, ctx));
				}
			}
		},
		[nonArchivedBots, proactiveItems, held.can.interact, action],
	);

	const handleToggleChiefRollup = useCallback(
		(next: boolean) => {
			const manage = held.can.manage;
			if (manage === undefined) return;
			void action.run((ctx) => manage.updateAttention({ chiefRollupEnabled: next }, ctx));
		},
		[held.can.manage, action],
	);

	const handleUpdateAttention = useCallback(
		(patch: {
			readonly masterEnabled?: boolean;
			readonly chiefRollupEnabled?: boolean;
			readonly maxPingsPerHour?: number;
			readonly quietHoursEnabled?: boolean;
			readonly quietStartHour?: number;
			readonly quietEndHour?: number;
			readonly timezone?: string;
			readonly enabledSourcesJson?: string;
		}) => {
			const manage = held.can.manage;
			if (manage === undefined) return;
			void action.run((ctx) => manage.updateAttention(patch, ctx));
		},
		[held.can.manage, action],
	);

	const handleUpdateTopic = useCallback(
		(patch: { readonly topicId: string; readonly enabled?: boolean; readonly priority?: TopicPriorityValue }) => {
			const manage = held.can.manage;
			if (manage === undefined) return;
			void action.run((ctx) => manage.updateTopic(patch, ctx));
		},
		[held.can.manage, action],
	);

	const handleUpdateBotOverride = useCallback(
		(botId: string, proactivityOverride: ProactivityOverrideValue) => {
			const manage = held.can.manage;
			if (manage === undefined) return;
			void action.run((ctx) => manage.updateBot({ botId, proactivityOverride }, ctx));
		},
		[held.can.manage, action],
	);

	const handleCreateBot = useCallback(
		async (input: {
			readonly name: string;
			readonly role: string;
			readonly persona: string;
			readonly avatarStyle: AvatarStyleValue;
			readonly color?: string;
		}): Promise<boolean> => {
			const manage = held.can.manage;
			if (manage === undefined) return false;
			const result = await action.run((ctx) =>
				manage.createBot(
					{
						name: input.name,
						role: input.role,
						persona: input.persona,
						avatarStyle: input.avatarStyle,
						color: input.color,
					},
					ctx,
				),
			);
			if (result.kind === "done") {
				setNewBotOpen(false);
				setSelectedBotId(result.value.botId);
				return true;
			}
			return false;
		},
		[held.can.manage, action],
	);

	const handleTogglePause = useCallback(
		(bot: BotItem) => {
			const manage = held.can.manage;
			if (manage === undefined) return;
			const nextStatus = bot.status === "paused" ? "active" : "paused";
			void action.run((ctx) => manage.setBotStatus({ botId: bot.botId, status: nextStatus }, ctx));
		},
		[held.can.manage, action],
	);

	const handleBindSession = useCallback(
		(botId: string) => {
			const manage = held.can.manage;
			if (manage === undefined) return;
			void action.run((ctx) => manage.ensureBotSession({ botId }, ctx));
		},
		[held.can.manage, action],
	);

	const handleFeedback = useCallback(
		(itemId: string, verdict: FeedbackVerdict) => {
			const interact = held.can.interact;
			if (interact === undefined) return;
			void action
				.overlap((ctx) => interact.submitPingFeedback({ itemId, verdict }, ctx))
				.then((result) => {
					if (result.kind === "done") {
						setFeedbackByItem((prev) => {
							const next = new Map(prev);
							next.set(itemId, verdict);
							return next;
						});
					}
				});
		},
		[held.can.interact, action],
	);

	const handleDecideCard = useCallback(
		async (
			card: ApprovalCardItem,
			decision: ApprovalDecision,
			edits?: { readonly editedSubject?: string; readonly editedBody?: string },
		) => {
			const approve = held.can.approve;
			if (approve === undefined) return;
			setApprovalErrorByCard((prev) => {
				if (!prev.has(card.cardId)) return prev;
				const next = new Map(prev);
				next.delete(card.cardId);
				return next;
			});
			const result = await action.run((ctx) =>
				approve.decideApprovalCard(
					{
						cardId: card.cardId,
						decision,
						expectedVersion: card.version,
						editedSubject: edits?.editedSubject,
						editedBody: edits?.editedBody,
					},
					ctx,
				),
			);
			if (result.kind === "done") {
				if (editingCardId === card.cardId) setEditingCardId(null);
			} else if (result.kind === "failed") {
				setApprovalErrorByCard((prev) => {
					const next = new Map(prev);
					next.set(card.cardId, result.error);
					return next;
				});
			}
		},
		[held.can.approve, action, editingCardId],
	);

	const handleSendMessage = useCallback(
		async (botId: string, text: string): Promise<boolean> => {
			const interact = held.can.interact;
			if (interact === undefined) return false;
			setSendError(undefined);
			const requestId = makeMessageRequestId();
			const createdAt = Date.now();
			setOptimisticMessages((prev) => [
				...prev.filter((m) => !(m.botId === botId && m.status === "failed" && m.text.trim() === text.trim())),
				{ requestId, botId, text, createdAt, status: "sending" },
			]);
			const result = await action.run((ctx) => interact.sendBotMessage({ botId, text, requestId }, ctx));
			if (result.kind === "done") {
				setOptimisticMessages((prev) =>
					prev.map((m) => (m.requestId === requestId ? { ...m, status: "sent" } : m)),
				);
				setSeenDividerByBot((prev) => {
					if (!prev.has(botId)) return prev;
					const next = new Map(prev);
					next.delete(botId);
					return next;
				});
				return true;
			}
			if (result.kind === "failed") {
				setOptimisticMessages((prev) =>
					prev.map((m) => (m.requestId === requestId ? { ...m, status: "failed", error: result.error } : m)),
				);
				setSendError(result.error);
			}
			return false;
		},
		[held.can.interact, action],
	);

	const handleRunDryRun = useCallback(() => {
		const interact = held.can.interact;
		if (interact === undefined) return;
		setIsScanning(true);
		void action
			.run((ctx) => interact.triggerCheckIn({ dryRun: true }, ctx))
			.then((result) => {
				setIsScanning(false);
				if (result.kind === "done") {
					setDryRunPreview({
						runId: result.value.runId,
						emittedCount: result.value.emittedCount,
						rolledUpCount: result.value.rolledUpCount,
						suppressedCount: result.value.suppressedCount,
						dedupedCount: result.value.dedupedCount,
						candidatesFound: result.value.candidatesFound,
						scannedSources: result.value.scannedSources,
					});
				}
			});
	}, [held.can.interact, action]);

	const handleRunDemoCheckIn = useCallback(() => {
		const interact = held.can.interact;
		if (interact === undefined) return;
		setIsScanning(true);
		void action
			.run((ctx) => interact.triggerCheckIn({ dryRun: false, includeDemo: true }, ctx))
			.then((result) => {
				setIsScanning(false);
				if (result.kind === "done") {
					setDryRunPreview({
						runId: result.value.runId,
						emittedCount: result.value.emittedCount,
						rolledUpCount: result.value.rolledUpCount,
						suppressedCount: result.value.suppressedCount,
						dedupedCount: result.value.dedupedCount,
						candidatesFound: result.value.candidatesFound,
						scannedSources: result.value.scannedSources,
					});
				}
			});
	}, [held.can.interact, action]);

	const handleOpenSession = useCallback(
		(sessionId: string) => {
			links.open({ kind: "workspace", workspace: sessionId as WorkspaceId });
		},
		[links],
	);

	// Keyboard shortcuts: Cmd/Ctrl+K (focus search), J/K (roster nav), A/S (approve/skip), Esc (dismiss).
	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			const key = event.key.toLowerCase();

			if ((event.metaKey || event.ctrlKey) && key === "k") {
				event.preventDefault();
				setMobileView("roster");
				searchInputRef.current?.focus();
				return;
			}

			if (event.key === "Escape") {
				if (openTraceItemId !== null) {
					event.preventDefault();
					setOpenTraceItemId(null);
					return;
				}
				if (editingCardId !== null) {
					event.preventDefault();
					setEditingCardId(null);
					return;
				}
				if (newBotOpen) {
					event.preventDefault();
					setNewBotOpen(false);
					return;
				}
				if (controlCenterOpen) {
					event.preventDefault();
					setControlCenterOpen(false);
					return;
				}
				return;
			}

			if (event.metaKey || event.ctrlKey || event.altKey) return;
			if (isEditableTarget(event.target)) return;

			if ((key === "j" || key === "k") && filteredBots.length > 0) {
				event.preventDefault();
				const currentIndex = filteredBots.findIndex((bot) => bot.botId === activeBot?.botId);
				const delta = key === "j" ? 1 : -1;
				const nextIndex =
					currentIndex === -1 ? 0 : (currentIndex + delta + filteredBots.length) % filteredBots.length;
				const nextBot = filteredBots[nextIndex];
				if (nextBot !== undefined) {
					handleSelectBot(nextBot.botId);
				}
				return;
			}

			if ((key === "a" || key === "s") && canApprove && editingCardId === null) {
				const waitingCard = activeBotCards.find((card) => card.status === "waiting");
				if (waitingCard !== undefined) {
					event.preventDefault();
					void handleDecideCard(waitingCard, key === "a" ? "approved" : "skipped");
				}
			}
		};

		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [
		openTraceItemId,
		editingCardId,
		newBotOpen,
		controlCenterOpen,
		filteredBots,
		activeBot,
		canApprove,
		activeBotCards,
		handleSelectBot,
		handleDecideCard,
	]);

	return (
		<div
			className={`${styles.workspace} ${controlCenterOpen ? styles.workspaceWithDrawer : ""}`}
			data-roambots-workspace=""
			data-mobile-view={mobileView}
			data-roambots-count={botCount}
		>
			<BotRoster
				bots={filteredBots}
				botCount={botCount}
				selectedBotId={activeBot?.botId ?? null}
				filter={filter}
				searchQuery={searchQuery}
				searchInputRef={searchInputRef}
				unreadTotal={unreadTotal}
				waitingCount={waitingCount}
				waitingByBot={waitingByBot}
				latestSnippetByBot={latestSnippetByBot}
				chiefRollupEnabled={attention.chiefRollupEnabled}
				isScanning={isScanning}
				canManage={canManage}
				newBotOpen={newBotOpen}
				pending={action.pending}
				error={action.error && action.error !== sendError ? action.error : undefined}
				onSelectBot={handleSelectBot}
				onFilterChange={setFilter}
				onSearchChange={setSearchQuery}
				onToggleChiefRollup={handleToggleChiefRollup}
				onOpenControlCenter={() => setControlCenterOpen((prev) => !prev)}
				onToggleNewBot={setNewBotOpen}
				onCreateBot={handleCreateBot}
			/>

			{activeBot !== null && activeBot.boundSessionId !== "" ? (
				<BoundBotThread
					sessionId={activeBot.boundSessionId as SessionId}
					bot={activeBot}
					items={activeBotItems}
					cards={activeBotCards}
					optimisticMessages={optimisticMessages}
					noModelProvider={noModelProvider}
					firstUnreadItemId={firstUnreadItemId}
					openTraceItemId={openTraceItemId}
					editingCardId={editingCardId}
					feedbackByItem={feedbackByItem}
					isScanning={isScanning}
					canInteract={canInteract}
					canApprove={canApprove}
					canManage={canManage}
					controlCenterOpen={controlCenterOpen}
					pending={action.pending}
					sendError={sendError}
					approvalErrorByCard={approvalErrorByCard}
					onBack={() => setMobileView("roster")}
					onTogglePause={handleTogglePause}
					onBindSession={handleBindSession}
					onOpenSession={handleOpenSession}
					onAddProvider={canAddProvider ? () => setAddingProvider(true) : undefined}
					onToggleControlCenter={() => setControlCenterOpen((prev) => !prev)}
					onFeedback={handleFeedback}
					onToggleTrace={setOpenTraceItemId}
					onStartEditCard={setEditingCardId}
					onCancelEditCard={() => setEditingCardId(null)}
					onDecideCard={handleDecideCard}
					onSendMessage={handleSendMessage}
					onRunDemoCheckIn={handleRunDemoCheckIn}
				/>
			) : (
				<BotThread
					bot={activeBot}
					items={activeBotItems}
					cards={activeBotCards}
					optimisticMessages={optimisticMessages}
					noModelProvider={noModelProvider}
					firstUnreadItemId={firstUnreadItemId}
					openTraceItemId={openTraceItemId}
					editingCardId={editingCardId}
					feedbackByItem={feedbackByItem}
					isScanning={isScanning}
					canInteract={canInteract}
					canApprove={canApprove}
					canManage={canManage}
					controlCenterOpen={controlCenterOpen}
					pending={action.pending}
					sendError={sendError}
					approvalErrorByCard={approvalErrorByCard}
					onBack={() => setMobileView("roster")}
					onTogglePause={handleTogglePause}
					onBindSession={handleBindSession}
					onOpenSession={handleOpenSession}
					onAddProvider={canAddProvider ? () => setAddingProvider(true) : undefined}
					onToggleControlCenter={() => setControlCenterOpen((prev) => !prev)}
					onFeedback={handleFeedback}
					onToggleTrace={setOpenTraceItemId}
					onStartEditCard={setEditingCardId}
					onCancelEditCard={() => setEditingCardId(null)}
					onDecideCard={handleDecideCard}
					onSendMessage={handleSendMessage}
					onRunDemoCheckIn={handleRunDemoCheckIn}
				/>
			)}

			{addingProvider ? (
				<AddThing
					kind={ModelProvider}
					workspace={workspace}
					onAdded={() => setAddingProvider(false)}
					onClose={() => setAddingProvider(false)}
				/>
			) : null}

			<ControlCenter
				open={controlCenterOpen}
				activeTab={controlCenterTab}
				attention={attention}
				topics={topics}
				bots={bots}
				recentRuns={recentRuns}
				dryRunPreview={dryRunPreview}
				canManage={canManage}
				canInteract={canInteract}
				pending={action.pending}
				error={action.error && action.error !== sendError ? action.error : undefined}
				onClose={() => setControlCenterOpen(false)}
				onTabChange={setControlCenterTab}
				onUpdateAttention={handleUpdateAttention}
				onUpdateTopic={handleUpdateTopic}
				onUpdateBotOverride={handleUpdateBotOverride}
				onRunDryRun={handleRunDryRun}
				onRunDemoCheckIn={handleRunDemoCheckIn}
			/>
		</div>
	);
}

function BotsThingLoader({
	workspace,
	thing,
}: {
	readonly workspace: WorkspaceId;
	readonly thing: IdOf<typeof BotsRosterKind>;
}) {
	const hold = useThing(BotsRosterKind, workspace, thing, ROSTER_READ_FIELDS);
	const { t } = useMessages(messages);
	if (hold.kind === "loading") {
		return <div className={styles.emptyState}>{t("kindTitle")}</div>;
	}
	if (hold.kind === "failed") {
		return <ErrorLine text={hold.error} />;
	}
	if (hold.kind === "unavailable") {
		return <div className={styles.emptyState}>{hold.why ?? t("emptyRoster")}</div>;
	}
	return <BotsWorkspace workspace={workspace} held={hold.held} />;
}

function BotsAppScreen({ root, path, focus }: AppProps<undefined>) {
	const { t } = useMessages(messages);
	const workspace: WorkspaceId =
		focus !== null && "workspace" in focus
			? focus.workspace
			: (root ?? path[path.length - 1]?.workspace ?? PI_WORKSPACE);

	const things = useThings(workspace, { kind: BotsRosterKind });
	const focusedThing =
		focus !== null && focus.kind === "thing" ? (focus.thing as IdOf<typeof BotsRosterKind>) : undefined;

	if (things.kind === "loading") {
		return <div className={styles.emptyState}>{t("kindTitle")}</div>;
	}
	if (things.kind === "failed") {
		return <ErrorLine text={things.error} />;
	}
	if (things.kind === "unavailable") {
		return <div className={styles.emptyState}>{things.why ?? t("emptyRoster")}</div>;
	}

	if (focusedThing !== undefined) {
		const matched = things.rows.find((row) => row.thing === focusedThing);
		const targetWorkspace = matched?.from ?? workspace;
		return <BotsThingLoader workspace={targetWorkspace} thing={focusedThing} />;
	}

	// Prefer an inherited parent roster workspace if present so child session workspaces never seed duplicates.
	const firstRoster = things.rows.find((row) => row.from !== null) ?? things.rows[0];
	if (firstRoster === undefined) {
		return <div className={styles.emptyState}>{t("emptyRoster")}</div>;
	}
	const targetWorkspace = firstRoster.from ?? workspace;
	return <BotsThingLoader workspace={targetWorkspace} thing={firstRoster.thing as IdOf<typeof BotsRosterKind>} />;
}

function BotsRailBadge({
	workspace,
	thing,
}: {
	readonly workspace: WorkspaceId;
	readonly thing: IdOf<typeof BotsRosterKind>;
}) {
	const hold = useThing(BotsRosterKind, workspace, thing, ["unreadTotal", "waitingCount"]);
	if (hold.kind !== "ready") return null;
	const { unreadTotal, waitingCount } = hold.held.data;
	return (
		<span className={styles.botRowBadges}>
			{waitingCount > 0 ? <span className={styles.waitingBadge}>{waitingCount}</span> : null}
			{unreadTotal > 0 ? <span className={styles.countBadge}>{formatUnreadCount(unreadTotal)}</span> : null}
		</span>
	);
}

function BotsRailSection({ root }: { readonly root: WorkspaceId }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const things = useThings(root, { kind: BotsRosterKind });
	if (things.kind !== "ready") return null;
	const firstRoster = things.rows[0];
	if (firstRoster === undefined) return null;

	const targetWorkspace = firstRoster.from ?? root;
	const target = { kind: "thing" as const, workspace: targetWorkspace, thing: firstRoster.thing };
	const href = links.href(target, { kind: "app", app: BotsApp });

	return (
		<div className={styles.railSection} data-roambots-rail="">
			<a
				className={styles.railRowLink}
				href={href}
				onClick={(event) => {
					event.preventDefault();
					links.open(target, { kind: "app", app: BotsApp });
				}}
			>
				<span className={styles.railRowLead}>
					<SmartToyIcon />
					<span>{t("openRoster")}</span>
				</span>
				<BotsRailBadge workspace={targetWorkspace} thing={firstRoster.thing as IdOf<typeof BotsRosterKind>} />
			</a>
		</div>
	);
}

function BotsSidePaneCard({
	rosterWorkspace,
	thing,
	session,
}: {
	readonly rosterWorkspace: WorkspaceId;
	readonly thing: IdOf<typeof BotsRosterKind>;
	readonly session: SessionId;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const hold = useThing(BotsRosterKind, rosterWorkspace, thing, SIDE_BOT_FIELDS);
	const matchedBot =
		hold.kind === "ready" ? hold.held.data.bots.find((bot) => bot.boundSessionId === session) : undefined;
	const waitingCount = hold.kind === "ready" ? hold.held.data.waitingCount : 0;

	return (
		<>
			{matchedBot !== undefined ? (
				<div className={styles.sideBotCard} data-roambots-side-bot={matchedBot.botId}>
					<BotAvatar
						name={matchedBot.name}
						color={matchedBot.color}
						avatarStyle={matchedBot.avatarStyle}
						state={matchedBot.status === "paused" ? "paused" : waitingCount > 0 ? "waiting" : "idle"}
						unreadCount={matchedBot.unreadCount}
						size={36}
					/>
					<div className={styles.sideBotMeta}>
						<span className={styles.botRowName}>{matchedBot.name}</span>
						{matchedBot.role !== "" ? <span className={styles.topicExample}>{matchedBot.role}</span> : null}
					</div>
				</div>
			) : null}
			<button
				type="button"
				className={`${styles.button} ${styles.buttonPrimary}`}
				data-roambots-open-parent={rosterWorkspace}
				onClick={() =>
					links.open({ kind: "thing", workspace: rosterWorkspace, thing }, { kind: "app", app: BotsApp })
				}
			>
				{t("openBots")}
			</button>
		</>
	);
}

function BotsSidePane({ session }: SidePartProps<undefined>) {
	const { t } = useMessages(messages);
	const things = useThings(session, { kind: BotsRosterKind });
	const rosterRow =
		things.kind === "ready" ? (things.rows.find((row) => row.from !== null) ?? things.rows[0]) : undefined;
	const rosterWorkspace = rosterRow !== undefined ? (rosterRow.from ?? session) : undefined;

	return (
		<section className={styles.sidePane} data-roambots-side-pane="">
			<h3 className={styles.rosterTitle}>
				<SmartToyIcon />
				<span>{t("sidePaneHint")}</span>
			</h3>
			{rosterRow !== undefined && rosterWorkspace !== undefined ? (
				<BotsSidePaneCard
					rosterWorkspace={rosterWorkspace}
					thing={rosterRow.thing as IdOf<typeof BotsRosterKind>}
					session={session}
				/>
			) : (
				<span className={styles.topicExample}>{t("railEmpty")}</span>
			)}
		</section>
	);
}
