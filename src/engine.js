export const GRID_COLS = 20;
export const GRID_ROWS = 20;
export const DIFFICULTIES = Object.freeze({
  easy: Object.freeze({
    label: '轻松',
    baseSpeedMs: 190,
    minSpeedMs: 95,
    speedStepMs: 4,
  }),
  standard: Object.freeze({
    label: '标准',
    baseSpeedMs: 140,
    minSpeedMs: 70,
    speedStepMs: 4,
  }),
  hard: Object.freeze({
    label: '困难',
    baseSpeedMs: 100,
    minSpeedMs: 50,
    speedStepMs: 3,
  }),
});
export const BASE_SPEED_MS = DIFFICULTIES.standard.baseSpeedMs;
export const MIN_SPEED_MS = DIFFICULTIES.standard.minSpeedMs;
export const SPEED_STEP_MS = DIFFICULTIES.standard.speedStepMs;
export const LEVEL_EVERY = 5;
export const SCORE_PER_FOOD = 10;
export const DIRECTIONS = Object.freeze({
  up: Object.freeze({ x: 0, y: -1 }),
  down: Object.freeze({ x: 0, y: 1 }),
  left: Object.freeze({ x: -1, y: 0 }),
  right: Object.freeze({ x: 1, y: 0 }),
});

const OPPOSITE_DIRECTION = Object.freeze({
  up: 'down',
  down: 'up',
  left: 'right',
  right: 'left',
});

function cellKey(x, y) {
  return `${x},${y}`;
}

function normalizeCellCount(value, fallback) {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(1, Math.floor(value));
}

export function normalizeDifficulty(value) {
  return value === 'easy' || value === 'standard' || value === 'hard' ? value : 'standard';
}

function createInitialSnake(cols, rows, startLength) {
  const centerX = Math.floor(cols / 2);
  const centerY = Math.floor(rows / 2);
  const snake = [];

  for (let index = 0; index < startLength; index += 1) {
    const x = centerX - index;
    if (x < 0) break;
    snake.push({ x, y: centerY });
  }

  return snake;
}

function freeCells(state) {
  const occupied = new Set(state.snake.map(({ x, y }) => cellKey(x, y)));
  const cells = [];

  for (let y = 0; y < state.rows; y += 1) {
    for (let x = 0; x < state.cols; x += 1) {
      if (!occupied.has(cellKey(x, y))) cells.push({ x, y });
    }
  }

  return cells;
}

function placeFood(state) {
  const cells = freeCells(state);
  if (cells.length === 0) {
    state.food = null;
    return false;
  }

  const rawIndex = Math.floor(state.rng() * cells.length);
  const index = Math.min(Math.max(rawIndex, 0), cells.length - 1);
  state.food = cells[index];
  return true;
}

export function createGame(options = {}) {
  const {
    cols: rawCols = GRID_COLS,
    rows: rawRows = GRID_ROWS,
    rng = Math.random,
    startLength: rawStartLength = 3,
    difficulty: rawDifficulty,
  } = options;
  const cols = normalizeCellCount(rawCols, GRID_COLS);
  const rows = normalizeCellCount(rawRows, GRID_ROWS);
  const startLength = normalizeCellCount(rawStartLength, 3);
  const difficulty = normalizeDifficulty(rawDifficulty);
  const difficultyConfig = DIFFICULTIES[difficulty];
  const snake = createInitialSnake(cols, rows, startLength);

  const state = {
    cols,
    rows,
    rng,
    snake,
    direction: 'right',
    pendingDirections: [],
    food: null,
    score: 0,
    foodEaten: 0,
    level: 1,
    difficulty,
    speedMs: difficultyConfig.baseSpeedMs,
    status: 'idle',
    reason: null,
  };

  placeFood(state);
  return state;
}

export function startGame(state) {
  if (state.status === 'idle' || state.status === 'paused') {
    state.status = 'running';
  }
  return state;
}

export function pauseGame(state) {
  if (state.status === 'running') {
    state.status = 'paused';
  }
  return state;
}

export function resumeGame(state) {
  if (state.status === 'paused') {
    state.status = 'running';
  }
  return state;
}

export function togglePause(state) {
  if (state.status === 'running') {
    state.status = 'paused';
  } else if (state.status === 'paused') {
    state.status = 'running';
  }
  return state;
}

export function setDirection(state, direction) {
  if (state.status !== 'running') return false;
  if (typeof direction !== 'string' || !Object.hasOwn(DIRECTIONS, direction)) return false;

  const queue = state.pendingDirections;
  const baseDirection = queue.length > 0 ? queue[queue.length - 1] : state.direction;
  if (direction === baseDirection || direction === OPPOSITE_DIRECTION[baseDirection]) {
    return false;
  }
  if (queue.length >= 2) return false;

  queue.push(direction);
  return true;
}

function nextHead(state) {
  const head = state.snake[0];
  const delta = DIRECTIONS[state.direction];
  return { x: head.x + delta.x, y: head.y + delta.y };
}

function isOutsideBoard(state, cell) {
  return cell.x < 0 || cell.x >= state.cols || cell.y < 0 || cell.y >= state.rows;
}

function hitsSnake(state, cell, eating) {
  const checkedLength = eating ? state.snake.length : state.snake.length - 1;
  for (let index = 0; index < checkedLength; index += 1) {
    const segment = state.snake[index];
    if (segment.x === cell.x && segment.y === cell.y) return true;
  }
  return false;
}

function growAndPlaceFood(state) {
  const difficultyConfig = DIFFICULTIES[normalizeDifficulty(state.difficulty)];
  state.score += SCORE_PER_FOOD;
  state.foodEaten += 1;
  state.level = 1 + Math.floor(state.foodEaten / LEVEL_EVERY);
  state.speedMs = Math.max(
    difficultyConfig.minSpeedMs,
    difficultyConfig.baseSpeedMs - state.foodEaten * difficultyConfig.speedStepMs,
  );

  if (!placeFood(state)) {
    state.status = 'won';
    state.reason = 'filled';
  }
}

export function step(state) {
  if (state.status !== 'running') return state;

  if (state.pendingDirections.length > 0) {
    state.direction = state.pendingDirections.shift();
  }

  const head = nextHead(state);
  if (isOutsideBoard(state, head)) {
    state.status = 'over';
    state.reason = 'wall';
    return state;
  }

  const eating = state.food !== null && head.x === state.food.x && head.y === state.food.y;
  if (hitsSnake(state, head, eating)) {
    state.status = 'over';
    state.reason = 'self';
    return state;
  }

  state.snake.unshift(head);
  if (!eating) state.snake.pop();
  if (eating) growAndPlaceFood(state);

  return state;
}
