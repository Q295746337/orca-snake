import {
  createGame,
  startGame,
  pauseGame,
  resumeGame,
  togglePause,
  setDirection,
  step,
  GRID_COLS,
  GRID_ROWS,
  DIFFICULTIES,
  normalizeDifficulty,
} from './engine.js';
import {
  LEADERBOARD_EMPTY_TEXT,
  formatDifficultyLabel,
  formatLeaderboardDate,
  normalizeLeaderboard,
  readLeaderboard,
  createLeaderboardRecorder,
} from './leaderboard.js';

const HIGH_SCORE_KEY = 'orca-snake:high-score';
const SOUND_KEY = 'orca-snake:sound';
export const DIFFICULTY_KEY = 'orca-snake:difficulty';
const SWIPE_THRESHOLD = 24;
const MAX_FRAME_DELTA = 250;
const MAX_STEPS_PER_FRAME = 64;
const LOGICAL_SIZE = 600;

const KEY_DIRECTIONS = Object.freeze({
  arrowup: 'up',
  arrowdown: 'down',
  arrowleft: 'left',
  arrowright: 'right',
  w: 'up',
  s: 'down',
  a: 'left',
  d: 'right',
});

const DIRECTION_VECTORS = Object.freeze({
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
});

const SNAKE_HEAD_RGB = [126, 250, 238];
const SNAKE_TAIL_RGB = [10, 108, 121];

const OVERLAY_COPY = Object.freeze({
  idle: {
    title: '准备下潜',
    text: '用方向键 / WASD 或滑动屏幕控制方向，按空格或点击「开始游戏」开始觅食。',
  },
  paused: {
    title: '已暂停',
    text: '按空格或点击继续',
  },
  over: {
    title: '搁浅了',
    text: '',
  },
  won: {
    title: '深海霸主',
    text: '你填满了整片海域！',
  },
});

const START_BUTTON_LABELS = Object.freeze({
  idle: '开始游戏',
  running: '暂停',
  paused: '继续',
  over: '再来一局',
  won: '再来一局',
});

export function getDifficultyLabel(value) {
  return DIFFICULTIES[normalizeDifficulty(value)].label;
}

export function getOverlayCopy(current) {
  const difficultyLabel = getDifficultyLabel(current?.difficulty);
  if (current?.status === 'over') {
    const reasonText =
      current.reason === 'self'
        ? '咬到了自己（self）'
        : current.reason === 'wall'
          ? '撞墙（wall）'
          : `原因：${current.reason ?? '未知'}`;
    return {
      title: OVERLAY_COPY.over.title,
      text: `本局得分：${current.score} · 难度：${difficultyLabel} · ${reasonText}`,
    };
  }
  if (current?.status === 'won') {
    return {
      title: OVERLAY_COPY.won.title,
      text: `${OVERLAY_COPY.won.text} · 难度：${difficultyLabel}`,
    };
  }
  return OVERLAY_COPY[current?.status] || OVERLAY_COPY.idle;
}

export function mapKeyToDirection(key) {
  if (typeof key !== 'string') return null;
  return KEY_DIRECTIONS[key.toLowerCase()] ?? null;
}

const INTERACTIVE_SELECTORS = Object.freeze([
  'button',
  'a[href]',
  'input',
  'select',
  'textarea',
  'summary',
  '[role="button"]',
  '[contenteditable="true"]',
]);

const TEXT_ENTRY_SELECTORS = Object.freeze([
  'input',
  'textarea',
  'select',
  '[contenteditable="true"]',
]);

function matchesClosest(target, selectors) {
  if (!target || typeof target.closest !== 'function') return false;
  try {
    return selectors.some((selector) => Boolean(target.closest(selector)));
  } catch {
    return false;
  }
}

export function isInteractiveTarget(target) {
  return matchesClosest(target, INTERACTIVE_SELECTORS);
}

function isTextEntryTarget(target) {
  return matchesClosest(target, TEXT_ENTRY_SELECTORS);
}

