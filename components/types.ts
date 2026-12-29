// Shared UI types for `roambots` web components, inferred directly from `BotsRosterKind`.

import type { ThingViewProps } from "@earendil-works/pi-roam/v1/web";
import type { BotsRosterKind } from "../contract.ts";
import type { ProactiveTrace, SourceConfigEntry } from "../domain.ts";

export const ROSTER_READ_FIELDS = [
	"botCount",
	"bots",
	"topics",
	"proactiveItems",
	"approvalCards",
	"attention",
	"recentRuns",
	"unreadTotal",
	"waitingCount",
] as const;

export type RosterHeld = ThingViewProps<typeof BotsRosterKind, typeof ROSTER_READ_FIELDS>["held"];
export type RosterData = RosterHeld["data"];
export type BotItem = RosterData["bots"][number];
export type TopicItem = RosterData["topics"][number];
export type ProactiveItem = RosterData["proactiveItems"][number];
export type ApprovalCardItem = RosterData["approvalCards"][number];
export type AttentionData = RosterData["attention"];
export type CheckRunItem = RosterData["recentRuns"][number];

export type RosterFilter = "all" | "unread" | "waiting";
export type ControlCenterTab = "topics" | "follow_ups" | "alerts" | "sources" | "attention";
export type AvatarState = "idle" | "scanning" | "unread" | "waiting" | "paused";

export interface DryRunPreview {
	readonly runId: string;
	readonly emittedCount: number;
	readonly rolledUpCount: number;
	readonly suppressedCount: number;
	readonly dedupedCount: number;
	readonly candidatesFound: number;
	readonly scannedSources: number;
}

export interface SessionChatMessage {
	readonly id: string;
	readonly role: "user" | "assistant" | "error";
	readonly text: string;
	readonly createdAt: number;
	readonly status: "sent" | "sending" | "answered" | "failed" | "stopped";
	readonly errorDetail?: string | undefined;
}

export interface SessionChatState {
	readonly messages: readonly SessionChatMessage[];
	readonly isRunning: boolean;
	readonly streamingText: string;
	readonly runFailure: { readonly reason: string; readonly detail?: string | undefined } | null;
	readonly runStopped: boolean;
}

export interface OptimisticChatMessage {
	readonly requestId: string;
	readonly botId: string;
	readonly text: string;
	readonly createdAt: number;
	readonly status: "sending" | "sent" | "failed";
	readonly error?: string | undefined;
}

/** Parses `traceJson` safely without throwing on malformed payloads. */
export function parseTraceJson(raw: string): Partial<ProactiveTrace> | null {
	try {
		const parsed: unknown = JSON.parse(raw);
		if (typeof parsed !== "object" || parsed === null) return null;
		return parsed as Partial<ProactiveTrace>;
	} catch {
		return null;
	}
}

/** Parses `enabledSourcesJson` safely into read-only source entries. */
export function parseSourcesJson(raw: string): SourceConfigEntry[] {
	try {
		const parsed: unknown = JSON.parse(raw);
		if (!Array.isArray(parsed)) return [];
		const out: SourceConfigEntry[] = [];
		for (const item of parsed) {
			if (typeof item !== "object" || item === null) continue;
			const rec = item as Record<string, unknown>;
			if (typeof rec.id === "string" && typeof rec.label === "string" && typeof rec.enabled === "boolean") {
				out.push({ id: rec.id, label: rec.label, enabled: rec.enabled, readOnly: true });
			}
		}
		return out;
	} catch {
		return [];
	}
}

/** Formats epoch milliseconds as compact HH:MM (UTC/local safe). */
export function formatCompactTime(epochMs: number): string {
	if (!Number.isFinite(epochMs) || epochMs <= 0) return "";
	const date = new Date(epochMs);
	const hh = String(date.getHours()).padStart(2, "0");
	const mm = String(date.getMinutes()).padStart(2, "0");
	return `${hh}:${mm}`;
}

/** Formats unread counts concisely (`1..99+`). */
export function formatUnreadCount(count: number): string {
	if (count <= 0) return "";
	return count > 99 ? "99+" : String(count);
}
