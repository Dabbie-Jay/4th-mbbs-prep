// MCQ exam bank: clinical single-best-answer questions per chapter/topic, marked by the app.
import { getSubjects, getBook, scopeLabel, unitName, unitShort, loadMcqs, getMcqs } from "../data.js";
import { getState } from "../store.js";
import { paintIcons } from "../icons.js";
import { esc, scopeFrom, scopeQuery, shuffle } from "../ui.js";
import { runMcq, savedTest } from "../mcqRunner.js";

const LENGTHS = [10, 20, 40, 0];      // 0 = all matching
const TIMERS = [0, 10, 20, 30, 60];   // minutes
const FILTERS = [
  { key: "all", label: "All questions" },
  { key: "unseen", label: "Not attempted" },
  { key: "wrong", label: "Got wrong last time" },
];

export function quizTabs(active, scope) {
  const q = scopeQuery(scope);
  return `<nav class="tabs" aria-label="Quiz type">
    <a href="#/quiz${q}" ${active === "cards" ? 'aria-current="page"' : ""}>Flashcard quiz</a>
    <a href="#/mcq${q}" ${active === "mcq" ? 'aria-current="page"' : ""}>MCQ exam</a>
  </nav>`;
}

/** Shared filter: all / not attempted / got wrong last time. */
export function filterSeen(list, filter) {
  const st = getState().mcq;
  return list.filter((q) =>
    filter === "unseen" ? !st[q.id] : filter === "wrong" ? st[q.id] && !st[q.id].lastRight : true);
}

export function mcq(el, params) {
  const cfg = { scope: scopeFrom(params), len: 20, mins: 0, filter: "all", mode: "practice" };
  let stopRun = null;
  let alive = true;

  const pool = () => filterSeen(getMcqs(cfg.scope), cfg.filter);

  function setup() {
    if (stopRun) { stopRun(); stopRun = null; }
    const s = cfg.scope;
    const book = s.book ? getBook(s.book) : null;
    const available = pool().length;
    const n = Math.min(cfg.len || available, available);
    el.dataset.book = s.book || "";
    el.innerHTML = `
      ${quizTabs("mcq", s)}
      <div class="pagehead"><div>
        <div class="eyebrow">MCQ exam</div><h1>Clinical MCQs</h1>
        <p class="lede">Single best answer questions built around clinical scenarios. Pick one option per question and the app marks it.</p>
      </div></div>
      <div class="panel form">
        <div class="field">
          <label for="qBook">Subject</label>
          <select id="qBook">
            <option value="">Everything</option>
            ${getSubjects().map((sub) => `<optgroup label="${esc(sub.name)}">${sub.books.map((b) => `<option value="${b.key}" ${s.book === b.key ? "selected" : ""}>${esc(b.title)}</option>`).join("")}</optgroup>`).join("")}
          </select>
        </div>
        <div class="field">
          <label for="qCh">${book ? unitName(book.key) : "Chapter or topic"}</label>
          <select id="qCh" ${book ? "" : "disabled"}>
            <option value="">All ${book ? unitName(book.key).toLowerCase() + "s" : "chapters and topics"}</option>
            ${book ? book.chapters.map((c) => `<option value="${c.n}" ${s.ch === c.n ? "selected" : ""}>${c.n}. ${esc(c.title)} (${getMcqs({ book: book.key, ch: c.n }).length})</option>`).join("") : ""}
          </select>
        </div>
        ${setupChips(cfg, available)}
        <div class="row">
          <button class="btn primary big" type="button" id="go" ${n ? "" : "disabled"}><span class="i" data-i="play"></span>${n ? `Start · ${n} question${n === 1 ? "" : "s"}` : "No questions match"}</button>
        </div>
      </div>`;
    paintIcons(el);
    el.onchange = (e) => {
      if (e.target.id === "qBook") { cfg.scope = e.target.value ? { book: e.target.value } : {}; setup(); }
      if (e.target.id === "qCh") { const v = parseInt(e.target.value, 10); cfg.scope = v ? { ...cfg.scope, ch: v } : { book: cfg.scope.book }; setup(); }
    };
    el.onclick = (e) => {
      const t = e.target.closest("button");
      if (!t) return;
      if (applyChip(cfg, t)) return setup();
      if (t.id === "go") {
        const p = shuffle(pool());
        begin({ questions: cfg.len ? p.slice(0, cfg.len) : p, mode: cfg.mode, mins: cfg.mins, label: scopeLabel(cfg.scope) });
      }
    };
  }

  function begin(run) {
    stopRun = runMcq(el, {
      ...run,
      key: "mcq", hash: "#/mcq", meta: { scope: cfg.scope },
      tabs: quizTabs("mcq", cfg.scope),
      tagFor: (q) => `${esc(getBook(q.book).title)} · ${unitShort(q.book)} ${q.c}`,
      onNew: setup,
    });
  }

  el.innerHTML = `${quizTabs("mcq", cfg.scope)}<p class="loading">Loading questions…</p>`;
  loadMcqs()
    .then(() => {
      if (!alive) return;
      const saved = savedTest("mcq", getMcqs({}));
      if (!saved) return setup();
      cfg.scope = saved.meta.scope || {};
      begin({ ...saved.meta, resume: saved });
    })
    .catch(() => { if (alive) el.innerHTML = `${quizTabs("mcq", cfg.scope)}<p class="loading">The MCQ bank couldn't load. Check your connection and try again.</p>`; });

  return () => { alive = false; if (stopRun) stopRun(); };
}

/** Mode / filter / length / timer chip groups shared with Past Questions. */
export function setupChips(cfg, available, { noLength = false } = {}) {
  return `
    <div class="field">
      <span class="label" id="modeL">Mode</span>
      <div class="chips" role="group" aria-labelledby="modeL">
        <button type="button" class="chip" data-mode="practice" aria-pressed="${cfg.mode === "practice"}">Practice: see the answer after each question</button>
        <button type="button" class="chip" data-mode="exam" aria-pressed="${cfg.mode === "exam"}">Exam: marked at the end</button>
      </div>
    </div>
    <div class="field">
      <span class="label" id="filL">Which questions</span>
      <div class="chips" role="group" aria-labelledby="filL">
        ${FILTERS.map((f) => `<button type="button" class="chip" data-filter="${f.key}" aria-pressed="${cfg.filter === f.key}">${f.label}</button>`).join("")}
      </div>
    </div>
    ${noLength ? "" : `<div class="field">
      <span class="label" id="lenL">Number of questions</span>
      <div class="chips" role="group" aria-labelledby="lenL">
        ${LENGTHS.map((x) => `<button type="button" class="chip" data-len="${x}" aria-pressed="${cfg.len === x}">${x || `All ${available}`}</button>`).join("")}
      </div>
    </div>`}
    <div class="field">
      <span class="label" id="timL">Time limit</span>
      <div class="chips" role="group" aria-labelledby="timL">
        ${TIMERS.map((m) => `<button type="button" class="chip" data-mins="${m}" aria-pressed="${cfg.mins === m}">${m ? `${m} min` : "Off"}</button>`).join("")}
      </div>
    </div>`;
}

/** Applies a clicked setup chip to cfg; returns true if it was one. */
export function applyChip(cfg, t) {
  if (t.dataset.len !== undefined) { cfg.len = +t.dataset.len; return true; }
  if (t.dataset.mins !== undefined) { cfg.mins = +t.dataset.mins; return true; }
  if (t.dataset.filter) { cfg.filter = t.dataset.filter; return true; }
  if (t.dataset.mode) { cfg.mode = t.dataset.mode; return true; }
  return false;
}
