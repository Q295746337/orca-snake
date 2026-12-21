# Orca Snake · 深海觅食

一个零依赖、可离线运行的深海主题贪吃蛇小游戏，用来演示 **Orca 多 Agent 编排**：父工作树先定契约与验收测试，三棵子工作树并行实现引擎、界面逻辑、页面样式，再由父工作树合并、验收并在 Orca 内嵌浏览器里实测。

![进行中的对局](docs/screenshots/desktop-playing.png)

## 玩法与特性

- 20×20 网格；方向键 / WASD / 触屏滑动转向；空格开始、暂停、继续；`R` 重开。
- 珊瑚光点 +10 分；每 5 个升一级；每吃一个加速 4ms（140ms → 最低 70ms）；撞墙或咬到自己结束；填满棋盘获胜。
- 最高分与音效开关存入 `localStorage`，存储不可用时自动降级为内存值。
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
npm test                   # 38 个单元测试：引擎 20 / UI 10 / 页面结构 8
npm run test:acceptance    # 12 个整体验收测试：规则、UI 工具、DOM 契约、静态服务器
npm run test:all           # 全部测试
```

## 架构

| 文件 | 职责 |
| --- | --- |
| `src/engine.js` | 纯状态机引擎：`createGame` / `startGame` / `pauseGame` / `resumeGame` / `togglePause` / `setDirection` / `step`，可注入 `rng`，无 DOM 依赖 |
| `src/ui.js` | 浏览器入口：rAF 主循环（delta ≤ 250ms）、键盘 / 触屏输入、Canvas 渲染、HUD 与覆盖层同步、最高分与音效持久化、Web Audio 音效 |
| `index.html`、`src/style.css` | 页面结构、契约 id、深海主题、`data-status` 状态样式与响应式布局 |
| `server.mjs` | 零依赖静态文件服务器（默认 `127.0.0.1:4173`） |
| `docs/CONTRACT.md` | 并行开发的唯一共享契约：文件所有权、引擎 API、DOM id、行为与样式要求 |
| `test/*.test.mjs` | 三个模块各自的 `node:test` 单元测试 |
| `acceptance/contract.test.mjs` | 父工作树编写的端到端验收：引擎规则、UI 工具函数、DOM 契约、静态服务器冒烟 |

## 用 Orca 编排完成

本项目的全部代码由一次 Orca orchestration Run（`run_87774dbdb701`）完成：

| 子工作树 | 任务 | 分支 | 提交 | 单测 |
| --- | --- | --- | --- | --- |
| `snake-engine` | 游戏引擎 | `Q295746337/snake-engine` | `f9675fe` | 20/20 |
| `snake-ui` | 界面逻辑 | `Q295746337/snake-ui` | `5e52182` | 10/10 |
| `snake-shell` | 页面与样式 | `Q295746337/snake-shell` | `779d399` | 8/8 |

流程：

1. **契约先行**：父工作树提交 `docs/CONTRACT.md`、`server.mjs` 与验收测试（`b8b0b3e`），三棵子工作树都从该提交分出。
2. **并行开工**：一条命令通过 `orca orchestration worker-start` 同时启动三名 worker（`--worktree new-child --agent codex --model toguide/deepseek-flash --effort persistent`），每棵子工作树只拥有互不重叠的文件。
3. **Worker 回报**：各自在分支上提交并通过 `worker_done` 汇报；其中两位还主动指出父工作树验收夹具的两处错误（小棋盘 rng、音效持久化断言），父工作树修正后合入。
4. **集成验收**：父工作树 cherry-pick 三个分支，跑通 38 个单元测试与 12 个验收测试，并在 Orca 内嵌浏览器中完成实测。

浏览器实测覆盖：初始 / 运行 / 暂停 / 撞墙结算状态，真实点击「开始游戏」与真实空格键恢复，方向键转向，音效开关 `'on'/'off'` 持久化，最高分读取，390×844 移动端布局（无横向溢出，画布 340×340），控制台零错误。
