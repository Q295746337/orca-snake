# Orca Snake · 深海觅食

一个零依赖、可离线运行的深海主题贪吃蛇小游戏，用来演示 **Orca 多 Agent 编排**：父工作树先定契约与验收测试，三棵子工作树并行实现引擎、界面逻辑、页面样式，再由父工作树合并、验收并在 Orca 内嵌浏览器里实测。

![进行中的对局](docs/screenshots/desktop-playing.png)

## 玩法与特性

- 20×20 网格；方向键 / WASD / 触屏滑动转向；空格开始、暂停、继续；`R` 重开。
- 三档难度：**轻松**（190ms 起，每吃一个减 4ms，最低 95ms）、**标准**（140ms 起，每吃一个减 4ms，最低 70ms）、**困难**（100ms 起，每吃一个减 3ms，最低 50ms）。
- 开始界面的难度选择支持鼠标 / 触屏点选，也可用 `Tab` 聚焦后按方向键切换；HUD 与暂停、结算覆盖层都会显示当前难度。
- 珊瑚光点 +10 分；每 5 个升一级；撞墙或咬到自己结束；填满棋盘获胜。
- 难度写入 `localStorage` 的 `orca-snake:difficulty`，刷新页面或重开游戏会沿用；坏数据回退「标准」，存储不可用时降级为当前会话值。
- 最高分与音效开关也存入 `localStorage`，存储不可用时自动降级为内存值。
- 结算页内置 `本地排行榜` Top 5：记录分数、等级、难度与 ISO 时间戳；同分早达成者在前，0 分不入榜，当前对局上榜时高亮显示。
- Web Audio 合成短音（无外部音频文件），首次用户手势时解锁，失败静默。
- Canvas 600×600 逻辑坐标渲染：深海渐变、细网格、渐变蛇身与眼睛、发光食物。
- 深海玻璃拟态主题；≤640px 竖屏自适应；无外部字体、图片或 CDN，完全离线可玩。

| 待机 | 搁浅结算 | 移动端 |
| --- | --- | --- |
| ![待机](docs/screenshots/desktop-idle.png) | ![搁浅结算](docs/screenshots/desktop-game-over.png) | ![移动端](docs/screenshots/mobile-idle.png) |

## 快速开始

需要 Node.js ≥ 20，无第三方依赖，无需 `npm install`。

```powershell
npm start                  # http://127.0.0.1:4173（PORT 可覆盖端口）
npm test                   # 64 个单元测试：引擎 23 / UI 27 / 页面结构 14
npm run test:acceptance    # 19 个整体验收测试：规则、难度档位、排行榜、DOM 契约、静态服务器
npm run test:all           # 全部 83 个测试
```

## 本地排行榜

- 结算展示：仅在 `over`（搁浅）或 `won`（深海霸主）结算覆盖层显示 `本地排行榜` Top 5，列为排名 / 分数 / 难度 / 日期；日期按玩家本地时区显示为 `YYYY-MM-DD`。无记录时显示「还没有记录，完成一局后上榜」。当前对局进入前五时以高亮行和名次提示标出，未进前五、0 分或存储不可用时显示对应提示。难度显示为「轻松 / 标准 / 困难」。
- 记录时机：每局仅在首次到达 `over` 或 `won` 时记录一次；暂停、继续与重开不会产生重复记录。
- 排序与容量：按 `score` 降序；同分按达成时间 `at` 升序（更早达成者在前，时间相同则保留更早写入者）；最多保留 5 条。
- 0 分策略：`score === 0` 的对局不上榜（不写入、不显示），避免误开即撞墙的空局污染榜单。
- 数据格式：`localStorage` key 为 `orca-snake:leaderboard`，值为 JSON 数组，每项为 `{ score, level, difficulty, at }`：`score` 为非负整数（按 0 分策略，实际入榜要求 `score > 0`）；`level` 为正整数；`difficulty` 为 `'easy' | 'standard' | 'hard'`，缺失或未知值归一化为 `'standard'`；`at` 为 `new Date().toISOString()` 生成的 UTC ISO 8601 时间戳，排序按该时间戳先后，界面日期再转换为玩家本地时区的 `YYYY-MM-DD`。
- 本地与隐私：排行榜只保存在当前浏览器的 `localStorage` 中，不会上传、同步或发送到任何服务器；清除站点数据会删除记录。损坏 JSON、非数组或非法字段会被安全过滤；存储不可用或读写抛出异常时静默降级为空榜单/不写入，不影响游戏进行。原有 `orca-snake:high-score` 最高分逻辑保持独立且行为不变。

