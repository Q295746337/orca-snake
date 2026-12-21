import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

const engine = await import('../src/engine.js');
const ui = await import('../src/ui.js');
const leaderboard = await import('../src/leaderboard.js');

function rasterFreeCells(state) {
  const occupied = new Set([
    ...state.snake.map((segment) => `${segment.x},${segment.y}`),
    ...(state.food ? [`${state.food.x},${state.food.y}`] : []),
  ]);
  const cells = [];
  for (let y = 0; y < state.rows; y += 1) {
    for (let x = 0; x < state.cols; x += 1) {
      if (!occupied.has(`${x},${y}`)) cells.push({ x, y });
    }
  }
  return cells;
}

function rngForCell(state, x, y) {
  const cells = rasterFreeCells(state);
  const index = cells.findIndex((cell) => cell.x === x && cell.y === y);
  assert.ok(index >= 0, `cell ${x},${y} must be free`);
  return () => (index + 0.5) / cells.length;
}

function localDateIso(year, month, day, hour, minute = 0) {
  return new Date(year, month - 1, day, hour, minute, 0, 0).toISOString();
}

test('engine exports the contracted API', () => {
  for (const name of [
    'createGame',
    'startGame',
    'pauseGame',
    'resumeGame',
    'togglePause',
    'setDirection',
    'step',
  ]) {
    assert.equal(typeof engine[name], 'function', `${name} should be a function`);
  }
  assert.equal(engine.GRID_COLS, 20);
  assert.equal(engine.GRID_ROWS, 20);
  assert.equal(engine.BASE_SPEED_MS, 140);
  assert.equal(engine.MIN_SPEED_MS, 70);
});

test('difficulty profiles control speed, reach their floors, and fall back to standard', () => {
  assert.deepEqual(engine.DIFFICULTIES, {
    easy: { label: '轻松', baseSpeedMs: 190, minSpeedMs: 95, speedStepMs: 4 },
    standard: { label: '标准', baseSpeedMs: 140, minSpeedMs: 70, speedStepMs: 4 },
    hard: { label: '困难', baseSpeedMs: 100, minSpeedMs: 50, speedStepMs: 3 },
  });

  for (const [difficulty, profile] of Object.entries(engine.DIFFICULTIES)) {
    const state = engine.createGame({
      cols: 80,
      rows: 4,
      startLength: 1,
      difficulty,
      rng: () => 0,
    });
    assert.equal(state.difficulty, difficulty);
    assert.equal(state.speedMs, profile.baseSpeedMs);
    engine.startGame(state);

    for (let eaten = 1; eaten <= 30; eaten += 1) {
      state.food = { x: state.snake[0].x + 1, y: state.snake[0].y };
      engine.step(state);
      assert.equal(
        state.speedMs,
        Math.max(profile.minSpeedMs, profile.baseSpeedMs - eaten * profile.speedStepMs),
      );
    }
    assert.equal(state.speedMs, profile.minSpeedMs);
  }

  for (const invalid of [undefined, null, '', 'turbo', 2]) {
    const state = engine.createGame({ difficulty: invalid, rng: () => 0 });
    assert.equal(state.difficulty, 'standard');
    assert.equal(state.speedMs, 140);
  }
  assert.equal(engine.normalizeDifficulty('easy'), 'easy');
  assert.equal(engine.normalizeDifficulty('bogus'), 'standard');
});

test('new game starts idle, centered, facing right, with food off the snake', () => {
  const state = engine.createGame({ rng: () => 0 });
  assert.equal(state.status, 'idle');
  assert.equal(state.direction, 'right');
  assert.equal(state.score, 0);
  assert.equal(state.level, 1);
  assert.equal(state.speedMs, 140);
  assert.equal(state.reason, null);
  assert.equal(state.snake.length, 3);
  assert.deepEqual(state.snake[0], { x: 10, y: 10 });
  assert.deepEqual(state.snake[1], { x: 9, y: 10 });
  assert.deepEqual(state.snake[2], { x: 8, y: 10 });
  assert.ok(state.food);
  assert.ok(!state.snake.some((s) => s.x === state.food.x && s.y === state.food.y));
});

