// PLACEHOLDER — engine worker replaces this file with the full implementation.
export const GRID_COLS = 20;
export const GRID_ROWS = 20;
export const BASE_SPEED_MS = 140;
export const MIN_SPEED_MS = 70;
export const SPEED_STEP_MS = 4;
export const LEVEL_EVERY = 5;
export const SCORE_PER_FOOD = 10;
export const DIRECTIONS = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

export function createGame(options = {}) {
  throw new Error('engine placeholder: createGame is not implemented yet');
}

export function startGame(state) {
  return state;
}

export function pauseGame(state) {
  return state;
}

export function resumeGame(state) {
  return state;
}

export function togglePause(state) {
  return state;
}

export function setDirection(state, direction) {
  return false;
}

export function step(state) {
  return state;
}
