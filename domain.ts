// Pure domain constants, seed data, validation helpers, attention budget, and approval state machine for `roambots`.

import { type EpochMs, epochOf, invalid, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ApprovalCardRow, AttentionRow, BotRow, TopicRow } from "./tables.ts";

export type AvatarStyleValue = "chief" | "scout" | "closer" | "writer" | "keeper" | "custom";
export type ThinkingTierValue = "low" | "medium" | "high" | "";
export type ProactivityOverrideValue = "inherit" | "on" | "off";
export type BotStatusValue = "active" | "paused" | "archived";
export type TopicPriorityValue = "urgent" | "normal" | "digest";
export type TopicCategoryValue = "topics" | "follow_ups" | "alerts";
export type ProactiveItemKind = "question" | "update" | "draft" | "brief";
export type ApprovalActionKind =
	| "email_send"
	| "message_send"
	| "doc_edit"
	| "task_create"
	| "session_dispatch"
	| "custom";
export type ApprovalStatus = "waiting" | "approved" | "edited" | "skipped" | "cancelled";
export type ApprovalDecision = "approved" | "edited" | "skipped" | "cancelled";
export type FeedbackVerdict = "useful" | "not_useful";
export type BudgetDisposition = "emit" | "rollup" | "suppress" | "dedupe";
export type BudgetDecisionReason =
	| "emitted"
	| "chief_rollup"
	| "quiet_hours_rollup"
	| "hourly_cap_rollup"
	| "proactivity_off"
	| "bot_missing"
	| "topic_disabled"
	| "below_sensitivity_threshold"
	| "quiet_hours"
	| "hourly_cap"
	| "no_rollup_target"
	| "deduped";

export const DEDUPE_WINDOW_MS = 24 * 60 * 60 * 1000;
export const HOURLY_WINDOW_MS = 60 * 60 * 1000;
export const MIN_SENSITIVITY = 10;
export const MAX_SENSITIVITY = 95;
export const USEFUL_SENSITIVITY_DELTA = 8;
export const NOT_USEFUL_SENSITIVITY_DELTA = -12;
export const MAX_CHECK_RUN_SUMMARY_BYTES = 18_000;

export interface CandidateApprovalDraft {
	readonly actionKind: ApprovalActionKind;
	readonly title: string;
	readonly targetLabel: string;
	readonly targetValue: string;
	readonly subject: string;
	readonly body: string;
	readonly diffText?: string;
}

export interface ProactiveCandidate {
	readonly botId: string;
	readonly topicId: string;
	readonly kind: ProactiveItemKind;
	readonly title: string;
	readonly body: string;
	readonly sourceAdapter: string;
	readonly sourceRef: string;
	readonly excerpt: string;
	readonly signal: string;
	readonly score: number;
	readonly priority?: TopicPriorityValue;
	readonly approval?: CandidateApprovalDraft;
}

export interface PolicySnapshot {
	readonly masterEnabled: boolean;
	readonly chiefRollupEnabled: boolean;
	readonly maxPingsPerHour: number;
	readonly recentEmittedInHour: number;
	readonly quietHoursEnabled: boolean;
	readonly inQuietHours: boolean;
	readonly timezone: string;
	readonly topicEnabled: boolean;
	readonly topicSensitivity: number;
	readonly botStatus: string;
	readonly botProactivityOverride: string;
}

export interface ProactiveTrace {
	readonly source: string;
	readonly topic: string;
	readonly signal: string;
	readonly score: number;
	readonly threshold: number;
	readonly budgetDecision: BudgetDecisionReason;
	readonly rollupApplied: boolean;
	readonly policySnapshot: PolicySnapshot;
	readonly excerptSha256: string;
	readonly checkedAt: number;
}

export interface CandidateEvaluation {
	readonly candidate: ProactiveCandidate;
	readonly dedupeKey: string;
	readonly disposition: BudgetDisposition;
	readonly reason: BudgetDecisionReason;
	readonly targetBotId: string;
	readonly itemKind: ProactiveItemKind;
	readonly effectivePriority: TopicPriorityValue;
	readonly score: number;
	readonly threshold: number;
	readonly rolledUp: boolean;
	readonly trace: ProactiveTrace;
}

export interface CheckInDisposition {
	readonly title: string;
	readonly topicId: string;
	readonly disposition: BudgetDisposition;
	readonly reason: BudgetDecisionReason;
}

export interface ApprovalAuditEntry {
	readonly at: number;
	readonly actor: string;
	readonly from: string;
	readonly to: ApprovalStatus;
	readonly note: string;
	readonly diff?: string;
}

