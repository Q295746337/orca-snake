import test from 'node:test';
import assert from 'node:assert/strict';

import {
  mapKeyToDirection,
  isInteractiveTarget,
  readHighScore,
  writeHighScore,
  createSoundController,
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
