import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

import {
  DIFFICULTY_KEY,
  createDifficultyController,
  createSoundController,
  getDifficultyLabel,
  getOverlayCopy,
  initUI,
  readDifficulty,
  writeDifficulty,
  mapKeyToDirection,
  isInteractiveTarget,
  readHighScore,
  writeHighScore,
  buildLeaderboardView,
  renderLeaderboardView,
} from '../src/ui.js';
import {
  LEADERBOARD_KEY,
  LEADERBOARD_EMPTY_TEXT,
  DEFAULT_DIFFICULTY,
  normalizeDifficulty,
  formatDifficultyLabel,
  isValidIsoTimestamp,
  formatLeaderboardDate,
  normalizeLeaderboardEntry,
  normalizeLeaderboard,
  insertLeaderboardEntry,
  readLeaderboard,
  writeLeaderboard,
  createLeaderboardEntry,
  createLeaderboardRecorder,
} from '../src/leaderboard.js';

const HIGH_SCORE_KEY = 'orca-snake:high-score';
const SOUND_KEY = 'orca-snake:sound';
const ISO_TIME = '2026-12-21T08:00:00.000Z';

function localDateIso(year, month, day) {
  return new Date(year, month - 1, day, 12, 0, 0, 0).toISOString();
}

function createMemoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      data.set(key, String(value));
    },
  };
}

function createFakeElement(tagName) {
  return {
    tagName: tagName.toUpperCase(),
    children: [],
    dataset: {},
    attributes: {},
    hidden: false,
    textContent: '',
    className: '',
    appendChild(child) {
      this.children.push(child);
      return child;
    },
    replaceChildren(...children) {
      this.children = [...children];
    },
    setAttribute(name, value) {
      this.attributes[name] = String(value);
    },
  };
}

function createClosestTarget(tokens) {
  return {
    closest(selector) {
      return tokens.some((token) => selector.includes(token)) ? { matched: true } : null;
    },
  };
}

function createFakeUiElement(id, tagName = 'div', extra = {}) {
  const listeners = new Map();
  const attributes = new Map();
  const element = {
    id,
    tagName,
    textContent: '',
    hidden: false,
    dataset: {},
    value: '',
    checked: false,
    addEventListener(type, listener) {
      const list = listeners.get(type) ?? [];
      list.push(listener);
      listeners.set(type, list);
    },
    dispatch(type, event = {}) {
      for (const listener of listeners.get(type) ?? []) listener(event);
    },
    getAttribute(name) {
      return attributes.has(name) ? attributes.get(name) : null;
    },
    setAttribute(name, value) {
      attributes.set(name, String(value));
    },
    closest(selector) {
      return selector === tagName.toLowerCase() ? element : null;
    },
    ...extra,
  };
  return element;
}

function createFakeUiDocument() {
  const elements = {
    app: createFakeUiElement('app'),
    board: createFakeUiElement('board', 'canvas', { getContext: () => null }),
    score: createFakeUiElement('score', 'span'),
    'high-score': createFakeUiElement('high-score', 'span'),
    level: createFakeUiElement('level', 'span'),
    'hud-difficulty': createFakeUiElement('hud-difficulty', 'span'),
    overlay: createFakeUiElement('overlay'),
    'overlay-title': createFakeUiElement('overlay-title', 'h2'),
    'overlay-text': createFakeUiElement('overlay-text', 'p'),
    'overlay-difficulty': createFakeUiElement('overlay-difficulty', 'strong'),
    'difficulty-picker': createFakeUiElement('difficulty-picker', 'fieldset'),
    'difficulty-easy': createFakeUiElement('difficulty-easy', 'input', { value: 'easy' }),
    'difficulty-standard': createFakeUiElement('difficulty-standard', 'input', { value: 'standard' }),
    'difficulty-hard': createFakeUiElement('difficulty-hard', 'input', { value: 'hard' }),
    'btn-start': createFakeUiElement('btn-start', 'button'),
    'btn-restart': createFakeUiElement('btn-restart', 'button'),
    'btn-sound': createFakeUiElement('btn-sound', 'button'),
  };
  elements['difficulty-standard'].checked = true;
  const listeners = new Map();
  const doc = {
    elements,
    getElementById(id) {
      return elements[id] ?? null;
    },
    addEventListener(type, listener) {
      const list = listeners.get(type) ?? [];
      list.push(listener);
      listeners.set(type, list);
    },
    dispatch(type, event = {}) {
      for (const listener of listeners.get(type) ?? []) listener(event);
    },
  };
  return doc;
}

function withGlobalAudioContext(value, run) {
  const hadOwn = Object.prototype.hasOwnProperty.call(globalThis, 'AudioContext');
  const previous = globalThis.AudioContext;
  const hadWebkit = Object.prototype.hasOwnProperty.call(globalThis, 'webkitAudioContext');
  const previousWebkit = globalThis.webkitAudioContext;
  globalThis.AudioContext = value;
  globalThis.webkitAudioContext = undefined;
  try {
    return run();
  } finally {
    if (hadOwn) globalThis.AudioContext = previous;
    else delete globalThis.AudioContext;
    if (hadWebkit) globalThis.webkitAudioContext = previousWebkit;
    else delete globalThis.webkitAudioContext;
  }
}

test('ui module imports in Node without mounting a DOM', () => {
  assert.equal(typeof globalThis.document, 'undefined');
  assert.equal(typeof mapKeyToDirection, 'function');
  assert.equal(typeof isInteractiveTarget, 'function');
  assert.equal(typeof readHighScore, 'function');
  assert.equal(typeof writeHighScore, 'function');
  assert.equal(typeof createSoundController, 'function');
  assert.equal(typeof buildLeaderboardView, 'function');
  assert.equal(typeof renderLeaderboardView, 'function');
});

