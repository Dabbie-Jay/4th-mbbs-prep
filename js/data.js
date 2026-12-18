// Loads every deck listed in data/index.json and offers lookups by book and chapter/topic.
// To add a subject or book: put its JSON file in data/ and list it in data/index.json.

// Every data request goes through here. If the service worker had to answer from its offline copy
// (server not reachable), show a clear banner so old data is never mistaken for the latest.
function markStale() {
  if (typeof document === "undefined" || document.getElementById("stale-banner")) return;
  const b = document.createElement("div");
  b.id = "stale-banner";
  b.setAttribute("role", "alert");
  b.style.cssText = "position:sticky;top:0;z-index:50;background:#b45309;color:#fff;padding:8px 14px;font:600 14px system-ui,sans-serif;text-align:center";
  b.textContent = "Offline copy: the server is not running, so you may be seeing OLD questions. Start serve.ps1, then reload.";
  document.body.prepend(b);
}
async function getData(url) {
  const res = await fetch(url);
  if (res.headers.get("X-From-Cache")) markStale();
  return res;
}

let subjects = [];   // [{ key, name, past, books: [key, ...] }]
let order = [];      // book keys in display order
let books = {};      // key -> book doc (+ subject, colours, unit)
let allCards = [];
let byId = new Map();

export async function loadData() {
  const idxRes = await getData("data/index.json");
  if (!idxRes.ok) throw new Error(`Could not load data/index.json (${idxRes.status})`);
  const index = await idxRes.json();
  const entries = index.subjects.flatMap((s) => s.books.map((b) => ({ ...b, subject: s.name })));

  const docs = await Promise.all(
    entries.map(async (e) => {
      const res = await getData(e.file);
      if (!res.ok) throw new Error(`Could not load ${e.file} (${res.status})`);
      const doc = await res.json();
      return { ...doc, key: e.key, subject: e.subject, colors: e.colors, unit: doc.unit || "Chapter" };
    })
  );

  subjects = index.subjects.map((s) => ({ key: s.key, name: s.name, past: s.past, books: s.books.map((b) => b.key) }));
  order = entries.map((e) => e.key);
  books = {};
  allCards = [];
  docs.forEach((doc) => {
    books[doc.key] = doc;
    doc.cards.forEach((c) => {
      c.book = doc.key;
      allCards.push(c);
    });
  });
  byId = new Map(allCards.map((c) => [c.id, c]));
  injectColours(docs);
}

// Each book's accent colour comes from the index, so a new book needs no CSS changes.
function injectColours(docs) {
  const light = [], darkSys = [], darkForced = [];
  docs.forEach((d) => {
    const c = d.colors || {};
    const sel = `[data-book="${d.key}"]`;
    if (c.light) light.push(`${sel}{--accent:${c.light};--accent-soft:${c.lightSoft || "var(--surface-2)"}}`);
    if (c.dark) {
      const decl = `{--accent:${c.dark};--accent-soft:${c.darkSoft || "var(--surface-2)"}}`;
      darkSys.push(`:root:not([data-theme="light"]) ${sel}${decl}`);
      darkForced.push(`:root[data-theme="dark"] ${sel}${decl}`);
    }
  });
  let el = document.getElementById("book-colours");
  if (!el) {
    el = document.createElement("style");
    el.id = "book-colours";
    document.head.appendChild(el);
  }
  el.textContent = `${light.join("\n")}\n@media (prefers-color-scheme: dark){${darkSys.join("\n")}}\n${darkForced.join("\n")}`;
}

export const getBook = (key) => books[key];
export const getBooks = () => order.map((k) => books[k]);
export const getSubjects = () => subjects.map((s) => ({ ...s, books: s.books.map((k) => books[k]) }));
export const getSubject = (key) => getSubjects().find((s) => s.key === key);
export const getCard = (id) => byId.get(id);
export const totalCards = () => allCards.length;

/** "Chapter" or "Topic", as the book's file says. */
export const unitName = (key) => books[key]?.unit || "Chapter";
export const unitShort = (key) => (unitName(key) === "Chapter" ? "Ch" : unitName(key));

export function chapterTitle(book, n) {
  const ch = books[book]?.chapters.find((c) => c.n === n);
  return ch ? ch.title : `${unitName(book)} ${n}`;
}

/** scope: { book?: key, ch?: number } — missing fields mean "all". */
export function getCards(scope = {}) {
  return allCards.filter((c) => (!scope.book || c.book === scope.book) && (!scope.ch || c.c === scope.ch));
}

export function scopeLabel(scope = {}) {
  if (!scope.book) return "Everything";
  const b = books[scope.book].title;
  return scope.ch ? `${b} · ${unitShort(scope.book)} ${scope.ch}: ${chapterTitle(scope.book, scope.ch)}` : b;
}

/* ---------- MCQ banks (loaded on first use) ---------- */
// Each book in data/index.json may name an "mcq" file: {"questions":[{id,c,stem,options[5],answer,explanation}]}
let mcqs = null;

export async function loadMcqs() {
  if (mcqs) return mcqs;
  const index = await (await getData("data/index.json")).json();
  const entries = index.subjects.flatMap((s) => s.books).filter((b) => b.mcq);
  const banks = await Promise.all(entries.map(async (e) => {
    const res = await getData(e.mcq);
    if (!res.ok) return [];
    const doc = await res.json();
    return doc.questions.map((q) => ({ ...q, book: e.key }));
  }));
  mcqs = banks.flat();
  return mcqs;
}

/** Call after loadMcqs(). scope: { book?, ch? } */
export function getMcqs(scope = {}) {
  return (mcqs || []).filter((q) => (!scope.book || q.book === scope.book) && (!scope.ch || q.c === scope.ch));
}

/* ---------- Past questions (loaded on first use, one file per subject) ---------- */
// data/past/<subject>.json: { "mcq": [...], "essay": [...], "osce": [...] }
const pastCache = {};

export async function loadPast(subjectKey) {
  if (pastCache[subjectKey]) return pastCache[subjectKey];
  const s = subjects.find((x) => x.key === subjectKey);
  const empty = { mcq: [], essay: [], osce: [] };
  if (!s || !s.past) return (pastCache[subjectKey] = empty);
  const res = await getData(s.past);
  if (res.status === 404) return (pastCache[subjectKey] = empty);
  if (!res.ok) throw new Error(`Could not load ${s.past} (${res.status})`);
  const doc = await res.json();
  return (pastCache[subjectKey] = { mcq: doc.mcq || [], essay: doc.essay || [], osce: doc.osce || [] });
}
