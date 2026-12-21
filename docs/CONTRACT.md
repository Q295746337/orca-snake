# Orca Snake · 模块契约 (v1)

应用名：**Orca Snake · 深海觅食**。零依赖、纯静态 ESM 前端 + 一个 Node 静态服务器。
三名并行 worker 各自拥有互不重叠的文件；本文件是唯一的共享接口，实现必须严格对齐。

## 1. 文件所有权

| 模块 | 拥有者 | 只能修改 / 新建 |
| --- | --- | --- |
| 引擎 | engine worker | `src/engine.js`, `test/engine.test.mjs` |
| 界面逻辑 | ui worker | `src/ui.js`, `test/ui.test.mjs` |
| 页面与样式 | shell worker | `index.html`, `src/style.css`, `test/shell.test.mjs` |

父工作树（协调者）拥有：`package.json`、`server.mjs`、`docs/CONTRACT.md`、`README.md`、`acceptance/`、`.gitignore` 以及最终集成。
任何 worker 都不要修改上表以外的文件（包括本契约、`package.json`、别人的文件）。
`src/engine.js` 目前是占位桩，engine worker 会用完整实现替换它；ui worker 的测试在占位桩存在时也必须能跑。

通用约定：ESM（`import`/`export`），零第三方依赖，不使用网络资源，代码里不写 `console.log` 噪音。
完成后在各自工作树的分支上 `git add` 自己拥有的文件并 `git commit`，然后在 `worker_done` 报告里给出：分支名、commit hash、测试命令与结果摘要、任何偏离契约的说明。

## 2. 引擎 `src/engine.js`

ESM 模块，无 DOM、无 Node 专属 API（浏览器与 Node 都能 import）。纯状态机：操作函数原地修改并返回传入的 `state`（`setDirection` 例外，返回布尔值）。

### 导出常量

- `GRID_COLS = 20`，`GRID_ROWS = 20`
- `BASE_SPEED_MS = 140`，`MIN_SPEED_MS = 70`，`SPEED_STEP_MS = 4`
- `LEVEL_EVERY = 5`，`SCORE_PER_FOOD = 10`
- `DIRECTIONS = { up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } }`（对象可冻结）

### 状态形状

```js
{
  cols, rows, rng,
  snake: [{ x, y }, ...],   // 头在 snake[0]
  direction: 'right',       // 当前实际方向
  pendingDirections: [],    // 待执行转向队列，最多 2 个
  food: { x, y } | null,
  score: 0,
  foodEaten: 0,
  level: 1,
  speedMs: BASE_SPEED_MS,
  status: 'idle',           // 'idle' | 'running' | 'paused' | 'over' | 'won'
  reason: null              // null | 'wall' | 'self' | 'filled'
}
```

### 导出函数

- `createGame(options = {}) -> state`
  - `options`: `{ cols = GRID_COLS, rows = GRID_ROWS, rng = Math.random, startLength = 3 }`；`rng` 为 `() => number ∈ [0, 1)`。
  - 初始蛇水平居中、头朝右：`cx = floor(cols / 2)`, `cy = floor(rows / 2)`，格子依次为 `(cx, cy), (cx-1, cy), ...` 共 `startLength` 节（`startLength` 不得小于 1；超出边界的部分忽略或向左截断，保证初始不越界）。
  - 初始 `status = 'idle'`、`reason = null`、`score = 0`、`foodEaten = 0`、`level = 1`、`speedMs = BASE_SPEED_MS`、`direction = 'right'`、`pendingDirections = []`。
  - 初始食物：在所有空格中按 `y` 从 0 到 `rows-1`、`x` 从 0 到 `cols-1` 的光栅顺序枚举，取 `index = min(floor(rng() * free.length), free.length - 1)`；若无空格则 `food = null`。
- `startGame(state)`：`status` 为 `'idle'` 或 `'paused'` 时置为 `'running'`，否则不变；返回 `state`。
- `pauseGame(state)`：`'running' -> 'paused'`，否则不变；返回 `state`。
- `resumeGame(state)`：`'paused' -> 'running'`，否则不变；返回 `state`。
- `togglePause(state)`：`'running' <-> 'paused'`，其他状态不变；返回 `state`。
- `setDirection(state, direction)`：返回 `boolean`。
  - 仅当 `status === 'running'` 且 `direction` 是 `'up' | 'down' | 'left' | 'right'` 时考虑。
  - 基准方向 = `pendingDirections` 末尾方向（队列为空则用 `state.direction`）。与基准方向相反（`up <-> down`、`left <-> right`）或与基准相同则拒绝并返回 `false`。
  - 接受条件：`pendingDirections.length < 2`；接受则入队并返回 `true`，否则返回 `false`。
  - 不修改 `state.direction`（实际转向发生在 `step`）。
