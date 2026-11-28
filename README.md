# GeoChat Canvas · 边画边讲版（Narrated Visual Explanation Fork）

在 [GeoChat](https://github.com/tiwe0/GeoChat) 的 DeepSeek Harness 原生插件基础上，增加借鉴 OpenMAIC 的「AI 边画边讲」编排层。目标是让 Harness 模型能用一段分镜脚本，同时控制中文语音、字幕和 GeoGebra 画布，按「讲一句 → 画一步 → 指一下」的节奏自动讲解数学题。

本仓库是 **fork + 增强**，不是从零重写。上游插件的所有 20 个画布工具、55 个数学技能、离线 GeoGebra 资源、session 隔离与原生 Remote 架构保持不变；新增内容集中在编排层。

## 新增功能

| 能力 | 说明 |
|---|---|
| 分镜脚本 | 5 种 beat：`say`（语音+字幕）、`draw`（GeoGebra 命令）、`focus`（临时高亮）、`clearFocus`、`pause` |
| 语音讲解 | 浏览器 Web Speech API 中文语音；无语音时自动降级为字幕，脚本不中断 |
| 边画边讲 | `geochat_narrate` 提交脚本后立即返回，后台串行播放，单次调用不会因讲解过长超时 |
| 播放控制 | `geochat_narrationControl` 支持 pause / resume / stop / skip |
| 进度读回 | `geochat_narrationStatus` 返回状态、当前 beat、字幕、语音可用性、最近错误 |
| 讲解字幕 | 画布底部浮层显示当前讲解词，语音不可用时仍可完整观看 |
| 教学技能 | 新增 `narrated-visual-explanation` skill，包含分镜模板与验收流程 |

新增 3 个工具：`geochat_narrate`、`geochat_narrationControl`、`geochat_narrationStatus`。原有 20 个工具不变。

## 目录与改动位置

```text
plugin/                          # 对应上游 plugins/deepseek-harness/
  src/narration.ts             # 分镜 schema、类型、校验（host/client 共享）
  src/narration-tools.ts       # 3 个新工具的定义（host/client 共享）
  src/index.ts                 # 注册新工具 + 入口 skill 增加编排指引
  client/narration-player.ts   # client 侧播放器：Web Speech + 队列 + 高亮还原
  client/canvas-runtime.ts     # 拦截编排工具，复用现有 executeGeoGebraCommands
  client/index.tsx             # 字幕浮层
  scripts/build.mjs            # 工具名映射，避免 skill 构建误替换
plugin/backend-skill-narrated-visual-explanation.md
                               # 新增教学技能（发布时放回 backend/src/agent/builtin-skills/narrated-visual-explanation/SKILL.md）
```

## 与上游的关系

- 上游：https://github.com/tiwe0/GeoChat ，分支 `codex/deepseek-harness-plugin`
- 上游插件版本：0.1.5（README / package.json 保留原始归属与致谢）
- 本 fork 修改文件见上表；未修改的上游源码保持原样
- 建议在上游仓库以 fork 方式使用本改动；若单独发布，请保留 `LICENSE`、`NOTICE`、`THIRD_PARTY_NOTICES.md`

## 版本要求（继承上游）

- DeepSeek Harness `0.2.0-rc.2`
- Node.js **24+**
- 仅支持 Harness **Web 载体**；上游插件明确不支持 Desktop carrier

> 注意：开发机实测环境为 Node 22 + Desktop profile，因此本 fork 的**运行时未在本机实测**。类型检查与构建在本地完成；Web 载体下的语音/字幕/作图联动需在符合版本要求的环境中验收。

## 构建与安装

```sh
cd plugin
npm ci
npm test
npm pack
dsh plugin --profile web add /absolute/path/to/dsh-geochat-plugin-0.2.0-narrated.1.tgz
```

插件 id 保持上游 `dsh-geochat-plugin`（与 client banner、协议 namespace 一致），版本用 `0.2.0-narrated.1` 标识本 fork。

仓库根目录已附构建产物 `dsh-geochat-plugin-0.2.0-narrated.1.tgz`（12.5 MB）与 `.sha256` 校验文件，可直接安装。

构建依赖仓库内的 `vendor/geogebra`（约 47 MB）与 `backend/src/agent/builtin-skills`。开源仓库默认**不提交** `vendor/`（体积大且受 GeoGebra 非商业条款约束）；从上游 clone 后需保留其 `vendor/` 目录，或从上游 release 获取。

## 使用示例

向 Harness 提问：

> 用边画边讲讲解 f(x)=x²-3x 的极值：先画函数，讲清楚导数与零点的关系，最后高亮极小值点。

模型应依次调用 `geochat_open_canvas` → `geochat_narrate`（say/draw/focus 交替）→ `geochat_narrationStatus` 确认完成 → `geochat_inspectGeoGebraObjects` + `geochat_capture_canvas` 验收。

## 边界与限制

- 语音依赖系统中文语音包；`speechAvailable=false` 时只有字幕，不应声称语音播放成功。
- 分镜中的 `draw` 只接受 GeoGebra 命令；`focus` 使用 `SetColor` / `SetLineWidth` / `SetPointSize`，脚本结束或失败会尝试还原。
- 播放期间页面刷新、tab 关闭或 Harness 重启会中断，且不可恢复。
- `narrationStatus.completed` 只表示脚本执行完，不证明数学正确或视觉合格；必须配合 inspect 与截图验收。
- 同一时刻只允许一段讲解；重复启动会报错。

## 配套示例：《彩虹是个圆》

编排层方法论的可运行参照 —— 一条 134 秒 27 镜的知识短片，把「先定讲解句子，再把句子切成可执行绘制动作」这套方法用在纯 Canvas 上：

**https://github.com/mxa-123/vibe-film-rainbow-example**

对照关系：

| 短片 | narration beat |
|---|---|
| 27 个镜头函数 | `say`（讲解句） |
| 地面弧逐段亮起 | `draw`（GeoGebra 命令） |
| 「看这里」高亮 | `focus` |
| 换镜清空 | `clearFocus` |
| 章间暗场 | `pause` |

该仓库还带一份 `test/geo.test.js`，用三条独立路径（解析式 / 数值扫描 / 光路实测）互相校验彩虹角，31 项自检全部通过 —— 这也是编排层验收应有的标准：**画面看起来对不等于对**。

## 已知不足与改进方向

| 问题 | 现状 | 改进方向 |
|---|---|---|
| **运行时未实测** | 开发机是 Node 22 + Desktop profile，本 fork 要求 Node 24 + Web profile | 找一台合规环境跑一遍端到端（开画布 → 提交分镜 → 语音 + 字幕 + 作图同步 → 验收截图），把结果写进 CI |
| **语音依赖系统** | Windows 上部分系统缺中文语音包，`speechAvailable=false` | 补一个 `speechAvailable=false` 时的降级验收用例；可选接入云 TTS |
| **中断不可恢复** | 刷新 / 关 tab / Harness 重启即中断 | 用 `BroadcastChannel` 或 `localStorage` 存播放游标，刷新后从当前 beat 续播 |
| **无回放** | 讲完就没了 | 记录每次 `draw` 的命令序列，存进现有 SQLite 三表，支持「重放这次讲解」 |
| **缺少分镜质量校验** | schema 只校验结构 | 加静态检查：连续两个 `say` 之间必须有 `draw`；`focus` 的对象名必须在本会话出现过 |
| **无数学正确性保证** | `completed` 不代表对 | 已有 `inspectGeoGebraObjects` 可做断言，但没接进 narration 流程；应提供「画完自动断言」入口 |
| **单段讲解** | 同一时刻只允许一段 | 加队列，支持连续多段讲解排队播放 |

## 许可证

- 本 fork 的编排层代码：Apache-2.0（与上游一致）。
- 上游 GeoChat 代码与文档：Apache-2.0，版权归上游贡献者，见 `LICENSE` 与 `NOTICE`。
- `vendor/geogebra`：GeoGebra 非商业条款，**不可随商业产品分发**；商业使用需另行取得许可。详见 `THIRD_PARTY_NOTICES.md`。
- 构建包中 Apache-2.0 不覆盖 GeoGebra 资源，分发时请保留相应 NOTICE 与 attribution。