function normalizeScore(value) {
  let numeric;
  try {
    numeric = typeof value === 'number' ? value : Number(value);
  } catch {
    return 0;
  }
  if (!Number.isFinite(numeric) || numeric <= 0) return 0;
  return Math.floor(numeric);
}

export function readHighScore(storage) {
  try {
    if (!storage || typeof storage.getItem !== 'function') return 0;
    const raw = storage.getItem(HIGH_SCORE_KEY);
    if (raw === null || raw === undefined) return 0;
    return normalizeScore(raw);
  } catch {
    return 0;
  }
}

export function writeHighScore(storage, value) {
  const normalized = normalizeScore(value);
  try {
    if (storage && typeof storage.setItem === 'function') {
      storage.setItem(HIGH_SCORE_KEY, String(normalized));
    }
  } catch {
    return normalized;
  }
  return normalized;
}

export function readDifficulty(storage) {
  try {
    if (!storage || typeof storage.getItem !== 'function') return 'standard';
    return normalizeDifficulty(storage.getItem(DIFFICULTY_KEY));
  } catch {
    return 'standard';
  }
}

export function writeDifficulty(storage, value) {
  const normalized = normalizeDifficulty(value);
  try {
    if (storage && typeof storage.setItem === 'function') {
      storage.setItem(DIFFICULTY_KEY, normalized);
    }
  } catch {
    return normalized;
  }
  return normalized;
}

export function createDifficultyController(storage, onChange) {
  let selected = readDifficulty(storage);
  const notify = typeof onChange === 'function' ? onChange : null;

  return {
    value() {
      return selected;
    },
    select(value) {
      const normalized = writeDifficulty(storage, value);
      selected = normalized;
      if (notify) notify(selected);
      return selected;
    },
    reload() {
      selected = readDifficulty(storage);
      return selected;
    },
  };
}

function normalizeResultScore(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return 0;
  return Math.floor(value);
}

export function buildLeaderboardView(entries, current = null) {
  const normalized = normalizeLeaderboard(entries);
  const currentRank =
    current && Number.isInteger(current.rank) && current.rank >= 1 && current.rank <= normalized.length
      ? current.rank
      : null;
  const score = current ? normalizeResultScore(current.score) : 0;
  let note = '';

  if (current && typeof current === 'object') {
    if (current.status === 'omitted') {
      note = `本局 ${score} 分，未计入排行榜`;
    } else if (current.status === 'unavailable') {
      note = `本局 ${score} 分，本地存储不可用，未保存`;
    } else if (currentRank !== null) {
      note = `本局 ${score} 分，第 ${currentRank} 名`;
    } else if (current.status === 'recorded') {
      note = `本局 ${score} 分，未进入前五`;
    }
  }

  return {
    empty: normalized.length === 0,
    emptyText: LEADERBOARD_EMPTY_TEXT,
    rows: normalized.map((entry, index) => ({
      rank: index + 1,
      score: String(entry.score),
      difficulty: entry.difficulty,
      difficultyLabel: formatDifficultyLabel(entry.difficulty),
      date: formatLeaderboardDate(entry.at),
      current: currentRank === index + 1,
    })),
    note,
  };
}

export function renderLeaderboardView(doc, elements, entries, current = null) {
  const view = buildLeaderboardView(entries, current);
  if (!elements || typeof elements !== 'object') return view;

  if (elements.empty) {
    elements.empty.hidden = !view.empty;
    elements.empty.textContent = view.emptyText;
  }
  if (elements.table) elements.table.hidden = view.empty;
  if (elements.note) {
    elements.note.hidden = !view.note;
    elements.note.textContent = view.note;
  }
  if (elements.body && doc && typeof doc.createElement === 'function') {
    const rowNodes = view.rows.map((row) => {
      const tr = doc.createElement('tr');
      tr.className = row.current ? 'leaderboard__row leaderboard__row--current' : 'leaderboard__row';
      if (row.current) {
        if (tr.dataset) tr.dataset.current = 'true';
        if (typeof tr.setAttribute === 'function') tr.setAttribute('aria-current', 'true');
      }

      const cells = [
        ['leaderboard__rank', String(row.rank)],
        ['leaderboard__score', row.score],
        ['leaderboard__difficulty', row.difficultyLabel, row.difficulty],
        ['leaderboard__date', row.date],
      ];
      for (const [className, text, difficulty] of cells) {
        const td = doc.createElement('td');
        td.className = className;
        if (difficulty && td.dataset) td.dataset.difficulty = difficulty;
        td.textContent = text;
        tr.appendChild(td);
      }
      return tr;
    });

    if (typeof elements.body.replaceChildren === 'function') {
      elements.body.replaceChildren(...rowNodes);
    } else {
      elements.body.textContent = '';
      for (const rowNode of rowNodes) {
        if (typeof elements.body.appendChild === 'function') elements.body.appendChild(rowNode);
      }
    }
  }

  return view;
}

