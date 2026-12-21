import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BASE_SPEED_MS,
  DIFFICULTIES,
  DIRECTIONS,
  GRID_COLS,
  GRID_ROWS,
  LEVEL_EVERY,
  MIN_SPEED_MS,
  SCORE_PER_FOOD,
  SPEED_STEP_MS,
  createGame,
  normalizeDifficulty,
  pauseGame,
  resumeGame,
  setDirection,
  startGame,
  step,
  togglePause,
} from '../src/engine.js';

function rasterFreeCells({ cols, rows, snake }) {
  const occupied = new Set(snake.map(({ x, y }) => `${x},${y}`));
  const cells = [];
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      if (!occupied.has(`${x},${y}`)) cells.push({ x, y });
    }
  }
  return cells;
}

function rngForCell(board, target) {
  const cells = rasterFreeCells(board);
  const index = cells.findIndex((cell) => cell.x === target.x && cell.y === target.y);
  assert.ok(index >= 0, `target cell ${target.x},${target.y} must be free`);
  return () => (index + 0.5) / cells.length;
}

function cloneSnake(snake) {
  return snake.map(({ x, y }) => ({ x, y }));
}

test('exports the contracted constants', () => {
  assert.equal(GRID_COLS, 20);
  assert.equal(GRID_ROWS, 20);
  assert.equal(BASE_SPEED_MS, 140);
  assert.equal(MIN_SPEED_MS, 70);
  assert.equal(SPEED_STEP_MS, 4);
  assert.equal(LEVEL_EVERY, 5);
  assert.equal(SCORE_PER_FOOD, 10);
  assert.deepEqual(DIRECTIONS, {
    up: { x: 0, y: -1 },
    down: { x: 0, y: 1 },
    left: { x: -1, y: 0 },
    right: { x: 1, y: 0 },
  });
});

test('exports the three contracted difficulty profiles', () => {
  assert.deepEqual(DIFFICULTIES, {
    easy: {
      label: '轻松',
      baseSpeedMs: 190,
      minSpeedMs: 95,
      speedStepMs: 4,
    },
    standard: {
      label: '标准',
      baseSpeedMs: 140,
      minSpeedMs: 70,
      speedStepMs: 4,
    },
    hard: {
      label: '困难',
      baseSpeedMs: 100,
      minSpeedMs: 50,
      speedStepMs: 3,
    },
  });
  assert.ok(Object.isFrozen(DIFFICULTIES));
  for (const profile of Object.values(DIFFICULTIES)) {
    assert.ok(Object.isFrozen(profile));
  }
});

test('createGame records valid difficulty and falls back to standard', () => {
  for (const [difficulty, profile] of Object.entries(DIFFICULTIES)) {
    const state = createGame({ difficulty, rng: () => 0 });
    assert.equal(state.difficulty, difficulty);
    assert.equal(state.speedMs, profile.baseSpeedMs);
  }

  for (const invalid of [undefined, null, '', 'EASY', 'nightmare', 1, {}, new String('hard')]) {
    const state = createGame({ difficulty: invalid, rng: () => 0 });
    assert.equal(state.difficulty, 'standard');
    assert.equal(state.speedMs, DIFFICULTIES.standard.baseSpeedMs);
  }

  assert.equal(createGame({ rng: () => 0 }).difficulty, 'standard');
  assert.equal(normalizeDifficulty('easy'), 'easy');
  assert.equal(normalizeDifficulty('standard'), 'standard');
  assert.equal(normalizeDifficulty('hard'), 'hard');
  assert.equal(normalizeDifficulty('impossible'), 'standard');
});

