// Spaced-repetition study session, and free browsing of a chapter.
import { getCards, chapterTitle, getBook, scopeLabel, unitName, unitShort } from "../data.js";
import { GRADES, buildQueue, grade, next, status, intervalLabel, summary } from "../srs.js";
import { getState, today } from "../store.js";
import { paintIcons } from "../icons.js";
import { esc, pill, scopeFrom, scopeQuery, shuffle, isTyping } from "../ui.js";

const REQUEUE_GAP = 4; // an "Again" card comes back after this many other cards

// Where you were in each deck, kept on this device so that leaving the screen doesn't lose it.
const PLACES = "mbbs4-places";
function places() {
  try { return JSON.parse(localStorage.getItem(PLACES)) || {}; } catch { return {}; }
}
function keepPlace(key, data) {
  const all = places();
  if (data) all[key] = data;
  else delete all[key];
  try { localStorage.setItem(PLACES, JSON.stringify(all)); } catch {}
}

function backLink(scope) {
  if (scope.ch) return `<a class="back" href="#/book/${scope.book}/${scope.ch}"><span class="i" data-i="arrow-left"></span>${unitName(scope.book)} ${scope.ch}</a>`;
  if (scope.book) return `<a class="back" href="#/book/${scope.book}"><span class="i" data-i="arrow-left"></span>${esc(getBook(scope.book).title)}</a>`;
  return `<a class="back" href="#/"><span class="i" data-i="arrow-left"></span>Home</a>`;
}

export function cardHTML(card, revealed, st, hint = "Tap the card or press Space to reveal the answer") {
  return `<div class="card" id="card" data-book="${card.book}" tabindex="0" role="button" aria-expanded="${revealed}" aria-label="${revealed ? "Answer shown" : "Show answer"}">
    ${st ? pill(st) : ""}
    <div class="tag">${esc(getBook(card.book).title)} · ${unitShort(card.book)} ${card.c} · ${esc(chapterTitle(card.book, card.c))}</div>
    <div class="q">${esc(card.q)}</div>
    ${revealed ? `<div class="a">${esc(card.a)}</div>` : ""}
    <div class="hint">${revealed ? "" : hint}</div>
  </div>`;
}

export function study(el, params) {
  const scope = scopeFrom(params);
  if (scope.book) el.dataset.book = scope.book;
  const key = `study${scopeQuery(scope)}`;
  let queue, pos = 0, revealed = false, reviewed = 0, correct = 0;

  // Carry on with today's unfinished session, leaving out cards graded somewhere else since.
  const saved = places()[key];
  if (saved && saved.day === today()) {
    const byId = new Map(getCards(scope).map((c) => [c.id, c]));
    queue = saved.ids.map((id) => byId.get(id)).filter((c) => c && !(getState().cards[c.id]?.t > saved.at));
    if (queue.length) {
      ({ reviewed, correct } = saved);
      revealed = saved.revealed && queue[0].id === saved.ids[0];
    }
  }
  if (!queue?.length) queue = buildQueue(scope);
  const total0 = queue.length;

  function render() {
    if (pos >= queue.length) return finish();
    const card = queue[pos];
    keepPlace(key, { day: today(), at: Date.now(), ids: queue.slice(pos).map((c) => c.id), revealed, reviewed, correct });
    const rec = getState().cards[card.id];
    const doneShare = reviewed / (reviewed + queue.length - pos);
    el.innerHTML = `
      ${backLink(scope)}
      <div class="pagehead"><div><div class="eyebrow">Study</div><h2>${esc(scopeLabel(scope))}</h2></div></div>
      <div class="studybar"><span>${queue.length - pos} left</span><div class="bar"><i style="width:${doneShare * 100}%"></i></div><span>${reviewed} done</span></div>
      ${cardHTML(card, revealed, status(card.id))}
      ${revealed
        ? `<div class="grades" role="group" aria-label="How well did you know it?">
            ${GRADES.map((g) => `<button class="grade ${g.key}" type="button" data-grade="${g.key}">${g.label}<small>${intervalLabel(next(rec, g.key).ivl)}</small></button>`).join("")}
          </div>`
        : `<button class="btn primary big reveal" type="button" id="reveal"><span class="i" data-i="eye"></span>Show answer</button>`}
      <div class="keys"><kbd>Space</kbd> reveal · <kbd>1</kbd> again · <kbd>2</kbd> hard · <kbd>3</kbd> good · <kbd>4</kbd> easy</div>`;
    paintIcons(el);
  }

  function reveal() {
    if (revealed) return;
    revealed = true;
    render();
    el.querySelector(".grade.good")?.focus({ preventScroll: true });
  }

  function answer(g) {
    if (!revealed || pos >= queue.length) return;
    const card = queue[pos];
    grade(card.id, g);
    reviewed++;
    if (g !== "again") correct++;
    else queue.splice(Math.min(pos + 1 + REQUEUE_GAP, queue.length), 0, card);
    pos++;
    revealed = false;
    render();
    el.querySelector("#card")?.focus({ preventScroll: true });
  }

  function finish() {
    keepPlace(key, null);
    const s = summary(scope);
    const more = s.due + s.newToday;
    el.innerHTML = `
      ${backLink(scope)}
      <div class="panel done">
        ${total0 === 0
          ? `<h2>Nothing to study here today</h2><p class="muted">No cards are due and you've reached today's new-card limit for this selection. Come back tomorrow, raise the limit in Settings, or try a quiz.</p>`
          : `<h2>Session complete</h2><p class="muted">${reviewed} reviews · ${reviewed ? Math.round((correct / reviewed) * 100) : 0}% remembered first time or later</p>`}
        <div class="row">
          ${more ? `<a class="btn primary" href="#/study${scopeQuery(scope)}" data-restart>Keep going (${more} more)</a>` : ""}
          <a class="btn" href="#/quiz${scopeQuery(scope)}"><span class="i" data-i="timer"></span>Quiz</a>
          <a class="btn" href="#/"><span class="i" data-i="home"></span>Home</a>
        </div>
      </div>`;
    paintIcons(el);
  }

  el.onclick = (e) => {
    if (e.target.closest("[data-restart]")) { e.preventDefault(); window.dispatchEvent(new HashChangeEvent("hashchange")); return; }
    const g = e.target.closest("[data-grade]");
    if (g) return answer(g.dataset.grade);
    if (e.target.closest("#reveal, #card")) reveal();
  };
  const onKey = (e) => {
    if (isTyping(e)) return;
    if (e.key === " " || e.key === "Enter") {
      if (e.target.closest("button, a")) return; // let the focused control handle it
      if (pos < queue.length && !revealed) { e.preventDefault(); reveal(); }
      return;
    }
    const g = GRADES.find((x) => x.hotkey === e.key);
    if (g) answer(g.key);
  };
  document.addEventListener("keydown", onKey);
  render();
  return () => document.removeEventListener("keydown", onKey);
}