export interface SeedBotSpec {
	readonly botId: string;
	readonly slug: string;
	readonly name: string;
	readonly role: string;
	readonly persona: string;
	readonly color: string;
	readonly avatarStyle: AvatarStyleValue;
	readonly sortOrder: number;
}

export interface SeedTopicSpec {
	readonly topicId: string;
	readonly label: string;
	readonly example: string;
	readonly category: TopicCategoryValue;
	readonly enabled: boolean;
	readonly priority: TopicPriorityValue;
	readonly sensitivity: number;
	readonly sortOrder: number;
}

export interface SourceConfigEntry {
	readonly id: string;
	readonly label: string;
	readonly enabled: boolean;
	readonly readOnly: true;
}

/** Default 5-bot coworker roster seeded idempotently per workspace. */
export const DEFAULT_SEED_BOTS: readonly SeedBotSpec[] = [
	{
		botId: "chief",
		slug: "chief",
		name: "Chief",
		role: "Chief of staff",
		persona:
			"Coordinate priorities across coworker bots, batch non-urgent updates into calm briefs, and surface urgent approvals immediately.",
		color: "#7E8BFF",
		avatarStyle: "chief",
		sortOrder: 0,
	},
	{
		botId: "scout",
		slug: "scout",
		name: "Scout",
		role: "Research",
		persona: "Track research questions, open threads, and source signals without interrupting deep focus.",
		color: "#34D399",
		avatarStyle: "scout",
		sortOrder: 1,
	},
	{
		botId: "closer",
		slug: "closer",
		name: "Closer",
		role: "Sales",
		persona: "Watch deal deadlines, buyer replies, and draft follow-ups for human approval before anything is sent.",
		color: "#F87171",
		avatarStyle: "closer",
		sortOrder: 2,
	},
	{
		botId: "writer",
		slug: "writer",
		name: "Writer",
		role: "Content",
		persona: "Draft crisp outlines, release notes, and copy revisions ready for review.",
		color: "#FBBF24",
		avatarStyle: "writer",
		sortOrder: 3,
	},
	{
		botId: "keeper",
		slug: "keeper",
		name: "Keeper",
		role: "Operations",
		persona: "Monitor checklists, schedule conflicts, and operational runbooks.",
		color: "#E879F9",
		avatarStyle: "keeper",
		sortOrder: 4,
	},
];

/** Default 5 proactivity topics seeded idempotently per workspace. */
export const DEFAULT_SEED_TOPICS: readonly SeedTopicSpec[] = [
	{
		topicId: "deadlines",
		label: "Deadlines",
		example: "Quote is due at 3. Want a draft?",
		category: "topics",
		enabled: true,
		priority: "urgent",
		sensitivity: 50,
		sortOrder: 0,
	},
	{
		topicId: "replies",
		label: "Replies",
		example: "Did Maya approve the budget?",
		category: "follow_ups",
		enabled: true,
		priority: "normal",
		sensitivity: 50,
		sortOrder: 1,
	},
	{
		topicId: "next_steps",
		label: "Next steps",
		example: "Want a checklist for launch?",
		category: "topics",
		enabled: true,
		priority: "normal",
		sensitivity: 50,
		sortOrder: 2,
	},
	{
		topicId: "conflicts",
		label: "Conflicts",
		example: "Two reviews overlap Friday at 11.",
		category: "alerts",
		enabled: true,
		priority: "urgent",
		sensitivity: 50,
		sortOrder: 3,
	},
	{
		topicId: "ideas",
		label: "Ideas",
		example: "Save suggestions without alerts.",
		category: "topics",
		enabled: false,
		priority: "digest",
		sensitivity: 50,
		sortOrder: 4,
	},
];

/** Default built-in read-only source adapters. */
export const DEFAULT_SOURCES_CONFIG: readonly SourceConfigEntry[] = [
	{ id: "pi_sessions", label: "Sessions", enabled: true, readOnly: true },
	{ id: "pi_requests", label: "Requests", enabled: true, readOnly: true },
	{ id: "pi_docs", label: "Docs", enabled: true, readOnly: true },
];

export const DEFAULT_BOT_COLOR = "#7E8BFF";

const HEX_COLOR_RX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const SEMANTIC_VAR_RX = /^var\(--semantic-[a-z0-9-]+\)$/;

