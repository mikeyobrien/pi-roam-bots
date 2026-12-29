// Pure parser mapping Pi Roam `AgentConversation.view` + `AgentKind.conversations` into chronological chat messages.

import { INPUT_ENTRY, inputAuthor, saidParts } from "@earendil-works/pi-roam/v1/harness";
import type { SessionChatMessage, SessionChatState } from "./types.ts";

interface RawTextPart {
	readonly type?: string;
	readonly text?: string;
	readonly thinking?: string;
}

interface RawModelMessage {
	readonly role?: string;
	readonly content?: string | readonly RawTextPart[];
	readonly stopReason?: string;
	readonly errorMessage?: string;
	readonly timestamp?: number;
}

interface RawEntry {
	readonly id?: number;
	readonly kind?: string;
	readonly data?: unknown;
	readonly model?: readonly RawModelMessage[];
}

interface RawRunFailure {
	readonly reason?: string;
	readonly detail?: string;
}

interface RawLiveDoc {
	readonly run?: unknown;
	readonly runFailure?: RawRunFailure;
	readonly generation?: {
		readonly message?: {
			readonly content?: readonly RawTextPart[];
		};
	};
}

interface RawQueuedItem {
	readonly id?: number;
	readonly mode?: string;
	readonly content?: string | readonly RawTextPart[];
	readonly entry?: { readonly kind?: string; readonly data?: unknown };
}

interface RawInboxDoc {
	readonly items?: readonly RawQueuedItem[];
}

interface RawConversationView {
	readonly entries?: readonly RawEntry[];
	readonly docs?: Readonly<Record<string, unknown>>;
}

export interface AgentRunLike {
	readonly kind: "idle" | "busy" | "failed" | "stopped";
	readonly reason?: string | undefined;
	readonly detail?: string | undefined;
}

const EMPTY_CHAT_STATE: SessionChatState = {
	messages: [],
	isRunning: false,
	streamingText: "",
	runFailure: null,
	runStopped: false,
};

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

function textFromContent(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	const chunks: string[] = [];
	for (const part of content) {
		if (isRecord(part) && part.type === "text" && typeof part.text === "string") {
			chunks.push(part.text);
		}
	}
	return chunks.join("\n\n");
}

function extractUserText(
	entry: { readonly kind?: string; readonly data?: unknown } | undefined,
	content: unknown,
): string {
	if (entry !== undefined && entry.kind === "pi.sessions.chat" && isRecord(entry.data)) {
		return typeof entry.data.said === "string" ? entry.data.said : "";
	}
	if (
		entry !== undefined &&
		typeof entry.kind === "string" &&
		Array.isArray(content) &&
		inputAuthor({ kind: entry.kind, data: entry.data }) !== undefined
	) {
		const stripped = saidParts(content, { kind: entry.kind, data: entry.data });
		return textFromContent(stripped).trim();
	}
	return textFromContent(content).trim();
}

function extractAssistantText(message: RawModelMessage): string {
	return textFromContent(message.content).trim();
}

/**
 * Parses a backing session's live `AgentConversation.view` and optional `AgentKind` run state
 * into chronological user, assistant, and error bubbles without fabricating any replies.
 */