test('isInteractiveTarget recognizes interactive controls through closest', () => {
  const interactiveControls = [
    'button',
    'a[href]',
    'input',
    'select',
    'textarea',
    'summary',
    '[role="button"]',
    '[contenteditable="true"]',
  ];
  for (const control of interactiveControls) {
    assert.equal(
      isInteractiveTarget(createClosestTarget([control])),
      true,
      `${control} should be interactive`,
    );
  }
  assert.equal(isInteractiveTarget(createClosestTarget(['div'])), false);
  assert.equal(isInteractiveTarget(createClosestTarget(['a:not([href])'])), false);
  assert.equal(isInteractiveTarget({ closest: () => null }), false);
  assert.equal(isInteractiveTarget({ closest: () => undefined }), false);
  assert.equal(isInteractiveTarget({ closest: () => 0 }), false);
  assert.equal(isInteractiveTarget({ closest: () => '' }), false);
});

test('isInteractiveTarget is defensive for missing, invalid and throwing targets', () => {
  assert.equal(isInteractiveTarget(undefined), false);
  assert.equal(isInteractiveTarget(null), false);
  assert.equal(isInteractiveTarget('button'), false);
  assert.equal(isInteractiveTarget(42), false);
  assert.equal(isInteractiveTarget({}), false);
  assert.equal(isInteractiveTarget({ closest: null }), false);
  assert.equal(isInteractiveTarget({ closest: 'button' }), false);
  assert.equal(
    isInteractiveTarget({
      closest() {
        throw new Error('closest failed');
      },
    }),
    false,
  );
});

test('mapKeyToDirection maps arrows and case-insensitive WASD only', () => {
  assert.equal(mapKeyToDirection('ArrowUp'), 'up');
  assert.equal(mapKeyToDirection('ArrowDown'), 'down');
  assert.equal(mapKeyToDirection('ArrowLeft'), 'left');
  assert.equal(mapKeyToDirection('ArrowRight'), 'right');
  assert.equal(mapKeyToDirection('w'), 'up');
  assert.equal(mapKeyToDirection('W'), 'up');
  assert.equal(mapKeyToDirection('a'), 'left');
  assert.equal(mapKeyToDirection('A'), 'left');
  assert.equal(mapKeyToDirection('s'), 'down');
  assert.equal(mapKeyToDirection('S'), 'down');
  assert.equal(mapKeyToDirection('d'), 'right');
  assert.equal(mapKeyToDirection('D'), 'right');
  assert.equal(mapKeyToDirection('q'), null);
  assert.equal(mapKeyToDirection('Space'), null);
  assert.equal(mapKeyToDirection('R'), null);
  assert.equal(mapKeyToDirection(''), null);
  assert.equal(mapKeyToDirection('w '), null);
  assert.equal(mapKeyToDirection('ww'), null);
  assert.equal(mapKeyToDirection(undefined), null);
  assert.equal(mapKeyToDirection(null), null);
  assert.equal(mapKeyToDirection(38), null);
  assert.equal(mapKeyToDirection({}), null);
});

test('readHighScore returns a non-negative integer with safe fallbacks', () => {
  assert.equal(readHighScore(null), 0);
  assert.equal(readHighScore(undefined), 0);
  assert.equal(readHighScore({}), 0);
  assert.equal(readHighScore(createMemoryStorage()), 0);
  assert.equal(readHighScore(createMemoryStorage({ [HIGH_SCORE_KEY]: '120' })), 120);
  assert.equal(readHighScore(createMemoryStorage({ [HIGH_SCORE_KEY]: '0' })), 0);
  assert.equal(readHighScore(createMemoryStorage({ [HIGH_SCORE_KEY]: '7.9' })), 7);
  assert.equal(readHighScore(createMemoryStorage({ [HIGH_SCORE_KEY]: '-40' })), 0);
  assert.equal(readHighScore(createMemoryStorage({ [HIGH_SCORE_KEY]: 'oops' })), 0);
  assert.equal(readHighScore(createMemoryStorage({ [HIGH_SCORE_KEY]: '' })), 0);
  assert.equal(readHighScore(createMemoryStorage({ [HIGH_SCORE_KEY]: 'Infinity' })), 0);
  assert.equal(readHighScore(createMemoryStorage({ [HIGH_SCORE_KEY]: 'NaN' })), 0);
  assert.equal(
    readHighScore({
      getItem() {
        throw new Error('storage blocked');
      },
    }),
    0,
  );
  assert.equal(
    readHighScore({
      getItem() {
        return Symbol('bad');
      },
    }),
    0,
  );
});

test('writeHighScore normalizes values, writes the key, and degrades safely', () => {
  const storage = createMemoryStorage();
  assert.equal(writeHighScore(storage, 250), 250);
  assert.equal(storage.data.get(HIGH_SCORE_KEY), '250');
  assert.equal(readHighScore(storage), 250);

  assert.equal(writeHighScore(storage, 321.9), 321);
  assert.equal(storage.data.get(HIGH_SCORE_KEY), '321');

  assert.equal(writeHighScore(storage, -5), 0);
  assert.equal(storage.data.get(HIGH_SCORE_KEY), '0');

  for (const badValue of [undefined, null, NaN, Infinity, 'oops', {}, [], Symbol('bad')]) {
    const local = createMemoryStorage({ [HIGH_SCORE_KEY]: '99' });
    assert.equal(writeHighScore(local, badValue), 0);
    assert.equal(local.data.get(HIGH_SCORE_KEY), '0');
  }

  assert.equal(writeHighScore(null, 42), 42);
  assert.equal(
    writeHighScore(
      {
        setItem() {
          throw new Error('quota exceeded');
        },
      },
      88,
    ),
    88,
  );
});