test('each difficulty uses its own speed step and minimum speed', () => {
  for (const [difficulty, profile] of Object.entries(DIFFICULTIES)) {
    const state = createGame({
      cols: 120,
      rows: 4,
      startLength: 1,
      difficulty,
      rng: () => 0,
    });
    startGame(state);

    for (let eaten = 1; eaten <= 50; eaten += 1) {
      state.food = { x: state.snake[0].x + 1, y: state.snake[0].y };
      step(state);
      assert.equal(state.status, 'running');
      assert.equal(
        state.speedMs,
        Math.max(profile.minSpeedMs, profile.baseSpeedMs - eaten * profile.speedStepMs),
        `${difficulty} speed after ${eaten} foods`,
      );
    }

    assert.equal(state.speedMs, profile.minSpeedMs, `${difficulty} should reach its speed floor`);
    assert.equal(state.level, 11);
  }
});

test('createGame builds the contracted idle state with a centered snake', () => {
  const rng = () => 0;
  const state = createGame({ rng });

  assert.equal(state.cols, 20);
  assert.equal(state.rows, 20);
  assert.equal(state.rng, rng);
  assert.deepEqual(state.snake, [
    { x: 10, y: 10 },
    { x: 9, y: 10 },
    { x: 8, y: 10 },
  ]);
  assert.equal(state.direction, 'right');
  assert.deepEqual(state.pendingDirections, []);
  assert.deepEqual(state.food, { x: 0, y: 0 });
  assert.equal(state.score, 0);
  assert.equal(state.foodEaten, 0);
  assert.equal(state.level, 1);
  assert.equal(state.speedMs, 140);
  assert.equal(state.status, 'idle');
  assert.equal(state.reason, null);
});

test('default options produce a valid 20x20 idle game', () => {
  const state = createGame();

  assert.equal(state.cols, GRID_COLS);
  assert.equal(state.rows, GRID_ROWS);
  assert.equal(typeof state.rng, 'function');
  assert.equal(state.status, 'idle');
  assert.equal(state.snake.length, 3);
  assert.ok(state.food);
  assert.ok(state.food.x >= 0 && state.food.x < GRID_COLS);
  assert.ok(state.food.y >= 0 && state.food.y < GRID_ROWS);
  assert.ok(!state.snake.some((s) => s.x === state.food.x && s.y === state.food.y));
});