- `step(state)`：仅当 `status === 'running'` 时推进，否则原样返回 `state`。
  1. 若 `pendingDirections` 非空，`shift()` 出下一个方向并赋给 `state.direction`。
  2. 新头 = 旧头 + `DIRECTIONS[state.direction]`。若新头越界：`status = 'over'`、`reason = 'wall'`，蛇不移动，返回 `state`。
  3. `eating = state.food !== null && 新头.x === food.x && 新头.y === food.y`。
  4. 自身碰撞：若 `!eating`，尾巴本 tick 会离开，因此新头等于当前尾格不算碰撞；若 `eating`，任何蛇身格（含尾）都不能碰。碰撞则 `status = 'over'`、`reason = 'self'`，蛇不移动，返回 `state`。
  5. 移动：`unshift(新头)`；若 `!eating` 则 `pop()` 尾巴。
  6. 若 `eating`：`score += SCORE_PER_FOOD`；`foodEaten += 1`；`level = 1 + floor(foodEaten / LEVEL_EVERY)`；`speedMs = max(MIN_SPEED_MS, BASE_SPEED_MS - foodEaten * SPEED_STEP_MS)`；按上面的光栅规则用 `rng` 在空格中放新食物。若没有空格：`food = null`、`status = 'won'`、`reason = 'filled'`。
  7. 返回 `state`。

## 3. 界面逻辑 `src/ui.js`

ESM 模块，是页面入口（`index.html` 用 `<script type="module" src="./src/ui.js">` 加载），同时必须能被 Node 直接 `import` 而不报错（顶层不得在无 `document` 的环境抛错；DOM 初始化只在 `typeof document !== 'undefined'` 时执行）。

从 `./engine.js` 导入：`createGame, startGame, pauseGame, resumeGame, togglePause, setDirection, step, GRID_COLS, GRID_ROWS`。

### DOM 契约（由 shell worker 在 `index.html` 提供）

- `#app` 根容器；每次状态变化设置 `app.dataset.status = state.status`。
- `#board` `<canvas width="600" height="600">`
- `#score`、`#high-score`、`#level` 文本元素
- `#overlay` 覆盖层，内部 `#overlay-title`、`#overlay-text`；用 `hidden` 属性显隐。
- `#btn-start`、`#btn-restart`、`#btn-sound` 按钮
- `#hint` 操作提示文本

### 行为

- 初始：`createGame()`，`status = 'idle'`，显示开始覆盖层，`#btn-start` 文案「开始游戏」。
- 主循环：`requestAnimationFrame` 累加时间（单帧 delta 上限 250ms，避免切回标签页后连跳）；仅 `status === 'running'` 时每 `state.speedMs` 毫秒调用一次 `step(state)`；状态变化后同步 DOM。
- `#btn-start`：`idle -> startGame`；`running -> pauseGame`；`paused -> resumeGame`；`over/won ->` 新开一局并立即开始。`#btn-restart` 总是新开一局并立即开始。
- 键盘：方向键与 WASD（大小写不敏感）转向；方向键要 `preventDefault()` 阻止页面滚动。`Space` 切换开始/暂停/继续（`over/won` 时重开）。`R` 重开。
- 触屏：在 `#board` 上滑动（位移 ≥ 24px）按主方向转向；使用 `touchstart`/`touchend`，`passive: true`。
- 最高分：`localStorage` key `orca-snake:high-score`，非负整数；读写都包在 `try/catch` 里，不可用时退回内存值；当前分数超过最高分时立即更新并持久化。
- 音效：Web Audio 合成短音（吃食物、游戏结束各一个），默认开启；`orca-snake:sound` 存 `'on' | 'off'`；`#btn-sound` 切换，文案与 `aria-pressed` 反映「音效：开 / 音效：关」。`AudioContext` 在首次用户手势时创建/恢复；不可用或播放失败时静默降级，绝不抛错。
- 画布渲染：逻辑坐标固定 600×600（用 `canvas.width/height`），按 `GRID_COLS/GRID_ROWS` 分格。深海配色：背景 `#06131f` 附近，淡网格线，蛇身青绿渐变（头更亮、带一对眼睛），食物为珊瑚红发光圆点（`shadowBlur` 或径向渐变）。`idle/paused/over/won` 时画面仍清晰可读。每次 rAF 重绘即可。
- 覆盖层文案：
  - `idle`：标题「准备下潜」，文本说明方向键 / WASD / 滑动操作与空格开始。
  - `paused`：标题「已暂停」，文本「按空格或点击继续」。
  - `over`：标题「搁浅了」，文本包含本局得分与原因（撞墙 `wall` / 咬到自己 `self`）。
  - `won`：标题「深海霸主」，文本「你填满了整片海域！」。
  - `running`：隐藏覆盖层。