/** Builds the initial seeded bot rows for a workspace. */
export function buildDefaultBotRows(workspace: WorkspaceId, now: EpochMs): BotRow[] {
	return DEFAULT_SEED_BOTS.map((spec) => ({
		workspace,
		botId: spec.botId,
		slug: spec.slug,
		name: spec.name,
		role: spec.role,
		persona: spec.persona,
		color: spec.color,
		avatarStyle: spec.avatarStyle,
		modelId: "",
		thinkingTier: "",
		status: "active",
		boundSessionId: "",
		proactivityOverride: "inherit",
		sortOrder: spec.sortOrder,
		unreadCount: 0,
		lastReadAt: now,
		lastActivityAt: now,
		createdAt: now,
		updatedAt: now,
	}));
}

/** Builds the initial seeded topic rows for a workspace. */
export function buildDefaultTopicRows(workspace: WorkspaceId, now: EpochMs): TopicRow[] {
	return DEFAULT_SEED_TOPICS.map((spec) => ({
		workspace,
		topicId: spec.topicId,
		label: spec.label,
		example: spec.example,
		category: spec.category,
		enabled: spec.enabled,
		priority: spec.priority,
		sensitivity: spec.sensitivity,
		sortOrder: spec.sortOrder,
		updatedAt: now,
	}));
}

/** Builds the default attention settings row for a workspace. */
export function buildDefaultAttentionRow(workspace: WorkspaceId, now: EpochMs): AttentionRow {
	return {
		workspace,
		masterEnabled: true,
		chiefRollupEnabled: false,
		maxPingsPerHour: 4,
		quietHoursEnabled: false,
		quietStartHour: 22,
		quietEndHour: 8,
		timezone: "UTC",
		enabledSourcesJson: JSON.stringify(DEFAULT_SOURCES_CONFIG),
		checkIntervalSeconds: 0,
		updatedAt: now,
	};
}

/** Converts a numeric epoch millisecond timestamp into a branded `EpochMs`. */
export function toEpochMs(ms: number): EpochMs {
	return epochOf(ms);
}

/** Validates a UTF-16 string argument (no NUL bytes, well-formed surrogates, bounded length). */
export function validateText(
	value: string,
	field: string,
	options: { readonly min?: number; readonly max: number; readonly trim?: boolean },
): string {
	if (!value.isWellFormed()) throw invalid("args", `${field} contains invalid UTF-16`);
	if (value.includes("\0")) throw invalid("args", `${field} cannot contain NUL bytes`);
	const normalized = options.trim ? value.trim() : value;
	const min = options.min ?? 0;
	if (normalized.length < min) throw invalid("args", `${field} must be at least ${min} character(s)`);
	if (normalized.length > options.max) throw invalid("args", `${field} must be at most ${options.max} character(s)`);
	return normalized;
}

/** Validates a bot accent color (hex `#RGB`/`#RRGGBB` or `var(--semantic-...)`). */
export function validateColor(raw: string): string {
	const value = validateText(raw, "color", { min: 1, max: 64, trim: true });
	if (!HEX_COLOR_RX.test(value) && !SEMANTIC_VAR_RX.test(value)) {
		throw invalid("args", "color must be a #RGB/#RRGGBB hex value or var(--semantic-...) token");
	}
	return value;
}

/** Validates an IANA timezone string using `Intl.DateTimeFormat`. */
export function validateTimezone(raw: string): string {
	const tz = validateText(raw, "timezone", { min: 1, max: 64, trim: true });
	try {
		new Intl.DateTimeFormat("en-US", { timeZone: tz });
	} catch {
		throw invalid("args", `invalid IANA timezone: ${tz}`);
	}
	return tz;
}

/** Validates check-in interval: `0` (manual only) or `30..86400` seconds. */
export function validateCheckInterval(seconds: number): number {
	if (!Number.isInteger(seconds)) throw invalid("args", "checkIntervalSeconds must be an integer");
	if (seconds !== 0 && (seconds < 30 || seconds > 86400)) {
		throw invalid("args", "checkIntervalSeconds must be 0 or between 30 and 86400");
	}
	return seconds;
}

/** Validates and canonicalizes `enabledSourcesJson`, enforcing `readOnly === true` on every entry. */
export function validateEnabledSourcesJson(raw: string): string {
	const text = validateText(raw, "enabledSourcesJson", { min: 2, max: 4000, trim: true });
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		throw invalid("args", "enabledSourcesJson must be valid JSON");
	}
	if (!Array.isArray(parsed) || parsed.length > 50) {
		throw invalid("args", "enabledSourcesJson must be a JSON array of at most 50 sources");
	}
	const seen = new Set<string>();
	const normalized: SourceConfigEntry[] = [];
	for (const entry of parsed) {
		if (typeof entry !== "object" || entry === null) {
			throw invalid("args", "each enabledSourcesJson entry must be an object");
		}
		const rec = entry as Record<string, unknown>;
		if (typeof rec.id !== "string" || typeof rec.label !== "string" || typeof rec.enabled !== "boolean") {
			throw invalid("args", "each source entry requires string id, string label, and boolean enabled");
		}
		if (rec.readOnly !== true) {
			throw invalid("args", `source "${rec.id}" must declare readOnly: true`);
		}
		const id = validateText(rec.id, "source.id", { min: 1, max: 64, trim: true });
		const label = validateText(rec.label, "source.label", { min: 1, max: 80, trim: true });
		if (seen.has(id)) throw invalid("args", `duplicate source id "${id}"`);
		seen.add(id);
		normalized.push({ id, label, enabled: rec.enabled, readOnly: true });
	}
	return JSON.stringify(normalized);
}

