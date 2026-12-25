// Shared MCQ engine used by the MCQ exam bank and by Past Questions.
// Two question formats:
//   sba  — single best answer: { stem, options[], answer }                    1 mark
//   mtf  — multiple true/false: { stem, statements:[{text, answer:bool, why}] } 1 mark per statement,
//          minus ½ per wrong statement when negative marking is on (UNTH style)
// Practice mode shows the answer after each question; exam mode marks everything at the end.
import { getState } from "./store.js";
import { paintIcons } from "./icons.js";
import { esc, shuffle, fmtDuration, isTyping, toast } from "./ui.js";
import { loadRun, saveRun, clearRun, closeRun, onScreen, confirmQuit, onPageHide } from "./session.js";

export const LETTERS = ["A", "B", "C", "D", "E", "F"];
const isMtf = (q) => q.format === "mtf";

/**
 * Options that point at other options ("A and B above", "All of the above", "None of these") only make
 * sense in their printed order, so those questions are never shuffled. A question can also set fixedOrder: true.
 */
const LETTER_REF = /^\s*((both|only)\s+)?[A-Ea-e](\s*(,|and|&)\s*[A-Ea-e])+(\s+(above|only|are correct|is correct))?\s*\.?\s*$/;
const WORD_REF = /\b(all|none|both|neither|any)\s+(of\s+)?(the\s+|these\s+|them\s+)?(above|these|them)\b|\bnone of the (above|these)\b|\ball the above\b/i;
export const keepsOrder = (q) => !!q.fixedOrder || (q.options || []).some((o) => LETTER_REF.test(String(o)) || WORD_REF.test(String(o)));

/** Renders an optional image: q.image = { src, caption } or a string path. */
export function figureHTML(img) {
  if (!img) return "";
  const src = typeof img === "string" ? img : img.src;
  const cap = typeof img === "string" ? "" : img.caption || "";
  return `<figure class="qimg"><a href="${esc(src)}" target="_blank" rel="noopener"><img src="${esc(src)}" alt="${esc(cap || "Question image")}" loading="lazy"></a>${cap ? `<figcaption>${esc(cap)}</figcaption>` : ""}</figure>`;
}

const fmtMarks = (x) => (Math.round(x * 10) / 10).toString();

/** Marks for one question. pick: number (sba) or array of booleans/undefined (mtf). */
export function scoreQ(q, pick, negative) {
  if (!isMtf(q)) return { got: pick === q.answer ? 1 : 0, max: 1, allRight: pick === q.answer, answered: pick !== undefined };
  let got = 0, allRight = true, answered = false;
  q.statements.forEach((s, i) => {
    const p = pick ? pick[i] : undefined;
    if (p === undefined) { allRight = false; return; }
    answered = true;
    if (p === s.answer) got += 1; else { allRight = false; if (negative) got -= 0.5; }
  });
  return { got, max: q.statements.length, allRight, answered };
}

/** The unfinished test saved under key, with its questions looked up in bank; null if there isn't one. */
export function savedTest(key, bank) {
  const s = loadRun(key);
  if (!s) return null;
  const byId = new Map(bank.map((q) => [q.id ?? q.title, q]));
  if (!s.ids.every((id) => byId.has(id))) { clearRun(key); return null; } // the bank has changed
  return { ...s, questions: s.ids.map((id) => byId.get(id)) };
}

/**
 * opts: {
 *   key + hash (where to keep an unfinished run), resume (a savedTest result), meta (extra things to keep),
 *   questions, mode: "practice" | "exam", mins (0 = untimed), negative (bool, true/false questions),
 *   label, tabs (html above results), tagFor(q), bookOf(q), onNew(), recordType
 * }
 * Returns a cleanup function.
 */