function playTone(context, options) {
  try {
    if (!context || typeof context.createOscillator !== 'function' || typeof context.createGain !== 'function') {
      return;
    }
    const now = typeof context.currentTime === 'number' ? context.currentTime : 0;
    const delay = typeof options.delay === 'number' ? options.delay : 0;
    const duration = typeof options.duration === 'number' ? options.duration : 0.12;
    const start = now + delay;
    const end = start + duration;
    const oscillator = context.createOscillator();
    const gain = context.createGain();

    oscillator.type = options.type || 'sine';
    if (oscillator.frequency && typeof oscillator.frequency.setValueAtTime === 'function') {
      oscillator.frequency.setValueAtTime(options.from, start);
      if (typeof oscillator.frequency.exponentialRampToValueAtTime === 'function') {
        oscillator.frequency.exponentialRampToValueAtTime(Math.max(1, options.to), end);
      }
    }
    if (gain.gain && typeof gain.gain.setValueAtTime === 'function') {
      const peak = typeof options.volume === 'number' ? options.volume : 0.1;
      gain.gain.setValueAtTime(0.0001, start);
      if (typeof gain.gain.exponentialRampToValueAtTime === 'function') {
        gain.gain.exponentialRampToValueAtTime(peak, start + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, end);
      } else if (typeof gain.gain.linearRampToValueAtTime === 'function') {
        gain.gain.linearRampToValueAtTime(peak, start + 0.015);
      }
    }
    if (typeof oscillator.connect === 'function') oscillator.connect(gain);
    if (typeof gain.connect === 'function') gain.connect(context.destination);
    if (typeof oscillator.start === 'function') oscillator.start(start);
    if (typeof oscillator.stop === 'function') oscillator.stop(end + 0.03);
  } catch {
    return;
  }
}

export function createSoundController(storage) {
  let enabledState = true;
  try {
    if (storage && typeof storage.getItem === 'function') {
      const raw = storage.getItem(SOUND_KEY);
      if (raw === 'off') enabledState = false;
    }
  } catch {
    enabledState = true;
  }

  let audioContext = null;
  let audioUnavailable = false;

  function acquireContext() {
    if (audioContext) return audioContext;
    if (audioUnavailable) return null;
    try {
      const AudioCtor = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (typeof AudioCtor !== 'function') {
        audioUnavailable = true;
        return null;
      }
      audioContext = new AudioCtor();
      return audioContext;
    } catch {
      audioUnavailable = true;
      audioContext = null;
      return null;
    }
  }

  function resumeContext() {
    const context = acquireContext();
    if (!context) return null;
    try {
      if (context.state === 'suspended' && typeof context.resume === 'function') {
        const pending = context.resume();
        if (pending && typeof pending.catch === 'function') pending.catch(() => {});
      }
    } catch {
      return context;
    }
    return context;
  }

  return {
    enabled() {
      return enabledState;
    },
    toggle() {
      enabledState = !enabledState;
      try {
        if (storage && typeof storage.setItem === 'function') {
          storage.setItem(SOUND_KEY, enabledState ? 'on' : 'off');
        }
      } catch {
        return enabledState;
      }
      return enabledState;
    },
    unlock() {
      resumeContext();
    },
    playFood() {
      if (!enabledState) return;
      const context = resumeContext();
      if (!context) return;
      playTone(context, { from: 560, to: 880, type: 'triangle', duration: 0.09, volume: 0.1 });
      playTone(context, { from: 880, to: 1180, type: 'sine', duration: 0.09, volume: 0.08, delay: 0.07 });
    },
    playOver() {
      if (!enabledState) return;
      const context = resumeContext();
      if (!context) return;
      playTone(context, { from: 320, to: 120, type: 'sawtooth', duration: 0.34, volume: 0.07 });
      playTone(context, { from: 180, to: 70, type: 'triangle', duration: 0.42, volume: 0.08, delay: 0.08 });
    },
  };
}