test('step only advances while running and moves the head right', () => {
  const state = engine.createGame({ rng: () => 0 });
  engine.step(state);
  assert.deepEqual(state.snake[0], { x: 10, y: 10 });
  engine.startGame(state);
  assert.equal(state.status, 'running');
  engine.step(state);
  assert.deepEqual(state.snake[0], { x: 11, y: 10 });
  assert.equal(state.snake.length, 3);
});

test('setDirection queues at most two non-reversing turns and applies them in order', () => {
  const state = engine.createGame({ rng: () => 0 });
  assert.equal(engine.setDirection(state, 'up'), false);
  engine.startGame(state);
  assert.equal(engine.setDirection(state, 'left'), false);
  assert.equal(engine.setDirection(state, 'up'), true);
  assert.equal(engine.setDirection(state, 'up'), false);
  assert.equal(engine.setDirection(state, 'left'), true);
  assert.equal(engine.setDirection(state, 'down'), false);
  assert.deepEqual(state.pendingDirections, ['up', 'left']);
  engine.step(state);
  assert.equal(state.direction, 'up');
  assert.deepEqual(state.snake[0], { x: 10, y: 9 });
  engine.step(state);
  assert.equal(state.direction, 'left');
  assert.deepEqual(state.snake[0], { x: 9, y: 9 });
});

test('hitting a wall ends the game without moving the snake', () => {
  const state = engine.createGame({ rng: () => 0 });
  engine.startGame(state);
  state.snake = [
    { x: 19, y: 10 },
    { x: 18, y: 10 },
    { x: 17, y: 10 },
  ];
  engine.step(state);
  assert.equal(state.status, 'over');
  assert.equal(state.reason, 'wall');
  assert.deepEqual(state.snake[0], { x: 19, y: 10 });
});

test('eating grows the snake, scores, and speeds up', () => {
  const state = engine.createGame({ rng: () => 0 });
  state.rng = rngForCell(state, 11, 10);
  state.food = { x: 11, y: 10 };
  engine.startGame(state);
  engine.step(state);
  assert.equal(state.status, 'running');
  assert.equal(state.snake.length, 4);
  assert.equal(state.score, 10);
  assert.equal(state.foodEaten, 1);
  assert.equal(state.level, 1);
  assert.equal(state.speedMs, 136);
  assert.deepEqual(state.snake[0], { x: 11, y: 10 });
  assert.ok(!state.snake.some((s) => s.x === state.food.x && s.y === state.food.y));
});

test('tiny board: filling every cell wins the game', () => {
  let rngCalls = 0;
  const rng = () => (rngCalls++ === 0 ? 0.75 : 0);
  const state = engine.createGame({ cols: 2, rows: 2, startLength: 2, rng });
  assert.deepEqual(state.snake, [
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ]);
  assert.deepEqual(state.food, { x: 1, y: 0 });
  engine.startGame(state);
  assert.equal(engine.setDirection(state, 'up'), true);
  engine.step(state);
  assert.equal(state.snake.length, 3);
  assert.deepEqual(state.food, { x: 0, y: 0 });
  assert.equal(engine.setDirection(state, 'left'), true);
  engine.step(state);
  assert.equal(state.status, 'won');
  assert.equal(state.reason, 'filled');
  assert.equal(state.food, null);
  assert.equal(state.snake.length, 4);
  assert.equal(state.score, 20);
});

