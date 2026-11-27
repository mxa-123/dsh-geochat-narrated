// 边画边讲播放器：在 client 侧串行执行分镜脚本。
// - say: Web Speech API 朗读（系统中文语音，离线可用），结束后按 holdMs 停留
// - draw: 复用现有 geochat_executeGeoGebraCommands 工具
// - focus/clearFocus: 用 GeoGebra 原生 SetColor/SetLineWidth/SetPointSize 命令做"激光笔"高亮
// - pause: 定时等待
// 状态通过 narrationStatus 工具读回；控制通过 narrationControl 工具。

import {
	type Beat,
	type NarrationStatus,
	parseBeats,
} from "../src/narration.ts";

export interface NarrationRuntimeLike {
	run(
		toolName: string,
		args: Record<string, unknown>,
		signal?: AbortSignal,
	): Promise<unknown>;
}

export interface NarrationPlayerOptions {
	readonly runtime: NarrationRuntimeLike;
	readonly now?: () => number;
	readonly delay?: (ms: number, signal: AbortSignal) => Promise<void>;
	readonly speech?: SpeechAdapter | null;
	readonly onChange?: () => void;
}

export interface SpeechAdapter {
	readonly available: boolean;
	speak(
		text: string,
		options: { lang: string; rate: number; pitch: number },
		signal: AbortSignal,
	): Promise<void>;
	cancel(): void;
	pause(): void;
	resume(): void;
}

const IDLE_STATUS: NarrationStatus = {
	ok: true,
	narrationId: null,
	state: "idle",
	beatIndex: 0,
	beatCount: 0,
	totalBeats: 0,
	currentBeatType: null,
	subtitle: "",
	speechAvailable: false,
	errors: [],
};

function defaultDelay(ms: number, signal: AbortSignal): Promise<void> {
	return new Promise((resolve, reject) => {
		if (signal.aborted) {
			reject(new DOMException("Aborted", "AbortError"));
			return;
		}
		const timer = setTimeout(() => {
			signal.removeEventListener("abort", onAbort);
			resolve();
		}, ms);
		const onAbort = () => {
			clearTimeout(timer);
			signal.removeEventListener("abort", onAbort);
			reject(new DOMException("Aborted", "AbortError"));
		};
		signal.addEventListener("abort", onAbort, { once: true });
	});
}

function webSpeechAdapter(): SpeechAdapter {
	const synth =
		typeof window !== "undefined" ? window.speechSynthesis : undefined;
	if (
		!synth ||
		typeof window === "undefined" ||
		typeof window.SpeechSynthesisUtterance !== "function"
	) {
		return {
			available: false,
			async speak() {
				throw new Error("当前浏览器不支持语音合成，已按字幕模式继续。");
			},
			cancel() {},
			pause() {},
			resume() {},
		};
	}
	return {
		available: true,
		speak(text, options, signal) {
			return new Promise<void>((resolve, reject) => {
				if (signal.aborted) {
					reject(new DOMException("Aborted", "AbortError"));
					return;
				}
				const utterance = new window.SpeechSynthesisUtterance(text);
				utterance.lang = options.lang;
				utterance.rate = options.rate;
				utterance.pitch = options.pitch;
				const cleanup = () => {
					utterance.onend = null;
					utterance.onerror = null;
					signal.removeEventListener("abort", onAbort);
				};
				const onAbort = () => {
					synth.cancel();
					cleanup();
					reject(new DOMException("Aborted", "AbortError"));
				};
				utterance.onend = () => {
					cleanup();
					resolve();
				};
				utterance.onerror = (event) => {
					cleanup();
					reject(new Error(`语音合成失败：${event.error ?? "unknown"}`));
				};
				signal.addEventListener("abort", onAbort, { once: true });
				synth.cancel();
				synth.speak(utterance);
			});
		},
		cancel() {
			synth.cancel();
		},
		pause() {
			synth.pause();
		},
		resume() {
			synth.resume();
		},
	};
}

export interface NarrationPlayer {
	start(narrationId: string, beats: readonly Beat[]): NarrationStatus;
	control(action: "pause" | "resume" | "stop" | "skip"): NarrationStatus;
	status(): NarrationStatus;
	dispose(): void;
}