/** Converts a bot name to a lowercase kebab-case slug. */
export function slugifyBotName(name: string): string {
	const base = name
		.toLowerCase()
		.normalize("NFKD")
		.replace(/[\u0300-\u036f]/g, "")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 48);
	return base.length > 0 ? base : "bot";
}

/** Disambiguates `base` against existing slugs (`base`, `base-2`, `base-3`, ...). */
export function allocateUniqueSlug(base: string, existingSlugs: ReadonlySet<string>): string {
	if (!existingSlugs.has(base)) return base;
	let suffix = 2;
	while (existingSlugs.has(`${base}-${suffix}`)) {
		suffix += 1;
	}
	return `${base}-${suffix}`;
}

/** Clamps a number to the closed interval `[min, max]`. */
export function clamp(value: number, min: number, max: number): number {
	if (value < min) return min;
	if (value > max) return max;
	return value;
}

const SHA256_K = new Uint32Array([
	0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98,
	0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
	0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8,
	0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
	0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819,
	0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
	0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7,
	0xc67178f2,
]);

const UTF8_ENCODER = new TextEncoder();

/** Pure FIPS 180-4 SHA-256 hex digest (portable across Node and browser). */
export function sha256Hex(input: string): string {
	const data = UTF8_ENCODER.encode(input);
	const bitLen = data.length * 8;
	const paddedLen = Math.ceil((data.length + 9) / 64) * 64;
	const buf = new Uint8Array(paddedLen);
	buf.set(data);
	buf[data.length] = 0x80;
	const view = new DataView(buf.buffer);
	view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
	view.setUint32(paddedLen - 4, bitLen >>> 0, false);

	let h0 = 0x6a09e667;
	let h1 = 0xbb67ae85;
	let h2 = 0x3c6ef372;
	let h3 = 0xa54ff53a;
	let h4 = 0x510e527f;
	let h5 = 0x9b05688c;
	let h6 = 0x1f83d9ab;
	let h7 = 0x5be0cd19;

	const w = new Uint32Array(64);
	for (let offset = 0; offset < paddedLen; offset += 64) {
		for (let i = 0; i < 16; i++) {
			w[i] = view.getUint32(offset + i * 4, false);
		}
		for (let i = 16; i < 64; i++) {
			const x0 = w[i - 15]!;
			const s0 = ((x0 >>> 7) | (x0 << 25)) ^ ((x0 >>> 18) | (x0 << 14)) ^ (x0 >>> 3);
			const x1 = w[i - 2]!;
			const s1 = ((x1 >>> 17) | (x1 << 15)) ^ ((x1 >>> 19) | (x1 << 13)) ^ (x1 >>> 10);
			w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
		}
		let a = h0;
		let b = h1;
		let c = h2;
		let d = h3;
		let e = h4;
		let f = h5;
		let g = h6;
		let h = h7;
		for (let i = 0; i < 64; i++) {
			const s1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
			const ch = (e & f) ^ (~e & g);
			const temp1 = (h + s1 + ch + SHA256_K[i]! + w[i]!) >>> 0;
			const s0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
			const maj = (a & b) ^ (a & c) ^ (b & c);
			const temp2 = (s0 + maj) >>> 0;
			h = g;
			g = f;
			f = e;
			e = (d + temp1) >>> 0;
			d = c;
			c = b;
			b = a;
			a = (temp1 + temp2) >>> 0;
		}
		h0 = (h0 + a) >>> 0;
		h1 = (h1 + b) >>> 0;
		h2 = (h2 + c) >>> 0;
		h3 = (h3 + d) >>> 0;
		h4 = (h4 + e) >>> 0;
		h5 = (h5 + f) >>> 0;
		h6 = (h6 + g) >>> 0;
		h7 = (h7 + h) >>> 0;
	}

	return [h0, h1, h2, h3, h4, h5, h6, h7].map((n) => n.toString(16).padStart(8, "0")).join("");
}

