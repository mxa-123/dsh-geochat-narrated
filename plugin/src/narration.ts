// 边画边讲编排层：共享的分镜脚本 schema 与校验。
// 由 host 侧工具定义与 client 侧播放器共同引用，构建时 esbuild 分别打包两份。

export const NARRATION_VERSION = 1 as const;

export type Beat =
	| {
			readonly type: "say";
			readonly text: string;
			readonly lang?: string;
			readonly rate?: number;
			readonly pitch?: number;
			readonly holdMs?: number;
	  }
	| {
			readonly type: "draw";
			readonly commands: readonly string[];
			readonly resetBefore?: boolean;
			readonly note?: string;
	  }
	| {
			readonly type: "focus";
			readonly objects: readonly string[];
			readonly color?: readonly [number, number, number];
			readonly lineWidth?: number;
			readonly pointSize?: number;
			readonly note?: string;
	  }
	| {
			readonly type: "clearFocus";
			readonly note?: string;
	  }
	| {
			readonly type: "pause";
			readonly ms: number;
	  };

export type NarrationStatus = {
	readonly ok: boolean;
	readonly narrationId: string | null;
	readonly state:
		| "idle"
		| "running"
		| "paused"
		| "completed"
		| "failed"
		| "stopped";
	readonly beatIndex: number;
	readonly beatCount: number;
	readonly totalBeats: number;
	readonly currentBeatType: string | null;
	readonly subtitle: string;
	readonly speechAvailable: boolean;
	readonly errors: readonly string[];
};

const MAX_BEATS = 120;
const MAX_TEXT = 1000;
const MAX_COMMANDS = 100;
const MAX_OBJECTS = 32;
const MAX_ID = 128;
const MAX_HOLD_MS = 30_000;

function bad(path: string): never {
	throw new TypeError(`Invalid narration ${path}.`);
}

function record(value: unknown, path: string): Record<string, unknown> {
	if (!value || typeof value !== "object" || Array.isArray(value)) bad(path);
	return value as Record<string, unknown>;
}

function exactKeys(
	value: Record<string, unknown>,
	keys: readonly string[],
	path: string,
): void {
	const allowed = new Set(keys);
	for (const key of Object.keys(value)) if (!allowed.has(key)) bad(path);
}

function str(value: unknown, path: string, max: number, min = 1): string {
	if (typeof value !== "string" || value.length < min || value.length > max)
		bad(path);
	return value;
}

function num(value: unknown, path: string, min: number, max: number): number {
	if (
		typeof value !== "number" ||
		!Number.isFinite(value) ||
		value < min ||
		value > max
	)
		bad(path);
	return value;
}

function bool(value: unknown, path: string): boolean {
	if (typeof value !== "boolean") bad(path);
	return value;
}

function names(value: unknown, path: string): readonly string[] {
	if (!Array.isArray(value) || value.length < 1 || value.length > MAX_OBJECTS)
		bad(path);
	return value.map((item) => str(item, `${path}[]`, 180));
}

function commands(value: unknown, path: string): readonly string[] {
	if (!Array.isArray(value) || value.length < 1 || value.length > MAX_COMMANDS)
		bad(path);
	return value.map((item) => str(item, `${path}[]`, 5000));
}

function rgb(value: unknown, path: string): readonly [number, number, number] {
	if (!Array.isArray(value) || value.length !== 3) bad(path);
	return [
		num(value[0], `${path}[0]`, 0, 1),
		num(value[1], `${path}[1]`, 0, 1),
		num(value[2], `${path}[2]`, 0, 1),
	];
}

