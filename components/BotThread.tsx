// Active bot thread view: header, chronological chat + proactive pings + Approval Cards, live status, honest error/no-model notice, composer.

import {
	ArrowBackIcon,
	CloseIcon,
	ErrorLine,
	LinkIcon,
	SettingsIcon,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useMemo, useRef, useState } from "react";
import styles from "../bots.module.css";
import type { ApprovalDecision, FeedbackVerdict } from "../domain.ts";
import { messages } from "../messages.ts";
import { ApprovalCard } from "./ApprovalCard.tsx";
import { BotAvatar } from "./BotAvatar.tsx";
import { deriveAvatarState } from "./BotRoster.tsx";
import { reconcileOptimisticMessages } from "./session-transcript.ts";
import {
	type ApprovalCardItem,
	type BotItem,
	formatCompactTime,
	type OptimisticChatMessage,
	type ProactiveItem,
	parseTraceJson,
	type SessionChatMessage,
	type SessionChatState,
} from "./types.ts";

export interface BotThreadProps {
	readonly bot: BotItem | null;
	readonly items: readonly ProactiveItem[];
	readonly cards: readonly ApprovalCardItem[];
	readonly sessionChat?: SessionChatState | undefined;
	readonly optimisticMessages?: readonly OptimisticChatMessage[] | undefined;
	readonly noModelProvider?: boolean | undefined;
	readonly firstUnreadItemId: string | null;
	readonly openTraceItemId: string | null;
	readonly editingCardId: string | null;
	readonly feedbackByItem: ReadonlyMap<string, FeedbackVerdict>;
	readonly isScanning: boolean;
	readonly canInteract: boolean;
	readonly canApprove: boolean;
	readonly canManage: boolean;
	readonly controlCenterOpen: boolean;
	readonly pending: boolean;
	readonly sendError?: string | undefined;
	readonly approvalErrorByCard: ReadonlyMap<string, string>;
	readonly onBack: () => void;
	readonly onTogglePause: (bot: BotItem) => void;
	readonly onBindSession: (botId: string) => void;
	readonly onOpenSession?: (sessionId: string) => void;
	readonly onAddProvider?: (() => void) | undefined;
	readonly onToggleControlCenter: () => void;
	readonly onFeedback: (itemId: string, verdict: FeedbackVerdict) => void;
	readonly onToggleTrace: (itemId: string | null) => void;
	readonly onStartEditCard: (cardId: string) => void;
	readonly onCancelEditCard: () => void;
	readonly onDecideCard: (
		card: ApprovalCardItem,
		decision: ApprovalDecision,
		edits?: { readonly editedSubject?: string; readonly editedBody?: string },
	) => Promise<void>;
	readonly onSendMessage: (botId: string, text: string) => Promise<boolean>;
	readonly onRunDemoCheckIn?: () => void;
}

type TimelineEntry =
	| {
			readonly kind: "proactive";
			readonly id: string;
			readonly at: number;
			readonly order: number;
			readonly item: ProactiveItem;
	  }
	| {
			readonly kind: "card";
			readonly id: string;
			readonly at: number;
			readonly order: number;
			readonly card: ApprovalCardItem;
	  }
	| {
			readonly kind: "chat";
			readonly id: string;
			readonly at: number;
			readonly order: number;
			readonly message: SessionChatMessage;
	  };