function mixRgb(from, to, t) {
  const clamped = Math.max(0, Math.min(1, t));
  const r = Math.round(from[0] + (to[0] - from[0]) * clamped);
  const g = Math.round(from[1] + (to[1] - from[1]) * clamped);
  const b = Math.round(from[2] + (to[2] - from[2]) * clamped);
  return `rgb(${r}, ${g}, ${b})`;
}

function roundedRectPath(ctx, x, y, width, height, radius) {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawBackground(ctx, width, height, cols, rows) {
  const background = ctx.createLinearGradient(0, 0, 0, height);
  background.addColorStop(0, '#081b2d');
  background.addColorStop(0.55, '#06131f');
  background.addColorStop(1, '#040d16');
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);

  if (typeof ctx.createRadialGradient === 'function') {
    const glow = ctx.createRadialGradient(
      width * 0.5,
      height * 0.45,
      0,
      width * 0.5,
      height * 0.45,
      width * 0.65,
    );
    glow.addColorStop(0, 'rgba(32, 128, 158, 0.14)');
    glow.addColorStop(1, 'rgba(4, 13, 22, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);
  }

  const cellW = width / cols;
  const cellH = height / rows;
  ctx.save();
  ctx.strokeStyle = 'rgba(124, 212, 235, 0.07)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let col = 1; col < cols; col += 1) {
    const x = Math.round(col * cellW) + 0.5;
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
  }
  for (let row = 1; row < rows; row += 1) {
    const y = Math.round(row * cellH) + 0.5;
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();
  ctx.strokeStyle = 'rgba(110, 230, 230, 0.16)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, width - 2, height - 2);
  ctx.restore();
}

function drawFood(ctx, food, cellW, cellH, time) {
  const cx = (food.x + 0.5) * cellW;
  const cy = (food.y + 0.5) * cellH;
  const unit = Math.min(cellW, cellH);
  const pulse = 1 + 0.08 * Math.sin(time / 220);
  const radius = unit * 0.32 * pulse;

  ctx.save();
  ctx.shadowColor = 'rgba(255, 107, 87, 0.9)';
  ctx.shadowBlur = unit * 0.65;
  const gradient = ctx.createRadialGradient(
    cx - radius * 0.25,
    cy - radius * 0.25,
    radius * 0.1,
    cx,
    cy,
    radius,
  );
  gradient.addColorStop(0, '#ffe3d8');
  gradient.addColorStop(0.45, '#ff8a70');
  gradient.addColorStop(1, '#ff4d3d');
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
  ctx.beginPath();
  ctx.arc(cx - radius * 0.3, cy - radius * 0.32, radius * 0.18, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawEyes(ctx, head, direction, cellW, cellH) {
  if (!head) return;
  const unit = Math.min(cellW, cellH);
  const vector = DIRECTION_VECTORS[direction] || DIRECTION_VECTORS.right;
  const centerX = (head.x + 0.5) * cellW;
  const centerY = (head.y + 0.5) * cellH;
  const forwardX = vector.x * unit * 0.14;
  const forwardY = vector.y * unit * 0.14;
  const sideX = -vector.y * unit * 0.18;
  const sideY = vector.x * unit * 0.18;

  for (const sign of [-1, 1]) {
    const eyeX = centerX + forwardX + sideX * sign;
    const eyeY = centerY + forwardY + sideY * sign;
    ctx.fillStyle = '#f3fffd';
    ctx.beginPath();
    ctx.arc(eyeX, eyeY, unit * 0.105, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#04222b';
    ctx.beginPath();
    ctx.arc(
      eyeX + vector.x * unit * 0.035,
      eyeY + vector.y * unit * 0.035,
      unit * 0.055,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
}

function drawSnake(ctx, state, cellW, cellH) {
  const snake = Array.isArray(state.snake) ? state.snake : [];
  const unit = Math.min(cellW, cellH);
  for (let index = snake.length - 1; index >= 0; index -= 1) {
    const segment = snake[index];
    if (!segment) continue;
    const t = snake.length <= 1 ? 0 : index / (snake.length - 1);
    const inset = unit * (0.09 + 0.07 * t);
    const x = segment.x * cellW + inset;
    const y = segment.y * cellH + inset;
    const width = cellW - inset * 2;
    const height = cellH - inset * 2;
    const radius = unit * 0.32;

    ctx.save();
    if (index === 0) {
      ctx.shadowColor = 'rgba(104, 246, 234, 0.85)';
      ctx.shadowBlur = unit * 0.55;
    } else if (index < 3) {
      ctx.shadowColor = 'rgba(45, 212, 191, 0.35)';
      ctx.shadowBlur = unit * 0.25;
    }
    ctx.fillStyle = mixRgb(SNAKE_HEAD_RGB, SNAKE_TAIL_RGB, Math.pow(t, 0.85));
    roundedRectPath(ctx, x, y, width, height, radius);
    ctx.fill();

    ctx.shadowBlur = 0;
    if (index === 0) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
      roundedRectPath(ctx, x + width * 0.14, y + height * 0.12, width * 0.5, height * 0.24, unit * 0.12);
      ctx.fill();
    }
    ctx.restore();
  }
  drawEyes(ctx, snake[0], state.direction, cellW, cellH);
}

function safeBrowserStorage() {
  try {
    if (typeof globalThis.localStorage === 'undefined') return null;
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

function setText(element, value) {
  if (element && element.textContent !== value) element.textContent = value;
}

export function initUI(doc = globalThis.document, storageOverride) {
  if (!doc) return null;

  const app = doc.getElementById('app');
  const canvas = doc.getElementById('board');
  if (!app || !canvas) return null;

  const ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
  const scoreEl = doc.getElementById('score');
  const highScoreEl = doc.getElementById('high-score');
  const levelEl = doc.getElementById('level');
  const difficultyEl = doc.getElementById('hud-difficulty');
  const overlayEl = doc.getElementById('overlay');
  const overlayTitleEl = doc.getElementById('overlay-title');
  const overlayTextEl = doc.getElementById('overlay-text');
  const overlayDifficultyEl = doc.getElementById('overlay-difficulty');
  const difficultyPicker = doc.getElementById('difficulty-picker');
  const difficultyInputs = [
    doc.getElementById('difficulty-easy'),
    doc.getElementById('difficulty-standard'),
    doc.getElementById('difficulty-hard'),
  ].filter(Boolean);
  const btnStart = doc.getElementById('btn-start');
  const btnRestart = doc.getElementById('btn-restart');
  const btnSound = doc.getElementById('btn-sound');
  const leaderboardEl = doc.getElementById('leaderboard');
  const leaderboardEmptyEl = doc.getElementById('leaderboard-empty');
  const leaderboardTableEl = doc.getElementById('leaderboard-table');
  const leaderboardRowsEl = doc.getElementById('leaderboard-rows');
  const leaderboardNoteEl = doc.getElementById('leaderboard-note');

  const storage = storageOverride === undefined ? safeBrowserStorage() : storageOverride;
  const sound = createSoundController(storage);
  const leaderboardRecorder = createLeaderboardRecorder(storage);
  let highScore = readHighScore(storage);
  let leaderboardEntries = readLeaderboard(storage);
  let settlementResult = null;
  let settlementRecorded = false;
  let accumulator = 0;
  let lastTimestamp = null;
  let swipeStart = null;

  function syncDifficultyInputs(selected) {
    for (const input of difficultyInputs) {
      input.checked = input.value === selected;
    }
  }

  function resetSettlement() {
    settlementResult = null;
    settlementRecorded = false;
  }

  const difficulty = createDifficultyController(storage, (selected) => {
    syncDifficultyInputs(selected);
    if (state && state.status === 'idle') {
      state = createGame({ difficulty: selected });
      accumulator = 0;
      lastTimestamp = null;
    }
    syncDom();
    render();
  });
  let state = createGame({ difficulty: difficulty.value() });
  syncDifficultyInputs(difficulty.value());

  function syncDom() {
    if (app.dataset && app.dataset.status !== state.status) {
      app.dataset.status = state.status;
    }
    if (state.score > highScore) {
      highScore = state.score;
      writeHighScore(storage, highScore);
    }
    setText(scoreEl, String(state.score));
    setText(highScoreEl, String(highScore));
    setText(levelEl, String(state.level));
    const difficultyLabel = getDifficultyLabel(state.difficulty);
    setText(difficultyEl, difficultyLabel);
    setText(overlayDifficultyEl, difficultyLabel);
    setText(btnStart, START_BUTTON_LABELS[state.status] || START_BUTTON_LABELS.idle);

    const isSettlement = state.status === 'over' || state.status === 'won';
    if (isSettlement && !settlementRecorded) {
      settlementRecorded = true;
      settlementResult = leaderboardRecorder.record(state);
      leaderboardEntries = settlementResult.entries;
      renderLeaderboardView(
        doc,
        {
          empty: leaderboardEmptyEl,
          table: leaderboardTableEl,
          body: leaderboardRowsEl,
          note: leaderboardNoteEl,
        },
        leaderboardEntries,
        settlementResult,
      );
    }
    if (leaderboardEl) leaderboardEl.hidden = !isSettlement;

    if (overlayEl) overlayEl.hidden = state.status === 'running';
    if (difficultyPicker) difficultyPicker.hidden = state.status !== 'idle';
    const copy = getOverlayCopy(state);
    setText(overlayTitleEl, copy.title);
    setText(overlayTextEl, copy.text);

    const soundOn = sound.enabled();
    setText(btnSound, soundOn ? '音效：开' : '音效：关');
    if (btnSound && btnSound.getAttribute('aria-pressed') !== String(soundOn)) {
      btnSound.setAttribute('aria-pressed', String(soundOn));
    }
  }

  function render(time = 0) {
    if (!ctx) return;
    const width = canvas.width || LOGICAL_SIZE;
    const height = canvas.height || LOGICAL_SIZE;
    const cols = state.cols || GRID_COLS;
    const rows = state.rows || GRID_ROWS;
    const cellW = width / cols;
    const cellH = height / rows;

    if (typeof ctx.clearRect === 'function') ctx.clearRect(0, 0, width, height);
    drawBackground(ctx, width, height, cols, rows);
    if (state.food) drawFood(ctx, state.food, cellW, cellH, time);
    drawSnake(ctx, state, cellW, cellH);
  }

  function primaryAction() {
    if (state.status === 'idle') {
      state = createGame({ difficulty: difficulty.value() });
      startGame(state);
    } else if (state.status === 'running') {
      pauseGame(state);
    } else if (state.status === 'paused') {
      resumeGame(state);
    } else {
      state = createGame({ difficulty: difficulty.value() });
      resetSettlement();
      startGame(state);
    }
    accumulator = 0;
    lastTimestamp = null;
    syncDom();
    render();
  }

  function restartGame() {
    state = createGame({ difficulty: difficulty.value() });
    resetSettlement();
    startGame(state);
    accumulator = 0;
    lastTimestamp = null;
    syncDom();
    render();
  }

  function handleKeyDown(event) {
    const target = event.target;
    if (isTextEntryTarget(target)) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key;
    const isSpace = key === ' ' || key === 'Spacebar' || event.code === 'Space';
    if (isSpace) {
      if (isInteractiveTarget(target)) return;
      if (typeof event.preventDefault === 'function') event.preventDefault();
      if (!event.repeat) primaryAction();
      return;
    }
    if (key === 'r' || key === 'R') {
      if (!event.repeat) restartGame();
      return;
    }
    const direction = mapKeyToDirection(key);
    if (!direction) return;
    if (typeof key === 'string' && key.startsWith('Arrow') && typeof event.preventDefault === 'function') {
      event.preventDefault();
    }
    if (state.status === 'running') setDirection(state, direction);
  }

  function readTouchPoint(event) {
    const list =
      event.changedTouches && event.changedTouches.length ? event.changedTouches : event.touches;
    const touch = list && list[0];
    if (!touch) return null;
    return { x: touch.clientX, y: touch.clientY };
  }

  function handleTouchStart(event) {
    const point = readTouchPoint(event);
    if (point) swipeStart = point;
  }

  function handleTouchEnd(event) {
    const startPoint = swipeStart;
    swipeStart = null;
    if (!startPoint) return;
    const point = readTouchPoint(event);
    if (!point) return;
    const dx = point.x - startPoint.x;
    const dy = point.y - startPoint.y;
    if (Math.hypot(dx, dy) < SWIPE_THRESHOLD) return;
    const direction =
      Math.abs(dx) >= Math.abs(dy)
        ? dx > 0
          ? 'right'
          : 'left'
        : dy > 0
          ? 'down'
          : 'up';
    if (state.status === 'running') setDirection(state, direction);
  }

  if (btnStart) btnStart.addEventListener('click', primaryAction);
  if (btnRestart) btnRestart.addEventListener('click', restartGame);
  for (const input of difficultyInputs) {
    input.addEventListener('change', () => {
      if (input.checked) difficulty.select(input.value);
    });
  }
  if (btnSound) {
    btnSound.addEventListener('click', () => {
      sound.toggle();
      syncDom();
    });
  }

  doc.addEventListener('keydown', handleKeyDown);
  canvas.addEventListener('touchstart', handleTouchStart, { passive: true });
  canvas.addEventListener('touchend', handleTouchEnd, { passive: true });
  canvas.addEventListener(
    'touchcancel',
    () => {
      swipeStart = null;
    },
    { passive: true },
  );

  const unlockAudio = () => {
    sound.unlock();
  };
  doc.addEventListener('pointerdown', unlockAudio, { once: true, passive: true });
  doc.addEventListener('touchstart', unlockAudio, { once: true, passive: true });
  doc.addEventListener('keydown', unlockAudio, { once: true });

  doc.addEventListener('visibilitychange', () => {
    lastTimestamp = null;
    accumulator = 0;
  });

  const requestFrame = (callback) => {
    if (typeof globalThis.requestAnimationFrame === 'function') {
      return globalThis.requestAnimationFrame(callback);
    }
    return globalThis.setTimeout(() => {
      const now =
        typeof globalThis.performance?.now === 'function'
          ? globalThis.performance.now()
          : Date.now();
      callback(now);
    }, 16);
  };

  function frame(timestamp) {
    requestFrame(frame);
    const now = typeof timestamp === 'number' ? timestamp : 0;
    if (lastTimestamp === null) lastTimestamp = now;
    let delta = now - lastTimestamp;
    lastTimestamp = now;
    if (!Number.isFinite(delta) || delta < 0) delta = 0;
    if (delta > MAX_FRAME_DELTA) delta = MAX_FRAME_DELTA;

    if (state.status === 'running') {
      accumulator += delta;
      let steps = 0;
      while (
        state.status === 'running' &&
        accumulator >= state.speedMs &&
        steps < MAX_STEPS_PER_FRAME
      ) {
        accumulator -= state.speedMs;
        steps += 1;
        const scoreBefore = state.score;
        step(state);
        if (state.score > scoreBefore) sound.playFood();
        if (state.status !== 'running') {
          accumulator = 0;
          if (state.status === 'over') sound.playOver();
          break;
        }
      }
    } else {
      accumulator = 0;
    }

    syncDom();
    render(now);
  }

  syncDom();
  render(0);
  requestFrame(frame);

  return { state: () => state, sound };
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading' && !document.getElementById('app')) {
    document.addEventListener('DOMContentLoaded', () => initUI(), { once: true });
  } else {
    initUI();
  }
}