/** Normalizes a candidate title for deterministic deduplication. */
export function normalizeTitle(title: string): string {
	return title.trim().toLowerCase().replace(/\s+/g, " ");
}

/** Computes a deterministic SHA-256 deduplication key for a proactive candidate. */
export function computeDedupeKey(input: {
	readonly botId: string;
	readonly topicId: string;
	readonly sourceAdapter: string;
	readonly sourceRef: string;
	readonly title: string;
}): string {
	return sha256Hex(
		[input.botId, input.topicId, input.sourceAdapter, input.sourceRef, normalizeTitle(input.title)].join("\u001f"),
	);
}

/** Computes the SHA-256 digest of a source excerpt for trace records. */
export function computeExcerptSha256(excerpt: string): string {
	return sha256Hex(excerpt);
}

/** Converts a topic sensitivity (`1..100`) to its effective minimum ping score threshold (`10..95`). */
export function sensitivityThreshold(sensitivity: number): number {
	return clamp(100 - sensitivity, MIN_SENSITIVITY, MAX_SENSITIVITY);
}

/** Computes the next topic sensitivity after a 1-tap `Useful` (+8) or `Not useful` (-12) verdict. */
export function nextSensitivityForVerdict(previous: number, verdict: FeedbackVerdict): number {
	const delta = verdict === "useful" ? USEFUL_SENSITIVITY_DELTA : NOT_USEFUL_SENSITIVITY_DELTA;
	return clamp(Math.round(previous) + delta, MIN_SENSITIVITY, MAX_SENSITIVITY);
}

/** Extracts the local hour (`0..23`) for `nowMs` in `timezone`, safely falling back to `"UTC"` if invalid. */
export function getHourInTimezone(
	nowMs: number,
	timezone: string,
): { readonly hour: number; readonly effectiveTimezone: string } {
	let effectiveTimezone = timezone.trim() || "UTC";
	let formatter: Intl.DateTimeFormat;
	try {
		formatter = new Intl.DateTimeFormat("en-US", {
			timeZone: effectiveTimezone,
			hour: "2-digit",
			hourCycle: "h23",
		});
	} catch {
		effectiveTimezone = "UTC";
		formatter = new Intl.DateTimeFormat("en-US", {
			timeZone: "UTC",
			hour: "2-digit",
			hourCycle: "h23",
		});
	}
	const hourPart = formatter.formatToParts(new Date(nowMs)).find((part) => part.type === "hour")?.value;
	const parsed = hourPart !== undefined ? Number.parseInt(hourPart, 10) : 0;
	const hour = Number.isFinite(parsed) ? ((parsed % 24) + 24) % 24 : 0;
	return { hour, effectiveTimezone };
}

/** Evaluates whether `nowMs` falls within quiet hours (supporting midnight wrap, e.g. `22 -> 8`). */
export function isInQuietHours(
	nowMs: number,
	settings: Pick<AttentionRow, "quietHoursEnabled" | "quietStartHour" | "quietEndHour" | "timezone">,
): boolean {
	if (!settings.quietHoursEnabled) return false;
	const start = settings.quietStartHour;
	const end = settings.quietEndHour;
	if (start === end) return false;
	const { hour } = getHourInTimezone(nowMs, settings.timezone);
	if (start < end) {
		return hour >= start && hour < end;
	}
	return hour >= start || hour < end;
}

/** Parses `enabledSourcesJson`, returning only valid `readOnly: true` entries. */
export function parseEnabledSourcesJson(raw: string): SourceConfigEntry[] {
	try {
		const parsed: unknown = JSON.parse(raw);
		if (!Array.isArray(parsed)) return [...DEFAULT_SOURCES_CONFIG];
		const out: SourceConfigEntry[] = [];
		for (const item of parsed) {
			if (typeof item !== "object" || item === null) continue;
			const rec = item as Record<string, unknown>;
			if (
				typeof rec.id === "string" &&
				typeof rec.label === "string" &&
				typeof rec.enabled === "boolean" &&
				rec.readOnly === true
			) {
				out.push({ id: rec.id, label: rec.label, enabled: rec.enabled, readOnly: true });
			}
		}
		return out;
	} catch {
		return [...DEFAULT_SOURCES_CONFIG];
	}
}

/** Finds the active target bot for Chief Rollup (`chief` by ID/slug, or first active bot). */
export function findChiefRollupBotId(bots: readonly BotRow[]): string | null {
	const chief = bots.find((b) => (b.botId === "chief" || b.slug === "chief") && b.status === "active");
	if (chief !== undefined) return chief.botId;
	const fallback = bots.find((b) => b.status === "active");
	return fallback?.botId ?? null;
}