test('initial snake honors custom dimensions, minimum length, and board bounds', () => {
  const custom = createGame({ cols: 10, rows: 8, startLength: 4, rng: () => 0 });
  assert.equal(custom.cols, 10);
  assert.equal(custom.rows, 8);
  assert.deepEqual(custom.snake, [
    { x: 5, y: 4 },
    { x: 4, y: 4 },
    { x: 3, y: 4 },
    { x: 2, y: 4 },
  ]);

  const clamped = createGame({ cols: 5, rows: 5, startLength: 0, rng: () => 0 });
  assert.deepEqual(clamped.snake, [{ x: 2, y: 2 }]);

  const truncated = createGame({ cols: 6, rows: 3, startLength: 10, rng: () => 0 });
  assert.deepEqual(truncated.snake, [
    { x: 3, y: 1 },
    { x: 2, y: 1 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ]);
  assert.ok(truncated.snake.every(({ x, y }) => x >= 0 && x < 6 && y >= 0 && y < 3));
});

test('initial food is chosen by y-major raster index over free cells', () => {
  const low = createGame({ cols: 4, rows: 3, startLength: 1, rng: () => 0 });
  assert.deepEqual(low.snake, [{ x: 2, y: 1 }]);
  assert.deepEqual(low.food, { x: 0, y: 0 });

  const half = createGame({ cols: 4, rows: 3, startLength: 1, rng: () => 0.5 });
  assert.deepEqual(half.food, { x: 1, y: 1 });

  const nearlyOne = createGame({ cols: 4, rows: 3, startLength: 1, rng: () => 0.999999 });
  assert.deepEqual(nearlyOne.food, { x: 3, y: 2 });
});

test('createGame with no free cells leaves food null and does not call rng', () => {
  let calls = 0;
  const state = createGame({
    cols: 1,
    rows: 1,
    startLength: 1,
    rng: () => {
      calls += 1;
      return 0;
    },
  });

  assert.deepEqual(state.snake, [{ x: 0, y: 0 }]);
  assert.equal(state.food, null);
  assert.equal(state.status, 'idle');
  assert.equal(calls, 0);
});

test('step and setDirection do nothing while idle', () => {
  const state = createGame({ rng: () => 0 });
  const snakeBefore = cloneSnake(state.snake);
  const foodBefore = { ...state.food };

  assert.equal(step(state), state);
  assert.equal(setDirection(state, 'up'), false);
  assert.deepEqual(state.snake, snakeBefore);
  assert.deepEqual(state.food, foodBefore);
  assert.deepEqual(state.pendingDirections, []);
  assert.equal(state.status, 'idle');
});

test('start, pause, resume, and togglePause only transition valid states', () => {
  const state = createGame({ rng: () => 0 });

  assert.equal(startGame(state), state);
  assert.equal(state.status, 'running');
  assert.equal(startGame(state), state);
  assert.equal(state.status, 'running');

  assert.equal(togglePause(state), state);
  assert.equal(state.status, 'paused');
  assert.equal(pauseGame(state), state);
  assert.equal(state.status, 'paused');
  assert.equal(resumeGame(state), state);
  assert.equal(state.status, 'running');
  assert.equal(resumeGame(state), state);
  assert.equal(state.status, 'running');

  assert.equal(pauseGame(state), state);
  assert.equal(state.status, 'paused');
  assert.equal(startGame(state), state);
  assert.equal(state.status, 'running');

  const idle = createGame({ rng: () => 0 });
  assert.equal(togglePause(idle), idle);
  assert.equal(idle.status, 'idle');
  assert.equal(pauseGame(idle), idle);
  assert.equal(idle.status, 'idle');
  assert.equal(resumeGame(idle), idle);
  assert.equal(idle.status, 'idle');
});

test('step does not advance while paused, over, or won', () => {
  for (const status of ['paused', 'over', 'won']) {
    const state = createGame({ rng: () => 0 });
    state.status = status;
    const snakeBefore = cloneSnake(state.snake);
    const foodBefore = { ...state.food };

    assert.equal(step(state), state);
    assert.equal(state.status, status);
    assert.deepEqual(state.snake, snakeBefore);
    assert.deepEqual(state.food, foodBefore);
  }
});

test('terminal statuses ignore control transitions', () => {
  for (const status of ['over', 'won']) {
    const state = createGame({ rng: () => 0 });
    state.status = status;

    startGame(state);
    pauseGame(state);
    resumeGame(state);
    togglePause(state);
    assert.equal(state.status, status);
  }
});

test('setDirection rejects invalid turns and queues at most two valid turns', () => {
  const state = createGame({ rng: () => 0 });
  assert.equal(setDirection(state, 'up'), false);

  startGame(state);
  assert.equal(setDirection(state, 'right'), false);
  assert.equal(setDirection(state, 'left'), false);
  assert.equal(setDirection(state, 'diagonal'), false);
  assert.equal(setDirection(state, 'constructor'), false);
  assert.equal(setDirection(state, undefined), false);
  assert.equal(setDirection(state, new String('up')), false);

  assert.equal(setDirection(state, 'up'), true);
  assert.equal(setDirection(state, 'up'), false);
  assert.equal(setDirection(state, 'down'), false);
  assert.equal(setDirection(state, 'left'), true);
  assert.equal(setDirection(state, 'down'), false);
  assert.deepEqual(state.pendingDirections, ['up', 'left']);
  assert.equal(state.direction, 'right');

  step(state);
  assert.equal(state.direction, 'up');
  assert.deepEqual(state.pendingDirections, ['left']);
  assert.deepEqual(state.snake[0], { x: 10, y: 9 });

  step(state);
  assert.equal(state.direction, 'left');
  assert.deepEqual(state.pendingDirections, []);
  assert.deepEqual(state.snake[0], { x: 9, y: 9 });
});

test('a queued turn applies before wall detection', () => {
  const state = createGame({ rng: () => 0 });
  startGame(state);
  state.snake = [
    { x: 19, y: 0 },
    { x: 18, y: 0 },
    { x: 17, y: 0 },
  ];
  state.food = null;
  assert.equal(setDirection(state, 'up'), true);

  step(state);
  assert.equal(state.direction, 'up');
  assert.deepEqual(state.pendingDirections, []);
  assert.equal(state.status, 'over');
  assert.equal(state.reason, 'wall');
  assert.deepEqual(state.snake, [
    { x: 19, y: 0 },
    { x: 18, y: 0 },
    { x: 17, y: 0 },
  ]);
});

test('hitting any wall ends the game without moving the snake', () => {
  const cases = [
    {
      direction: 'right',
      snake: [
        { x: 19, y: 10 },
        { x: 18, y: 10 },
        { x: 17, y: 10 },
      ],
    },
    {
      direction: 'left',
      snake: [
        { x: 0, y: 10 },
        { x: 1, y: 10 },
        { x: 2, y: 10 },
      ],
    },
    {
      direction: 'up',
      snake: [
        { x: 10, y: 0 },
        { x: 10, y: 1 },
        { x: 10, y: 2 },
      ],
    },
    {
      direction: 'down',
      snake: [
        { x: 10, y: 19 },
        { x: 10, y: 18 },
        { x: 10, y: 17 },
      ],
    },
  ];

  for (const scenario of cases) {
    const state = createGame({ rng: () => 0 });
    startGame(state);
    state.direction = scenario.direction;
    state.snake = cloneSnake(scenario.snake);
    state.food = null;

    assert.equal(step(state), state);
    assert.equal(state.status, 'over');
    assert.equal(state.reason, 'wall');
    assert.deepEqual(state.snake, scenario.snake);
  }
});

test('moving into a non-tail body segment ends the game without moving', () => {
  const state = createGame({ rng: () => 0 });
  startGame(state);
  state.direction = 'left';
  state.food = null;
  state.snake = [
    { x: 5, y: 5 },
    { x: 5, y: 6 },
    { x: 4, y: 6 },
    { x: 4, y: 5 },
    { x: 3, y: 5 },
  ];
  const snakeBefore = cloneSnake(state.snake);

  step(state);
  assert.equal(state.status, 'over');
  assert.equal(state.reason, 'self');
  assert.deepEqual(state.snake, snakeBefore);
  assert.equal(state.score, 0);
});

test('moving into the current tail cell is allowed when not eating', () => {
  const state = createGame({ rng: () => 0 });
  startGame(state);
  state.direction = 'left';
  state.food = null;
  state.snake = [
    { x: 5, y: 5 },
    { x: 5, y: 6 },
    { x: 4, y: 6 },
    { x: 4, y: 5 },
  ];

  step(state);
  assert.equal(state.status, 'running');
  assert.equal(state.reason, null);
  assert.deepEqual(state.snake, [
    { x: 4, y: 5 },
    { x: 5, y: 5 },
    { x: 5, y: 6 },
    { x: 4, y: 6 },
  ]);
});

test('the tail cell is still fatal when the head is eating', () => {
  const state = createGame({ rng: () => 0 });
  startGame(state);
  state.direction = 'left';
  state.snake = [
    { x: 5, y: 5 },
    { x: 5, y: 6 },
    { x: 4, y: 6 },
    { x: 4, y: 5 },
  ];
  state.food = { x: 4, y: 5 };
  const snakeBefore = cloneSnake(state.snake);

  step(state);
  assert.equal(state.status, 'over');
  assert.equal(state.reason, 'self');
  assert.deepEqual(state.snake, snakeBefore);
  assert.equal(state.score, 0);
  assert.equal(state.foodEaten, 0);
  assert.deepEqual(state.food, { x: 4, y: 5 });
});

test('a normal step moves without growing and leaves food untouched', () => {
  let calls = 0;
  const state = createGame({
    rng: () => {
      calls += 1;
      return 0;
    },
  });
  const foodBefore = { ...state.food };
  startGame(state);

  step(state);
  assert.deepEqual(state.snake, [
    { x: 11, y: 10 },
    { x: 10, y: 10 },
    { x: 9, y: 10 },
  ]);
  assert.equal(state.score, 0);
  assert.equal(state.foodEaten, 0);
  assert.deepEqual(state.food, foodBefore);
  assert.equal(calls, 1);
});

test('eating grows the snake, updates score, and places food on the next free raster cell', () => {
  const state = createGame({ cols: 8, rows: 6, startLength: 3, rng: () => 0 });
  assert.deepEqual(state.snake, [
    { x: 4, y: 3 },
    { x: 3, y: 3 },
    { x: 2, y: 3 },
  ]);
  state.food = { x: 5, y: 3 };

  const target = { x: 6, y: 1 };
  const boardAfterEating = {
    cols: 8,
    rows: 6,
    snake: [
      { x: 5, y: 3 },
      { x: 4, y: 3 },
      { x: 3, y: 3 },
      { x: 2, y: 3 },
    ],
  };
  let calls = 0;
  const nextRng = rngForCell(boardAfterEating, target);
  state.rng = () => {
    calls += 1;
    return nextRng();
  };
  startGame(state);

  step(state);
  assert.equal(calls, 1);
  assert.equal(state.status, 'running');
  assert.equal(state.reason, null);
  assert.deepEqual(state.snake, boardAfterEating.snake);
  assert.deepEqual(state.food, target);
  assert.equal(state.score, 10);
  assert.equal(state.foodEaten, 1);
  assert.equal(state.level, 1);
  assert.equal(state.speedMs, 136);
});

test('each food raises level every five foods and speed caps at the minimum', () => {
  const state = createGame({ cols: 45, rows: 5, startLength: 1, rng: () => 0 });
  startGame(state);

  for (let eaten = 1; eaten <= 20; eaten += 1) {
    state.food = { x: state.snake[0].x + 1, y: state.snake[0].y };
    step(state);

    assert.equal(state.status, 'running');
    assert.equal(state.snake.length, 1 + eaten);
    assert.equal(state.score, SCORE_PER_FOOD * eaten);
    assert.equal(state.foodEaten, eaten);
    assert.equal(state.level, 1 + Math.floor(eaten / LEVEL_EVERY));
    assert.equal(state.speedMs, Math.max(MIN_SPEED_MS, BASE_SPEED_MS - eaten * SPEED_STEP_MS));
    assert.deepEqual(state.food, { x: 0, y: 0 });
  }

  assert.equal(state.level, 5);
  assert.equal(state.speedMs, MIN_SPEED_MS);
});

test('filling a tiny board wins the game and clears food', () => {
  const state = createGame({ cols: 2, rows: 2, startLength: 2, rng: () => 0 });
  assert.deepEqual(state.snake, [
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ]);
  assert.deepEqual(state.food, { x: 0, y: 0 });

  startGame(state);
  assert.equal(setDirection(state, 'up'), true);
  step(state);
  assert.deepEqual(state.snake, [
    { x: 1, y: 0 },
    { x: 1, y: 1 },
  ]);
  assert.deepEqual(state.food, { x: 0, y: 0 });
  assert.equal(state.status, 'running');

  assert.equal(setDirection(state, 'left'), true);
  step(state);
  assert.deepEqual(state.snake, [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
  ]);
  assert.deepEqual(state.food, { x: 0, y: 1 });
  assert.equal(state.status, 'running');
  assert.equal(state.score, 10);
  assert.equal(state.foodEaten, 1);

  assert.equal(setDirection(state, 'down'), true);
  step(state);
  assert.equal(state.status, 'won');
  assert.equal(state.reason, 'filled');
  assert.equal(state.food, null);
  assert.equal(state.snake.length, 4);
  assert.deepEqual(state.snake, [
    { x: 0, y: 1 },
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
  ]);
  assert.equal(state.score, 20);
  assert.equal(state.foodEaten, 2);

  const snakeAtWin = cloneSnake(state.snake);
  assert.equal(setDirection(state, 'down'), false);
  step(state);
  assert.equal(state.status, 'won');
  assert.deepEqual(state.snake, snakeAtWin);
});
