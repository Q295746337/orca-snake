export const LEADERBOARD_KEY = 'orca-snake:leaderboard';
export const LEADERBOARD_LIMIT = 5;
export const DEFAULT_DIFFICULTY = 'standard';
export const LEADERBOARD_DIFFICULTIES = Object.freeze(['easy', 'standard', 'hard']);
export const LEADERBOARD_EMPTY_TEXT = '还没有记录，完成一局后上榜';
export const DIFFICULTY_LABELS = Object.freeze({
  easy: '轻松',
  standard: '标准',
  hard: '困难',
});

const ISO_TIMESTAMP_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})$/;
const DAYS_BY_MONTH = Object.freeze([31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]);

function daysInMonth(year, month) {
  if (month === 2) {
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    return leap ? 29 : 28;
  }
  return DAYS_BY_MONTH[month - 1];
}

function normalizeDisplayScore(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return 0;
  return Math.floor(value);
}

export function normalizeDifficulty(value) {
  return LEADERBOARD_DIFFICULTIES.includes(value) ? value : DEFAULT_DIFFICULTY;
}

export function formatDifficultyLabel(value) {
  return DIFFICULTY_LABELS[normalizeDifficulty(value)];
}

export function isValidIsoTimestamp(value) {
  if (typeof value !== 'string') return false;
  const match = ISO_TIMESTAMP_PATTERN.exec(value);
  if (!match) return false;

  const [, yearText, monthText, dayText, hourText, minuteText, secondText, , zone] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > daysInMonth(year, month)) return false;
  if (hour > 23 || minute > 59 || second > 59) return false;
  if (zone !== 'Z') {
    const offsetHour = Number(zone.slice(1, 3));
    const offsetMinute = Number(zone.slice(4, 6));
    if (offsetHour > 23 || offsetMinute > 59) return false;
  }
  return Number.isFinite(Date.parse(value));
}

export function formatLeaderboardDate(value) {
  if (!isValidIsoTimestamp(value)) return '';
  try {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return '';
    const year = String(date.getFullYear()).padStart(4, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  } catch {
    return '';
  }
}

export function normalizeLeaderboardEntry(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { score, level, difficulty, at } = value;
  if (!Number.isInteger(score) || score <= 0) return null;
  if (!Number.isInteger(level) || level < 1) return null;
  if (!isValidIsoTimestamp(at)) return null;
  return {
    score,
    level,
    difficulty: normalizeDifficulty(difficulty),
    at,
  };
}

function compareLeaderboardEntries(left, right) {
  if (left.score !== right.score) return left.score > right.score ? -1 : 1;
  const leftTime = Date.parse(left.at);
  const rightTime = Date.parse(right.at);
  if (leftTime !== rightTime) return leftTime < rightTime ? -1 : 1;
  return 0;
}

export function normalizeLeaderboard(entries) {
  if (!Array.isArray(entries)) return [];
  const ranked = [];
  for (let order = 0; order < entries.length; order += 1) {
    const entry = normalizeLeaderboardEntry(entries[order]);
    if (entry) ranked.push({ entry, order });
  }
  ranked.sort(
    (left, right) => compareLeaderboardEntries(left.entry, right.entry) || left.order - right.order,
  );
  return ranked.slice(0, LEADERBOARD_LIMIT).map(({ entry }) => entry);
}

export function readLeaderboard(storage) {
  try {
    if (!storage || typeof storage.getItem !== 'function') return [];
    const raw = storage.getItem(LEADERBOARD_KEY);
    if (typeof raw !== 'string') return [];
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return [];
    }
    return normalizeLeaderboard(parsed);
  } catch {
    return [];
  }
}

function tryWriteLeaderboard(storage, entries) {
  const normalized = normalizeLeaderboard(entries);
  try {
    if (!storage || typeof storage.setItem !== 'function') return false;
    storage.setItem(LEADERBOARD_KEY, JSON.stringify(normalized));
    return true;
  } catch {
    return false;
  }
}

export function writeLeaderboard(storage, entries) {
  const normalized = normalizeLeaderboard(entries);
  tryWriteLeaderboard(storage, normalized);
  return normalized;
}

export function createLeaderboardEntry(game, options = {}) {
  if (!game || typeof game !== 'object' || Array.isArray(game)) return null;
  let score;
  let level;
  let difficulty;
  try {
    ({ score, level, difficulty } = game);
  } catch {
    return null;
  }
  if (!Number.isInteger(score) || score <= 0) return null;
  if (!Number.isInteger(level) || level < 1) return null;

  let at;
  try {
    const now = typeof options.now === 'function' ? options.now() : new Date();
    const date = now instanceof Date ? now : new Date(now);
    if (!Number.isFinite(date.getTime())) return null;
    at = date.toISOString();
  } catch {
    return null;
  }

  return {
    score,
    level,
    difficulty: normalizeDifficulty(difficulty),
    at,
  };
}

export function insertLeaderboardEntry(entries, entry) {
  const existing = normalizeLeaderboard(entries);
  const normalizedEntry = normalizeLeaderboardEntry(entry);
  if (!normalizedEntry) {
    return { entries: existing, entry: null, rank: null, included: false };
  }

  const ranked = existing.map((value, order) => ({ entry: value, order }));
  ranked.push({ entry: normalizedEntry, order: existing.length });
  ranked.sort(
    (left, right) => compareLeaderboardEntries(left.entry, right.entry) || left.order - right.order,
  );
  const top = ranked.slice(0, LEADERBOARD_LIMIT);
  const index = top.findIndex(({ entry: candidate }) => candidate === normalizedEntry);
  return {
    entries: top.map(({ entry: candidate }) => candidate),
    entry: normalizedEntry,
    rank: index >= 0 ? index + 1 : null,
    included: index >= 0,
  };
}

export function createLeaderboardRecorder(storage, options = {}) {
  const recordedGames = new WeakSet();
  const now = typeof options.now === 'function' ? options.now : undefined;

  return {
    record(game) {
      if (!game || typeof game !== 'object') {
        return {
          status: 'ignored',
          entries: readLeaderboard(storage),
          entry: null,
          rank: null,
          included: false,
          score: null,
          persisted: false,
        };
      }

      if (game.status !== 'over' && game.status !== 'won') {
        return {
          status: 'not-terminal',
          entries: readLeaderboard(storage),
          entry: null,
          rank: null,
          included: false,
          score: null,
          persisted: false,
        };
      }

      if (recordedGames.has(game)) {
        return {
          status: 'duplicate',
          entries: readLeaderboard(storage),
          entry: null,
          rank: null,
          included: false,
          score: null,
          persisted: false,
        };
      }

      recordedGames.add(game);
      const existing = readLeaderboard(storage);
      const entry = createLeaderboardEntry(game, now ? { now } : {});
      if (!entry) {
        let rawScore;
        try {
          rawScore = game.score;
        } catch {
          rawScore = 0;
        }
        return {
          status: 'omitted',
          entries: existing,
          entry: null,
          rank: null,
          included: false,
          score: normalizeDisplayScore(rawScore),
          persisted: false,
        };
      }

      const inserted = insertLeaderboardEntry(existing, entry);
      const persisted = tryWriteLeaderboard(storage, inserted.entries);
      if (!persisted) {
        return {
          status: 'unavailable',
          entries: existing,
          entry: inserted.entry,
          rank: null,
          included: false,
          score: inserted.entry.score,
          persisted: false,
        };
      }

      return {
        status: 'recorded',
        entries: inserted.entries,
        entry: inserted.entry,
        rank: inserted.rank,
        included: inserted.included,
        score: inserted.entry.score,
        persisted: true,
      };
    },
  };
}