export function createNarrationPlayer(
	options: NarrationPlayerOptions,
): NarrationPlayer {
	const speech =
		options.speech === undefined ? webSpeechAdapter() : options.speech;
	const delay = options.delay ?? defaultDelay;
	const emit = () => options.onChange?.();
	let status: NarrationStatus = {
		...IDLE_STATUS,
		speechAvailable: speech?.available ?? false,
	};
	let beats: readonly Beat[] = [];
	let runAbort: AbortController | undefined;
	let paused = false;
	let pauseWaiters: Array<() => void> = [];
	let disposed = false;

	const set = (patch: Partial<NarrationStatus>) => {
		status = { ...status, ...patch };
		emit();
	};

	const waitWhilePaused = async (signal: AbortSignal) => {
		while (paused && !signal.aborted) {
			await new Promise<void>((resolve) => {
				pauseWaiters.push(resolve);
				signal.addEventListener("abort", () => resolve(), { once: true });
			});
		}
		if (signal.aborted) throw new DOMException("Aborted", "AbortError");
	};

	const focusCommand = (
		beat: Extract<Beat, { type: "focus" }>,
		restore: boolean,
	): string => {
		const [r, g, b] = beat.color ?? [1, 0.2, 0.2];
		const color = restore ? "0, 0, 0" : `${r}, ${g}, ${b}`;
		const commands: string[] = [];
		for (const object of beat.objects) {
			commands.push(`SetColor[${object}, ${color}]`);
			if (beat.lineWidth !== undefined) {
				commands.push(
					`SetLineWidth[${object}, ${restore ? 1 : beat.lineWidth}]`,
				);
			}
			if (beat.pointSize !== undefined) {
				commands.push(
					`SetPointSize[${object}, ${restore ? 3 : beat.pointSize}]`,
				);
			}
		}
		return commands.join("\n");
	};

	const sleepOrSpeech = async (
		beat: Extract<Beat, { type: "say" }>,
		controller: AbortController,
	) => {
		const holdMs = beat.holdMs ?? 0;
		const shouldSpeak = beat.text.trim().length > 0 && speech?.available;
		if (shouldSpeak) {
			try {
				await speech?.speak(
					beat.text,
					{
						lang: beat.lang ?? "zh-CN",
						rate: beat.rate ?? 1,
						pitch: beat.pitch ?? 1,
					},
					controller.signal,
				);
			} catch (error) {
				if (controller.signal.aborted) throw error;
				set({
					errors: [
						...status.errors.slice(-9),
						String(error instanceof Error ? error.message : error),
					],
				});
			}
		}
		if (holdMs > 0) await delay(holdMs, controller.signal);
	};

	const run = async (controller: AbortController) => {
		let focusStack: Extract<Beat, { type: "focus" }>[] = [];
		try {
			for (let index = 0; index < beats.length; index++) {
				if (controller.signal.aborted)
					throw new DOMException("Aborted", "AbortError");
				await waitWhilePaused(controller.signal);
				const beat = beats[index];
				if (!beat) break;
				set({ beatIndex: index, currentBeatType: beat.type, subtitle: "" });

				if (beat.type === "say") {
					set({
						subtitle: beat.text,
						speechAvailable: speech?.available ?? false,
					});
					await sleepOrSpeech(beat, controller);
				} else if (beat.type === "draw") {
					await options.runtime.run(
						"executeGeoGebraCommands",
						{
							commands: [...beat.commands],
							...(beat.resetBefore ? { resetBefore: true } : {}),
						},
						controller.signal,
					);
					if (beat.note) set({ subtitle: beat.note });
					await delay(180, controller.signal);
				} else if (beat.type === "focus") {
					await options.runtime.run(
						"executeGeoGebraCommands",
						{ commands: [focusCommand(beat, false)] },
						controller.signal,
					);
					focusStack.push(beat);
					if (beat.note) set({ subtitle: beat.note });
					await delay(220, controller.signal);
				} else if (beat.type === "clearFocus") {
					const last = focusStack.pop();
					if (last) {
						await options.runtime.run(
							"executeGeoGebraCommands",
							{ commands: [focusCommand(last, true)] },
							controller.signal,
						);
					}
					if (beat.note) set({ subtitle: beat.note });
				} else if (beat.type === "pause") {
					await delay(beat.ms, controller.signal);
				}
			}
			if (!controller.signal.aborted) {
				set({
					state: "completed",
					beatIndex: beats.length,
					subtitle: "",
					currentBeatType: null,
				});
			}
		} catch (error) {
			if (controller.signal.aborted) return;
			const message = error instanceof Error ? error.message : String(error);
			set({
				state: "failed",
				subtitle: "",
				errors: [...status.errors.slice(-9), message],
			});
		} finally {
			// 恢复剩余高亮，失败时也不留脏样式
			if (focusStack.length > 0 && !disposed) {
				for (const beat of [...focusStack].reverse()) {
					try {
						await options.runtime.run("executeGeoGebraCommands", {
							commands: [focusCommand(beat, true)],
						});
					} catch {
						// 恢复失败不覆盖原始状态，记录即可
					}
				}
			}
			focusStack = [];
			if (runAbort === controller) runAbort = undefined;
		}
	};

	return {
		start(narrationId, nextBeats) {
			if (disposed) throw new Error("边画边讲播放器已关闭。");
			if (runAbort && !runAbort.signal.aborted)
				throw new Error("已有讲解正在播放，请先停止。");
			const parsed = parseBeats(nextBeats);
			beats = parsed;
			paused = false;
			pauseWaiters = [];
			runAbort = new AbortController();
			const controller = runAbort;
			set({
				ok: true,
				narrationId,
				state: "running",
				beatIndex: 0,
				beatCount: parsed.length,
				totalBeats: parsed.length,
				currentBeatType: parsed[0]?.type ?? null,
				subtitle: "",
				errors: [],
			});
			void run(controller);
			return status;
		},
		control(action) {
			if (action === "pause") {
				if (status.state !== "running") return status;
				paused = true;
				speech?.pause();
				set({ state: "paused" });
				return status;
			}
			if (action === "resume") {
				if (status.state !== "paused") return status;
				paused = false;
				speech?.resume();
				const waiters = pauseWaiters;
				pauseWaiters = [];
				for (const resolve of waiters) resolve();
				set({ state: "running" });
				return status;
			}
			if (action === "stop") {
				runAbort?.abort("Narration stopped.");
				runAbort = undefined;
				speech?.cancel();
				paused = false;
				const waiters = pauseWaiters;
				pauseWaiters = [];
				for (const resolve of waiters) resolve();
				set({ state: "stopped", subtitle: "", currentBeatType: null });
				return status;
			}
			// skip：终止当前 run，保留已完成 beat 索引，由调用方决定重播
			runAbort?.abort("Narration skipped.");
			runAbort = undefined;
			speech?.cancel();
			paused = false;
			set({ state: "stopped", subtitle: "", currentBeatType: null });
			return status;
		},
		status() {
			return status;
		},
		dispose() {
			if (disposed) return;
			disposed = true;
			runAbort?.abort("Narration player disposed.");
			runAbort = undefined;
			speech?.cancel();
			pauseWaiters = [];
		},
	};
}
