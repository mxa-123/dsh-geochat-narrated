// 边画边讲编排工具定义：host 侧注册 + client 侧 schema 校验共用。
import { BEAT_SCHEMA } from "./narration.ts";
import type { InputSchema } from "./validation.ts";

export const NARRATION_START_TOOL = "narrate";
export const NARRATION_CONTROL_TOOL = "narrationControl";
export const NARRATION_STATUS_TOOL = "narrationStatus";

type NarrationTool = {
	readonly name: string;
	readonly description: string;
	readonly required: readonly string[];
	readonly properties: Record<string, InputSchema>;
};

export const NARRATION_TOOLS: readonly NarrationTool[] = [
	{
		name: NARRATION_START_TOOL,
		description:
			"返回：启动后的讲解状态快照（narrationId、state=running、分镜总数、当前字幕、语音是否可用）。使用：用户要求边画边讲/一步步讲解时，先 geochat_open_canvas 打开画布，再把解题过程写成 say/draw/focus/pause 分镜脚本调用本工具；播放期间可用 geochat_narrationStatus 查询进度、geochat_narrationControl 暂停/继续/停止。边界：脚本在浏览器页面内串行执行，say 使用系统中文语音合成（无语音时降级为字幕，不报错中断）；draw 仅接受 GeoGebra 命令，focus 用 SetColor/SetLineWidth/SetPointSize 临时高亮并在结束或失败时还原；页面刷新、canvas 重挂载或 Harness 重启会中断播放且不恢复；同一时刻只允许一段讲解，重复启动会报错。工具启动后立即返回，不等整段讲完，长脚本不会被单次调用超时切断。",
		required: ["beats"],
		properties: {
			narrationId: {
				type: "string",
				minLength: 1,
				maxLength: 128,
				description:
					"可选；本段讲解的标识，便于在状态中区分不同脚本。省略时自动生成。",
			},
			beats: {
				type: "array",
				minItems: 1,
				maxItems: 120,
				items: BEAT_SCHEMA as unknown as InputSchema,
				description:
					"分镜脚本，按顺序执行。say=讲一句话（text 必填，可设 lang/rate/pitch/holdMs）；draw=执行一组 GeoGebra 命令（commands 必填，可选 resetBefore/note）；focus=临时高亮对象（objects 必填，可选 color/lineWidth/pointSize/note）；clearFocus=还原最近一次高亮；pause=等待指定毫秒。建议 say 与 draw/focus 交替，形成边讲边画。",
			},
		},
	},
	{
		name: NARRATION_CONTROL_TOOL,
		description:
			"返回：控制后的讲解状态快照。使用：播放中需要暂停、继续、停止或跳过当前段时调用；配合 geochat_narrationStatus 查看结果。边界：pause/resume 只作用于当前正在运行的讲解；stop 与 skip 都会终止当前脚本，不回滚已完成的作图，已设置的高亮会尝试还原；没有运行中的讲解时调用 pause/resume 返回原状态而不报错。",
		required: ["action"],
		properties: {
			action: {
				type: "string",
				enum: ["pause", "resume", "stop", "skip"],
				description:
					"pause 暂停（语音与队列都停）；resume 继续；stop 终止并清理；skip 跳过当前段。",
			},
		},
	},
	{
		name: NARRATION_STATUS_TOOL,
		description:
			"返回：当前讲解的 narrationId、state（idle/running/paused/completed/failed/stopped）、beatIndex/beatCount、当前字幕 currentBeatType/subtitle、speechAvailable 与最近错误。使用：启动讲解后按需要查询进度；判断是否需要暂停、继续或改走字幕模式；确认一段讲解是否正常结束。边界：只读，不启动或控制播放；completed 仅说明脚本全部执行，不证明数学正确或视觉验收通过，仍需 geochat_inspectGeoGebraObjects 与 geochat_capture_canvas 验证；语音不可用不代表脚本失败。",
		required: [],
		properties: {},
	},
] as const;
