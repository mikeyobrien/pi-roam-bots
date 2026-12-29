// Left coworker bot roster with All/Unread/Waiting filters, search, Chief Rollup toggle, and + New bot.

import { ErrorLine, SearchIcon, SettingsIcon, SmartToyIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type RefObject, useState } from "react";
import styles from "../bots.module.css";
import type { AvatarStyleValue } from "../domain.ts";
import { messages } from "../messages.ts";
import { BotAvatar } from "./BotAvatar.tsx";
import { type AvatarState, type BotItem, formatCompactTime, formatUnreadCount, type RosterFilter } from "./types.ts";

const BOT_SWATCHES = ["#7E8BFF", "#34D399", "#F87171", "#FBBF24", "#E879F9"] as const;

export interface BotRosterProps {
	readonly bots: readonly BotItem[];
	readonly botCount: number;
	readonly selectedBotId: string | null;
	readonly filter: RosterFilter;
	readonly searchQuery: string;
	readonly searchInputRef: RefObject<HTMLInputElement | null>;
	readonly unreadTotal: number;
	readonly waitingCount: number;
	readonly waitingByBot: ReadonlyMap<string, number>;
	readonly latestSnippetByBot: ReadonlyMap<string, string>;
	readonly chiefRollupEnabled: boolean;
	readonly isScanning: boolean;
	readonly canManage: boolean;
	readonly newBotOpen: boolean;
	readonly pending: boolean;
	readonly error?: string | undefined;
	readonly onSelectBot: (botId: string) => void;
	readonly onFilterChange: (filter: RosterFilter) => void;
	readonly onSearchChange: (query: string) => void;
	readonly onToggleChiefRollup: (next: boolean) => void;
	readonly onOpenControlCenter: () => void;
	readonly onToggleNewBot: (open: boolean) => void;
	readonly onCreateBot: (input: {
		readonly name: string;
		readonly role: string;
		readonly persona: string;
		readonly avatarStyle: AvatarStyleValue;
		readonly color?: string;
	}) => Promise<boolean>;
}

export function deriveAvatarState(bot: BotItem, waitingCount: number, isScanning: boolean): AvatarState {
	if (isScanning && bot.status === "active") return "scanning";
	if (bot.status === "paused") return "paused";
	if (waitingCount > 0) return "waiting";
	if (bot.unreadCount > 0) return "unread";
	return "idle";
}