test('moving into the current tail cell is allowed, but biting the body is fatal', () => {
  const tailChase = engine.createGame({ rng: () => 0 });
  engine.startGame(tailChase);
  tailChase.snake = [
    { x: 5, y: 5 },
    { x: 5, y: 6 },
    { x: 4, y: 6 },
    { x: 4, y: 5 },
  ];
  tailChase.direction = 'left';
  engine.step(tailChase);
  assert.equal(tailChase.status, 'running');
  assert.deepEqual(tailChase.snake[0], { x: 4, y: 5 });

  const selfBite = engine.createGame({ rng: () => 0 });
  engine.startGame(selfBite);
  selfBite.snake = [
    { x: 5, y: 5 },
    { x: 5, y: 6 },
    { x: 4, y: 6 },
    { x: 4, y: 5 },
    { x: 3, y: 5 },
  ];
  selfBite.direction = 'left';
  engine.step(selfBite);
  assert.equal(selfBite.status, 'over');
  assert.equal(selfBite.reason, 'self');
});

test('pause and resume toggle only between running and paused', () => {
  const state = engine.createGame({ rng: () => 0 });
  engine.pauseGame(state);
  assert.equal(state.status, 'idle');
  engine.startGame(state);
  engine.pauseGame(state);
  assert.equal(state.status, 'paused');
  engine.step(state);
  assert.deepEqual(state.snake[0], { x: 10, y: 10 });
  engine.resumeGame(state);
  assert.equal(state.status, 'running');
  engine.togglePause(state);
  assert.equal(state.status, 'paused');
  engine.togglePause(state);
  assert.equal(state.status, 'running');
});

test('ui helpers map keys and persist high scores and sound safely', () => {
  assert.equal(ui.mapKeyToDirection('ArrowUp'), 'up');
  assert.equal(ui.mapKeyToDirection('ArrowDown'), 'down');
  assert.equal(ui.mapKeyToDirection('ArrowLeft'), 'left');
  assert.equal(ui.mapKeyToDirection('ArrowRight'), 'right');
  assert.equal(ui.mapKeyToDirection('W'), 'up');
  assert.equal(ui.mapKeyToDirection('a'), 'left');
  assert.equal(ui.mapKeyToDirection('s'), 'down');
  assert.equal(ui.mapKeyToDirection('d'), 'right');
  assert.equal(ui.mapKeyToDirection('q'), null);
  assert.equal(ui.mapKeyToDirection(undefined), null);

  const memory = new Map();
  const storage = {
    getItem: (key) => (memory.has(key) ? memory.get(key) : null),
    setItem: (key, value) => memory.set(key, String(value)),
  };
  assert.equal(ui.readHighScore(storage), 0);
  assert.equal(ui.writeHighScore(storage, 120), 120);
  assert.equal(ui.readHighScore(storage), 120);
  assert.equal(ui.writeHighScore(storage, -5), 0);
  assert.equal(ui.readHighScore(storage), 0);
  memory.set('orca-snake:high-score', 'oops');
  assert.equal(ui.readHighScore(storage), 0);
  assert.equal(ui.readHighScore(null), 0);
  assert.equal(
    ui.readHighScore({
      getItem() {
        throw new Error('blocked');
      },
    }),
    0,
  );

  const sound = ui.createSoundController(storage);
  assert.equal(typeof sound.enabled(), 'boolean');
  const initial = sound.enabled();
  const toggled = sound.toggle();
  assert.equal(toggled, !initial);
  assert.equal(memory.get('orca-snake:sound'), toggled ? 'on' : 'off');
  assert.equal(sound.toggle(), initial);
  assert.equal(memory.get('orca-snake:sound'), initial ? 'on' : 'off');
  sound.playFood();
  sound.playOver();
  const brokenSound = ui.createSoundController(null);
  brokenSound.playFood();
  brokenSound.playOver();
});