export interface EvaluateCandidateInput {
	readonly candidate: ProactiveCandidate;
	readonly botsById: ReadonlyMap<string, BotRow>;
	readonly topicsById: ReadonlyMap<string, TopicRow>;
	readonly settings: AttentionRow;
	readonly rollupTargetBotId: string | null;
	readonly recentEmittedInHour: number;
	readonly nowMs: number;
	readonly isDuplicate: boolean;
}

/** Evaluates one candidate against the ordered attention budget & Chief Rollup rules. */
export function evaluateCandidate(input: EvaluateCandidateInput): CandidateEvaluation {
	const { candidate, botsById, topicsById, settings, rollupTargetBotId, recentEmittedInHour, nowMs, isDuplicate } =
		input;
	const bot = botsById.get(candidate.botId);
	const topic = topicsById.get(candidate.topicId);
	const score = clamp(Math.round(candidate.score), 0, 100);
	const threshold = sensitivityThreshold(topic?.sensitivity ?? 50);
	const effectivePriority: TopicPriorityValue =
		candidate.priority ?? (topic?.priority as TopicPriorityValue | undefined) ?? "normal";
	const { effectiveTimezone } = getHourInTimezone(nowMs, settings.timezone);
	const inQuietHours = isInQuietHours(nowMs, settings);
	const dedupeKey = computeDedupeKey({
		botId: candidate.botId,
		topicId: candidate.topicId,
		sourceAdapter: candidate.sourceAdapter,
		sourceRef: candidate.sourceRef,
		title: candidate.title,
	});

	const policySnapshot: PolicySnapshot = {
		masterEnabled: settings.masterEnabled,
		chiefRollupEnabled: settings.chiefRollupEnabled,
		maxPingsPerHour: settings.maxPingsPerHour,
		recentEmittedInHour,
		quietHoursEnabled: settings.quietHoursEnabled,
		inQuietHours,
		timezone: effectiveTimezone,
		topicEnabled: topic?.enabled ?? false,
		topicSensitivity: topic?.sensitivity ?? 50,
		botStatus: bot?.status ?? "missing",
		botProactivityOverride: bot?.proactivityOverride ?? "inherit",
	};

	const buildResult = (
		disposition: BudgetDisposition,
		reason: BudgetDecisionReason,
		targetBotId: string,
		itemKind: ProactiveItemKind,
		rolledUp: boolean,
	): CandidateEvaluation => ({
		candidate,
		dedupeKey,
		disposition,
		reason,
		targetBotId,
		itemKind,
		effectivePriority,
		score,
		threshold,
		rolledUp,
		trace: {
			source: candidate.sourceAdapter,
			topic: candidate.topicId,
			signal: candidate.signal,
			score,
			threshold,
			budgetDecision: reason,
			rollupApplied: rolledUp,
			policySnapshot,
			excerptSha256: computeExcerptSha256(candidate.excerpt),
			checkedAt: nowMs,
		},
	});

	if (isDuplicate) {
		return buildResult("dedupe", "deduped", candidate.botId, candidate.kind, false);
	}

	// Step 1: master toggle, bot presence, active status, and per-bot proactivity override.
	if (!settings.masterEnabled) {
		return buildResult("suppress", "proactivity_off", candidate.botId, candidate.kind, false);
	}
	if (bot === undefined) {
		return buildResult("suppress", "bot_missing", candidate.botId, candidate.kind, false);
	}
	if (bot.status !== "active" || bot.proactivityOverride === "off") {
		return buildResult("suppress", "proactivity_off", bot.botId, candidate.kind, false);
	}

	// Step 2: topic enabled check.
	if (topic === undefined || !topic.enabled) {
		return buildResult("suppress", "topic_disabled", bot.botId, candidate.kind, false);
	}

	// Step 3: sensitivity threshold check.
	if (score < threshold) {
		return buildResult("suppress", "below_sensitivity_threshold", bot.botId, candidate.kind, false);
	}

	// Step 4: quiet hours check (urgent items bypass quiet hours).
	if (inQuietHours && effectivePriority !== "urgent") {
		if (settings.chiefRollupEnabled && rollupTargetBotId !== null) {
			return buildResult("rollup", "quiet_hours_rollup", rollupTargetBotId, "brief", true);
		}
		return buildResult("suppress", "quiet_hours", bot.botId, candidate.kind, false);
	}

	// Step 5: hourly cap check (urgent items bypass hourly cap).
	if (recentEmittedInHour >= settings.maxPingsPerHour && effectivePriority !== "urgent") {
		if (settings.chiefRollupEnabled && rollupTargetBotId !== null) {
			return buildResult("rollup", "hourly_cap_rollup", rollupTargetBotId, "brief", true);
		}
		return buildResult("suppress", "hourly_cap", bot.botId, candidate.kind, false);
	}

	// Step 6: Chief Rollup calm mode (non-urgent items roll up into Chief's brief).
	if (settings.chiefRollupEnabled && effectivePriority !== "urgent") {
		if (rollupTargetBotId !== null) {
			return buildResult("rollup", "chief_rollup", rollupTargetBotId, "brief", true);
		}
		return buildResult("suppress", "no_rollup_target", bot.botId, candidate.kind, false);
	}

	// Step 7: direct emit to target bot.
	return buildResult("emit", "emitted", bot.botId, candidate.kind, false);
}

