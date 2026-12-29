// Expressive animated rounded-square SVG avatar component for coworker bots.

import styles from "../bots.module.css";
import { DEFAULT_BOT_COLOR } from "../domain.ts";
import { type AvatarState, formatUnreadCount } from "./types.ts";

export interface BotAvatarProps {
	readonly name: string;
	readonly color: string;
	readonly avatarStyle: string;
	readonly state: AvatarState;
	readonly unreadCount?: number;
	readonly size?: number;
}

const SAFE_HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const SAFE_SEMANTIC = /^var\(--semantic-[a-z0-9-]+\)$/;

function safeFillColor(color: string): string {
	const trimmed = color.trim();
	if (SAFE_HEX.test(trimmed) || SAFE_SEMANTIC.test(trimmed)) return trimmed;
	return DEFAULT_BOT_COLOR;
}

function stateClassName(state: AvatarState): string {
	switch (state) {
		case "scanning":
			return styles.avatarStateScanning;
		case "unread":
			return styles.avatarStateUnread;
		case "waiting":
			return styles.avatarStateWaiting;
		case "paused":
			return styles.avatarStatePaused;
		default:
			return styles.avatarStateIdle;
	}
}

function StyleAccent({ avatarStyle }: { readonly avatarStyle: string }) {
	switch (avatarStyle) {
		case "chief":
			return <polygon points="20,6.5 22.8,10.5 17.2,10.5" fill="rgba(255,255,255,0.75)" />;
		case "scout":
			return <circle cx="20" cy="8.8" r="2.1" fill="none" stroke="rgba(255,255,255,0.78)" strokeWidth="1.4" />;
		case "closer":
			return (
				<path
					d="M18.5 6.8 L22 8.8 L18.5 10.8"
					fill="none"
					stroke="rgba(255,255,255,0.8)"
					strokeWidth="1.5"
					strokeLinecap="round"
					strokeLinejoin="round"
				/>
			);
		case "writer":
			return (
				<path
					d="M17.5 10.2 L20 6.8 L22.5 10.2"
					fill="none"
					stroke="rgba(255,255,255,0.78)"
					strokeWidth="1.4"
					strokeLinecap="round"
				/>
			);
		case "keeper":
			return <rect x="17.8" y="6.8" width="4.4" height="4.2" rx="1.2" fill="rgba(255,255,255,0.72)" />;
		default:
			return <circle cx="20" cy="8.8" r="1.6" fill="rgba(255,255,255,0.72)" />;
	}
}

export function BotAvatar({ name, color, avatarStyle, state, unreadCount = 0, size = 38 }: BotAvatarProps) {
	const fill = safeFillColor(color);
	const unreadBadge = state === "unread" && unreadCount > 0 ? formatUnreadCount(unreadCount) : "";

	return (
		<span
			className={`${styles.avatarWrap} ${stateClassName(state)}`}
			data-bot-avatar=""
			data-avatar-state={state}
			data-avatar-style={avatarStyle}
			role="img"
			aria-label={`${name} (${state})`}
			style={{ width: size, height: size }}
		>
			<svg
				className={styles.avatarSvg}
				width={size}
				height={size}
				viewBox="0 0 40 40"
				aria-hidden="true"
				focusable="false"
			>
				{state === "waiting" ? (
					<rect
						className={styles.avatarHalo}
						x="1.5"
						y="1.5"
						width="37"
						height="37"
						rx="11.5"
						fill="none"
						stroke="var(--semantic-color-border-warning, #f59e0b)"
						strokeWidth="2.4"
					/>
				) : null}

				<rect x="4" y="4" width="32" height="32" rx="10" fill={fill} />
				<path d="M8 10 Q20 4.5 32 10 L32 14 Q20 9.5 8 14 Z" fill="rgba(255,255,255,0.22)" />
				<StyleAccent avatarStyle={avatarStyle} />

				{state === "paused" ? (
					<g className={styles.avatarEyes}>
						<path
							d="M12.5 21.5 Q15.2 23.8 18 21.5"
							fill="none"
							stroke="#111827"
							strokeWidth="2.1"
							strokeLinecap="round"
						/>
						<path
							d="M22 21.5 Q24.8 23.8 27.5 21.5"
							fill="none"
							stroke="#111827"
							strokeWidth="2.1"
							strokeLinecap="round"
						/>
					</g>
				) : (
					<g className={styles.avatarEyes}>
						<circle cx="15" cy="21" r={state === "waiting" ? 2.7 : 2.5} fill="#111827" />
						<circle cx="25" cy="21" r={state === "waiting" ? 2.7 : 2.5} fill="#111827" />
						<circle cx="15.8" cy="20.1" r="0.85" fill="#ffffff" />
						<circle cx="25.8" cy="20.1" r="0.85" fill="#ffffff" />
					</g>
				)}

				{state === "scanning" ? (
					<circle
						className={styles.avatarScanDot}
						cx="32"
						cy="8"
						r="3.2"
						fill="var(--semantic-color-text-positive, #10b981)"
						stroke="var(--semantic-color-background-canvas, #ffffff)"
						strokeWidth="1.4"
					/>
				) : null}

				{state === "waiting" ? (
					<g data-avatar-waiting-badge="">
						<circle
							cx="32.5"
							cy="32.5"
							r="6"
							fill="var(--semantic-color-border-warning, #f59e0b)"
							stroke="var(--semantic-color-background-canvas, #ffffff)"
							strokeWidth="1.5"
						/>
						<path
							d="M32.5 29.6 V32.6 L34.6 33.8"
							fill="none"
							stroke="#ffffff"
							strokeWidth="1.4"
							strokeLinecap="round"
							strokeLinejoin="round"
						/>
					</g>
				) : null}

				{unreadBadge !== "" ? (
					<g data-avatar-unread-badge="">
						<rect
							x={unreadBadge.length > 2 ? 19 : 23}
							y="25"
							width={unreadBadge.length > 2 ? 20 : 15}
							height="13.5"
							rx="6.75"
							fill="var(--semantic-color-background-fill-primary, #4f46e5)"
							stroke="var(--semantic-color-background-canvas, #ffffff)"
							strokeWidth="1.4"
						/>
						<text
							x={unreadBadge.length > 2 ? 29 : 30.5}
							y="34.2"
							textAnchor="middle"
							fill="#ffffff"
							fontSize="8.5"
							fontWeight="700"
						>
							{unreadBadge}
						</text>
					</g>
				) : null}
			</svg>
		</span>
	);
}