test('ui helpers persist difficulty, label settlement copy, and degrade without storage', () => {
  const memory = new Map();
  const storage = {
    getItem: (key) => (memory.has(key) ? memory.get(key) : null),
    setItem: (key, value) => memory.set(key, String(value)),
  };

  assert.equal(ui.DIFFICULTY_KEY, 'orca-snake:difficulty');
  assert.equal(ui.readDifficulty(storage), 'standard');
  assert.equal(ui.writeDifficulty(storage, 'easy'), 'easy');
  assert.equal(memory.get('orca-snake:difficulty'), 'easy');
  assert.equal(ui.readDifficulty(storage), 'easy');
  assert.equal(ui.writeDifficulty(storage, 'hard'), 'hard');
  assert.equal(ui.readDifficulty(storage), 'hard');

  memory.set('orca-snake:difficulty', 'nightmare');
  assert.equal(ui.readDifficulty(storage), 'standard');
  assert.equal(ui.writeDifficulty(storage, 'nightmare'), 'standard');
  assert.equal(memory.get('orca-snake:difficulty'), 'standard');

  assert.equal(ui.readDifficulty(null), 'standard');
  assert.equal(ui.writeDifficulty(null, 'hard'), 'hard');
  const brokenStorage = {
    getItem() {
      throw new Error('blocked read');
    },
    setItem() {
      throw new Error('blocked write');
    },
  };
  assert.equal(ui.readDifficulty(brokenStorage), 'standard');
  assert.equal(ui.writeDifficulty(brokenStorage, 'easy'), 'easy');

  const controller = ui.createDifficultyController(storage);
  assert.equal(controller.value(), 'standard');
  assert.equal(controller.select('hard'), 'hard');
  assert.equal(memory.get('orca-snake:difficulty'), 'hard');
  assert.equal(ui.createDifficultyController(storage).value(), 'hard');

  assert.equal(ui.getDifficultyLabel('easy'), '轻松');
  assert.equal(ui.getDifficultyLabel('hard'), '困难');
  const overCopy = ui.getOverlayCopy({
    status: 'over',
    score: 30,
    reason: 'wall',
    difficulty: 'hard',
  });
  assert.match(overCopy.text, /难度：困难/);
  assert.match(overCopy.text, /wall/);
  assert.match(
    ui.getOverlayCopy({ status: 'won', score: 90, reason: 'filled', difficulty: 'easy' }).text,
    /难度：轻松/,
  );
});