export function parseSessionConversation(view: unknown, agentRun?: AgentRunLike | null): SessionChatState {
	const rawView = isRecord(view) ? (view as RawConversationView) : undefined;
	const docs = rawView?.docs;
	const live = docs !== undefined && isRecord(docs["pi.live"]) ? (docs["pi.live"] as RawLiveDoc) : undefined;
	const inbox = docs !== undefined && isRecord(docs["pi.inbox"]) ? (docs["pi.inbox"] as RawInboxDoc) : undefined;

	const messages: SessionChatMessage[] = [];
	let lastTimestamp = 0;

	if (Array.isArray(rawView?.entries)) {
		for (const entry of rawView.entries) {
			if (!isRecord(entry)) continue;
			const entryId = typeof entry.id === "number" ? entry.id : messages.length + 1;
			const kind = typeof entry.kind === "string" ? entry.kind : "";
			const firstModel =
				Array.isArray(entry.model) && isRecord(entry.model[0]) ? (entry.model[0] as RawModelMessage) : undefined;
			const ts = typeof firstModel?.timestamp === "number" ? firstModel.timestamp : 0;
			if (ts > lastTimestamp) lastTimestamp = ts;

			// Skip compaction/handoff/reset context markers in the chat stream.
			if (kind === "pi.compaction" || kind === "pi.handoff" || kind === "pi.reset") {
				continue;
			}

			if (kind === INPUT_ENTRY || kind === "pi.sessions.chat" || kind === "pi.user" || firstModel?.role === "user") {
				const text = extractUserText({ kind, data: entry.data }, firstModel?.content);
				if (text !== "") {
					const createdAt =
						kind === "pi.sessions.chat" && isRecord(entry.data) && typeof entry.data.sentAt === "number"
							? entry.data.sentAt
							: ts > 0
								? ts
								: lastTimestamp;
					if (createdAt > lastTimestamp) lastTimestamp = createdAt;
					messages.push({
						id: `entry-u-${entryId}`,
						role: "user",
						text,
						createdAt,
						status: "sent",
					});
				}
				continue;
			}

			if (kind === "pi.assistant" || firstModel?.role === "assistant") {
				if (firstModel === undefined) continue;
				const stopReason = typeof firstModel.stopReason === "string" ? firstModel.stopReason : "";
				const assistantText = extractAssistantText(firstModel);
				const errorMessage = typeof firstModel.errorMessage === "string" ? firstModel.errorMessage.trim() : "";

				if (stopReason === "error") {
					const detail = errorMessage || assistantText || "Assistant run failed";
					messages.push({
						id: `entry-e-${entryId}`,
						role: "error",
						text: detail,
						createdAt: ts > 0 ? ts : lastTimestamp,
						status: "failed",
						errorDetail: detail,
					});
					continue;
				}

				if (stopReason === "aborted") {
					if (assistantText !== "") {
						messages.push({
							id: `entry-a-${entryId}`,
							role: "assistant",
							text: assistantText,
							createdAt: ts > 0 ? ts : lastTimestamp,
							status: "stopped",
						});
					}
					continue;
				}

				// Only show completed assistant text (skip empty tool-call-only intermediate frames).
				if (assistantText !== "" && (stopReason === "stop" || stopReason === "" || stopReason === "length")) {
					messages.push({
						id: `entry-a-${entryId}`,
						role: "assistant",
						text: assistantText,
						createdAt: ts > 0 ? ts : lastTimestamp,
						status: "answered",
					});
				}
			}
		}
	}

	if (Array.isArray(inbox?.items)) {
		for (const item of inbox.items) {
			if (!isRecord(item)) continue;
			if (item.mode === "write") continue;
			const entryKind = isRecord(item.entry) && typeof item.entry.kind === "string" ? item.entry.kind : undefined;
			if (
				entryKind === "pi.things.reply" ||
				entryKind === "pi.things.request-status" ||
				entryKind === "pi.things.elevation-ended"
			) {
				continue;
			}
			const text = extractUserText(isRecord(item.entry) ? item.entry : undefined, item.content);
			if (text !== "") {
				const itemId = typeof item.id === "number" ? item.id : messages.length + 1;
				messages.push({
					id: `queued-u-${itemId}`,
					role: "user",
					text,
					createdAt: lastTimestamp > 0 ? lastTimestamp + itemId : Date.now(),
					status: "sending",
				});
			}
		}
	}

	const liveRunning = live?.run !== undefined;
	const isRunning = liveRunning || agentRun?.kind === "busy";
	const streamingText = isRunning ? textFromContent(live?.generation?.message?.content).trim() : "";

	let runFailure: SessionChatState["runFailure"] = null;
	if (!isRunning) {
		if (live?.runFailure && typeof live.runFailure.reason === "string" && live.runFailure.reason !== "") {
			runFailure = {
				reason: live.runFailure.reason,
				...(typeof live.runFailure.detail === "string" && live.runFailure.detail.trim() !== ""
					? { detail: live.runFailure.detail.trim() }
					: {}),
			};
		} else if (agentRun?.kind === "failed" && agentRun.reason !== undefined && agentRun.reason !== "") {
			runFailure = {
				reason: agentRun.reason,
				...(agentRun.detail !== undefined && agentRun.detail.trim() !== ""
					? { detail: agentRun.detail.trim() }
					: {}),
			};
		}
	}

	const runStopped = !isRunning && runFailure === null && agentRun?.kind === "stopped";

	if (messages.length === 0 && !isRunning && streamingText === "" && runFailure === null && !runStopped) {
		return EMPTY_CHAT_STATE;
	}

	return {
		messages,
		isRunning,
		streamingText,
		runFailure,
		runStopped,
	};
}

/** Filters optimistic messages already reflected in the committed/queued backing session messages. */
export function reconcileOptimisticMessages(
	optimistic: readonly {
		readonly requestId: string;
		readonly botId: string;
		readonly text: string;
		readonly createdAt: number;
		readonly status: "sending" | "sent" | "failed";
		readonly error?: string | undefined;
	}[],
	sessionMessages: readonly SessionChatMessage[],
): readonly SessionChatMessage[] {
	const out: SessionChatMessage[] = [];
	const usedIndices = new Set<number>();

	for (const pending of optimistic) {
		const trimmed = pending.text.trim();
		const matchIndex = sessionMessages.findIndex((msg, index) => {
			if (usedIndices.has(index)) return false;
			if (msg.role !== "user") return false;
			if (msg.text.trim() !== trimmed) return false;
			// Match messages committed near or after the optimistic send time (allow browser/server clock skew).
			return msg.createdAt === 0 || msg.createdAt >= pending.createdAt - 120_000;
		});
		if (matchIndex !== -1) {
			usedIndices.add(matchIndex);
			continue;
		}
		out.push({
			id: `opt-${pending.requestId}`,
			role: "user",
			text: pending.text,
			createdAt: pending.createdAt,
			status: pending.status,
			errorDetail: pending.error,
		});
	}
	return out;
}