- `#btn-start` 文案：`idle -> 开始游戏`，`running -> 暂停`，`paused -> 继续`，`over/won -> 再来一局`。
- 进度数字：`#score` 显示当前分数，`#high-score` 显示最高分，`#level` 显示等级（纯数字即可）。

### 可测试导出（供 `test/ui.test.mjs` 在 Node 中测试）

- `mapKeyToDirection(key) -> 'up' | 'down' | 'left' | 'right' | null`：支持 `ArrowUp/ArrowDown/ArrowLeft/ArrowRight`、`w/a/s/d`（含大小写）。
- `readHighScore(storage) -> number`：非负整数，缺省 0，坏数据归 0，`storage` 为 null 或抛错时返回 0。
- `writeHighScore(storage, value) -> number`：规范化（非负整数，非法值归 0）并写入，返回结果；存储失败静默。
- `createSoundController(storage) -> { enabled(), toggle(), playFood(), playOver() }`：`enabled()` 返回布尔值；`toggle()` 切换并持久化 `'on'/'off'` 并返回新状态；`playFood()/playOver()` 在无 `AudioContext` 时静默。

`test/ui.test.mjs`：用 `node:test` 覆盖上述导出（假 storage、坏数据、抛异常 storage、sound 开关持久化）。不要在 Node 中挂载 DOM。

## 4. 页面与样式 `index.html`、`src/style.css`

- 完整 HTML5 文档：`lang="zh-CN"`、UTF-8、viewport；标题「Orca Snake · 深海觅食」。
- 用 `<link rel="stylesheet" href="./src/style.css">` 引入样式；用 `<script type="module" src="./src/ui.js"></script>` 引入逻辑（放在 `</body>` 前）。不得有内联脚本、外部 CDN、外部字体或图片依赖（离线可运行）。
- 契约中的所有 id 必须各出现且仅出现一次：`app, board, score, high-score, level, overlay, overlay-title, overlay-text, btn-start, btn-restart, btn-sound, hint`。
- 视觉方向：深海 / 虎鲸主题；深海军蓝渐变背景 + 青色与生物荧光点缀；玻璃拟态卡片、圆角、柔和光晕；标题、副标题有层次；HUD 三张小卡片展示「得分 / 最高分 / 等级」，数字用等宽字体。桌面端居中精致，≤640px 竖屏自适应（画布不超过视口宽度）。可用纯 CSS 加细微波浪 / 气泡装饰，不抢戏。
- `#board` 位于一块方形棋盘容器内（宽度 100%，`aspect-ratio: 1 / 1`，画布铺满）；`#overlay` 绝对定位覆盖棋盘，半透明模糊背景 + 居中标题与说明文字。必须有 `[hidden] { display: none !important; }`；未隐藏时 flex 居中；隐藏后不得阻挡点击。
- 按钮要有明确 hover / active / `:focus-visible` 样式；`#btn-start` 为主按钮（青色渐变），其余为次要按钮。
- 利用 `#app[data-status="..."]` 状态样式（例如 paused 柔化、over 降低饱和度、won 金色光晕）。
- 字体用系统字体栈（含 `"Microsoft YaHei"`, `"PingFang SC"`, `system-ui`）；数字用 `ui-monospace, "Cascadia Code", Consolas, monospace`。
- 页面结构建议：`#app` 内含 header（标题 / 副标题）、`#hint`、游戏卡片（HUD + 棋盘容器 + 覆盖层）、控制按钮行、footer。

`test/shell.test.mjs`：用 `node:test` 读取 `index.html` 与 `src/style.css`，断言：所有契约 id 存在且唯一；引入 `./src/style.css` 与 `./src/ui.js`（module）；无 `http(s)://` 外部资源；无内联 `<script>` 代码；CSS 含 `[hidden]`、`#overlay`、`#board`、`#btn-start` 与 `@media`。运行 `node --test test/shell.test.mjs`。