test('local leaderboard records Top 5 once with tie ordering and zero omission', () => {
  assert.equal(leaderboard.LEADERBOARD_KEY, 'orca-snake:leaderboard');
  assert.equal(leaderboard.LEADERBOARD_LIMIT, 5);

  const memory = new Map([['orca-snake:high-score', '555']]);
  const storage = {
    getItem: (key) => (memory.has(key) ? memory.get(key) : null),
    setItem: (key, value) => memory.set(key, String(value)),
  };
  const timestamps = [
    localDateIso(2026, 12, 21, 12, 0),
    localDateIso(2026, 12, 21, 12, 1),
    localDateIso(2026, 12, 21, 12, 2),
    localDateIso(2026, 12, 21, 12, 3),
    localDateIso(2026, 12, 21, 12, 4),
    localDateIso(2026, 12, 21, 12, 5),
  ];
  let timeIndex = 0;
  const recorder = leaderboard.createLeaderboardRecorder(storage, {
    now: () => new Date(timestamps[timeIndex++]),
  });

  const activeGame = { status: 'running', score: 20, level: 1, difficulty: 'easy' };
  assert.equal(recorder.record(activeGame).status, 'not-terminal');
  activeGame.status = 'paused';
  assert.equal(recorder.record(activeGame).status, 'not-terminal');
  activeGame.status = 'running';
  assert.equal(recorder.record(activeGame).status, 'not-terminal');
  assert.equal(memory.has('orca-snake:leaderboard'), false);

  const firstGame = { status: 'over', score: 60, level: 2 };
  assert.equal(recorder.record(firstGame).status, 'recorded');
  assert.equal(recorder.record(firstGame).status, 'duplicate');
  firstGame.status = 'won';
  assert.equal(recorder.record(firstGame).status, 'duplicate');

  recorder.record({ status: 'won', score: 80, level: 3, difficulty: 'hard' });
  recorder.record({ status: 'over', score: 60, level: 2, difficulty: 'easy' });
  recorder.record({ status: 'over', score: 90, level: 4, difficulty: 'unknown' });
  recorder.record({ status: 'over', score: 10, level: 1, difficulty: 'easy' });
  recorder.record({ status: 'over', score: 20, level: 2, difficulty: 'standard' });

  const zeroResult = recorder.record({ status: 'over', score: 0, level: 1 });
  assert.equal(zeroResult.status, 'omitted');

  const stored = leaderboard.readLeaderboard(storage);
  assert.deepEqual(
    stored.map((entry) => [entry.score, entry.level, entry.difficulty, entry.at]),
    [
      [90, 4, 'standard', timestamps[3]],
      [80, 3, 'hard', timestamps[1]],
      [60, 2, 'standard', timestamps[0]],
      [60, 2, 'easy', timestamps[2]],
      [20, 2, 'standard', timestamps[5]],
    ],
  );
  assert.equal(stored.length, 5);
  assert.deepEqual(JSON.parse(memory.get('orca-snake:leaderboard')), stored);
  assert.equal(memory.get('orca-snake:high-score'), '555');

  const view = ui.buildLeaderboardView(stored);
  assert.equal(view.empty, false);
  assert.deepEqual(
    view.rows.map((row) => [row.rank, row.score, row.difficultyLabel, row.date]),
    [
      [1, '90', '标准', '2026-12-21'],
      [2, '80', '困难', '2026-12-21'],
      [3, '60', '标准', '2026-12-21'],
      [4, '60', '轻松', '2026-12-21'],
      [5, '20', '标准', '2026-12-21'],
    ],
  );
});

test('local leaderboard tolerates malformed, invalid, and unavailable storage', () => {
  for (const raw of ['{', '{"score":10}', 'null', '42', '"text"', '']) {
    const storage = {
      getItem: () => raw,
      setItem() {},
    };
    assert.deepEqual(leaderboard.readLeaderboard(storage), []);
  }

  const mixedStorage = {
    getItem: () =>
      JSON.stringify([
        { score: 40, level: 2, difficulty: 'easy', at: '2026-12-20T08:00:00.000Z' },
        { score: 0, level: 1, difficulty: 'standard', at: '2026-12-20T08:00:00.000Z' },
        { score: -5, level: 1, difficulty: 'standard', at: '2026-12-20T08:00:00.000Z' },
        { score: '20', level: 1, difficulty: 'standard', at: '2026-12-20T08:00:00.000Z' },
        { score: 20, level: 0, difficulty: 'standard', at: '2026-12-20T08:00:00.000Z' },
        { score: 20, level: 1, difficulty: 'standard', at: 'bad-date' },
        { score: 80, level: 3, difficulty: 'hard', at: '2026-12-21T08:00:00.000Z' },
        { score: 30, level: 1, at: '2026-12-19T08:00:00.000Z' },
      ]),
    setItem() {},
  };
  assert.deepEqual(leaderboard.readLeaderboard(mixedStorage), [
    { score: 80, level: 3, difficulty: 'hard', at: '2026-12-21T08:00:00.000Z' },
    { score: 40, level: 2, difficulty: 'easy', at: '2026-12-20T08:00:00.000Z' },
    { score: 30, level: 1, difficulty: 'standard', at: '2026-12-19T08:00:00.000Z' },
  ]);

  const throwingStorage = {
    getItem() {
      throw new Error('blocked read');
    },
    setItem() {
      throw new Error('blocked write');
    },
  };
  assert.deepEqual(leaderboard.readLeaderboard(throwingStorage), []);
  assert.doesNotThrow(() =>
    leaderboard.writeLeaderboard(throwingStorage, [
      { score: 10, level: 1, difficulty: 'easy', at: '2026-12-21T08:00:00.000Z' },
    ]),
  );
  assert.deepEqual(leaderboard.readLeaderboard(null), []);
  assert.doesNotThrow(() =>
    leaderboard.writeLeaderboard(null, [
      { score: 10, level: 1, difficulty: 'easy', at: '2026-12-21T08:00:00.000Z' },
    ]),
  );

  const unavailableRecorder = leaderboard.createLeaderboardRecorder(throwingStorage, {
    now: () => new Date('2026-12-21T08:00:00.000Z'),
  });
  const unavailable = unavailableRecorder.record({
    status: 'over',
    score: 15,
    level: 1,
    difficulty: 'easy',
  });
  assert.equal(unavailable.status, 'unavailable');
  assert.deepEqual(unavailable.entries, []);
});