export interface EvaluateBatchInput {
	readonly candidates: readonly ProactiveCandidate[];
	readonly bots: readonly BotRow[];
	readonly topics: readonly TopicRow[];
	readonly settings: AttentionRow;
	readonly initialRecentEmittedInHour: number;
	readonly existingDedupeKeys: ReadonlySet<string>;
	readonly nowMs: number;
}

export interface BatchEvaluation {
	readonly evaluations: readonly CandidateEvaluation[];
	readonly emittedCount: number;
	readonly rolledUpCount: number;
	readonly suppressedCount: number;
	readonly dedupedCount: number;
	readonly dispositions: readonly CheckInDisposition[];
}

/** Evaluates a batch of candidates sequentially with intra-batch dedupe and live hourly cap tracking. */
export function evaluateBatch(input: EvaluateBatchInput): BatchEvaluation {
	const botsById = new Map(input.bots.map((b) => [b.botId, b]));
	const topicsById = new Map(input.topics.map((t) => [t.topicId, t]));
	const rollupTargetBotId = findChiefRollupBotId(input.bots);
	const seenDedupeKeys = new Set(input.existingDedupeKeys);
	let recentEmittedInHour = input.initialRecentEmittedInHour;

	const evaluations: CandidateEvaluation[] = [];
	const dispositions: CheckInDisposition[] = [];
	let emittedCount = 0;
	let rolledUpCount = 0;
	let suppressedCount = 0;
	let dedupedCount = 0;

	for (const candidate of input.candidates) {
		const dedupeKey = computeDedupeKey({
			botId: candidate.botId,
			topicId: candidate.topicId,
			sourceAdapter: candidate.sourceAdapter,
			sourceRef: candidate.sourceRef,
			title: candidate.title,
		});
		const isDuplicate = seenDedupeKeys.has(dedupeKey);
		const evaluation = evaluateCandidate({
			candidate,
			botsById,
			topicsById,
			settings: input.settings,
			rollupTargetBotId,
			recentEmittedInHour,
			nowMs: input.nowMs,
			isDuplicate,
		});
		evaluations.push(evaluation);
		dispositions.push({
			title: candidate.title,
			topicId: candidate.topicId,
			disposition: evaluation.disposition,
			reason: evaluation.reason,
		});

		if (evaluation.disposition === "emit") {
			emittedCount += 1;
			recentEmittedInHour += 1;
			seenDedupeKeys.add(dedupeKey);
		} else if (evaluation.disposition === "rollup") {
			rolledUpCount += 1;
			seenDedupeKeys.add(dedupeKey);
		} else if (evaluation.disposition === "dedupe") {
			dedupedCount += 1;
		} else {
			suppressedCount += 1;
		}
	}

	return {
		evaluations,
		emittedCount,
		rolledUpCount,
		suppressedCount,
		dedupedCount,
		dispositions,
	};
}

/** Serializes check-run dispositions bounded strictly below `maxBytes` (`< 20 KiB` default). */
export function formatCheckRunSummary(
	dispositions: readonly CheckInDisposition[],
	maxBytes = MAX_CHECK_RUN_SUMMARY_BYTES,
): string {
	const full = JSON.stringify(dispositions);
	if (UTF8_ENCODER.encode(full).length <= maxBytes) return full;
	const truncated: CheckInDisposition[] = [];
	for (const item of dispositions) {
		const next = [...truncated, item];
		if (UTF8_ENCODER.encode(JSON.stringify(next)).length > maxBytes) break;
		truncated.push(item);
	}
	return JSON.stringify(truncated);
}