export function BotThread({
	bot,
	items,
	cards,
	sessionChat,
	optimisticMessages,
	noModelProvider = false,
	firstUnreadItemId,
	openTraceItemId,
	editingCardId,
	feedbackByItem,
	isScanning,
	canInteract,
	canApprove,
	canManage,
	controlCenterOpen,
	pending,
	sendError,
	approvalErrorByCard,
	onBack,
	onTogglePause,
	onBindSession,
	onOpenSession,
	onAddProvider,
	onToggleControlCenter,
	onFeedback,
	onToggleTrace,
	onStartEditCard,
	onCancelEditCard,
	onDecideCard,
	onSendMessage,
	onRunDemoCheckIn,
}: BotThreadProps) {
	const { t } = useMessages(messages);
	const [draftMessage, setDraftMessage] = useState("");
	const threadBodyRef = useRef<HTMLDivElement | null>(null);
	const lastScrollCountRef = useRef<number>(0);
	const lastBotIdRef = useRef<string | null>(null);

	const { cardsByItemId, standaloneCards } = useMemo(() => {
		const itemIds = new Set(items.map((item) => item.itemId));
		const grouped = new Map<string, ApprovalCardItem[]>();
		const standalone: ApprovalCardItem[] = [];
		for (const card of cards) {
			if (card.itemId !== "" && itemIds.has(card.itemId)) {
				const bucket = grouped.get(card.itemId) ?? [];
				bucket.push(card);
				grouped.set(card.itemId, bucket);
			} else {
				standalone.push(card);
			}
		}
		return { cardsByItemId: grouped, standaloneCards: standalone };
	}, [items, cards]);

	const chatMessages = useMemo(() => {
		const fromSession = sessionChat?.messages ?? [];
		const pendingList = bot !== null ? (optimisticMessages ?? []).filter((m) => m.botId === bot.botId) : [];
		const unmatched = reconcileOptimisticMessages(pendingList, fromSession);
		return [...fromSession, ...unmatched];
	}, [sessionChat?.messages, optimisticMessages, bot]);

	const timeline = useMemo<readonly TimelineEntry[]>(() => {
		const entries: TimelineEntry[] = [];
		let maxSeenAt = 0;
		for (const item of items) {
			if (item.createdAt > maxSeenAt) maxSeenAt = item.createdAt;
		}
		for (const card of standaloneCards) {
			if (card.createdAt > maxSeenAt) maxSeenAt = card.createdAt;
		}
		for (const msg of chatMessages) {
			if (msg.createdAt > maxSeenAt) maxSeenAt = msg.createdAt;
		}

		let seq = 0;
		for (const card of standaloneCards) {
			entries.push({ kind: "card", id: `card-${card.cardId}`, at: card.createdAt, order: seq++, card });
		}
		for (const item of items) {
			entries.push({ kind: "proactive", id: `item-${item.itemId}`, at: item.createdAt, order: seq++, item });
		}
		for (const message of chatMessages) {
			const effectiveAt = message.createdAt > 0 ? message.createdAt : maxSeenAt + seq + 1;
			entries.push({ kind: "chat", id: `chat-${message.id}`, at: effectiveAt, order: seq++, message });
		}
		entries.sort((a, b) => a.at - b.at || a.order - b.order);
		return entries;
	}, [items, standaloneCards, chatMessages]);

	const isRunning = sessionChat?.isRunning === true;
	const streamingText = sessionChat?.streamingText ?? "";
	const runFailure = sessionChat?.runFailure ?? null;
	const runStopped = sessionChat?.runStopped === true;
	const scrollSignal = timeline.length + (isRunning ? 1 : 0) + (streamingText !== "" ? 1 : 0);

	useEffect(() => {
		const el = threadBodyRef.current;
		if (el === null) return;
		const currentBotId = bot?.botId ?? null;
		const switchedBot = currentBotId !== lastBotIdRef.current;
		const grew = scrollSignal > lastScrollCountRef.current;
		if (switchedBot || grew) {
			el.scrollTop = el.scrollHeight;
		}
		lastBotIdRef.current = currentBotId;
		lastScrollCountRef.current = scrollSignal;
	}, [bot?.botId, scrollSignal]);

	if (bot === null) {
		return (
			<section className={styles.threadPane} data-roambots-thread="">
				<div className={styles.emptyState}>{t("emptyRoster")}</div>
			</section>
		);
	}

	const waitingCount = cards.filter((card) => card.status === "waiting").length;
	const avatarState = deriveAvatarState(bot, waitingCount, isScanning || isRunning);

	const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const text = draftMessage.trim();
		if (text === "") return;
		const ok = await onSendMessage(bot.botId, text);
		if (ok) setDraftMessage("");
	};

	const modelLabel = [bot.modelId, bot.thinkingTier].filter((part) => part !== "").join(" · ");

	return (
		<section className={styles.threadPane} data-roambots-thread={bot.botId}>
			<header className={styles.threadHeader}>
				<div className={styles.threadIdentity}>
					<button
						type="button"
						className={`${styles.iconButton} ${styles.mobileBackButton}`}
						onClick={onBack}
						aria-label={t("back")}
					>
						<ArrowBackIcon />
					</button>
					<BotAvatar
						name={bot.name}
						color={bot.color}
						avatarStyle={bot.avatarStyle}
						state={avatarState}
						unreadCount={bot.unreadCount}
						size={36}
					/>
					<div className={styles.threadIdentityText}>
						<div className={styles.threadBotNameRow}>
							<h2 className={styles.threadBotName}>{bot.name}</h2>
							{bot.role !== "" ? <span className={styles.threadBotRole}>{bot.role}</span> : null}
							{modelLabel !== "" ? <span className={styles.neutralBadge}>{modelLabel}</span> : null}
							{bot.status === "paused" ? <span className={styles.neutralBadge}>{t("pausedBadge")}</span> : null}
						</div>
					</div>
				</div>

				<div className={styles.threadHeaderActions}>
					{bot.boundSessionId !== "" ? (
						<button
							type="button"
							className={`${styles.button} ${styles.buttonSmall}`}
							onClick={() => onOpenSession?.(bot.boundSessionId)}
							disabled={onOpenSession === undefined}
							data-session-link={bot.boundSessionId}
						>
							<LinkIcon />
							<span>{t("sessionBound")}</span>
						</button>
					) : canManage ? (
						<button
							type="button"
							className={`${styles.button} ${styles.buttonSmall}`}
							onClick={() => onBindSession(bot.botId)}
							disabled={pending}
						>
							<LinkIcon />
							<span>{t("bindSession")}</span>
						</button>
					) : null}

					{canManage ? (
						<button
							type="button"
							className={`${styles.button} ${styles.buttonSmall}`}
							onClick={() => onTogglePause(bot)}
							disabled={pending}
						>
							{bot.status === "paused" ? t("resume") : t("pause")}
						</button>
					) : null}

					<button
						type="button"
						className={`${controlCenterOpen ? `${styles.iconButton} ${styles.buttonActive}` : `${styles.button} ${styles.buttonSmall}`}`}
						onClick={onToggleControlCenter}
						aria-expanded={controlCenterOpen}
						aria-label={t("controlCenter")}
						title={t("controlCenter")}
					>
						<SettingsIcon />
						{controlCenterOpen ? null : <span>{t("controlCenter")}</span>}
					</button>
				</div>
			</header>

			<div ref={threadBodyRef} className={styles.threadBody} data-roambots-thread-body="">
				{timeline.length === 0 && !isRunning ? (
					<div className={styles.emptyThreadCard}>
						<BotAvatar
							name={bot.name}
							color={bot.color}
							avatarStyle={bot.avatarStyle}
							state={avatarState}
							unreadCount={bot.unreadCount}
							size={56}
						/>
						<h3 className={styles.emptyThreadName}>{bot.name}</h3>
						{bot.role !== "" ? <span className={styles.emptyThreadRole}>{bot.role}</span> : null}
						<span className={styles.emptyThreadRole}>{t("noPings")}</span>
						{canInteract && onRunDemoCheckIn !== undefined ? (
							<button
								type="button"
								className={`${styles.button} ${styles.buttonPrimary}`}
								onClick={onRunDemoCheckIn}
								disabled={pending}
							>
								{t("loadDemo")}
							</button>
						) : null}
					</div>
				) : (
					timeline.map((entry) => {
						if (entry.kind === "card") {
							const { card } = entry;
							return (
								<ApprovalCard
									key={entry.id}
									card={card}
									canApprove={canApprove}
									busy={pending}
									editing={editingCardId === card.cardId}
									error={approvalErrorByCard.get(card.cardId)}
									onStartEdit={onStartEditCard}
									onCancelEdit={onCancelEditCard}
									onDecide={onDecideCard}
								/>
							);
						}

						if (entry.kind === "chat") {
							const { message } = entry;
							if (message.role === "user") {
								return (
									<div
										key={entry.id}
										className={styles.chatRowUser}
										data-chat-message={message.id}
										data-chat-role="user"
										data-chat-status={message.status}
									>
										<article
											className={`${styles.chatBubbleUser} ${message.status === "failed" ? styles.chatBubbleFailed : ""}`}
										>
											<p className={styles.chatText}>{message.text}</p>
											<div className={styles.chatMeta}>
												<span>{t("you")}</span>
												{message.status === "sending" ? (
													<span className={styles.chatStatusTag}>{t("sending")}</span>
												) : null}
												{message.status === "failed" ? (
													<span className={styles.chatStatusTagError}>{t("sendFailed")}</span>
												) : null}
												{message.createdAt > 0 ? <span>{formatCompactTime(message.createdAt)}</span> : null}
											</div>
											{message.status === "failed" && message.errorDetail ? (
												<p className={styles.chatErrorDetail}>{message.errorDetail}</p>
											) : null}
										</article>
									</div>
								);
							}

							if (message.role === "error") {
								return (
									<div
										key={entry.id}
										className={styles.chatRowAssistant}
										data-chat-message={message.id}
										data-chat-role="error"
									>
										<article className={`${styles.inlineNotice} ${styles.inlineNoticeError}`} role="alert">
											<div className={styles.inlineNoticeCopy}>
												<strong>{t("runFailed")}</strong>
												<span>{message.errorDetail ?? message.text}</span>
											</div>
											{bot.boundSessionId !== "" && onOpenSession !== undefined ? (
												<button
													type="button"
													className={`${styles.button} ${styles.buttonSmall}`}
													onClick={() => onOpenSession(bot.boundSessionId)}
												>
													{t("openSession")}
												</button>
											) : null}
										</article>
									</div>
								);
							}

							return (
								<div
									key={entry.id}
									className={styles.chatRowAssistant}
									data-chat-message={message.id}
									data-chat-role="assistant"
									data-chat-status={message.status}
								>
									<BotAvatar
										name={bot.name}
										color={bot.color}
										avatarStyle={bot.avatarStyle}
										state="idle"
										unreadCount={0}
										size={28}
									/>
									<article className={styles.chatBubbleAssistant}>
										<p className={styles.chatText}>{message.text}</p>
										<div className={styles.chatMeta}>
											<span>{bot.name}</span>
											{message.status === "stopped" ? (
												<span className={styles.chatStatusTag}>{t("runStopped")}</span>
											) : null}
											{message.createdAt > 0 ? <span>{formatCompactTime(message.createdAt)}</span> : null}
										</div>
									</article>
								</div>
							);
						}

						const { item } = entry;
						const showNewDivider = firstUnreadItemId === item.itemId;
						const traceOpen = openTraceItemId === item.itemId;
						const trace = traceOpen ? parseTraceJson(item.traceJson) : null;
						const feedback = feedbackByItem.get(item.itemId);
						const attachedCards = cardsByItemId.get(item.itemId) ?? [];

						return (
							<div key={entry.id} className={styles.proactiveEntry} data-proactive-entry={item.itemId}>
								{showNewDivider ? (
									<div className={styles.newDivider} data-new-divider="true">
										<span>{t("newDivider")}</span>
									</div>
								) : null}

								<article className={styles.pingBubble} data-proactive-item={item.itemId}>
									<header className={styles.pingHeader}>
										<div className={styles.pingTitleRow}>
											<span className={styles.pingTitle}>{item.title}</span>
											{item.priority === "urgent" ? (
												<span className={styles.waitingBadge}>{t("urgent")}</span>
											) : null}
											{item.rolledUp || item.kind === "brief" ? (
												<span className={styles.neutralBadge}>{t("briefBadge")}</span>
											) : null}
										</div>
										<span className={styles.botRowTime}>{formatCompactTime(item.createdAt)}</span>
									</header>

									<p className={styles.pingBody}>{item.body}</p>

									<div className={styles.pingActions}>
										{canInteract ? (
											<>
												<button
													type="button"
													className={`${styles.button} ${styles.buttonSmall} ${feedback === "useful" ? styles.buttonActive : ""}`}
													aria-pressed={feedback === "useful"}
													disabled={pending}
													onClick={() => onFeedback(item.itemId, "useful")}
												>
													{t("useful")}
												</button>
												<button
													type="button"
													className={`${styles.button} ${styles.buttonSmall} ${feedback === "not_useful" ? styles.buttonActive : ""}`}
													aria-pressed={feedback === "not_useful"}
													disabled={pending}
													onClick={() => onFeedback(item.itemId, "not_useful")}
												>
													{t("notUseful")}
												</button>
											</>
										) : null}
										<button
											type="button"
											className={`${styles.button} ${styles.buttonSmall} ${traceOpen ? styles.buttonActive : ""}`}
											aria-expanded={traceOpen}
											onClick={() => onToggleTrace(traceOpen ? null : item.itemId)}
										>
											{t("why")}
										</button>
									</div>

									{traceOpen ? (
										<section
											className={styles.whyPopover}
											aria-label={t("why")}
											data-why-popover={item.itemId}
										>
											<div className={styles.whyPopoverHeader}>
												<span>{t("why")}</span>
												<button
													type="button"
													className={styles.iconButton}
													onClick={() => onToggleTrace(null)}
													aria-label={t("close")}
												>
													<CloseIcon />
												</button>
											</div>
											<dl className={styles.whyGrid}>
												<dt className={styles.whyTerm}>{t("source")}</dt>
												<dd className={styles.whyValue}>{trace?.source ?? item.sourceAdapter}</dd>
												<dt className={styles.whyTerm}>{t("topic")}</dt>
												<dd className={styles.whyValue}>{trace?.topic ?? item.topicId}</dd>
												<dt className={styles.whyTerm}>{t("signalScore")}</dt>
												<dd className={styles.whyValue}>
													{trace?.score !== undefined && trace.threshold !== undefined
														? `${trace.score} / ${trace.threshold}`
														: String(item.score)}
												</dd>
												<dt className={styles.whyTerm}>{t("budgetDecision")}</dt>
												<dd className={styles.whyValue}>{trace?.budgetDecision ?? "emitted"}</dd>
												<dt className={styles.whyTerm}>{t("rollupStatus")}</dt>
												<dd className={styles.whyValue}>
													{(trace?.rollupApplied ?? item.rolledUp) ? t("yes") : t("no")}
												</dd>
												<dt className={styles.whyTerm}>{t("checkedAt")}</dt>
												<dd className={styles.whyValue}>
													{formatCompactTime(trace?.checkedAt ?? item.createdAt)}
												</dd>
											</dl>
										</section>
									) : null}
								</article>

								{attachedCards.map((card) => (
									<ApprovalCard
										key={card.cardId}
										card={card}
										canApprove={canApprove}
										busy={pending}
										editing={editingCardId === card.cardId}
										error={approvalErrorByCard.get(card.cardId)}
										onStartEdit={onStartEditCard}
										onCancelEdit={onCancelEditCard}
										onDecide={onDecideCard}
									/>
								))}
							</div>
						);
					})
				)}

				{isRunning ? (
					<div className={styles.chatRowAssistant} data-thinking-indicator="true" aria-live="polite">
						<BotAvatar
							name={bot.name}
							color={bot.color}
							avatarStyle={bot.avatarStyle}
							state="scanning"
							unreadCount={0}
							size={28}
						/>
						<article className={styles.chatBubbleAssistant}>
							{streamingText !== "" ? (
								<p className={styles.chatText}>{streamingText}</p>
							) : (
								<div className={styles.thinkingRow}>
									<span className={styles.thinkingDots} aria-hidden="true">
										<span />
										<span />
										<span />
									</span>
									<span>{t("thinking")}</span>
								</div>
							)}
						</article>
					</div>
				) : null}
			</div>

			<form className={styles.composer} onSubmit={handleSubmit} data-roambots-composer="">
				{noModelProvider ? (
					<output className={styles.inlineNotice} data-no-model-notice="true">
						<span className={styles.inlineNoticeText}>{t("noModelConfigured")}</span>
						<div className={styles.inlineNoticeActions}>
							{bot.boundSessionId !== "" && onOpenSession !== undefined ? (
								<button
									type="button"
									className={`${styles.button} ${styles.buttonSmall}`}
									onClick={() => onOpenSession(bot.boundSessionId)}
								>
									{t("openSession")}
								</button>
							) : null}
							{onAddProvider !== undefined ? (
								<button
									type="button"
									className={`${styles.button} ${styles.buttonSmall}`}
									onClick={onAddProvider}
								>
									{t("addProvider")}
								</button>
							) : null}
						</div>
					</output>
				) : runFailure !== null ? (
					<div
						className={`${styles.inlineNotice} ${styles.inlineNoticeError}`}
						role="alert"
						data-run-failure-notice="true"
					>
						<div className={styles.inlineNoticeCopy}>
							<strong>{t("runFailed")}</strong>
							<span>{runFailure.detail ? `${runFailure.reason}: ${runFailure.detail}` : runFailure.reason}</span>
						</div>
						{bot.boundSessionId !== "" && onOpenSession !== undefined ? (
							<button
								type="button"
								className={`${styles.button} ${styles.buttonSmall}`}
								onClick={() => onOpenSession(bot.boundSessionId)}
							>
								{t("openSession")}
							</button>
						) : null}
					</div>
				) : runStopped ? (
					<output className={styles.inlineNotice} data-run-stopped-notice="true">
						<span className={styles.inlineNoticeText}>{t("runStopped")}</span>
					</output>
				) : null}
				{sendError ? <ErrorLine text={sendError} /> : null}
				<div className={styles.composerRow}>
					<input
						className={styles.textInput}
						type="text"
						value={draftMessage}
						onChange={(event) => setDraftMessage(event.target.value)}
						placeholder={t("composerPlaceholder")}
						aria-label={t("composerPlaceholder")}
						disabled={!canInteract || bot.status === "archived" || pending}
					/>
					<button
						className={`${styles.button} ${styles.buttonPrimary}`}
						type="submit"
						disabled={!canInteract || bot.status === "archived" || pending || draftMessage.trim() === ""}
					>
						{t("send")}
					</button>
				</div>
			</form>
		</section>
	);
}
