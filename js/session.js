// Unfinished tests, kept on this device so that leaving a screen (or closing the app) doesn't restart them.
// Each entry is saved under a key ("quiz", "mcq", "past:og:mcq" …) with the hash of the screen it belongs to.
// An untimed test waits for you. A timed one keeps running while you're away: it stores its deadline,
// is closed and scored when that passes, and keeps its result until you start a new one.
import { getState, save, addQuiz, logEntry } from "./store.js";

const KEY = "mbbs4-runs";

/** Keys of the tests that are on screen now; those watch their own clock. */
export const onScreen = new Set();

function all() {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
}

function write(runs) {
  try { localStorage.setItem(KEY, JSON.stringify(runs)); } catch {}
  window.dispatchEvent(new Event("runs-changed"));
}

export const loadRun = (key) => all()[key] || null;

export function saveRun(key, hash, data) {
  const runs = all();
  runs[key] = { ...data, hash, at: Date.now() };
  write(runs);
}

export function clearRun(key) {
  const runs = all();
  if (!(key in runs)) return;
  delete runs[key];
  write(runs);
}

/**
 * Ends the test saved under key: records its score (sum: type, scope, counted, total, correct, log, items).
 * A timed test is kept, marked done, so its result can be shown again. Safe to call twice.
 */
export function closeRun(key) {
  const runs = all();
  const run = runs[key];
  if (!run || run.done) return run || null;
  const end = run.deadline ? Math.min(Date.now(), run.deadline) : Date.now();
  const secs = Math.round((run.deadline ? end - run.start : run.used) / 1000);
  const sum = run.sum;
  const st = getState();
  for (const [id, right] of sum.items || []) {
    const rec = st.mcq[id] || { seen: 0, correct: 0 };
    st.mcq[id] = { seen: rec.seen + 1, correct: rec.correct + (right ? 1 : 0), lastRight: right, t: Date.now() };
  }
  if (sum.log) logEntry().quiz += sum.log;
  save();
  if (sum.counted) addQuiz({ at: new Date(end).toISOString(), type: sum.type, scope: sum.scope, total: sum.total, correct: sum.correct, secs });
  const done = { ...run, done: true, secs };
  if (run.deadline) runs[key] = done;
  else delete runs[key];
  write(runs);
  return done;
}

/** Closes timed tests whose time ran out while they were off screen, and says so once. */
export function expireRuns(say) {
  const now = Date.now();
  for (const [key, run] of Object.entries(all())) {
    if (onScreen.has(key) || run.done || run.told || !run.deadline) continue;
    const where = run.hash.startsWith("#/past") ? "Past Questions" : "Quiz";
    if (run.sum) {
      if (run.deadline > now) continue;
      closeRun(key);
      const { total, correct, counted } = run.sum;
      const pct = total ? Math.max(0, Math.round((correct / total) * 100)) : 0;
      say(`Time's up: you scored ${pct}%${counted ? "" : " (nothing answered)"}. Open ${where} to see it.`);
    } else {
      // essays and mock OSCE are self-marked, so there is no score until they are opened
      if (run.stage === "review") continue;
      const more = run.stations ? (run.stations - 1 - run.idx) * run.mins * 60000 : 0;
      if (run.deadline + more > now) continue;
      const runs = all();
      runs[key] = { ...run, told: true };
      write(runs);
      say(`Time's up. Open ${where} to see the answers and mark yourself.`);
    }
  }
}

/** Hash of the most recently used unfinished test whose screen starts with one of the prefixes. */
export function resumeHash(prefixes) {
  const found = Object.values(all())
    .filter((r) => prefixes.some((p) => r.hash.startsWith(p)))
    .sort((a, b) => b.at - a.at)[0];
  return found ? found.hash : null;
}

export const confirmQuit = () => confirm("Quit this test? Your answers in it will be thrown away.");

/** Calls fn whenever the page is hidden or closed, so the time used is up to date. Returns an unsubscribe. */
export function onPageHide(fn) {
  const hidden = () => { if (document.visibilityState === "hidden") fn(); };
  window.addEventListener("pagehide", fn);
  document.addEventListener("visibilitychange", hidden);
  return () => {
    window.removeEventListener("pagehide", fn);
    document.removeEventListener("visibilitychange", hidden);
  };
}