test('finished game records the non-standard difficulty actually played', () => {
  const memory = new Map();
  const storage = {
    getItem: (key) => (memory.has(key) ? memory.get(key) : null),
    setItem: (key, value) => memory.set(key, String(value)),
  };
  const game = engine.createGame({ difficulty: 'hard', rng: () => 0 });
  game.status = 'over';
  game.reason = 'wall';
  game.score = 60;
  game.level = 2;

  const recorder = leaderboard.createLeaderboardRecorder(storage, {
    now: () => new Date('2026-12-21T08:00:00.000Z'),
  });
  const result = recorder.record(game);

  assert.equal(game.difficulty, 'hard');
  assert.equal(result.status, 'recorded');
  assert.equal(result.entry.difficulty, 'hard');
  assert.equal(result.entry.score, 60);
  assert.equal(leaderboard.readLeaderboard(storage)[0].difficulty, 'hard');
  assert.equal(ui.buildLeaderboardView(result.entries).rows[0].difficultyLabel, '困难');
});

test('index.html exposes accessible difficulty controls and both difficulty readouts', async () => {
  const html = await readFile(resolve(ROOT, 'index.html'), 'utf8');
  const css = await readFile(resolve(ROOT, 'src/style.css'), 'utf8');

  for (const id of [
    'difficulty-picker',
    'difficulty-easy',
    'difficulty-standard',
    'difficulty-hard',
    'hud-difficulty',
    'overlay-difficulty',
  ]) {
    assert.equal((html.match(new RegExp(`\\bid=["']${id}["']`, 'g')) ?? []).length, 1);
  }

  const radios = [...html.matchAll(/<input\b[^>]*\btype=["']radio["'][^>]*>/gi)].map(
    (match) => match[0],
  );
  assert.equal(radios.length, 3);
  for (const radio of radios) {
    assert.match(radio, /\bname=["']difficulty["']/);
    const value = radio.match(/\bvalue=["']([^"']+)["']/)?.[1];
    assert.ok(['easy', 'standard', 'hard'].includes(value));
    assert.match(html, new RegExp(`<label[^>]*>[\\s\\S]*?${radio}[\\s\\S]*?<\\/label>`, 'i'));
  }
  assert.equal(radios.filter((radio) => /\bchecked\b/.test(radio)).length, 1);
  assert.match(radios.find((radio) => /\bchecked\b/.test(radio)), /\bvalue=["']standard["']/);

  const overlayStart = html.search(/<div\b[^>]*\bid=["']overlay["']/);
  const controlsStart = html.indexOf('<div class="controls"');
  assert.ok(overlayStart >= 0 && controlsStart > overlayStart);
  assert.match(html.slice(overlayStart, controlsStart), /id=["']difficulty-picker["']/);
  assert.match(html, /id=["']hud-difficulty["'][^>]*>标准</);
  assert.match(html, /id=["']overlay-difficulty["'][^>]*>标准</);

  assert.match(
    css,
    /\.difficulty-option input:focus-visible\s*\+\s*\.difficulty-option__label\s*\{[^}]*outline\s*:/,
  );
  assert.match(css, /@media\s*\([^)]*max-width\s*:\s*640px[^)]*\)/);
});

test('index.html exposes the leaderboard settlement container', async () => {
  const html = await readFile(resolve(ROOT, 'index.html'), 'utf8');
  for (const id of [
    'leaderboard',
    'leaderboard-title',
    'leaderboard-table',
    'leaderboard-rows',
    'leaderboard-empty',
    'leaderboard-note',
  ]) {
    const matches = html.match(new RegExp(`id=["']${id}["']`, 'g')) ?? [];
    assert.equal(matches.length, 1, `#${id} should appear exactly once`);
  }
  assert.match(html, /<section[^>]*id=["']leaderboard["'][^>]*hidden/);
  assert.match(html, /本地排行榜/);
  assert.match(html, />TOP 5</);
  assert.match(html, /还没有记录，完成一局后上榜/);
  for (const heading of ['排名', '分数', '难度', '日期']) {
    assert.match(html, new RegExp(`<th[^>]*>${heading}</th>`));
  }
});

test('index.html carries every contracted hook exactly once', async () => {
  const html = await readFile(resolve(ROOT, 'index.html'), 'utf8');
  for (const id of [
    'app',
    'board',
    'score',
    'high-score',
    'level',
    'overlay',
    'overlay-title',
    'overlay-text',
    'btn-start',
    'btn-restart',
    'btn-sound',
    'hint',
  ]) {
    const matches = html.match(new RegExp(`id=["']${id}["']`, 'g')) ?? [];
    assert.equal(matches.length, 1, `#${id} should appear exactly once`);
  }
  assert.match(html, /<link[^>]+href=["']\.\/src\/style\.css["']/);
  assert.match(html, /<script[^>]+type=["']module["'][^>]+src=["']\.\/src\/ui\.js["']/);
  assert.doesNotMatch(html, /https?:\/\//);
  assert.equal((html.match(/<script\b/gi) ?? []).length, 1);
  assert.equal((html.match(/<canvas\b/gi) ?? []).length, 1);
  assert.match(html, /<canvas[^>]*width=["']600["'][^>]*height=["']600["']/);
});

test('static server serves the app and blocks path traversal', async () => {
  const port = 4300 + Math.floor(Math.random() * 500);
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    let ready = false;
    for (let attempt = 0; attempt < 40 && !ready; attempt += 1) {
      try {
        const response = await fetch(`http://127.0.0.1:${port}/`);
        ready = response.ok;
        if (ready) {
          assert.equal(response.status, 200);
          assert.match(response.headers.get('content-type') ?? '', /text\/html/);
          const html = await response.text();
          assert.match(html, /Orca Snake/);
        }
      } catch {
        await delay(100);
      }
    }
    assert.ok(ready, 'server should become ready');

    const script = await fetch(`http://127.0.0.1:${port}/src/engine.js`);
    assert.equal(script.status, 200);
    assert.match(script.headers.get('content-type') ?? '', /javascript/);

    const missing = await fetch(`http://127.0.0.1:${port}/nope.txt`);
    assert.equal(missing.status, 404);

    const dotGitConfig = await fetch(`http://127.0.0.1:${port}/.git/config`);
    assert.equal(dotGitConfig.status, 404);
    assert.doesNotMatch(await dotGitConfig.text(), /\[core\]|worktree/i);

    const dotGitDir = await fetch(`http://127.0.0.1:${port}/.git`);
    assert.equal(dotGitDir.status, 404);

    for (const payload of ['..%2f..%2fpackage.json', '..%5c..%5cpackage.json']) {
      const traversal = await fetch(`http://127.0.0.1:${port}/${payload}`);
      assert.equal(traversal.status, 404, `traversal payload ${payload} must be blocked`);
      assert.doesNotMatch(await traversal.text(), /orca-snake/i);
    }
  } finally {
    child.kill();
  }
});