export function parseBeat(value: unknown): Beat {
	const beat = record(value, "beat");
	const type = str(beat.type, "beat.type", 24);
	if (type === "say") {
		exactKeys(
			beat,
			["type", "text", "lang", "rate", "pitch", "holdMs"],
			"beat.say",
		);
		return {
			type: "say",
			text: str(beat.text, "beat.say.text", MAX_TEXT),
			lang:
				beat.lang === undefined
					? undefined
					: str(beat.lang, "beat.say.lang", 16),
			rate:
				beat.rate === undefined
					? undefined
					: num(beat.rate, "beat.say.rate", 0.5, 2),
			pitch:
				beat.pitch === undefined
					? undefined
					: num(beat.pitch, "beat.say.pitch", 0, 2),
			holdMs:
				beat.holdMs === undefined
					? undefined
					: num(beat.holdMs, "beat.say.holdMs", 0, MAX_HOLD_MS),
		};
	}
	if (type === "draw") {
		exactKeys(beat, ["type", "commands", "resetBefore", "note"], "beat.draw");
		return {
			type: "draw",
			commands: commands(beat.commands, "beat.draw.commands"),
			resetBefore:
				beat.resetBefore === undefined
					? undefined
					: bool(beat.resetBefore, "beat.draw.resetBefore"),
			note:
				beat.note === undefined
					? undefined
					: str(beat.note, "beat.draw.note", MAX_TEXT),
		};
	}
	if (type === "focus") {
		exactKeys(
			beat,
			["type", "objects", "color", "lineWidth", "pointSize", "note"],
			"beat.focus",
		);
		return {
			type: "focus",
			objects: names(beat.objects, "beat.focus.objects"),
			color:
				beat.color === undefined
					? undefined
					: rgb(beat.color, "beat.focus.color"),
			lineWidth:
				beat.lineWidth === undefined
					? undefined
					: num(beat.lineWidth, "beat.focus.lineWidth", 1, 20),
			pointSize:
				beat.pointSize === undefined
					? undefined
					: num(beat.pointSize, "beat.focus.pointSize", 1, 20),
			note:
				beat.note === undefined
					? undefined
					: str(beat.note, "beat.focus.note", MAX_TEXT),
		};
	}
	if (type === "clearFocus") {
		exactKeys(beat, ["type", "note"], "beat.clearFocus");
		return {
			type: "clearFocus",
			note:
				beat.note === undefined
					? undefined
					: str(beat.note, "beat.clearFocus.note", MAX_TEXT),
		};
	}
	if (type === "pause") {
		exactKeys(beat, ["type", "ms"], "beat.pause");
		return { type: "pause", ms: num(beat.ms, "beat.pause.ms", 0, MAX_HOLD_MS) };
	}
	bad("beat.type");
}

export function parseBeats(value: unknown): readonly Beat[] {
	if (!Array.isArray(value) || value.length < 1 || value.length > MAX_BEATS)
		bad("beats");
	return value.map((item) => parseBeat(item));
}

export function parseNarrationId(value: unknown): string | null {
	if (value === null || value === undefined) return null;
	return str(value, "narrationId", MAX_ID);
}

export const BEAT_SCHEMA = {
	type: "object",
	additionalProperties: false,
	required: ["type"],
	properties: {
		type: {
			type: "string",
			enum: ["say", "draw", "focus", "clearFocus", "pause"],
		},
		text: { type: "string", minLength: 1, maxLength: MAX_TEXT },
		lang: { type: "string", minLength: 1, maxLength: 16 },
		rate: { type: "number", minimum: 0.5, maximum: 2 },
		pitch: { type: "number", minimum: 0, maximum: 2 },
		holdMs: { type: "number", minimum: 0, maximum: MAX_HOLD_MS },
		commands: {
			type: "array",
			minItems: 1,
			maxItems: MAX_COMMANDS,
			items: { type: "string", minLength: 1, maxLength: 5000 },
		},
		resetBefore: { type: "boolean" },
		note: { type: "string", minLength: 1, maxLength: MAX_TEXT },
		objects: {
			type: "array",
			minItems: 1,
			maxItems: MAX_OBJECTS,
			items: { type: "string", minLength: 1, maxLength: 180 },
		},
		color: {
			type: "array",
			minItems: 3,
			maxItems: 3,
			items: { type: "number", minimum: 0, maximum: 1 },
		},
		lineWidth: { type: "number", minimum: 1, maximum: 20 },
		pointSize: { type: "number", minimum: 1, maximum: 20 },
		ms: { type: "number", minimum: 0, maximum: MAX_HOLD_MS },
	},
} as const;