test('difficulty helpers round-trip valid ids and fall back to standard for bad data', () => {
  const storage = createMemoryStorage();
  assert.equal(readDifficulty(storage), 'standard');
  assert.equal(readDifficulty(null), 'standard');
  assert.equal(readDifficulty({}), 'standard');

  for (const difficulty of ['easy', 'standard', 'hard']) {
    assert.equal(writeDifficulty(storage, difficulty), difficulty);
    assert.equal(storage.data.get(DIFFICULTY_KEY), difficulty);
    assert.equal(readDifficulty(storage), difficulty);
  }

  for (const invalid of ['', 'HARD', 'nightmare', 'easy ', null, undefined, 2, {}, [], Symbol('bad')]) {
    assert.equal(writeDifficulty(storage, invalid), 'standard');
    assert.equal(storage.data.get(DIFFICULTY_KEY), 'standard');
  }

  for (const stored of ['', 'HARD', 'nightmare', null, undefined, Symbol('bad')]) {
    assert.equal(readDifficulty(createMemoryStorage({ [DIFFICULTY_KEY]: stored })), 'standard');
  }
  assert.equal(
    readDifficulty({
      getItem() {
        return Symbol('bad');
      },
    }),
    'standard',
  );
});

test('difficulty preference survives storage failures and controller reuse', () => {
  const changes = [];
  const storage = createMemoryStorage();
  const controller = createDifficultyController(storage, (value) => changes.push(value));

  assert.equal(controller.value(), 'standard');
  assert.equal(controller.select('hard'), 'hard');
  assert.equal(controller.value(), 'hard');
  assert.equal(storage.data.get(DIFFICULTY_KEY), 'hard');
  assert.deepEqual(changes, ['hard']);

  const reloaded = createDifficultyController(storage);
  assert.equal(reloaded.value(), 'hard');

  storage.setItem(DIFFICULTY_KEY, 'easy');
  assert.equal(controller.reload(), 'easy');
  assert.equal(controller.value(), 'easy');
  assert.equal(controller.select('unknown'), 'standard');
  assert.equal(storage.data.get(DIFFICULTY_KEY), 'standard');

  const brokenStorage = {
    getItem() {
      throw new Error('blocked read');
    },
    setItem() {
      throw new Error('blocked write');
    },
  };
  assert.equal(readDifficulty(brokenStorage), 'standard');
  assert.equal(writeDifficulty(brokenStorage, 'easy'), 'easy');
  assert.equal(writeDifficulty(null, 'hard'), 'hard');
  const fallbackController = createDifficultyController(brokenStorage);
  assert.equal(fallbackController.value(), 'standard');
  assert.equal(fallbackController.select('easy'), 'easy');
  assert.equal(fallbackController.value(), 'easy');
});

test('difficulty labels and settlement copy include the selected tier', () => {
  assert.equal(getDifficultyLabel('easy'), '轻松');
  assert.equal(getDifficultyLabel('standard'), '标准');
  assert.equal(getDifficultyLabel('hard'), '困难');
  assert.equal(getDifficultyLabel('unknown'), '标准');

  const over = getOverlayCopy({
    status: 'over',
    score: 40,
    reason: 'self',
    difficulty: 'hard',
  });
  assert.equal(over.title, '搁浅了');
  assert.match(over.text, /40/);
  assert.match(over.text, /困难/);
  assert.match(over.text, /self/);

  const won = getOverlayCopy({
    status: 'won',
    score: 120,
    reason: 'filled',
    difficulty: 'easy',
  });
  assert.equal(won.title, '深海霸主');
  assert.match(won.text, /轻松/);

  assert.deepEqual(getOverlayCopy({ status: 'paused', difficulty: 'hard' }), {
    title: '已暂停',
    text: '按空格或点击继续',
  });
  assert.equal(getOverlayCopy({ status: 'idle' }).title, '准备下潜');
});