export function BotRoster({
	bots,
	botCount,
	selectedBotId,
	filter,
	searchQuery,
	searchInputRef,
	unreadTotal,
	waitingCount,
	waitingByBot,
	latestSnippetByBot,
	chiefRollupEnabled,
	isScanning,
	canManage,
	newBotOpen,
	pending,
	error,
	onSelectBot,
	onFilterChange,
	onSearchChange,
	onToggleChiefRollup,
	onOpenControlCenter,
	onToggleNewBot,
	onCreateBot,
}: BotRosterProps) {
	const { t } = useMessages(messages);
	const [draftName, setDraftName] = useState("");
	const [draftRole, setDraftRole] = useState("");
	const [draftPersona, setDraftPersona] = useState("");
	const [draftStyle, setDraftStyle] = useState<AvatarStyleValue>("custom");
	const [draftColor, setDraftColor] = useState<string>(BOT_SWATCHES[0]);

	const handleCreateSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const name = draftName.trim();
		if (name === "") return;
		const ok = await onCreateBot({
			name,
			role: draftRole.trim(),
			persona: draftPersona.trim(),
			avatarStyle: draftStyle,
			color: draftColor,
		});
		if (ok) {
			setDraftName("");
			setDraftRole("");
			setDraftPersona("");
			setDraftStyle("custom");
			setDraftColor(BOT_SWATCHES[0]);
		}
	};

	return (
		<aside className={styles.rosterPane} data-roambots-roster="" data-roambots-count={botCount}>
			<header className={styles.rosterHeader}>
				<h2 className={styles.rosterTitle}>
					<SmartToyIcon />
					<span>{t("kindTitle")}</span>
				</h2>
				<div className={styles.rosterHeaderActions}>
					{canManage ? (
						<button
							className={`${styles.button} ${styles.buttonSmall}`}
							type="button"
							onClick={() => onToggleNewBot(!newBotOpen)}
							aria-expanded={newBotOpen}
						>
							{t("newBot")}
						</button>
					) : null}
					<button
						className={styles.iconButton}
						type="button"
						onClick={onOpenControlCenter}
						aria-label={t("controlCenter")}
						title={t("controlCenter")}
					>
						<SettingsIcon />
					</button>
				</div>
			</header>

			{newBotOpen && canManage ? (
				<form className={styles.newBotForm} onSubmit={handleCreateSubmit} data-new-bot-form="">
					<label className={styles.fieldGroup}>
						<span>{t("nameLabel")}</span>
						<input
							className={styles.textInput}
							type="text"
							value={draftName}
							onChange={(event) => setDraftName(event.target.value)}
							aria-label={t("nameLabel")}
							required
							disabled={pending}
						/>
					</label>
					<label className={styles.fieldGroup}>
						<span>{t("roleLabel")}</span>
						<input
							className={styles.textInput}
							type="text"
							value={draftRole}
							onChange={(event) => setDraftRole(event.target.value)}
							aria-label={t("roleLabel")}
							disabled={pending}
						/>
					</label>
					<label className={styles.fieldGroup}>
						<span>{t("personaLabel")}</span>
						<textarea
							className={styles.textareaInput}
							value={draftPersona}
							onChange={(event) => setDraftPersona(event.target.value)}
							aria-label={t("personaLabel")}
							disabled={pending}
						/>
					</label>
					<label className={styles.fieldGroup}>
						<span>{t("avatarStyleLabel")}</span>
						<select
							className={styles.selectInput}
							value={draftStyle}
							onChange={(event) => setDraftStyle(event.target.value as AvatarStyleValue)}
							aria-label={t("avatarStyleLabel")}
							disabled={pending}
						>
							<option value="custom">Custom</option>
							<option value="chief">Chief</option>
							<option value="scout">Scout</option>
							<option value="closer">Closer</option>
							<option value="writer">Writer</option>
							<option value="keeper">Keeper</option>
						</select>
					</label>
					<div className={styles.fieldGroup}>
						<span>{t("colorLabel")}</span>
						<div className={styles.swatchRow}>
							{BOT_SWATCHES.map((swatch) => (
								<button
									key={swatch}
									type="button"
									className={`${styles.swatchButton} ${draftColor === swatch ? styles.swatchButtonActive : ""}`}
									style={{ background: swatch }}
									aria-label={`Color ${swatch}`}
									aria-pressed={draftColor === swatch}
									onClick={() => setDraftColor(swatch)}
									disabled={pending}
								/>
							))}
						</div>
					</div>
					<div className={styles.approvalActionBar}>
						<button
							className={`${styles.button} ${styles.buttonSmall}`}
							type="button"
							onClick={() => onToggleNewBot(false)}
							disabled={pending}
						>
							{t("cancel")}
						</button>
						<button
							className={`${styles.button} ${styles.buttonPrimary} ${styles.buttonSmall}`}
							type="submit"
							disabled={pending || draftName.trim() === ""}
						>
							{t("create")}
						</button>
					</div>
				</form>
			) : null}

			<div className={styles.rosterControls}>
				<div className={styles.searchField}>
					<span className={styles.searchIcon} aria-hidden="true">
						<SearchIcon />
					</span>
					<input
						ref={searchInputRef}
						className={styles.searchInput}
						type="search"
						value={searchQuery}
						onChange={(event) => onSearchChange(event.target.value)}
						placeholder={t("search")}
						aria-label={t("search")}
					/>
				</div>

				<fieldset className={styles.filterRow} aria-label="Roster filter">
					<button
						type="button"
						className={`${styles.pillButton} ${filter === "all" ? styles.pillButtonActive : ""}`}
						aria-pressed={filter === "all"}
						onClick={() => onFilterChange("all")}
					>
						<span>{t("all")}</span>
					</button>
					<button
						type="button"
						className={`${styles.pillButton} ${filter === "unread" ? styles.pillButtonActive : ""}`}
						aria-pressed={filter === "unread"}
						onClick={() => onFilterChange("unread")}
					>
						<span>{t("unread")}</span>
						{unreadTotal > 0 ? <span className={styles.countBadge}>{formatUnreadCount(unreadTotal)}</span> : null}
					</button>
					<button
						type="button"
						className={`${styles.pillButton} ${filter === "waiting" ? styles.pillButtonActive : ""}`}
						aria-pressed={filter === "waiting"}
						onClick={() => onFilterChange("waiting")}
					>
						<span>{t("waiting")}</span>
						{waitingCount > 0 ? <span className={styles.waitingBadge}>{waitingCount}</span> : null}
					</button>
				</fieldset>

				<div className={styles.rollupRow}>
					<span className={styles.rollupLabel}>{t("chiefRollup")}</span>
					<button
						type="button"
						role="switch"
						aria-checked={chiefRollupEnabled}
						aria-label={t("chiefRollup")}
						className={styles.switchButton}
						disabled={!canManage || pending}
						onClick={() => onToggleChiefRollup(!chiefRollupEnabled)}
						data-chief-rollup-toggle=""
					>
						<span className={styles.switchThumb} />
					</button>
				</div>

				{error ? <ErrorLine text={error} /> : null}
			</div>

			<div className={styles.rosterList} role="listbox" aria-label={t("kindTitle")}>
				{bots.length === 0 ? (
					<div className={styles.emptyState}>{botCount === 0 ? t("emptyRoster") : t("noMatchingBots")}</div>
				) : (
					bots.map((bot) => {
						const botWaiting = waitingByBot.get(bot.botId) ?? 0;
						const avatarState = deriveAvatarState(bot, botWaiting, isScanning);
						const selected = bot.botId === selectedBotId;
						const hasSnippet = latestSnippetByBot.has(bot.botId);
						const snippet = latestSnippetByBot.get(bot.botId) ?? bot.role;

						return (
							<button
								key={bot.botId}
								type="button"
								role="option"
								aria-selected={selected}
								data-bot-row={bot.botId}
								data-selected={selected ? "true" : "false"}
								className={`${styles.botRow} ${selected ? styles.botRowSelected : ""}`}
								onClick={() => onSelectBot(bot.botId)}
							>
								<BotAvatar
									name={bot.name}
									color={bot.color}
									avatarStyle={bot.avatarStyle}
									state={avatarState}
									unreadCount={bot.unreadCount}
									size={38}
								/>
								<span className={styles.botRowContent}>
									<span className={styles.botRowTop}>
										<span className={styles.botRowNameGroup}>
											<span className={styles.botRowName}>{bot.name}</span>
											{hasSnippet && bot.role !== "" ? (
												<span className={styles.botRowRole}>{bot.role}</span>
											) : null}
										</span>
										<span className={styles.botRowTime}>{formatCompactTime(bot.lastActivityAt)}</span>
									</span>
									<span className={styles.botRowBottom}>
										<span className={styles.botRowSnippet}>{snippet}</span>
										<span className={styles.botRowBadges}>
											{botWaiting > 0 ? (
												<span className={styles.waitingBadge} data-bot-waiting-count={botWaiting}>
													{botWaiting}
												</span>
											) : null}
											{bot.unreadCount > 0 ? (
												<span className={styles.countBadge} data-bot-unread-count={bot.unreadCount}>
													{formatUnreadCount(bot.unreadCount)}
												</span>
											) : null}
										</span>
									</span>
								</span>
							</button>
						);
					})
				)}
			</div>
		</aside>
	);
}
