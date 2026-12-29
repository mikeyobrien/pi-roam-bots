// Proactivity Control Center (`Topics` · `Follow-ups` · `Alerts` · `Sources` · `Attention`).

import { CloseIcon, ErrorLine, RefreshIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import styles from "../bots.module.css";
import type { ProactivityOverrideValue, TopicPriorityValue } from "../domain.ts";
import { messages } from "../messages.ts";
import {
	type AttentionData,
	type BotItem,
	type CheckRunItem,
	type ControlCenterTab,
	type DryRunPreview,
	formatCompactTime,
	parseSourcesJson,
	type TopicItem,
} from "./types.ts";

const COMMON_TIMEZONES = [
	"UTC",
	"America/New_York",
	"America/Chicago",
	"America/Denver",
	"America/Los_Angeles",
	"Europe/London",
	"Europe/Berlin",
	"Asia/Tokyo",
] as const;

const HOURS = Array.from({ length: 24 }, (_, index) => index);

export interface ControlCenterProps {
	readonly open: boolean;
	readonly activeTab: ControlCenterTab;
	readonly attention: AttentionData;
	readonly topics: readonly TopicItem[];
	readonly bots: readonly BotItem[];
	readonly recentRuns: readonly CheckRunItem[];
	readonly dryRunPreview: DryRunPreview | null;
	readonly canManage: boolean;
	readonly canInteract: boolean;
	readonly pending: boolean;
	readonly error?: string | undefined;
	readonly onClose: () => void;
	readonly onTabChange: (tab: ControlCenterTab) => void;
	readonly onUpdateAttention: (patch: {
		readonly masterEnabled?: boolean;
		readonly chiefRollupEnabled?: boolean;
		readonly maxPingsPerHour?: number;
		readonly quietHoursEnabled?: boolean;
		readonly quietStartHour?: number;
		readonly quietEndHour?: number;
		readonly timezone?: string;
		readonly enabledSourcesJson?: string;
	}) => void;
	readonly onUpdateTopic: (patch: {
		readonly topicId: string;
		readonly enabled?: boolean;
		readonly priority?: TopicPriorityValue;
	}) => void;
	readonly onUpdateBotOverride: (botId: string, proactivityOverride: ProactivityOverrideValue) => void;
	readonly onRunDryRun: () => void;
	readonly onRunDemoCheckIn?: () => void;
}

export function ControlCenter({
	open,
	activeTab,
	attention,
	topics,
	bots,
	recentRuns,
	dryRunPreview,
	canManage,
	canInteract,
	pending,
	error,
	onClose,
	onTabChange,
	onUpdateAttention,
	onUpdateTopic,
	onUpdateBotOverride,
	onRunDryRun,
	onRunDemoCheckIn,
}: ControlCenterProps) {
	const { t } = useMessages(messages);
	if (!open) return null;

	const sources = parseSourcesJson(attention.enabledSourcesJson);
	const visibleBots = bots.filter((bot) => bot.status !== "archived");
	const timezoneOptions = COMMON_TIMEZONES.includes(attention.timezone as (typeof COMMON_TIMEZONES)[number])
		? [...COMMON_TIMEZONES]
		: [attention.timezone, ...COMMON_TIMEZONES];

	const toggleSource = (sourceId: string, nextEnabled: boolean) => {
		const updated = sources.map((source) =>
			source.id === sourceId ? { ...source, enabled: nextEnabled, readOnly: true as const } : source,
		);
		onUpdateAttention({ enabledSourcesJson: JSON.stringify(updated) });
	};

	const renderTopicsForCategory = (category: "topics" | "follow_ups" | "alerts") => {
		const matching = topics.filter((topic) => topic.category === category);
		return matching.map((topic) => (
			<div key={topic.topicId} className={styles.topicCard} data-topic-row={topic.topicId}>
				<div className={styles.topicTop}>
					<span className={styles.topicTitle}>{topic.label}</span>
					<button
						type="button"
						role="switch"
						aria-checked={topic.enabled}
						aria-label={topic.label}
						className={styles.switchButton}
						disabled={!canManage || pending}
						onClick={() => onUpdateTopic({ topicId: topic.topicId, enabled: !topic.enabled })}
					>
						<span className={styles.switchThumb} />
					</button>
				</div>
				<p className={styles.topicExample}>{topic.example}</p>
				<div className={styles.topicMeta}>
					<select
						className={styles.selectInput}
						aria-label={`${topic.label} priority`}
						value={topic.priority}
						disabled={!canManage || pending}
						onChange={(event) =>
							onUpdateTopic({
								topicId: topic.topicId,
								priority: event.target.value as TopicPriorityValue,
							})
						}
					>
						<option value="urgent">{t("urgent")}</option>
						<option value="normal">{t("normal")}</option>
						<option value="digest">{t("digest")}</option>
					</select>
					<span data-topic-sensitivity={topic.sensitivity}>
						{t("sensitivityLabel")}: {topic.sensitivity}
					</span>
				</div>
			</div>
		));
	};

	const tabs: ReadonlyArray<{ readonly id: ControlCenterTab; readonly label: string }> = [
		{ id: "topics", label: t("topics") },
		{ id: "follow_ups", label: t("followUps") },
		{ id: "alerts", label: t("alerts") },
		{ id: "sources", label: t("sources") },
		{ id: "attention", label: t("attention") },
	];

	return (
		<aside className={styles.controlCenter} aria-label={t("controlCenter")} data-control-center="">
			<header className={styles.controlCenterHeader}>
				<h2 className={styles.controlCenterTitle}>{t("controlCenter")}</h2>
				<button type="button" className={styles.iconButton} onClick={onClose} aria-label={t("close")}>
					<CloseIcon />
				</button>
			</header>

			<div className={styles.controlCenterTop}>
				<div className={styles.toggleRow}>
					<span>{t("proactivity")}</span>
					<button
						type="button"
						role="switch"
						aria-checked={attention.masterEnabled}
						aria-label={t("proactivity")}
						className={styles.switchButton}
						disabled={!canManage || pending}
						onClick={() => onUpdateAttention({ masterEnabled: !attention.masterEnabled })}
					>
						<span className={styles.switchThumb} />
					</button>
				</div>

				<div className={styles.toggleRow}>
					<span>{t("chiefRollup")}</span>
					<button
						type="button"
						role="switch"
						aria-checked={attention.chiefRollupEnabled}
						aria-label={`${t("controlCenter")} ${t("chiefRollup")}`}
						className={styles.switchButton}
						disabled={!canManage || pending}
						onClick={() => onUpdateAttention({ chiefRollupEnabled: !attention.chiefRollupEnabled })}
					>
						<span className={styles.switchThumb} />
					</button>
				</div>

				{canInteract ? (
					<div className={styles.controlCenterActions}>
						<button
							type="button"
							className={`${styles.button} ${styles.buttonSmall}`}
							onClick={onRunDryRun}
							disabled={pending}
						>
							<RefreshIcon />
							<span>{t("runDryRun")}</span>
						</button>
						{onRunDemoCheckIn !== undefined ? (
							<button
								type="button"
								className={`${styles.button} ${styles.buttonSmall}`}
								onClick={onRunDemoCheckIn}
								disabled={pending}
							>
								{t("loadDemo")}
							</button>
						) : null}
					</div>
				) : null}

				{dryRunPreview !== null ? (
					<div className={styles.dryRunBox} data-dry-run-preview="">
						<span>
							{t("emittedLabel")}: <strong>{dryRunPreview.emittedCount}</strong>
						</span>
						<span>
							{t("rolledUpLabel")}: <strong>{dryRunPreview.rolledUpCount}</strong>
						</span>
						<span>
							{t("suppressedLabel")}: <strong>{dryRunPreview.suppressedCount}</strong>
						</span>
						<span>
							{t("dedupedLabel")}: <strong>{dryRunPreview.dedupedCount}</strong>
						</span>
					</div>
				) : null}

				{error ? <ErrorLine text={error} /> : null}
			</div>

			<div className={styles.tabBar} role="tablist" aria-label={t("controlCenter")}>
				{tabs.map((tab) => (
					<button
						key={tab.id}
						type="button"
						role="tab"
						aria-selected={activeTab === tab.id}
						className={`${styles.tabButton} ${activeTab === tab.id ? styles.tabButtonActive : ""}`}
						onClick={() => onTabChange(tab.id)}
					>
						{tab.label}
					</button>
				))}
			</div>

			<div className={styles.controlCenterBody} role="tabpanel">
				{activeTab === "topics" ? renderTopicsForCategory("topics") : null}
				{activeTab === "follow_ups" ? renderTopicsForCategory("follow_ups") : null}
				{activeTab === "alerts" ? renderTopicsForCategory("alerts") : null}

				{activeTab === "sources"
					? sources.map((source) => (
							<div key={source.id} className={styles.sourceCard} data-source-row={source.id}>
								<div className={styles.topicTop}>
									<span className={styles.topicTitle}>{source.label}</span>
									<span className={styles.neutralBadge} data-read-only-badge="">
										{t("readOnly")}
									</span>
								</div>
								<div className={styles.toggleRow}>
									<span className={styles.topicExample}>{source.id}</span>
									<button
										type="button"
										role="switch"
										aria-checked={source.enabled}
										aria-label={source.label}
										className={styles.switchButton}
										disabled={!canManage || pending}
										onClick={() => toggleSource(source.id, !source.enabled)}
									>
										<span className={styles.switchThumb} />
									</button>
								</div>
							</div>
						))
					: null}

				{activeTab === "attention" ? (
					<>
						<div className={styles.settingCard}>
							<div className={styles.toggleRow}>
								<span>{t("maxPingsPerHour")}</span>
								<div className={styles.stepperRow}>
									<button
										type="button"
										className={`${styles.button} ${styles.buttonSmall}`}
										aria-label="Decrease max pings"
										disabled={!canManage || pending || attention.maxPingsPerHour <= 0}
										onClick={() =>
											onUpdateAttention({ maxPingsPerHour: Math.max(0, attention.maxPingsPerHour - 1) })
										}
									>
										-
									</button>
									<span data-max-pings-value="">{attention.maxPingsPerHour}</span>
									<button
										type="button"
										className={`${styles.button} ${styles.buttonSmall}`}
										aria-label="Increase max pings"
										disabled={!canManage || pending || attention.maxPingsPerHour >= 60}
										onClick={() =>
											onUpdateAttention({ maxPingsPerHour: Math.min(60, attention.maxPingsPerHour + 1) })
										}
									>
										+
									</button>
								</div>
							</div>
						</div>

						<div className={styles.settingCard}>
							<div className={styles.toggleRow}>
								<span>{t("quietHours")}</span>
								<button
									type="button"
									role="switch"
									aria-checked={attention.quietHoursEnabled}
									aria-label={t("quietHours")}
									className={styles.switchButton}
									disabled={!canManage || pending}
									onClick={() => onUpdateAttention({ quietHoursEnabled: !attention.quietHoursEnabled })}
								>
									<span className={styles.switchThumb} />
								</button>
							</div>
							<div className={styles.toggleRow}>
								<label className={styles.fieldGroup}>
									<span>{t("quietStart")}</span>
									<select
										className={styles.selectInput}
										aria-label={t("quietStart")}
										value={attention.quietStartHour}
										disabled={!canManage || pending || !attention.quietHoursEnabled}
										onChange={(event) => onUpdateAttention({ quietStartHour: Number(event.target.value) })}
									>
										{HOURS.map((hour) => (
											<option key={hour} value={hour}>
												{String(hour).padStart(2, "0")}:00
											</option>
										))}
									</select>
								</label>
								<label className={styles.fieldGroup}>
									<span>{t("quietEnd")}</span>
									<select
										className={styles.selectInput}
										aria-label={t("quietEnd")}
										value={attention.quietEndHour}
										disabled={!canManage || pending || !attention.quietHoursEnabled}
										onChange={(event) => onUpdateAttention({ quietEndHour: Number(event.target.value) })}
									>
										{HOURS.map((hour) => (
											<option key={hour} value={hour}>
												{String(hour).padStart(2, "0")}:00
											</option>
										))}
									</select>
								</label>
							</div>
							<label className={styles.fieldGroup}>
								<span>{t("timezone")}</span>
								<select
									className={styles.selectInput}
									aria-label={t("timezone")}
									value={attention.timezone}
									disabled={!canManage || pending}
									onChange={(event) => onUpdateAttention({ timezone: event.target.value })}
								>
									{timezoneOptions.map((tz) => (
										<option key={tz} value={tz}>
											{tz}
										</option>
									))}
								</select>
							</label>
						</div>

						<div className={styles.settingCard}>
							<span className={styles.topicTitle}>{t("perBotOverride")}</span>
							{visibleBots.map((bot) => (
								<div key={bot.botId} className={styles.overrideRow} data-bot-override={bot.botId}>
									<span>{bot.name}</span>
									<select
										className={styles.selectInput}
										aria-label={`${bot.name} ${t("perBotOverride")}`}
										value={bot.proactivityOverride}
										disabled={!canManage || pending}
										onChange={(event) =>
											onUpdateBotOverride(bot.botId, event.target.value as ProactivityOverrideValue)
										}
									>
										<option value="inherit">{t("inherit")}</option>
										<option value="on">{t("on")}</option>
										<option value="off">{t("off")}</option>
									</select>
								</div>
							))}
						</div>

						{recentRuns.length > 0 ? (
							<div className={styles.settingCard} data-recent-runs="">
								<span className={styles.topicTitle}>{t("recentRuns")}</span>
								{recentRuns.slice(0, 5).map((run) => (
									<div key={run.runId} className={styles.overrideRow}>
										<span>{formatCompactTime(run.startedAt)}</span>
										<span>
											{run.emittedCount}/{run.rolledUpCount}/{run.suppressedCount}/{run.dedupedCount}
										</span>
									</div>
								))}
							</div>
						) : null}
					</>
				) : null}
			</div>
		</aside>
	);
}