test('initUI wires difficulty selection, persistence, HUD, overlay, and Space isolation', () => {
  const storage = createMemoryStorage({ [DIFFICULTY_KEY]: 'hard' });
  const frameCallbacks = [];
  const previousRequestFrame = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = (callback) => {
    frameCallbacks.push(callback);
    return frameCallbacks.length;
  };

  try {
    const doc = createFakeUiDocument();
    const ui = initUI(doc, storage);
    const { elements } = doc;

    assert.equal(ui.state().difficulty, 'hard');
    assert.equal(ui.state().speedMs, 100);
    assert.equal(elements['difficulty-hard'].checked, true);
    assert.equal(elements['difficulty-standard'].checked, false);
    assert.equal(elements['hud-difficulty'].textContent, '困难');
    assert.equal(elements['overlay-difficulty'].textContent, '困难');
    assert.equal(elements['difficulty-picker'].hidden, false);

    for (const id of ['difficulty-easy', 'difficulty-standard', 'difficulty-hard']) {
      elements[id].checked = id === 'difficulty-easy';
    }
    elements['difficulty-easy'].dispatch('change', { target: elements['difficulty-easy'] });
    assert.equal(storage.data.get(DIFFICULTY_KEY), 'easy');
    assert.equal(ui.state().difficulty, 'easy');
    assert.equal(ui.state().speedMs, 190);
    assert.equal(elements['hud-difficulty'].textContent, '轻松');
    assert.equal(elements['overlay-difficulty'].textContent, '轻松');

    elements['btn-start'].dispatch('click');
    assert.equal(ui.state().status, 'running');
    assert.equal(elements.overlay.hidden, true);
    assert.equal(elements['difficulty-picker'].hidden, true);

    let prevented = false;
    doc.dispatch('keydown', {
      key: ' ',
      code: 'Space',
      target: elements['btn-sound'],
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      repeat: false,
      preventDefault() {
        prevented = true;
      },
    });
    assert.equal(prevented, false);
    assert.equal(ui.state().status, 'running', 'focused controls must handle their own Space key');

    elements['btn-start'].dispatch('click');
    assert.equal(ui.state().status, 'paused');
    assert.equal(elements.overlay.hidden, false);
    assert.equal(elements['difficulty-picker'].hidden, true);
    assert.equal(elements['overlay-title'].textContent, '已暂停');
    assert.equal(elements['overlay-difficulty'].textContent, '轻松');

    ui.state().status = 'over';
    ui.state().reason = 'wall';
    ui.state().score = 40;
    const frame = frameCallbacks.shift();
    assert.equal(typeof frame, 'function');
    frame(16);
    assert.match(elements['overlay-text'].textContent, /本局得分：40/);
    assert.match(elements['overlay-text'].textContent, /难度：轻松/);
    assert.equal(elements['overlay-difficulty'].textContent, '轻松');
    const savedEntries = readLeaderboard(storage);
    assert.equal(savedEntries.length, 1);
    assert.equal(savedEntries[0].score, 40);
    assert.equal(savedEntries[0].difficulty, 'easy');
    assert.equal(isValidIsoTimestamp(savedEntries[0].at), true);

    elements['btn-restart'].dispatch('click');
    assert.equal(ui.state().status, 'running');
    assert.equal(ui.state().difficulty, 'easy');
    assert.equal(ui.state().speedMs, 190);
    assert.equal(elements['hud-difficulty'].textContent, '轻松');

    const reloadedDoc = createFakeUiDocument();
    const reloadedUi = initUI(reloadedDoc, storage);
    assert.equal(reloadedUi.state().difficulty, 'easy');
    assert.equal(reloadedDoc.elements['difficulty-easy'].checked, true);
    assert.equal(reloadedDoc.elements['hud-difficulty'].textContent, '轻松');
  } finally {
    if (previousRequestFrame === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = previousRequestFrame;
  }
});

test('sound controller defaults on and persists on/off toggles', () => {
  const storage = createMemoryStorage();
  const sound = createSoundController(storage);
  assert.equal(sound.enabled(), true);

  assert.equal(sound.toggle(), false);
  assert.equal(sound.enabled(), false);
  assert.equal(storage.data.get(SOUND_KEY), 'off');

  const reloadedOff = createSoundController(storage);
  assert.equal(reloadedOff.enabled(), false);
  assert.equal(reloadedOff.toggle(), true);
  assert.equal(storage.data.get(SOUND_KEY), 'on');

  const reloadedOn = createSoundController(storage);
  assert.equal(reloadedOn.enabled(), true);
  assert.equal(reloadedOn.toggle(), false);
  assert.equal(storage.data.get(SOUND_KEY), 'off');
});

test('sound controller treats unknown stored values as enabled by default', () => {
  assert.equal(createSoundController(createMemoryStorage({ [SOUND_KEY]: 'on' })).enabled(), true);
  assert.equal(createSoundController(createMemoryStorage({ [SOUND_KEY]: 'off' })).enabled(), false);
  assert.equal(createSoundController(createMemoryStorage({ [SOUND_KEY]: 'garbage' })).enabled(), true);
  assert.equal(createSoundController(createMemoryStorage({ [SOUND_KEY]: '' })).enabled(), true);
});

test('sound controller stays functional with missing or throwing storage', () => {
  const noStorage = createSoundController(null);
  assert.equal(noStorage.enabled(), true);
  assert.equal(noStorage.toggle(), false);
  assert.equal(noStorage.toggle(), true);

  const brokenStorage = {
    getItem() {
      throw new Error('blocked read');
    },
    setItem() {
      throw new Error('blocked write');
    },
  };
  const sound = createSoundController(brokenStorage);
  assert.equal(sound.enabled(), true);
  assert.equal(sound.toggle(), false);
  assert.equal(sound.enabled(), false);
  assert.equal(sound.toggle(), true);
  assert.equal(sound.enabled(), true);
  assert.doesNotThrow(() => {
    sound.playFood();
    sound.playOver();
  });
});

test('playFood and playOver are silent without AudioContext', () => {
  withGlobalAudioContext(undefined, () => {
    const sound = createSoundController(createMemoryStorage());
    assert.equal(globalThis.AudioContext, undefined);
    assert.doesNotThrow(() => {
      sound.unlock();
      sound.playFood();
      sound.playOver();
    });
    sound.toggle();
    assert.doesNotThrow(() => {
      sound.playFood();
      sound.playOver();
    });
  });
});

test('sound playback degrades silently when AudioContext construction or synth fails', () => {
  withGlobalAudioContext(
    class ExplodingAudioContext {
      constructor() {
        throw new Error('audio blocked');
      }
    },
    () => {
      const sound = createSoundController(null);
      assert.doesNotThrow(() => {
        sound.playFood();
        sound.playOver();
        sound.unlock();
      });
    },
  );

  withGlobalAudioContext(
    class BrokenSynthAudioContext {
      constructor() {
        this.state = 'running';
        this.currentTime = 0;
        this.destination = {};
      }

      createOscillator() {
        throw new Error('oscillator unavailable');
      }

      createGain() {
        throw new Error('gain unavailable');
      }
    },
    () => {
      const sound = createSoundController(null);
      assert.doesNotThrow(() => {
        sound.playFood();
        sound.playOver();
      });
    },
  );
});

test('sound controller resumes AudioContext and respects the enabled toggle', () => {
  let constructions = 0;
  let resumes = 0;
  let oscillators = 0;

  class FakeAudioContext {
    constructor() {
      constructions += 1;
      this.state = 'suspended';
      this.currentTime = 0;
      this.destination = {};
    }

    resume() {
      resumes += 1;
      this.state = 'running';
      return Promise.resolve();
    }

    createOscillator() {
      oscillators += 1;
      return {
        type: 'sine',
        frequency: {
          setValueAtTime() {},
          exponentialRampToValueAtTime() {},
        },
        connect() {},
        start() {},
        stop() {},
      };
    }

    createGain() {
      return {
        gain: {
          setValueAtTime() {},
          exponentialRampToValueAtTime() {},
        },
        connect() {},
      };
    }
  }

  withGlobalAudioContext(FakeAudioContext, () => {
    const sound = createSoundController(null);
    sound.unlock();
    assert.equal(constructions, 1);
    assert.equal(resumes, 1);

    sound.unlock();
    assert.equal(constructions, 1);
    assert.equal(resumes, 1);

    assert.equal(sound.toggle(), false);
    sound.playFood();
    sound.playOver();
    assert.equal(oscillators, 0);

    assert.equal(sound.toggle(), true);
    sound.playFood();
    assert.equal(oscillators, 2);
    sound.playOver();
    assert.equal(oscillators, 4);
  });
});

test('leaderboard validates fields, normalizes difficulty, and omits zero scores', () => {
  assert.equal(normalizeDifficulty('easy'), 'easy');
  assert.equal(normalizeDifficulty('standard'), 'standard');
  assert.equal(normalizeDifficulty('hard'), 'hard');
  for (const unknown of [undefined, null, '', 'HARD', 'expert', 42, {}]) {
    assert.equal(normalizeDifficulty(unknown), DEFAULT_DIFFICULTY);
  }
  assert.equal(formatDifficultyLabel('easy'), '轻松');
  assert.equal(formatDifficultyLabel('standard'), '标准');
  assert.equal(formatDifficultyLabel('hard'), '困难');
  assert.equal(formatDifficultyLabel('unknown'), '标准');

  assert.equal(isValidIsoTimestamp('2026-12-21T08:00:00.000Z'), true);
  assert.equal(isValidIsoTimestamp('2026-12-21T16:00:00+08:00'), true);
  for (const invalid of [
    '',
    '2026-12-21',
    '2026-02-30T08:00:00.000Z',
    '2026-13-01T08:00:00.000Z',
    '2026-12-21T25:00:00.000Z',
    'not-a-date',
    123,
    null,
  ]) {
    assert.equal(isValidIsoTimestamp(invalid), false);
  }
  assert.equal(formatLeaderboardDate(localDateIso(2026, 12, 21)), '2026-12-21');
  assert.equal(formatLeaderboardDate('bad'), '');

  assert.deepEqual(
    normalizeLeaderboardEntry({
      score: 120,
      level: 3,
      difficulty: 'hard',
      at: ISO_TIME,
      ignored: true,
    }),
    { score: 120, level: 3, difficulty: 'hard', at: ISO_TIME },
  );
  assert.deepEqual(
    normalizeLeaderboardEntry({ score: 120, level: 3, at: ISO_TIME }),
    { score: 120, level: 3, difficulty: 'standard', at: ISO_TIME },
  );
  assert.deepEqual(
    normalizeLeaderboardEntry({ score: 120, level: 3, difficulty: 'expert', at: ISO_TIME }),
    { score: 120, level: 3, difficulty: 'standard', at: ISO_TIME },
  );

  const invalidEntries = [
    null,
    undefined,
    {},
    [],
    'text',
    42,
    { score: 0, level: 1, difficulty: 'standard', at: ISO_TIME },
    { score: -10, level: 1, difficulty: 'standard', at: ISO_TIME },
    { score: 10.5, level: 1, difficulty: 'standard', at: ISO_TIME },
    { score: '10', level: 1, difficulty: 'standard', at: ISO_TIME },
    { score: NaN, level: 1, difficulty: 'standard', at: ISO_TIME },
    { score: Infinity, level: 1, difficulty: 'standard', at: ISO_TIME },
    { score: 10, level: 0, difficulty: 'standard', at: ISO_TIME },
    { score: 10, level: -1, difficulty: 'standard', at: ISO_TIME },
    { score: 10, level: 1.5, difficulty: 'standard', at: ISO_TIME },
    { score: 10, level: '2', difficulty: 'standard', at: ISO_TIME },
    { score: 10, difficulty: 'standard', at: ISO_TIME },
    { score: 10, level: 1, difficulty: 'standard' },
    { score: 10, level: 1, difficulty: 'standard', at: 'not-a-date' },
    { score: 10, level: 1, difficulty: 'standard', at: 123 },
    { score: 10, level: 1, difficulty: 'standard', at: '2026-02-30T08:00:00.000Z' },
  ];
  for (const entry of invalidEntries) {
    assert.equal(normalizeLeaderboardEntry(entry), null);
  }
});

test('leaderboard date formatting uses the local calendar date across UTC day boundaries', () => {
  const moduleUrl = new URL('../src/leaderboard.js', import.meta.url).href;
  const cases = [
    {
      timezone: 'Asia/Shanghai',
      timestamp: '2026-12-20T16:30:00.000Z',
      expected: '2026-12-21',
    },
    {
      timezone: 'Pacific/Honolulu',
      timestamp: '2026-12-21T16:00:00+08:00',
      expected: '2026-12-20',
    },
  ];

  for (const scenario of cases) {
    const source = `import { formatLeaderboardDate } from ${JSON.stringify(
      moduleUrl,
    )}; process.stdout.write(formatLeaderboardDate(${JSON.stringify(scenario.timestamp)}));`;
    const result = spawnSync(process.execPath, ['--input-type=module', '--eval', source], {
      env: { ...process.env, TZ: scenario.timezone },
      encoding: 'utf8',
    });

    assert.equal(result.error, undefined, scenario.timezone);
    assert.equal(result.status, 0, `${scenario.timezone}: ${result.stderr}`);
    assert.equal(result.stdout, scenario.expected, scenario.timezone);
  }
});

test('leaderboard sorts by score, breaks ties by earlier achieved, and keeps five', () => {
  const entries = [
    { score: 50, level: 1, difficulty: 'standard', at: '2026-12-20T10:00:00.000Z' },
    { score: 70, level: 2, difficulty: 'easy', at: '2026-12-20T11:00:00.000Z' },
    { score: 50, level: 1, difficulty: 'hard', at: '2026-12-19T09:00:00.000Z' },
    { score: 90, level: 4, difficulty: 'standard', at: '2026-12-21T01:00:00.000Z' },
    { score: 50, level: 1, difficulty: 'standard', at: '2026-12-20T10:00:00.000Z' },
    { score: 60, level: 2, difficulty: 'easy', at: '2026-12-20T12:00:00.000Z' },
    { score: 10, level: 1, difficulty: 'standard', at: '2026-12-18T01:00:00.000Z' },
  ];

  const normalized = normalizeLeaderboard(entries);
  assert.deepEqual(
    normalized.map((entry) => [entry.score, entry.at, entry.difficulty]),
    [
      [90, '2026-12-21T01:00:00.000Z', 'standard'],
      [70, '2026-12-20T11:00:00.000Z', 'easy'],
      [60, '2026-12-20T12:00:00.000Z', 'easy'],
      [50, '2026-12-19T09:00:00.000Z', 'hard'],
      [50, '2026-12-20T10:00:00.000Z', 'standard'],
    ],
  );
});

test('leaderboard preserves input order when same-score same-time entries both qualify', () => {
  const tied = [
    { score: 50, level: 1, difficulty: 'easy', at: ISO_TIME },
    { score: 50, level: 2, difficulty: 'hard', at: ISO_TIME },
  ];
  const normalized = normalizeLeaderboard(tied);

  assert.equal(normalized.length, 2);
  assert.deepEqual(normalized, tied);
});

test('leaderboard places new same-score same-time ties after earlier-written entries', () => {
  const existing = [
    { score: 50, level: 1, difficulty: 'easy', at: ISO_TIME },
    { score: 50, level: 2, difficulty: 'hard', at: ISO_TIME },
  ];
  const incoming = { score: 50, level: 3, difficulty: 'standard', at: ISO_TIME };

  assert.deepEqual(normalizeLeaderboard([...existing, incoming]), [...existing, incoming]);

  const insertion = insertLeaderboardEntry(existing, incoming);
  assert.equal(insertion.rank, 3);
  assert.equal(insertion.included, true);
  assert.deepEqual(insertion.entries, [...existing, incoming]);

  const full = Array.from({ length: 5 }, (_, index) => ({
    score: 50,
    level: index + 1,
    difficulty: 'standard',
    at: ISO_TIME,
  }));
  const overflow = { score: 50, level: 6, difficulty: 'hard', at: ISO_TIME };
  assert.deepEqual(normalizeLeaderboard([...full, overflow]), full);

  const overflowInsertion = insertLeaderboardEntry(full, overflow);
  assert.equal(overflowInsertion.rank, null);
  assert.equal(overflowInsertion.included, false);
  assert.deepEqual(overflowInsertion.entries, full);
});

test('leaderboard storage filters malformed data and degrades safely', () => {
  const validEntries = [
    { score: 40, level: 2, difficulty: 'easy', at: '2026-12-20T08:00:00.000Z' },
    { score: 80, level: 3, difficulty: 'hard', at: '2026-12-21T08:00:00.000Z' },
  ];
  const populated = createMemoryStorage({ [LEADERBOARD_KEY]: JSON.stringify(validEntries) });
  assert.deepEqual(
    readLeaderboard(populated).map((entry) => entry.score),
    [80, 40],
  );

  for (const raw of ['{', 'not json', '{"score":10}', 'null', '42', '"hello"', '']) {
    const storage = createMemoryStorage({ [LEADERBOARD_KEY]: raw });
    assert.deepEqual(readLeaderboard(storage), [], `raw ${raw} should read as empty`);
  }

  const mixed = [
    ...validEntries,
    { score: 0, level: 1, difficulty: 'standard', at: ISO_TIME },
    { score: -1, level: 1, difficulty: 'standard', at: ISO_TIME },
    { score: '10', level: 1, difficulty: 'standard', at: ISO_TIME },
    { score: 10, level: 0, difficulty: 'standard', at: ISO_TIME },
    { score: 10, level: 1, difficulty: 'standard', at: 'bad-date' },
    { score: 30, level: 1, difficulty: 'unknown', at: '2026-12-19T08:00:00.000Z' },
    null,
  ];
  const mixedStorage = createMemoryStorage({ [LEADERBOARD_KEY]: JSON.stringify(mixed) });
  assert.deepEqual(readLeaderboard(mixedStorage), [
    { score: 80, level: 3, difficulty: 'hard', at: '2026-12-21T08:00:00.000Z' },
    { score: 40, level: 2, difficulty: 'easy', at: '2026-12-20T08:00:00.000Z' },
    { score: 30, level: 1, difficulty: 'standard', at: '2026-12-19T08:00:00.000Z' },
  ]);

  assert.deepEqual(readLeaderboard(null), []);
  assert.deepEqual(readLeaderboard(undefined), []);
  assert.deepEqual(readLeaderboard({}), []);
  assert.deepEqual(
    readLeaderboard({
      getItem() {
        throw new Error('blocked read');
      },
    }),
    [],
  );
  assert.deepEqual(readLeaderboard({ getItem: () => Symbol('bad') }), []);
  const getterThrows = {};
  Object.defineProperty(getterThrows, 'getItem', {
    get() {
      throw new Error('blocked property');
    },
  });
  assert.deepEqual(readLeaderboard(getterThrows), []);

  const writeStorage = createMemoryStorage({ [HIGH_SCORE_KEY]: '77' });
  assert.deepEqual(writeLeaderboard(writeStorage, mixed), [
    { score: 80, level: 3, difficulty: 'hard', at: '2026-12-21T08:00:00.000Z' },
    { score: 40, level: 2, difficulty: 'easy', at: '2026-12-20T08:00:00.000Z' },
    { score: 30, level: 1, difficulty: 'standard', at: '2026-12-19T08:00:00.000Z' },
  ]);
  assert.deepEqual(JSON.parse(writeStorage.data.get(LEADERBOARD_KEY)), readLeaderboard(writeStorage));
  assert.equal(writeStorage.data.get(HIGH_SCORE_KEY), '77');

  const throwingWrite = {
    getItem() {
      return null;
    },
    setItem() {
      throw new Error('quota exceeded');
    },
  };
  assert.doesNotThrow(() => writeLeaderboard(throwingWrite, validEntries));
  assert.equal(throwingWrite.getItem(LEADERBOARD_KEY), null);
  assert.equal(writeLeaderboard(null, validEntries).length, 2);
});

test('leaderboard entry creation uses ISO timestamps and normalizes difficulty', () => {
  assert.deepEqual(
    createLeaderboardEntry(
      { score: 40, level: 3, difficulty: 'hard' },
      { now: () => new Date('2026-12-21T08:15:30.250Z') },
    ),
    {
      score: 40,
      level: 3,
      difficulty: 'hard',
      at: '2026-12-21T08:15:30.250Z',
    },
  );
  assert.equal(
    createLeaderboardEntry({ score: 20, level: 1 }, { now: () => new Date(ISO_TIME) }).difficulty,
    'standard',
  );
  assert.equal(
    createLeaderboardEntry(
      { score: 20, level: 1, difficulty: 'nightmare' },
      { now: () => new Date(ISO_TIME) },
    ).difficulty,
    'standard',
  );
  assert.equal(
    createLeaderboardEntry(
      { score: 20, level: 1, difficulty: 'easy' },
      { now: () => new Date(ISO_TIME) },
    ).difficulty,
    'easy',
  );

  for (const badState of [
    null,
    undefined,
    [],
    { score: 0, level: 1 },
    { score: -10, level: 1 },
    { score: 10.5, level: 1 },
    { score: '10', level: 1 },
    { score: NaN, level: 1 },
    { score: Infinity, level: 1 },
    { score: 10 },
    { score: 10, level: 0 },
    { score: 10, level: -1 },
    { score: 10, level: 1.5 },
    { score: 10, level: '2' },
  ]) {
    assert.equal(
      createLeaderboardEntry(badState, { now: () => new Date(ISO_TIME) }),
      null,
    );
  }
  assert.equal(
    createLeaderboardEntry({ score: 10, level: 1 }, { now: () => new Date('invalid') }),
    null,
  );
  assert.equal(
    createLeaderboardEntry(
      { score: 10, level: 1 },
      {
        now() {
          throw new Error('clock failed');
        },
      },
    ),
    null,
  );
});

test('leaderboard recorder records each terminal game exactly once', () => {
  let tick = 0;
  const now = () => new Date(Date.UTC(2026, 11, 21, 8, 0, tick++));
  const storage = createMemoryStorage({ [HIGH_SCORE_KEY]: '777' });
  const recorder = createLeaderboardRecorder(storage, { now });

  const firstGame = { status: 'idle', score: 0, level: 1 };
  assert.equal(recorder.record(firstGame).status, 'not-terminal');
  firstGame.status = 'running';
  assert.equal(recorder.record(firstGame).status, 'not-terminal');
  firstGame.status = 'paused';
  assert.equal(recorder.record(firstGame).status, 'not-terminal');
  firstGame.status = 'running';
  assert.equal(recorder.record(firstGame).status, 'not-terminal');
  assert.equal(storage.data.has(LEADERBOARD_KEY), false);

  firstGame.status = 'over';
  firstGame.score = 30;
  firstGame.level = 2;
  const firstResult = recorder.record(firstGame);
  assert.equal(firstResult.status, 'recorded');
  assert.equal(firstResult.persisted, true);
  assert.equal(firstResult.included, true);
  assert.equal(firstResult.rank, 1);
  assert.deepEqual(firstResult.entry, {
    score: 30,
    level: 2,
    difficulty: 'standard',
    at: '2026-12-21T08:00:00.000Z',
  });
  assert.equal(readLeaderboard(storage).length, 1);

  assert.equal(recorder.record(firstGame).status, 'duplicate');
  assert.equal(readLeaderboard(storage).length, 1);
  firstGame.status = 'won';
  assert.equal(recorder.record(firstGame).status, 'duplicate');
  assert.equal(readLeaderboard(storage).length, 1);

  const secondGame = { status: 'won', score: 50, level: 3, difficulty: 'hard' };
  const secondResult = recorder.record(secondGame);
  assert.equal(secondResult.status, 'recorded');
  assert.equal(secondResult.rank, 1);
  assert.equal(secondResult.entry.at, '2026-12-21T08:00:01.000Z');
  assert.deepEqual(
    readLeaderboard(storage).map((entry) => [entry.score, entry.difficulty]),
    [
      [50, 'hard'],
      [30, 'standard'],
    ],
  );

  const activeGame = { status: 'paused', score: 99, level: 5, difficulty: 'easy' };
  assert.equal(recorder.record(activeGame).status, 'not-terminal');
  activeGame.status = 'running';
  assert.equal(recorder.record(activeGame).status, 'not-terminal');
  assert.equal(readLeaderboard(storage).length, 2);

  const unknownDifficulty = recorder.record({
    status: 'over',
    score: 40,
    level: 1,
    difficulty: 'nightmare',
  });
  assert.equal(unknownDifficulty.status, 'recorded');
  assert.equal(unknownDifficulty.entry.difficulty, 'standard');

  const zeroGame = { status: 'over', score: 0, level: 1 };
  const zeroResult = recorder.record(zeroGame);
  assert.equal(zeroResult.status, 'omitted');
  assert.equal(zeroResult.score, 0);
  assert.equal(recorder.record(zeroGame).status, 'duplicate');
  assert.equal(readLeaderboard(storage).length, 3);

  for (const score of [20, 10, 5, 1]) {
    recorder.record({ status: 'over', score, level: 1, difficulty: 'easy' });
  }
  assert.deepEqual(
    readLeaderboard(storage).map((entry) => entry.score),
    [50, 40, 30, 20, 10],
  );
  assert.equal(storage.data.get(HIGH_SCORE_KEY), '777');
  assert.equal(recorder.record(null).status, 'ignored');
});

test('leaderboard recorder degrades safely when storage is unavailable', () => {
  const now = () => new Date(ISO_TIME);
  const brokenStorage = {
    getItem() {
      return null;
    },
    setItem() {
      throw new Error('quota exceeded');
    },
  };
  const brokenRecorder = createLeaderboardRecorder(brokenStorage, { now });
  const unavailable = brokenRecorder.record({
    status: 'over',
    score: 25,
    level: 1,
    difficulty: 'easy',
  });
  assert.equal(unavailable.status, 'unavailable');
  assert.equal(unavailable.persisted, false);
  assert.equal(unavailable.included, false);
  assert.deepEqual(unavailable.entries, []);
  assert.deepEqual(readLeaderboard(brokenStorage), []);
  assert.doesNotThrow(() =>
    brokenRecorder.record({ status: 'over', score: 0, level: 1 }),
  );

  const nullRecorder = createLeaderboardRecorder(null, { now });
  const unavailableNull = nullRecorder.record({ status: 'won', score: 10, level: 1 });
  assert.equal(unavailableNull.status, 'unavailable');
  assert.deepEqual(unavailableNull.entries, []);
});

test('leaderboard view formats empty state, difficulty, dates, and current result', () => {
  const entries = [
    { score: 90, level: 3, difficulty: 'hard', at: localDateIso(2026, 12, 21) },
    { score: 50, level: 1, difficulty: 'standard', at: localDateIso(2026, 12, 20) },
    { score: 50, level: 2, difficulty: 'easy', at: localDateIso(2026, 12, 19) },
  ];

  const empty = buildLeaderboardView([]);
  assert.equal(empty.empty, true);
  assert.equal(empty.emptyText, LEADERBOARD_EMPTY_TEXT);
  assert.equal(empty.emptyText, '还没有记录，完成一局后上榜');
  assert.deepEqual(empty.rows, []);
  assert.equal(empty.note, '');

  const view = buildLeaderboardView(entries, {
    status: 'recorded',
    score: 90,
    rank: 1,
    included: true,
  });
  assert.equal(view.empty, false);
  assert.deepEqual(view.rows, [
    {
      rank: 1,
      score: '90',
      difficulty: 'hard',
      difficultyLabel: '困难',
      date: '2026-12-21',
      current: true,
    },
    {
      rank: 2,
      score: '50',
      difficulty: 'easy',
      difficultyLabel: '轻松',
      date: '2026-12-19',
      current: false,
    },
    {
      rank: 3,
      score: '50',
      difficulty: 'standard',
      difficultyLabel: '标准',
      date: '2026-12-20',
      current: false,
    },
  ]);
  assert.equal(view.note, '本局 90 分，第 1 名');

  assert.equal(
    buildLeaderboardView(entries, {
      status: 'recorded',
      score: 5,
      rank: null,
      included: false,
    }).note,
    '本局 5 分，未进入前五',
  );
  assert.equal(
    buildLeaderboardView(entries, { status: 'omitted', score: 0 }).note,
    '本局 0 分，未计入排行榜',
  );
  assert.equal(
    buildLeaderboardView(entries, { status: 'unavailable', score: 30 }).note,
    '本局 30 分，本地存储不可用，未保存',
  );
});

test('leaderboard DOM renderer shows sorted rows, empty state, and current highlight', () => {
  const doc = { createElement: (tagName) => createFakeElement(tagName) };
  const elements = {
    empty: createFakeElement('p'),
    table: createFakeElement('div'),
    body: createFakeElement('tbody'),
    note: createFakeElement('p'),
  };
  const entries = [
    { score: 50, level: 1, difficulty: 'standard', at: localDateIso(2026, 12, 20) },
    { score: 90, level: 3, difficulty: 'hard', at: localDateIso(2026, 12, 21) },
  ];

  renderLeaderboardView(doc, elements, [], null);
  assert.equal(elements.empty.hidden, false);
  assert.equal(elements.empty.textContent, LEADERBOARD_EMPTY_TEXT);
  assert.equal(elements.table.hidden, true);
  assert.equal(elements.body.children.length, 0);
  assert.equal(elements.note.hidden, true);

  renderLeaderboardView(doc, elements, entries, {
    status: 'recorded',
    score: 90,
    rank: 1,
    included: true,
  });
  assert.equal(elements.empty.hidden, true);
  assert.equal(elements.table.hidden, false);
  assert.equal(elements.note.hidden, false);
  assert.equal(elements.note.textContent, '本局 90 分，第 1 名');
  assert.equal(elements.body.children.length, 2);

  const firstRow = elements.body.children[0];
  assert.equal(firstRow.tagName, 'TR');
  assert.match(firstRow.className, /leaderboard__row--current/);
  assert.equal(firstRow.dataset.current, 'true');
  assert.equal(firstRow.attributes['aria-current'], 'true');
  assert.deepEqual(
    firstRow.children.map((cell) => cell.textContent),
    ['1', '90', '困难', '2026-12-21'],
  );
  assert.deepEqual(
    firstRow.children.map((cell) => cell.className),
    ['leaderboard__rank', 'leaderboard__score', 'leaderboard__difficulty', 'leaderboard__date'],
  );
  assert.equal(firstRow.children[2].dataset.difficulty, 'hard');

  const secondRow = elements.body.children[1];
  assert.equal(secondRow.dataset.current, undefined);
  assert.deepEqual(
    secondRow.children.map((cell) => cell.textContent),
    ['2', '50', '标准', '2026-12-20'],
  );
  assert.equal(secondRow.children[2].dataset.difficulty, 'standard');
});