## 架构

| 文件 | 职责 |
| --- | --- |
| `src/engine.js` | 纯状态机引擎：`createGame` / `startGame` / `pauseGame` / `resumeGame` / `togglePause` / `setDirection` / `step` 与 `DIFFICULTIES` 难度配置，可注入 `rng`，无 DOM 依赖 |
| `src/leaderboard.js` | 纯本地排行榜逻辑：校验与归一化、排序/截断、安全读写 `localStorage`、每局一次记录器与时间/难度格式化 |
| `src/ui.js` | 浏览器入口：rAF 主循环（delta ≤ 250ms）、键盘 / 触屏输入、Canvas 渲染、难度选择与持久化、HUD 与覆盖层同步、排行榜展示、最高分与音效持久化、Web Audio 音效 |
| `index.html`、`src/style.css` | 页面结构、契约 id、深海主题、`data-status` 状态样式与响应式布局 |
| `server.mjs` | 零依赖静态文件服务器（默认 `127.0.0.1:4173`） |
| `docs/CONTRACT.md` | 并行开发的唯一共享契约：文件所有权、引擎 API、DOM id、行为与样式要求 |
| `test/*.test.mjs` | 三个模块各自的 `node:test` 单元测试 |
| `acceptance/contract.test.mjs` | 父工作树编写的端到端验收：引擎规则、UI 工具函数、DOM 契约、静态服务器冒烟 |

## 用 Orca 编排完成

本项目的全部代码由一次 Orca orchestration Run（`run_87774dbdb701`）完成：

| 子工作树 | 任务 | 分支 | 提交 | 单测 |
| --- | --- | --- | --- | --- |
| `snake-engine` | 游戏引擎 | `Q295746337/snake-engine` | `e35cca4` | 20/20 |
| `snake-ui` | 界面逻辑 | `Q295746337/snake-ui` | `bbd3fe4` | 10/10 |
| `snake-shell` | 页面与样式 | `Q295746337/snake-shell` | `d132a22` | 8/8 |

流程：

1. **契约先行**：父工作树提交 `docs/CONTRACT.md`、`server.mjs` 与验收测试（`a5223f0`），三棵子工作树都从该提交分出。
2. **并行开工**：一条命令通过 `orca orchestration worker-start` 同时启动三名 worker（`--worktree new-child --agent codex --model toguide/deepseek-flash --effort persistent`），每棵子工作树只拥有互不重叠的文件。
3. **Worker 回报**：各自在分支上提交并通过 `worker_done` 汇报；其中两位还主动指出父工作树验收夹具的两处错误（小棋盘 rng、音效持久化断言），父工作树修正后合入。
4. **集成验收**：父工作树 cherry-pick 三个分支，跑通 38 个单元测试与 12 个验收测试，并在 Orca 内嵌浏览器中完成实测。
5. **独立复核与 follow-up**：第四棵子工作树 `snake-review` 只读复核，报出 2 个 P2（全局空格劫持聚焦按钮、静态服务器未屏蔽 `.git` 等点文件）与 2 个 P3（缺 favicon、路径穿越用例不真实），无阻断问题。父工作树用 `orca orchestration send --to dispatch:<id>` 向原 `snake-ui` / `snake-shell` worker 发 follow-up，在各自原分支修复（`bc0d1a2`、`c96dddf`）；父工作树修复 `server.mjs` 点文件与路径穿越并加强验收测试（`5f73553`），再全部 cherry-pick 回 `main`。

浏览器实测覆盖：初始 / 运行 / 暂停 / 撞墙结算状态，真实点击「开始游戏」与真实空格键恢复，方向键转向，聚焦按钮按空格只激活该按钮，音效开关 `'on'/'off'` 持久化，最高分读取，内联 favicon 无 `/favicon.ico` 请求，390×844 移动端布局（无横向溢出，画布 340×340），控制台零错误。