export function runMcq(el, opts) {
  const { label, tabs = "", tagFor, onNew, bookOf = (q) => q.book || "", negative = false } = opts;
  let run = null;
  let tick = null;
  let alive = true;
  const stopTimer = () => { clearInterval(tick); tick = null; };

  function start(list, keepOrder) {
    run = {
      qs: list.map((q) => ({ q, order: isMtf(q) || keepOrder === "options" || keepsOrder(q) ? q.options?.map((_, i) => i) : shuffle(q.options.map((_, i) => i)) })),
      idx: 0, picks: [], checked: [], start: Date.now(),
      deadline: opts.mins ? Date.now() + opts.mins * 60000 : 0,
      mode: opts.mode,
    };
    stopTimer();
    if (run.deadline) tick = setInterval(updateClock, 1000);
    renderQ();
  }

  function restore(s) {
    const blank = (x) => (x === null ? undefined : x); // JSON turns "no answer" into null
    run = {
      qs: s.questions.map((q, i) => ({ q, order: s.orders[i] || undefined })),
      idx: s.idx,
      picks: s.picks.map((p) => (Array.isArray(p) ? p.map(blank) : blank(p))),
      checked: s.checked,
      start: opts.mins && s.start ? s.start : Date.now() - s.used,
      deadline: opts.mins ? s.deadline ?? Date.now() + s.left : 0,
      mode: opts.mode,
    };
    if (s.done) return showResults(s.secs, s.timedOut);
    if (run.deadline && run.deadline <= Date.now()) return finish(true);
    if (run.deadline) tick = setInterval(updateClock, 1000);
    renderQ();
  }

  // Practice mode counts only the questions you checked (plus any picked when time ran out);
  // exam mode counts every question.
  function tally(timeUp) {
    const counted = run.qs.map((item, i) => ({ item, pick: run.picks[i], i, sc: scoreQ(item.q, run.picks[i], negative) }))
      .filter((r) => run.mode === "exam" || run.checked[r.i] || (timeUp && r.sc.answered));
    let got = 0, max = 0, right = 0;
    counted.forEach(({ sc }) => { got += sc.got; max += sc.max; if (sc.allRight) right++; });
    return { counted, got, max, right, attempted: counted.filter((r) => r.sc.answered).length };
  }

  function persist(timedOut = !!run?.deadline) {
    if (!run || !opts.key) return;
    const t = tally(timedOut);
    saveRun(opts.key, opts.hash, {
      start: run.start, deadline: run.deadline, timedOut,
      sum: {
        type: opts.recordType || "mcq", scope: label, counted: t.counted.length, total: t.max,
        correct: Math.max(0, Math.round(t.got * 10) / 10), log: t.attempted,
        items: t.counted.filter((r) => r.sc.answered).map((r) => [r.item.q.id, r.sc.allRight]),
      },
      meta: { ...opts.meta, label, negative, mode: run.mode, mins: opts.mins },
      ids: run.qs.map((x) => x.q.id), orders: run.qs.map((x) => x.order || null),
      idx: run.idx, picks: run.picks, checked: run.checked,
      used: Date.now() - run.start, left: run.deadline ? Math.max(0, run.deadline - Date.now()) : 0,
    });
  }

  const remaining = () => Math.max(0, Math.round((run.deadline - Date.now()) / 1000));
  function updateClock() {
    if (!run) return stopTimer();
    if (run.deadline <= Date.now()) { toast("Time's up"); return finish(true); }
    const c = el.querySelector("#clock");
    if (c) c.textContent = fmtDuration(remaining());
  }

  const isAnswered = (i) => {
    const p = run.picks[i];
    return isMtf(run.qs[i].q) ? Array.isArray(p) && p.some((x) => x !== undefined) : p !== undefined;
  };

  function optionClass(item, i, shown) {
    const pick = run.picks[run.idx];
    const orig = item.order[i];
    if (!shown) return pick === orig ? "sel" : "";
    if (orig === item.q.answer) return "right";
    if (pick === orig) return "wrong";
    return "";
  }

  const keyNote = (q) =>
    q.answerSource === "official" ? `<p class="keynote">Answer key: from the past-question document.</p>`
      : q.answerSource === "model" ? `<p class="keynote">Answer key: model answer (no key was supplied with the paper).</p>`
: q.answerSource === "student" ? `<p class="keynote">Answer key: set by you.</p>` : "";

  function sbaBody(item, shown) {
    const q = item.q;
    return `
      <div class="opts" role="radiogroup" aria-label="Options">
        ${item.order.map((orig, i) => `<button type="button" class="opt ${optionClass(item, i, shown)}" data-opt="${orig}" role="radio" aria-checked="${run.picks[run.idx] === orig}" ${shown ? "disabled" : ""}>
          <span class="l">${LETTERS[i]}</span><span>${esc(q.options[orig])}</span></button>`).join("")}
      </div>
      ${shown ? `<div class="explain ${run.picks[run.idx] === q.answer ? "ok" : "no"}">
          <b>${run.picks[run.idx] === q.answer ? "Correct." : `Incorrect. The answer is ${LETTERS[item.order.indexOf(q.answer)]}.`}</b> ${esc(q.explanation || "")}
          ${keyNote(q)}
        </div>` : ""}`;
  }

  function mtfBody(item, shown) {
    const q = item.q;
    const pick = run.picks[run.idx] || [];
    const sc = shown ? scoreQ(q, pick, negative) : null;
    return `
      <p class="muted mtf-help">Mark each statement True or False${negative ? ". Each wrong answer loses ½ mark; leave it blank if unsure" : ""}.</p>
      <ol class="mtf" type="a">
        ${q.statements.map((s, i) => {
          const p = pick[i];
          const state = shown ? (p === undefined ? "blank" : p === s.answer ? "right" : "wrong") : "";
          return `<li class="mtf-row ${state}">
            <span class="mtf-text">${esc(s.text)}</span>
            <span class="tf" role="group" aria-label="Statement ${LETTERS[i].toLowerCase()}">
              <button type="button" class="tfbtn ${p === true ? "on" : ""} ${shown && s.answer === true ? "key" : ""}" data-tf="${i}" data-val="1" aria-pressed="${p === true}" ${shown ? "disabled" : ""}>T</button>
              <button type="button" class="tfbtn ${p === false ? "on" : ""} ${shown && s.answer === false ? "key" : ""}" data-tf="${i}" data-val="0" aria-pressed="${p === false}" ${shown ? "disabled" : ""}>F</button>
            </span>
            ${shown ? `<span class="mtf-why"><b>${s.answer ? "True" : "False"}.</b> ${esc(s.why || "")}</span>` : ""}
          </li>`;
        }).join("")}
      </ol>
      ${shown ? `<div class="explain ${sc.allRight ? "ok" : "no"}"><b>${fmtMarks(sc.got)} / ${sc.max} marks.</b> ${esc(q.explanation || "")}${keyNote(q)}</div>` : ""}`;
  }

  function renderQ() {
    const item = run.qs[run.idx];
    const q = item.q;
    const shown = run.mode === "practice" && run.checked[run.idx];
    const answered = run.qs.filter((_, i) => isAnswered(i)).length;
    const last = run.idx === run.qs.length - 1;
    el.dataset.book = bookOf(q);
    el.innerHTML = `
      <div class="pagehead">
        <div><div class="eyebrow">${run.mode === "exam" ? "Exam" : "Practice"} · ${esc(label)}</div><h2>Question ${run.idx + 1} of ${run.qs.length}</h2></div>
        <div class="row">
          ${run.deadline ? `<span class="pill learn num"><span id="clock">${fmtDuration(remaining())}</span> left</span>` : ""}
          <button class="btn" type="button" id="quit">Quit</button>
          <button class="btn" type="button" id="end">${run.mode === "exam" ? "Submit" : "End"}</button>
        </div>
      </div>
      <div class="studybar"><span>${answered} answered</span><div class="bar"><i style="width:${(answered / run.qs.length) * 100}%"></i></div><span>${run.qs.length - answered} left</span></div>
      <article class="panel mcq">
        <div class="tag">${tagFor(q)}${isMtf(q) ? ` · <span class="pill new">True / false</span>` : ""}</div>
        <p class="stem">${esc(q.stem)}</p>
        ${figureHTML(q.image)}
        ${isMtf(q) ? mtfBody(item, shown) : sbaBody(item, shown)}
      </article>
      <div class="navrow">
        <button class="btn" type="button" id="prev" ${run.idx === 0 ? "disabled" : ""} aria-label="Previous question"><span class="i" data-i="chevron-left"></span></button>
        ${run.mode === "practice" && !shown
          ? `<button class="btn primary" type="button" id="check" ${isAnswered(run.idx) ? "" : "disabled"}>Check answer</button>`
          : `<button class="btn primary" type="button" id="next">${last ? (run.mode === "exam" ? "Submit exam" : "See results") : "Next question"}</button>`}
        <button class="btn" type="button" id="skip" ${last ? "disabled" : ""} aria-label="Next question"><span class="i" data-i="chevron-right"></span></button>
      </div>
      ${run.mode === "exam" ? `<div class="qnav" aria-label="Jump to question">${run.qs.map((_, i) => `<button type="button" data-jump="${i}" class="${isAnswered(i) ? "done" : ""} ${i === run.idx ? "cur" : ""}" aria-label="Question ${i + 1}${isAnswered(i) ? ", answered" : ""}">${i + 1}</button>`).join("")}</div>` : ""}
      <div class="keys">${isMtf(q) ? "Click T or F for each statement" : "<kbd>A</kbd>–<kbd>E</kbd> choose"} · <kbd>Enter</kbd> ${run.mode === "practice" ? "check / next" : "next"} · <kbd>←</kbd> <kbd>→</kbd> move</div>`;
    paintIcons(el);
    persist();
  }

  function pick(orig) {
    if (!run || (run.mode === "practice" && run.checked[run.idx])) return;
    run.picks[run.idx] = orig;
    renderQ();
  }
  function pickTF(i, val) {
    if (!run || (run.mode === "practice" && run.checked[run.idx])) return;
    const arr = (run.picks[run.idx] || []).slice();
    arr[i] = arr[i] === val ? undefined : val; // clicking the same answer again clears it
    run.picks[run.idx] = arr;
    renderQ();
  }
  function check() {
    if (!run || !isAnswered(run.idx) || run.checked[run.idx]) return;
    run.checked[run.idx] = true;
    renderQ();
  }
  function go(i) {
    if (!run) return;
    if (i >= run.qs.length) return finish();
    run.idx = Math.max(0, i);
    renderQ();
    window.scrollTo({ top: 0 });
  }
  function confirmBlank() {
    if (run.mode !== "exam") return true;
    const blank = run.qs.length - run.qs.filter((_, i) => isAnswered(i)).length;
    return !blank || confirm(`${blank} question${blank === 1 ? " is" : "s are"} unanswered. Submit anyway?`);
  }
  function next() {
    if (run.mode === "practice" && !run.checked[run.idx]) return check();
    if (run.idx === run.qs.length - 1) return confirmBlank() && finish();
    go(run.idx + 1);
  }

  function reviewBody(q, pick) {
    if (isMtf(q)) {
      return `<ol class="mtf review" type="a">${q.statements.map((s, i) => {
        const p = pick ? pick[i] : undefined;
        const state = p === undefined ? "blank" : p === s.answer ? "right" : "wrong";
        return `<li class="mtf-row ${state}"><span class="mtf-text">${esc(s.text)}</span>
          <span class="mtf-why">You: ${p === undefined ? "blank" : p ? "True" : "False"} · Answer: <b>${s.answer ? "True" : "False"}</b>. ${esc(s.why || "")}</span></li>`;
      }).join("")}</ol>${q.explanation ? `<p>${esc(q.explanation)}</p>` : ""}${keyNote(q)}`;
    }
    const ok = pick === q.answer;
    return `${pick !== undefined && !ok ? `<p class="yours">Your answer: ${esc(q.options[pick])}</p>` : ""}
      <p class="correct">Correct answer: ${esc(q.options[q.answer])}</p>
      <p>${esc(q.explanation || "")}</p>${keyNote(q)}`;
  }

  function finish(timeUp = false) {
    stopTimer();
    if (!run || !alive) return;
    persist(timeUp);
    showResults(closeRun(opts.key).secs, timeUp);
  }

  function showResults(secs, timedOut) {
    const { counted, got, max, right, attempted } = tally(timedOut);
    const hasMtf = counted.some((r) => isMtf(r.item.q));
    const pct = max ? Math.max(0, Math.round((got / max) * 100)) : 0;
    const wrong = counted.filter((r) => !r.sc.allRight).map((r) => r.item.q);
    const done = run;
    run = null;
    el.dataset.book = "";
    el.innerHTML = `
      ${tabs}
      <div class="panel done">
        <div class="eyebrow">${timedOut ? "Time's up · " : ""}${done.mode === "exam" ? "Exam" : "Practice"} · ${esc(label)}</div>
        <div class="bigscore" style="margin-top:12px">${pct}%</div>
        <p class="muted" style="margin-top:8px">${hasMtf ? `${fmtMarks(got)} of ${max} marks${negative ? " (with negative marking)" : ""}` : `${right} of ${counted.length} correct`} · ${fmtDuration(secs)}${counted.length - attempted ? ` · ${counted.length - attempted} unanswered` : ""}${done.qs.length - counted.length ? ` · ${done.qs.length - counted.length} not reached` : ""}</p>
        <div class="row">
          ${wrong.length ? `<button class="btn primary" type="button" id="retry"><span class="i" data-i="rotate"></span>Retry the ${wrong.length} I didn't get fully right</button>` : ""}
          <button class="btn" type="button" id="again"><span class="i" data-i="timer"></span>New exam</button>
        </div>
      </div>
      ${counted.length ? `<section class="section">
        <div class="pagehead" style="margin-bottom:12px"><h2>Review</h2>
          <div class="chips"><button class="chip" type="button" id="onlyWrong" aria-pressed="false">Only the ones I got wrong</button></div></div>
        <div class="results" id="review">
          ${counted.map(({ item, pick, sc }, i) => {
            const q = item.q;
            const label2 = !sc.answered ? "Unanswered" : sc.allRight ? "Correct" : isMtf(q) ? `${fmtMarks(sc.got)}/${sc.max}` : "Wrong";
            return `<details class="result ${sc.allRight ? "is-right" : "is-wrong"}" data-book="${bookOf(q)}" ${sc.allRight ? "" : "open"}>
              <summary>
                <span class="tag">Q${i + 1} · ${tagFor(q)} <span class="pill ${sc.allRight ? "known" : "learn"}">${label2}</span></span>
                <span class="q">${esc(q.stem)}</span>
              </summary>
              <div class="a">${figureHTML(q.image)}${reviewBody(q, pick)}</div>
            </details>`;
          }).join("")}
        </div></section>` : ""}`;
    paintIcons(el);
    window.scrollTo({ top: 0 });
    el._wrong = wrong;
  }

  const onClick = (e) => {
    const t = e.target.closest("button");
    if (!t) return;
    if (t.dataset.opt !== undefined) return pick(+t.dataset.opt);
    if (t.dataset.tf !== undefined) return pickTF(+t.dataset.tf, t.dataset.val === "1");
    if (t.dataset.jump !== undefined) return go(+t.dataset.jump);
    if (t.id === "check") return check();
    if (t.id === "next") return next();
    if (t.id === "prev") return run && go(run.idx - 1);
    if (t.id === "skip") return run && go(run.idx + 1);
    if (t.id === "end") return confirmBlank() && finish();
    if (t.id === "quit") {
      if (!confirmQuit()) return;
      stopTimer(); run = null;
      if (opts.key) clearRun(opts.key);
      return onNew();
    }
    if (t.id === "again") { clearRun(opts.key); return onNew(); }
    if (t.id === "retry") return start(shuffle(el._wrong));
    if (t.id === "onlyWrong") {
      const on = t.getAttribute("aria-pressed") !== "true";
      t.setAttribute("aria-pressed", String(on));
      el.querySelectorAll("#review .is-right").forEach((d) => (d.hidden = on));
    }
  };
  const onKey = (e) => {
    if (!run || isTyping(e)) return;
    const item = run.qs[run.idx];
    const li = LETTERS.indexOf(e.key.toUpperCase());
    if (!isMtf(item.q) && li >= 0 && li < item.order.length) { e.preventDefault(); pick(item.order[li]); }
    else if (e.key === "Enter" && !e.target.closest("button, a, select")) { e.preventDefault(); next(); }
    else if (e.key === "ArrowRight" && run.idx < run.qs.length - 1) go(run.idx + 1);
    else if (e.key === "ArrowLeft") go(run.idx - 1);
  };

  el.onclick = onClick;
  el.onchange = null;
  document.addEventListener("keydown", onKey);
  const offHide = onPageHide(() => persist());
  onScreen.add(opts.key);
  if (opts.resume) restore(opts.resume);
  else start(opts.questions);
  return () => { persist(); offHide(); onScreen.delete(opts.key); alive = false; stopTimer(); document.removeEventListener("keydown", onKey); };
}
