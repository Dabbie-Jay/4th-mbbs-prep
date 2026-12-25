// Spaced repetition: a simplified SM-2 with four grades.
import { getState, save, today, logEntry, peekLog } from "./store.js";
import { getCards, getBooks } from "./data.js";

export const GRADES = [
  { key: "again", label: "Again", hotkey: "1" },
  { key: "hard", label: "Hard", hotkey: "2" },
  { key: "good", label: "Good", hotkey: "3" },
  { key: "easy", label: "Easy", hotkey: "4" },
];

export const KNOWN_DAYS = 7; // a card counts as "known" once its interval reaches a week

/** Returns the next scheduling record for a card. `rec` may be undefined for a new card. */
export function next(rec, grade, t = today()) {
  const r = rec ? { ...rec } : { ivl: 0, ease: 2.5, reps: 0, lapses: 0 };
  const fresh = r.reps === 0 || r.ivl === 0; // new, or relearning after "Again"
  let ivl;
  if (grade === "again") {
    if (!fresh) { r.lapses += 1; r.ease = Math.max(1.3, r.ease - 0.2); }
    ivl = 0;
  } else if (fresh) {
    ivl = grade === "easy" ? 4 : 1;
    if (grade === "easy") r.ease = Math.min(3.0, r.ease + 0.15);
  } else if (grade === "hard") {
    ivl = Math.max(r.ivl + 1, Math.round(r.ivl * 1.2));
    r.ease = Math.max(1.3, r.ease - 0.15);
  } else if (grade === "good") {
    ivl = Math.max(r.ivl + 1, Math.round(r.ivl * r.ease));
  } else {
    ivl = Math.max(r.ivl + 2, Math.round(r.ivl * r.ease * 1.3));
    r.ease = Math.min(3.0, r.ease + 0.15);
  }
  r.ivl = Math.min(ivl, 365);
  r.due = t + r.ivl;
  r.reps += 1;
  r.last = t;
  return r;
}

export function intervalLabel(ivl) {
  if (ivl <= 0) return "now";
  if (ivl < 30) return `${ivl}d`;
  if (ivl < 365) return `${Math.round(ivl / 3) / 10} mo`;
  return "1 yr";
}

/** Grade a card, save, and update today's log. Returns the new record. */
export function grade(cardId, g) {
  const st = getState();
  const prev = st.cards[cardId];
  const t = today();
  const rec = { ...next(prev, g, t), t: Date.now() };
  st.cards[cardId] = rec;
  const log = logEntry(t);
  log.reviews += 1;
  if (!prev) log.newSeen += 1;
  if (g !== "again") log.correct += 1;
  save();
  return rec;
}

/** "new" | "learn" | "known" */
export function status(cardId) {
  const r = getState().cards[cardId];
  if (!r) return "new";
  return r.ivl >= KNOWN_DAYS ? "known" : "learn";
}

export function newLeftToday() {
  return Math.max(0, getState().settings.newPerDay - peekLog().newSeen);
}

export function summary(scope) {
  const st = getState();
  const t = today();
  let known = 0, learn = 0, fresh = 0, due = 0;
  for (const c of getCards(scope)) {
    const r = st.cards[c.id];
    if (!r) { fresh++; continue; }
    if (r.ivl >= KNOWN_DAYS) known++; else learn++;
    if (r.due <= t) due++;
  }
  const total = known + learn + fresh;
  return { total, known, learn, fresh, due, newToday: Math.min(fresh, newLeftToday()) };
}

/** Study queue: everything due (most overdue first), then new cards in book/chapter order up to today's limit. */
export function buildQueue(scope) {
  const st = getState();
  const t = today();
  const cards = getCards(scope);
  const due = cards
    .filter((c) => st.cards[c.id] && st.cards[c.id].due <= t)
    .sort((a, b) => st.cards[a.id].due - st.cards[b.id].due);
  let fresh = cards.filter((c) => !st.cards[c.id]);
  if (!scope.book) {
    // Across all books, take new cards from each book in turn so no subject waits for another.
    const lanes = getBooks().map((b) => fresh.filter((c) => c.book === b.key));
    fresh = [];
    for (let i = 0; lanes.some((l) => i < l.length); i++) lanes.forEach((l) => { if (l[i]) fresh.push(l[i]); });
  }
  return [...due, ...fresh.slice(0, newLeftToday())];
}

/** Put cards back into today's review pile (used for quiz misses). */
export function sendToReview(ids) {
  const st = getState();
  const t = today();
  ids.forEach((id) => {
    const r = st.cards[id];
    st.cards[id] = r
      ? { ...r, ivl: 0, due: t, lapses: r.lapses + 1, ease: Math.max(1.3, r.ease - 0.2), t: Date.now() }
      : { ivl: 0, ease: 2.5, reps: 0, lapses: 0, due: t, last: t, t: Date.now() };
  });
  save();
}

export function forecast(days = 7) {
  const st = getState();
  const t = today();
  const out = Array.from({ length: days }, () => 0);
  Object.values(st.cards).forEach((r) => {
    const d = Math.max(0, r.due - t);
    if (d < days) out[d]++;
  });
  return out;
}
