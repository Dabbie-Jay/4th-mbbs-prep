// Unfinished tests, kept on this device so that leaving a screen (or closing the app) doesn't restart them.
// Each entry is saved under a key ("quiz", "mcq", "past:og:mcq" …) with the hash of the screen it belongs to.
// The timer is paused while you're away: entries store time left and time used, not a deadline.
const KEY = "mbbs4-runs";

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
