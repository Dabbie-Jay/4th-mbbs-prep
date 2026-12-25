// Combines two copies of the progress (this device and the online one) without losing study done on either.
const DAY = 86400000;
const MAX_QUIZZES = 100;

const ms = (v) => (typeof v === "number" ? v : Date.parse(v) || 0);
const cardTime = (r) => r.t || (r.last || 0) * DAY;
const union = (a = {}, b = {}) => [...new Set([...Object.keys(a), ...Object.keys(b)])];

function pick(a, b, merge) {
  const out = {};
  for (const k of union(a, b)) out[k] = a[k] && b[k] ? merge(a[k], b[k]) : a[k] || b[k];
  return out;
}

// Drop everything a copy recorded before a reset (or import) that happened elsewhere.
function since(s, at) {
  if (!at || (s.resetAt || 0) >= at) return s;
  const day = new Date(at).toISOString().slice(0, 10);
  const keep = (obj, time) => Object.fromEntries(Object.entries(obj || {}).filter(([, v]) => time(v) > at));
  return {
    ...s,
    cards: keep(s.cards, cardTime),
    mcq: keep(s.mcq, (r) => r.t || 0),
    osce: keep(s.osce, (r) => ms(r.at)),
    quizzes: (s.quizzes || []).filter((q) => ms(q.at) > at),
    log: Object.fromEntries(Object.entries(s.log || {}).filter(([k]) => k > day)),
  };
}

export function merge(local, remote) {
  const resetAt = Math.max(local.resetAt || 0, remote.resetAt || 0);
  const a = since(local, resetAt), b = since(remote, resetAt);

  const cards = pick(a.cards, b.cards, (x, y) =>
    cardTime(y) > cardTime(x) || (cardTime(y) === cardTime(x) && y.reps + y.lapses > x.reps + x.lapses) ? y : x);

  const mcq = pick(a.mcq, b.mcq, (x, y) => {
    const newer = (y.t || 0) > (x.t || 0) ? y : x;
    return { ...newer, seen: Math.max(x.seen, y.seen), correct: Math.max(x.correct, y.correct) };
  });

  const osce = pick(a.osce, b.osce, (x, y) => (ms(y.at) > ms(x.at) ? y : x));

  // Daily counts: take the larger, so syncing twice never counts the same work twice.
  const log = pick(a.log, b.log, (x, y) =>
    Object.fromEntries(union(x, y).map((k) => [k, Math.max(x[k] || 0, y[k] || 0)])));

  const quizzes = [...new Map([...(a.quizzes || []), ...(b.quizzes || [])].map((q) => [`${q.at}|${q.type}|${q.scope}`, q])).values()]
    .sort((x, y) => ms(x.at) - ms(y.at))
    .slice(-MAX_QUIZZES);

  // Appearance stays per device; the daily new-card limit follows whichever was changed last.
  const newerLimit = (b.settingsAt || 0) > (a.settingsAt || 0);
  const settings = { ...a.settings };
  if (newerLimit && b.settings) settings.newPerDay = b.settings.newPerDay;

  return { version: 1, cards, log, quizzes, mcq, osce, settings, resetAt, settingsAt: Math.max(a.settingsAt || 0, b.settingsAt || 0) };
}

/** True when two copies hold the same study data (key order ignored; appearance ignored). */
export function same(x, y) {
  const canon = (v) => {
    if (Array.isArray(v)) return v.map(canon);
    if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])]));
    return v;
  };
  const core = (s) => JSON.stringify(canon([s.cards || {}, s.log || {}, s.quizzes || [], s.mcq || {}, s.osce || {},
    s.settings?.newPerDay, s.resetAt || 0, s.settingsAt || 0]));
  return core(x) === core(y);
}
