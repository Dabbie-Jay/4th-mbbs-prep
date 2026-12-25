// Progress lives in localStorage on this device. If online sync is set up (sync.js) it is also copied to the account.
const KEY = "mbbs4-prep-v1";
const MAX_QUIZZES = 100;

const defaults = () => ({
  version: 1,
  cards: {},   // cardId -> { due, ivl, ease, reps, lapses, last }  (due/last are day numbers)
  log: {},     // "YYYY-MM-DD" -> { reviews, newSeen, correct }
  quizzes: [], // { at, type: "cards"|"mcq", scope, total, correct, secs }
  mcq: {},     // questionId -> { seen, correct, lastRight }
  osce: {},    // past OSCE station id -> { rating: "good"|"partly"|"work", at }
  settings: { newPerDay: 20, theme: "system" },
});

function normalise(s) {
  const d = defaults();
  if (!s || typeof s !== "object") return d;
  return {
    version: 1,
    cards: s.cards && typeof s.cards === "object" ? s.cards : {},
    log: s.log && typeof s.log === "object" ? s.log : {},
    quizzes: Array.isArray(s.quizzes) ? s.quizzes.slice(-MAX_QUIZZES) : [],
    mcq: s.mcq && typeof s.mcq === "object" ? s.mcq : {},
    osce: s.osce && typeof s.osce === "object" ? s.osce : {},
    settings: { ...d.settings, ...(s.settings || {}) },
    resetAt: s.resetAt || 0,
    settingsAt: s.settingsAt || 0,
  };
}

let state = (() => {
  try { return normalise(JSON.parse(localStorage.getItem(KEY) || "null")); }
  catch { return defaults(); }
})();

export const getState = () => state;

function write() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); return true; }
  catch { return false; }
}

const listeners = [];
export const onSave = (fn) => listeners.push(fn);

export function save() {
  const ok = write();
  listeners.forEach((fn) => fn());
  return ok;
}

// Take in synced progress. The object is updated in place because open screens hold a reference to it.
export function adopt(next) {
  Object.assign(state, normalise(next));
  write();
}

export function replaceState(next) {
  const now = Date.now(); // an import replaces the online copy too, not just this device
  Object.assign(state, normalise(next), { resetAt: now, settingsAt: now });
  save();
}

export function resetProgress() {
  const { settings, settingsAt } = state;
  Object.assign(state, defaults(), { settings, settingsAt, resetAt: Date.now() });
  save();
}

export function exportJSON() {
  return JSON.stringify({ app: "4th-mbbs-prep", exportedAt: new Date().toISOString(), ...state }, null, 1);
}

/* ---------- Dates (local calendar days) ---------- */
export function dayNum(d = new Date()) {
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
}
export function dayKey(n) {
  return new Date(n * 86400000).toISOString().slice(0, 10);
}
export const today = () => dayNum();

/* ---------- Activity log ---------- */
// reviews = spaced-repetition gradings; quiz = quiz questions answered.
const emptyLog = () => ({ reviews: 0, newSeen: 0, correct: 0, quiz: 0 });

export function logEntry(n = today()) {
  const k = dayKey(n);
  state.log[k] = { ...emptyLog(), ...(state.log[k] || {}) };
  return state.log[k];
}
export function peekLog(n = today()) {
  return { ...emptyLog(), ...(state.log[dayKey(n)] || {}) };
}

const active = (n) => { const e = peekLog(n); return e.reviews + e.quiz > 0; };

export function streak() {
  const t = today();
  let n = active(t) ? t : t - 1; // today still counts as "in progress"
  let s = 0;
  while (active(n)) { s++; n--; }
  return s;
}

export function addQuiz(q) {
  state.quizzes.push(q);
  if (state.quizzes.length > MAX_QUIZZES) state.quizzes.splice(0, state.quizzes.length - MAX_QUIZZES);
  save();
}
