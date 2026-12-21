import test from 'node:test';
import assert from 'node:assert/strict';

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
} from '../src/ui.js';

const HIGH_SCORE_KEY = 'orca-snake:high-score';
const SOUND_KEY = 'orca-snake:sound';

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

function createClosestTarget(tokens) {
  return {
    closest(selector) {
      return tokens.some((token) => selector.includes(token)) ? { matched: true } : null;
    },
  };
}

function createFakeElement(id, tagName = 'div', extra = {}) {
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
    app: createFakeElement('app'),
    board: createFakeElement('board', 'canvas', { getContext: () => null }),
    score: createFakeElement('score', 'span'),
    'high-score': createFakeElement('high-score', 'span'),
    level: createFakeElement('level', 'span'),
    'hud-difficulty': createFakeElement('hud-difficulty', 'span'),
    overlay: createFakeElement('overlay'),
    'overlay-title': createFakeElement('overlay-title', 'h2'),
    'overlay-text': createFakeElement('overlay-text', 'p'),
    'overlay-difficulty': createFakeElement('overlay-difficulty', 'strong'),
    'difficulty-picker': createFakeElement('difficulty-picker', 'fieldset'),
    'difficulty-easy': createFakeElement('difficulty-easy', 'input', { value: 'easy' }),
    'difficulty-standard': createFakeElement('difficulty-standard', 'input', { value: 'standard' }),
    'difficulty-hard': createFakeElement('difficulty-hard', 'input', { value: 'hard' }),
    'btn-start': createFakeElement('btn-start', 'button'),
    'btn-restart': createFakeElement('btn-restart', 'button'),
    'btn-sound': createFakeElement('btn-sound', 'button'),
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
