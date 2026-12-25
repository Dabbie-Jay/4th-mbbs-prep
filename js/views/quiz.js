// Quiz / exam mode: pick a scope, length and optional time limit; self-grade; review misses.
import { getCards, getSubjects, getBook, scopeLabel, unitName, unitShort } from "../data.js";
import { sendToReview } from "../srs.js";
import { logEntry, save } from "../store.js";
import { paintIcons } from "../icons.js";
import { esc, scopeFrom, shuffle, fmtDuration, isTyping, toast } from "../ui.js";
import { cardHTML } from "./study.js";
import { quizTabs } from "./mcq.js";
import { savedTest } from "../mcqRunner.js";
import { saveRun, clearRun, closeRun, onScreen, confirmQuit, onPageHide } from "../session.js";

const LENGTHS = [10, 20, 40, 0];   // 0 = every card in scope
const TIMERS = [0, 5, 10, 20];     // minutes, 0 = untimed

export function quiz(el, params) {
  const cfg = { scope: scopeFrom(params), len: 20, mins: 0 };
  let run = null;       // { cards, idx, revealed, results: [{card, ok}], start, deadline }
  let tick = null;

  const stopTimer = () => { clearInterval(tick); tick = null; };

  function persist() {
    if (!run) return;
    saveRun("quiz", "#/quiz", {
      start: run.start, deadline: run.deadline,
      sum: {
        type: "cards", scope: scopeLabel(cfg.scope), counted: run.results.length, total: run.results.length,
        correct: run.results.filter((r) => r.ok).length,
      },
      ids: run.cards.map((c) => c.id), idx: run.idx, revealed: run.revealed,
      results: run.results.map((r) => ({ id: r.card.id, ok: r.ok })), scope: cfg.scope, mins: cfg.mins,
      used: Date.now() - run.start, left: run.deadline ? Math.max(0, run.deadline - Date.now()) : 0,
    });
  }

  function restore(s) {
    cfg.scope = s.scope; cfg.mins = s.mins;
    const byId = new Map(s.questions.map((c) => [c.id, c]));
    run = {
      cards: s.questions, idx: s.idx, revealed: s.revealed,
      results: s.results.map((r) => ({ card: byId.get(r.id), ok: r.ok })),
      start: s.mins && s.start ? s.start : Date.now() - s.used,
      deadline: s.mins ? s.deadline ?? Date.now() + s.left : 0,
    };
    if (s.done) return showResults(s.secs);
    if (run.deadline && run.deadline <= Date.now()) return finish();
    if (run.deadline) tick = setInterval(updateClock, 1000);
    renderQ();
  }

  function setup() {
    stopTimer();
    run = null;
    const s = cfg.scope;
    const book = s.book ? getBook(s.book) : null;
    const pool = getCards(s).length;
    el.dataset.book = s.book || "";
    el.innerHTML = `
      ${quizTabs("cards", s)}
      <div class="pagehead"><div>
        <div class="eyebrow">Flashcard quiz</div><h1>Test yourself</h1>
        <p class="lede">Flashcard questions in random order. Reveal the answer and mark yourself. For questions the app marks, use MCQ exam. Quizzes don't change your study schedule unless you send misses back for review.</p>
      </div></div>
      <div class="panel form">
        <div class="field">
          <label for="qBook">Book</label>
          <select id="qBook">
            <option value="">Everything</option>
            ${getSubjects().map((sub) => `<optgroup label="${esc(sub.name)}">${sub.books.map((b) => `<option value="${b.key}" ${s.book === b.key ? "selected" : ""}>${esc(b.title)}</option>`).join("")}</optgroup>`).join("")}
          </select>
        </div>
        <div class="field">
          <label for="qCh">${book ? unitName(book.key) : "Chapter or topic"}</label>
          <select id="qCh" ${book ? "" : "disabled"}>
            <option value="">All ${book ? unitName(book.key).toLowerCase() + "s" : "chapters and topics"}</option>
            ${book ? book.chapters.map((c) => `<option value="${c.n}" ${s.ch === c.n ? "selected" : ""}>${c.n}. ${esc(c.title)}</option>`).join("") : ""}
          </select>
        </div>
        <div class="field">
          <span class="label" id="lenL">Number of questions</span>
          <div class="chips" role="group" aria-labelledby="lenL">
            ${LENGTHS.map((n) => `<button type="button" class="chip" data-len="${n}" aria-pressed="${cfg.len === n}">${n || `All ${pool}`}</button>`).join("")}
          </div>
        </div>
        <div class="field">
          <span class="label" id="timL">Time limit</span>
          <div class="chips" role="group" aria-labelledby="timL">
            ${TIMERS.map((m) => `<button type="button" class="chip" data-mins="${m}" aria-pressed="${cfg.mins === m}">${m ? `${m} min` : "Off"}</button>`).join("")}
          </div>
        </div>
        <div class="row">
          <button class="btn primary big" type="button" id="go"><span class="i" data-i="play"></span>Start quiz · ${Math.min(cfg.len || pool, pool)} questions</button>
        </div>
      </div>`;
    paintIcons(el);
  }

  function start(cards) {
    run = { cards, idx: 0, revealed: false, results: [], start: Date.now(), deadline: cfg.mins ? Date.now() + cfg.mins * 60000 : 0 };
    if (run.deadline) tick = setInterval(updateClock, 1000);
    renderQ();
  }

  function remaining() { return Math.max(0, Math.round((run.deadline - Date.now()) / 1000)); }

  function updateClock() {
    if (!run) return stopTimer();
    if (run.deadline <= Date.now()) { toast("Time's up"); return finish(); }
    const c = el.querySelector("#clock");
    if (c) c.textContent = fmtDuration(remaining());
  }

  function renderQ() {
    const card = run.cards[run.idx];
    const right = run.results.filter((r) => r.ok).length;
    el.dataset.book = card.book;
    el.innerHTML = `
      <div class="pagehead">
        <div><div class="eyebrow">Quiz · ${esc(scopeLabel(cfg.scope))}</div><h2>Question ${run.idx + 1} of ${run.cards.length}</h2></div>
        <div class="row">
          ${run.deadline ? `<span class="pill learn num" aria-live="off"><span id="clock">${fmtDuration(remaining())}</span> left</span>` : ""}
          <button class="btn" type="button" id="quit">Quit</button>
          <button class="btn" type="button" id="end">End quiz</button>
        </div>
      </div>
      <div class="studybar"><span>${right} correct</span><div class="bar"><i style="width:${(run.idx / run.cards.length) * 100}%"></i></div><span>${run.results.length - right} missed</span></div>
      ${cardHTML(card, run.revealed, null)}
      ${run.revealed
        ? `<div class="duo"><button class="btn miss" type="button" data-ok="0"><span class="i" data-i="x"></span>Missed it</button><button class="btn hit" type="button" data-ok="1"><span class="i" data-i="check"></span>Got it</button></div>`
        : `<button class="btn primary big reveal" type="button" id="reveal"><span class="i" data-i="eye"></span>Show answer</button>`}
      <div class="keys"><kbd>Space</kbd> reveal · <kbd>1</kbd> missed · <kbd>2</kbd> got it</div>`;
    paintIcons(el);
    persist();
  }

  function reveal() { if (run && !run.revealed) { run.revealed = true; renderQ(); el.querySelector(".hit")?.focus({ preventScroll: true }); } }

  function mark(ok) {
    if (!run || !run.revealed) return;
    run.results.push({ card: run.cards[run.idx], ok });
    logEntry().quiz += 1;
    save();
    run.idx++;
    run.revealed = false;
    if (run.idx >= run.cards.length) return finish();
    renderQ();
    el.querySelector("#card")?.focus({ preventScroll: true });
  }

  function finish() {
    stopTimer();
    if (!run) return;
    persist();
    showResults(closeRun("quiz").secs);
  }

  function showResults(secs) {
    const timedOut = run.deadline && run.deadline <= Date.now() && run.results.length < run.cards.length;
    const total = run.results.length;
    const right = run.results.filter((r) => r.ok).length;
    const skipped = run.cards.length - total;
    const missed = run.results.filter((r) => !r.ok).map((r) => r.card);
    const pct = total ? Math.round((right / total) * 100) : 0;
    run = null;
    el.dataset.book = cfg.scope.book || "";
    el.innerHTML = `
      ${quizTabs("cards", cfg.scope)}
      <div class="panel done">
        <div class="eyebrow">${timedOut ? "Time's up · " : ""}Quiz · ${esc(scopeLabel(cfg.scope))}</div>
        <div class="bigscore" style="margin-top:12px">${pct}%</div>
        <p class="muted" style="margin-top:8px">${right} of ${total} correct · ${fmtDuration(secs)}${skipped ? ` · ${skipped} not reached` : ""}</p>
        <div class="row">
          ${missed.length ? `<button class="btn primary" type="button" id="toReview"><span class="i" data-i="layers"></span>Add ${missed.length} missed to today's study</button>` : ""}
          ${missed.length ? `<button class="btn" type="button" id="retry"><span class="i" data-i="rotate"></span>Retry missed</button>` : ""}
          <button class="btn" type="button" id="again"><span class="i" data-i="timer"></span>New quiz</button>
        </div>
      </div>
      ${missed.length ? `<section class="section"><h2>Missed questions</h2><div class="results">
        ${missed.map((c) => `<details class="result" data-book="${c.book}"><summary><span class="tag">${esc(getBook(c.book).title)} · ${unitShort(c.book)} ${c.c}</span><span class="q">${esc(c.q)}</span></summary><p class="a">${esc(c.a)}</p></details>`).join("")}
      </div></section>` : ""}`;
    paintIcons(el);
    el._missed = missed;
  }

  el.onchange = (e) => {
    if (e.target.id === "qBook") { cfg.scope = e.target.value ? { book: e.target.value } : {}; setup(); }
    if (e.target.id === "qCh") { const n = parseInt(e.target.value, 10); cfg.scope = n ? { ...cfg.scope, ch: n } : { book: cfg.scope.book }; setup(); }
  };
  el.onclick = (e) => {
    const t = e.target.closest("button, #card");
    if (!t) return;
    if (t.dataset.len !== undefined) { cfg.len = +t.dataset.len; return setup(); }
    if (t.dataset.mins !== undefined) { cfg.mins = +t.dataset.mins; return setup(); }
    if (t.id === "go") { const pool = shuffle(getCards(cfg.scope)); return start(cfg.len ? pool.slice(0, cfg.len) : pool); }
    if (t.id === "reveal" || t.id === "card") return reveal();
    if (t.dataset.ok !== undefined) return mark(t.dataset.ok === "1");
    if (t.id === "end") return finish();
    if (t.id === "quit") { if (confirmQuit()) { clearRun("quiz"); setup(); } return; }
    if (t.id === "again") { clearRun("quiz"); return setup(); }
    if (t.id === "retry") return start(shuffle(el._missed));
    if (t.id === "toReview") {
      sendToReview(el._missed.map((c) => c.id));
      t.disabled = true;
      t.lastChild.textContent = "Added to today's study";
      const n = el._missed.length;
      toast(`${n} card${n === 1 ? "" : "s"} will come up in your next study session`);
    }
  };
  const onKey = (e) => {
    if (!run || isTyping(e)) return;
    if (e.key === " " || e.key === "Enter") {
      if (e.target.closest("button, a, select")) return;
      e.preventDefault(); reveal();
    } else if (e.key === "1") mark(false);
    else if (e.key === "2") mark(true);
  };
  document.addEventListener("keydown", onKey);
  const offHide = onPageHide(persist);
  onScreen.add("quiz");
  const saved = savedTest("quiz", getCards({}));
  if (saved) restore(saved);
  else setup();
  return () => { persist(); offHide(); onScreen.delete("quiz"); stopTimer(); document.removeEventListener("keydown", onKey); };
}
