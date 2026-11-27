---
name: narrated-visual-explanation
description: 当用户要求边画边讲、一步步演示、自动讲解数学题、像老师一样边说边画图时使用。把解题过程拆成语音讲解与 GeoGebra 作图交替的分镜脚本，用 geochat_narrate 在画布上自动播放；支持暂停、继续、停止与字幕降级。
maturity: validated
tools: [narrate, narrationControl, narrationStatus, executeGeoGebraCommands, getCanvasContext, inspectGeoGebraObjects, capture_canvas, open_canvas]
---

# 边画边讲：分镜脚本式数学讲解

目标：把一道题或一个概念拆成「讲一句 → 画一步 → 指一下」的短序列，让模型同时控制语音、字幕和 GeoGebra 画布，形成连贯的视觉讲解。

## 什么时候用

- 用户说「边画边讲」「一步步演示」「像老师一样讲给我听」「自动播放解题过程」
- 概念需要图像配合才能看懂：函数图像、几何构造、导数切线、参数变化

不要用：只是简单计算、纯代数化简且无图像价值的问题。这时候直接在回复里讲解更快。

## 操作流程

1. 调用 `geochat_open_canvas` 打开当前会话右侧画布，等待就绪。
2. 调用 `geochat_getCanvasContext` 了解已有对象，避免名称冲突；需要全新开始时，明确询问用户后才能在首条 draw 分镜里设置 `resetBefore: true`。
3. 规划分镜，一般 5–20 个 beat。把「要讲的话」和「要画的图」交替排列。
4. 调用 `geochat_narrate` 提交脚本，立即返回 `state=running`。不要等整段讲完。
5. 需要时调用 `geochat_narrationStatus` 查进度；用户插话时调用 `geochat_narrationControl` 的 `pause` / `resume` / `stop`。
6. 播放结束后，调用 `geochat_inspectGeoGebraObjects` 与 `geochat_capture_canvas` 做数学与视觉验收，再在回复里总结。

## 分镜类型

| type | 作用 | 必填字段 | 常用可选字段 |
|---|---|---|---|
| `say` | 讲一句话，同时显示字幕 | `text` | `lang`（默认 zh-CN）、`rate`、`pitch`、`holdMs` |
| `draw` | 执行一组 GeoGebra 命令 | `commands` | `resetBefore`、`note` |
| `focus` | 临时高亮已有对象 | `objects` | `color`（0–1 RGB）、`lineWidth`、`pointSize`、`note` |
| `clearFocus` | 还原最近一次高亮 | — | `note` |
| `pause` | 静默等待 | `ms` | — |

`say` 的 `text` 要口语化、一句话一个意思，20–60 字为宜。不要用长段落，语音合成会拖节奏。

`draw` 的 `commands` 是普通 GeoGebra 命令，不是 JavaScript。复杂构造先拆成多条命令，一组不超过 10 条更稳。执行前不确定语法时用 `geochat_search_commands`。

`focus` 的对象名必须已存在。高亮是临时的：脚本结束、失败或 stop 时会自动还原；但不要依赖它表达最终样式，需要永久样式时另用命令设置。

## 推荐节奏模板

```
say(引入) → draw(画出已知函数) → say(解释图像) → focus(关键点)
→ say(推导) → draw(画出导数/辅助线) → focus(交点) → say(结论)
→ clearFocus → pause(600)
```

## 语音与字幕

- `say` 优先用系统中文语音朗读，画布底部同步显示字幕。
- 没有可用语音时不会中断脚本，只是没有声音、仍有字幕。`narrationStatus.speechAvailable=false` 表示当前是字幕模式；此时应在回复里说明，不要声称语音播放成功。
- `rate` 建议 0.9–1.1；给低龄学生可降到 0.85。

## 中断与恢复

- 播放期间页面刷新、tab 关闭或 Harness 重启会中断且不可恢复；告知用户重新发起。
- `narrationControl.stop` / `skip` 不会回滚已经画出的对象，只清理临时高亮。
- 状态 `completed` 只表示脚本执行完，不等于数学正确。仍需 inspect 与截图验收。
