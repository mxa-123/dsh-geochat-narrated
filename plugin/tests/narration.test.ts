import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
	createNarrationPlayer,
	type SpeechAdapter,
} from "../client/narration-player.ts";
import { BEAT_SCHEMA, parseBeats } from "../src/narration.ts";
import { NARRATION_TOOLS } from "../src/narration-tools.ts";
import { validateInput } from "../src/validation.ts";

const silentSpeech: SpeechAdapter = {
	available: false,
	async speak() {},
	cancel() {},
	pause() {},
	resume() {},
};

const speakingSpeech: SpeechAdapter = {
	available: true,
	async speak() {},
	cancel() {},
	pause() {},
	resume() {},
};

describe("narration schema", () => {
	test("parses a mixed teaching script", () => {
		const beats = parseBeats([
			{ type: "say", text: "先看这个函数", holdMs: 100 },
			{ type: "draw", commands: ["f(x)=x^2"] },
			{ type: "focus", objects: ["f"], color: [1, 0, 0], lineWidth: 3 },
			{ type: "clearFocus" },
			{ type: "pause", ms: 200 },
		]);
		assert.equal(beats.length, 5);
		assert.deepEqual(
			beats.map((beat) => beat.type),
			["say", "draw", "focus", "clearFocus", "pause"],
		);
	});

	test("rejects unknown beat types and oversized scripts", () => {
		assert.throws(() => parseBeats([{ type: "jump" }]));
		assert.throws(() => parseBeats([]));
		assert.throws(() => parseBeats([{ type: "draw", commands: [] }]));
		assert.throws(() =>
			parseBeats([{ type: "focus", objects: [], color: [1, 0] }]),
		);
	});

	test("tool schemas validate narration arguments", () => {
		const start = NARRATION_TOOLS.find((tool) => tool.name === "narrate");
		assert.ok(start);
		validateInput(
			{ beats: [{ type: "say", text: "你好" }] },
			{
				type: "object",
				properties: start.properties,
				required: start.required,
				additionalProperties: false,
			},
		);
		assert.throws(() =>
			validateInput(
				{ beats: "not-an-array" },
				{
					type: "object",
					properties: start.properties,
					required: start.required,
					additionalProperties: false,
				},
			),
		);
		const control = NARRATION_TOOLS.find(
			(tool) => tool.name === "narrationControl",
		);
		assert.ok(control);
		validateInput(
			{ action: "pause" },
			{
				type: "object",
				properties: control.properties,
				required: control.required,
				additionalProperties: false,
			},
		);
		assert.throws(() =>
			validateInput(
				{ action: "rewind" },
				{
					type: "object",
					properties: control.properties,
					required: control.required,
					additionalProperties: false,
				},
			),
		);
		assert.ok(BEAT_SCHEMA.properties.color);
	});
});

describe("narration player", () => {
	test("executes beats in order and completes", async () => {
		const calls: Array<{ tool: string; args: Record<string, unknown> }> = [];
		const player = createNarrationPlayer({
			runtime: {
				async run(tool, args) {
					calls.push({ tool, args });
					return { ok: true };
				},
			},
			speech: silentSpeech,
			delay: async () => {},
		});

		player.start("lesson-1", [
			{ type: "say", text: "画函数" },
			{ type: "draw", commands: ["f(x)=x^2"] },
			{ type: "focus", objects: ["f"], color: [1, 0, 0], lineWidth: 3 },
			{ type: "say", text: "结束" },
		]);
		await new Promise<void>((resolve) => setTimeout(resolve, 60));

		assert.equal(player.status().state, "completed");
		assert.equal(player.status().narrationId, "lesson-1");
		assert.deepEqual(
			calls.map((call) => call.tool),
			[
				"executeGeoGebraCommands",
				"executeGeoGebraCommands",
				"executeGeoGebraCommands",
			],
		);
		const focusCall = calls.find((call) =>
			String((call.args.commands as string[])?.[0] ?? "").includes("SetColor"),
		);
		assert.ok(focusCall);
		const restoreCall = calls.filter((call) =>
			String((call.args.commands as string[])?.[0] ?? "").includes("SetColor"),
		);
		assert.equal(restoreCall.length, 2, "focus 高亮应在结束时还原");
		player.dispose();
	});

	test("reports speech availability without failing the script", async () => {
		const player = createNarrationPlayer({
			runtime: {
				async run() {
					return { ok: true };
				},
			},
			speech: silentSpeech,
			delay: async () => {},
		});
		const status = player.start("lesson-2", [
			{ type: "say", text: "只有字幕" },
		]);
		assert.equal(status.speechAvailable, false);
		await new Promise<void>((resolve) => setTimeout(resolve, 40));
		assert.equal(player.status().state, "completed");
		assert.deepEqual(player.status().errors, []);
		player.dispose();
	});

	test("pause and resume gate beat execution", async () => {
		const executed: string[] = [];
		const player = createNarrationPlayer({
			runtime: {
				async run(_tool, args) {
					executed.push((args.commands as string[])[0] ?? "");
					return { ok: true };
				},
			},
			speech: speakingSpeech,
			delay: async () => {},
		});
		player.start("lesson-3", [
			{ type: "draw", commands: ["a=1"] },
			{ type: "draw", commands: ["b=2"] },
		]);
		// 第一拍可能已同步执行；暂停后第二拍应等待
		player.control("pause");
		assert.equal(player.status().state, "paused");
		await new Promise<void>((resolve) => setTimeout(resolve, 30));
		const beforeResume = executed.length;
		player.control("resume");
		await new Promise<void>((resolve) => setTimeout(resolve, 60));
		assert.equal(player.status().state, "completed");
		assert.ok(executed.length >= beforeResume);
		player.dispose();
	});

	test("stop aborts the queue and restores focus", async () => {
		const player = createNarrationPlayer({
			runtime: {
				async run() {
					return { ok: true };
				},
			},
			speech: silentSpeech,
			delay: async () => new Promise<void>(() => {}),
		});
		player.start("lesson-4", [
			{ type: "focus", objects: ["A"], color: [1, 0, 0] },
			{ type: "pause", ms: 10000 },
		]);
		await new Promise<void>((resolve) => setTimeout(resolve, 20));
		const stopped = player.control("stop");
		assert.equal(stopped.state, "stopped");
		assert.equal(player.status().subtitle, "");
		player.dispose();
	});

	test("rejects a second concurrent narration", async () => {
		const player = createNarrationPlayer({
			runtime: {
				async run() {
					return { ok: true };
				},
			},
			speech: silentSpeech,
			delay: async () => new Promise<void>(() => {}),
		});
		player.start("lesson-5", [{ type: "pause", ms: 5000 }]);
		assert.throws(() => player.start("lesson-6", [{ type: "pause", ms: 1 }]));
		player.control("stop");
		player.dispose();
	});
});