export function browse(el, params) {
  const scope = scopeFrom(params);
  if (scope.book) el.dataset.book = scope.book;
  const ordered = getCards(scope);
  let list = ordered, idx = 0, flipped = false, shuffled = false;

  const key = `browse${scopeQuery(scope)}`;
  const saved = places()[key];
  if (saved) {
    if (saved.order) {
      const byId = new Map(ordered.map((c) => [c.id, c]));
      const again = saved.order.map((id) => byId.get(id)).filter(Boolean);
      if (again.length === ordered.length) { list = again; shuffled = true; }
    }
    const at = list.findIndex((c) => c.id === saved.id);
    if (at >= 0) { idx = at; flipped = saved.flipped; }
  }

  function render() {
    if (!list.length) { el.innerHTML = `${backLink(scope)}<p class="loading">No cards here.</p>`; paintIcons(el); return; }
    const card = list[idx];
    keepPlace(key, { id: card.id, flipped, order: shuffled ? list.map((c) => c.id) : null });
    el.innerHTML = `
      ${backLink(scope)}
      <div class="pagehead">
        <div><div class="eyebrow">Browse</div><h2>${esc(scopeLabel(scope))}</h2></div>
        <div class="chips"><button class="chip" type="button" id="shuf" aria-pressed="${shuffled}"><span class="i" data-i="shuffle" style="vertical-align:-4px;margin-right:4px"></span>Shuffle</button></div>
      </div>
      <div class="studybar"><span>Card ${idx + 1} of ${list.length}</span><div class="bar"><i style="width:${((idx + 1) / list.length) * 100}%"></i></div><span>${pill(status(card.id))}</span></div>
      ${cardHTML(card, flipped, null, "Tap the card or press Space to flip")}
      <div class="navrow">
        <button class="btn" type="button" id="prev" aria-label="Previous card"><span class="i" data-i="chevron-left"></span></button>
        <a class="btn" href="#/study${scopeQuery(scope)}"><span class="i" data-i="layers"></span>Study due cards</a>
        <button class="btn" type="button" id="next" aria-label="Next card"><span class="i" data-i="chevron-right"></span></button>
      </div>
      <div class="keys"><kbd>Space</kbd> flip · <kbd>←</kbd> <kbd>→</kbd> move · browsing doesn't change your schedule</div>`;
    paintIcons(el);
  }
  const move = (d) => { idx = (idx + d + list.length) % list.length; flipped = false; render(); };

  el.onclick = (e) => {
    if (e.target.closest("#prev")) return move(-1);
    if (e.target.closest("#next")) return move(1);
    if (e.target.closest("#shuf")) {
      shuffled = !shuffled;
      list = shuffled ? shuffle(ordered) : ordered;
      idx = 0; flipped = false;
      return render();
    }
    if (e.target.closest("#card")) { flipped = !flipped; render(); el.querySelector("#card")?.focus({ preventScroll: true }); }
  };
  const onKey = (e) => {
    if (isTyping(e)) return;
    if (e.key === "ArrowRight") move(1);
    else if (e.key === "ArrowLeft") move(-1);
    else if ((e.key === " " || e.key === "Enter") && !e.target.closest("button, a")) { e.preventDefault(); flipped = !flipped; render(); }
  };
  document.addEventListener("keydown", onKey);
  render();
  return () => document.removeEventListener("keydown", onKey);
}
