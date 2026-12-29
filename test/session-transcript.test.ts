// Unit tests for parsing Pi Roam backing session conversations into chronological BotThread chat items.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { INPUT_ENTRY } from "@earendil-works/pi-roam/v1/harness";
import { parseSessionConversation, reconcileOptimisticMessages } from "../components/session-transcript.ts";

describe("session-transcript parser", () => {
	it("strips harness sender blocks and extracts chronological user + assistant replies", () => {
		const view = {
			entries: [
				{
					id: 1,
					kind: INPUT_ENTRY,
					data: { author: { kind: "person", person: "p-1", name: "Alex" } },
					model: [
						{
							role: "user",
							timestamp: 1000,
							content: [
								{ type: "text", text: "<sender>Alex</sender>" },
								{ type: "text", text: "What is due today?" },
							],
						},
					],
				},
				{
					id: 2,
					kind: "pi.assistant",
					model: [
						{
							role: "assistant",
							timestamp: 2000,
							stopReason: "toolUse",
							content: [{ type: "thinking", thinking: "Checking notes" }],
						},
					],
				},
				{
					id: 3,
					kind: "pi.assistant",
					model: [
						{
							role: "assistant",
							timestamp: 3000,
							stopReason: "stop",
							content: [{ type: "text", text: "Two items: Q3 quote and launch checklist." }],
						},
					],
				},
			],
			docs: { "pi.live": {} },
		};

		const parsed = parseSessionConversation(view, { kind: "idle" });
		assert.equal(parsed.isRunning, false);
		assert.equal(parsed.runFailure, null);
		assert.equal(parsed.messages.length, 2);
		assert.deepEqual(parsed.messages[0], {
			id: "entry-u-1",
			role: "user",
			text: "What is due today?",
			createdAt: 1000,
			status: "sent",
		});
		assert.deepEqual(parsed.messages[1], {
			id: "entry-a-3",
			role: "assistant",
			text: "Two items: Q3 quote and launch checklist.",
			createdAt: 3000,
			status: "answered",
		});
	});

	it("surfaces live running state, streaming text, and honest error entries", () => {
		const running = parseSessionConversation(
			{
				entries: [],
				docs: {
					"pi.live": {
						run: { taskId: 42 },
						generation: { message: { content: [{ type: "text", text: "Drafting reply" }] } },
					},
				},
			},
			null,
		);
		assert.equal(running.isRunning, true);
		assert.equal(running.streamingText, "Drafting reply");

		const failedEntry = parseSessionConversation(
			{
				entries: [
					{
						id: 5,
						kind: "pi.assistant",
						model: [
							{
								role: "assistant",
								timestamp: 4000,
								stopReason: "error",
								errorMessage: "No API key configured for provider",
								content: [],
							},
						],
					},
				],
				docs: {
					"pi.live": {
						runFailure: { reason: "no_model", detail: "No model chosen" },
					},
				},
			},
			{ kind: "failed", reason: "no_model", detail: "No model chosen" },
		);
		assert.equal(failedEntry.isRunning, false);
		assert.equal(failedEntry.messages[0]?.role, "error");
		assert.equal(failedEntry.messages[0]?.errorDetail, "No API key configured for provider");
		assert.deepEqual(failedEntry.runFailure, { reason: "no_model", detail: "No model chosen" });
	});

	it("reconciles optimistic user messages against committed session entries without duplicates", () => {
		const sessionMessages = [
			{ id: "entry-u-1", role: "user" as const, text: "Hello Chief", createdAt: 50_000, status: "sent" as const },
		];
		const optimistic = [
			{ requestId: "req-1", botId: "chief", text: "Hello Chief", createdAt: 49_500, status: "sent" as const },
			{
				requestId: "req-2",
				botId: "chief",
				text: "Follow up question",
				createdAt: 51_000,
				status: "sending" as const,
			},
		];

		const unmatched = reconcileOptimisticMessages(optimistic, sessionMessages);
		assert.equal(unmatched.length, 1);
		assert.equal(unmatched[0]?.id, "opt-req-2");
		assert.equal(unmatched[0]?.text, "Follow up question");
	});
});