/** Parses a card's append-only `auditJson` log safely. */
export function parseApprovalAudit(auditJson: string): ApprovalAuditEntry[] {
	try {
		const parsed: unknown = JSON.parse(auditJson);
		if (!Array.isArray(parsed)) return [];
		const entries: ApprovalAuditEntry[] = [];
		for (const item of parsed) {
			if (typeof item !== "object" || item === null) continue;
			const rec = item as Record<string, unknown>;
			if (
				typeof rec.at === "number" &&
				typeof rec.actor === "string" &&
				typeof rec.from === "string" &&
				typeof rec.to === "string" &&
				typeof rec.note === "string"
			) {
				entries.push({
					at: rec.at,
					actor: rec.actor,
					from: rec.from,
					to: rec.to as ApprovalStatus,
					note: rec.note,
					...(typeof rec.diff === "string" ? { diff: rec.diff } : {}),
				});
			}
		}
		return entries;
	} catch {
		return [];
	}
}

/** Builds a concise deterministic diff summary when an approval card is edited before sending. */
export function buildApprovalEditDiff(
	prevSubject: string,
	prevBody: string,
	nextSubject: string,
	nextBody: string,
): string {
	const lines: string[] = [];
	if (prevSubject !== nextSubject) {
		lines.push(`- Subject: ${prevSubject}`);
		lines.push(`+ Subject: ${nextSubject}`);
	}
	if (prevBody !== nextBody) {
		lines.push(`- Body: ${prevBody}`);
		lines.push(`+ Body: ${nextBody}`);
	}
	return lines.join("\n");
}

export interface ApprovalTransitionInput {
	readonly card: ApprovalCardRow;
	readonly decision: ApprovalDecision;
	readonly expectedVersion: number;
	readonly actor: string;
	readonly editedSubject?: string;
	readonly editedBody?: string;
	readonly note?: string;
	readonly nowMs: number;
}

export interface ApprovalTransitionResult {
	readonly nextStatus: ApprovalStatus;
	readonly nextVersion: number;
	readonly editedSubject: string;
	readonly editedBody: string;
	readonly resolvedSubject: string;
	readonly resolvedBody: string;
	readonly note: string;
	readonly auditJson: string;
	readonly shouldExecute: boolean;
}

/**
 * Pure fail-closed approval card state machine with optimistic concurrency and append-only audit trail.
 * Only transitions from `"waiting"` -> `"approved" | "edited" | "skipped" | "cancelled"` are permitted.
 */
export function computeApprovalTransition(input: ApprovalTransitionInput): ApprovalTransitionResult {
	const { card, decision, expectedVersion, actor, nowMs } = input;
	if (card.status !== "waiting") {
		throw invalid("args", `Approval card ${card.cardId} is already in terminal state "${card.status}"`);
	}
	if (!Number.isInteger(expectedVersion) || expectedVersion !== card.version) {
		throw invalid("args", `Stale approval card version: expected ${expectedVersion}, current ${card.version}`);
	}

	const note = input.note !== undefined ? validateText(input.note, "note", { min: 0, max: 500, trim: true }) : "";

	let editedSubject = card.editedSubject;
	let editedBody = card.editedBody;
	let resolvedSubject = card.subject;
	let resolvedBody = card.body;
	let diff: string | undefined;

	if (decision === "edited") {
		if (input.editedSubject === undefined && input.editedBody === undefined) {
			throw invalid("args", "Edited decision requires editedSubject or editedBody");
		}
		if (input.editedSubject !== undefined) {
			editedSubject = validateText(input.editedSubject, "editedSubject", { min: 1, max: 400, trim: true });
			resolvedSubject = editedSubject;
		}
		if (input.editedBody !== undefined) {
			editedBody = validateText(input.editedBody, "editedBody", { min: 1, max: 8000, trim: true });
			resolvedBody = editedBody;
		}
		if (resolvedBody.trim().length === 0) {
			throw invalid("args", "Edited approval payload body cannot be empty");
		}
		diff = buildApprovalEditDiff(card.subject, card.body, resolvedSubject, resolvedBody);
	}

	const priorAudit = parseApprovalAudit(card.auditJson);
	const nextEntry: ApprovalAuditEntry = {
		at: nowMs,
		actor,
		from: card.status,
		to: decision,
		note,
		...(diff !== undefined && diff.length > 0 ? { diff } : {}),
	};
	const auditJson = JSON.stringify([...priorAudit, nextEntry]);

	return {
		nextStatus: decision,
		nextVersion: card.version + 1,
		editedSubject,
		editedBody,
		resolvedSubject,
		resolvedBody,
		note,
		auditJson,
		shouldExecute: decision === "approved" || decision === "edited",
	};
}
