// Home dashboard (grouped by subject), book page (chapter/topic grid) and chapter/topic page.
import { getSubjects, getBook, chapterTitle, unitName } from "../data.js";
import { summary } from "../srs.js";
import { streak } from "../store.js";
import { esc, bar, LEGEND, scopeQuery } from "../ui.js";

function studyLine(s) {
  if (s.due + s.newToday === 0) return "Nothing due right now";
  const parts = [];
  if (s.due) parts.push(`${s.due} due`);
  if (s.newToday) parts.push(`${s.newToday} new`);
  return parts.join(" · ");
}

function startButton(scope, s, label = "Start studying") {
  return s.due + s.newToday > 0
    ? `<a class="btn primary big" href="#/study${scopeQuery(scope)}"><span class="i" data-i="play"></span>${label}</a>`
    : `<a class="btn big" href="#/quiz${scopeQuery(scope)}"><span class="i" data-i="timer"></span>Take a quiz instead</a>`;
}

const plural = (n, word) => `${n} ${word.toLowerCase()}${n === 1 ? "" : "s"}`;

function bookCard(b) {
  const bs = summary({ book: b.key });
  return `<a class="bookcard" data-book="${b.key}" href="#/book/${b.key}">
    <div class="eyebrow">${plural(b.chapters.length, b.unit)} · ${bs.total} cards</div>
    <h3>${esc(b.title)}</h3>
    <div class="meta">${bs.known} known · ${bs.learn} learning · ${bs.fresh} new${bs.due ? ` · <span class="due">${bs.due} due</span>` : ""}</div>
    ${bar(bs.known, bs.learn, bs.total)}
  </a>`;
}

export function home(el) {
  const s = summary({});
  el.innerHTML = `
    <div class="pagehead">
      <div>
        <div class="eyebrow">4th MBBS Prep</div>
        <h1>Today's study</h1>
        <p class="lede">Cards you find hard come back sooner, and cards you know come back later. Study a little every day and the queue stays small.</p>
      </div>
    </div>

    <section class="hero" aria-label="Today">
      <div>
        <h2>${s.due + s.newToday ? "Ready when you are" : "All caught up"}</h2>
        <div class="counts">
          <div class="count due"><b>${s.due}</b><span>Due</span></div>
          <div class="count new"><b>${s.newToday}</b><span>New today</span></div>
          <div class="count streak"><b>${streak()}</b><span>Day streak</span></div>
        </div>
      </div>
      ${startButton({}, s)}
    </section>

    ${getSubjects().map((sub) => `
      <section class="section">
        <h2>${esc(sub.name)}</h2>
        <div class="books">${sub.books.map(bookCard).join("")}</div>
      </section>`).join("")}
    ${LEGEND}`;
}

export function book(el, params, m) {
  const key = m[1];
  const b = getBook(key);
  if (!b) { location.replace("#/"); return; }
  const s = summary({ book: key });
  el.dataset.book = key;
  el.innerHTML = `
    <a class="back" href="#/"><span class="i" data-i="arrow-left"></span>Home</a>
    <div class="pagehead">
      <div>
        <div class="eyebrow">${esc(b.subject)}${b.source ? ` · ${esc(b.source)}` : ""}</div>
        <h1>${esc(b.title)}</h1>
        <p class="lede">${s.total} cards · ${s.known} known · ${s.learn} learning · ${s.fresh} new. ${studyLine(s)}.</p>
      </div>
      <div class="row">
        ${startButton({ book: key }, s, `Study ${esc(b.title)}`)}
      </div>
    </div>
    <div class="grid">
      ${b.chapters.map((ch) => {
        const cs = summary({ book: key, ch: ch.n });
        return `<a class="tile" href="#/book/${key}/${ch.n}">
          <span class="chnum">${ch.n}</span>
          <span>
            <h3>${esc(ch.title)}</h3>
            <div class="meta">${cs.total} cards · ${cs.known} known${cs.due ? ` · <span class="due">${cs.due} due</span>` : ""}</div>
            ${bar(cs.known, cs.learn, cs.total)}
          </span>
        </a>`;
      }).join("")}
    </div>
    ${LEGEND}`;
}

export function chapter(el, params, m) {
  const key = m[1];
  const n = parseInt(m[2], 10);
  const b = getBook(key);
  if (!b) { location.replace("#/"); return; }
  if (!b.chapters.some((c) => c.n === n)) { location.replace(`#/book/${key}`); return; }
  const unit = unitName(key).toLowerCase();
  const scope = { book: key, ch: n };
  const s = summary(scope);
  const q = scopeQuery(scope);
  const canStudy = s.due + s.newToday > 0;
  el.dataset.book = key;
  el.innerHTML = `
    <a class="back" href="#/book/${key}"><span class="i" data-i="arrow-left"></span>${esc(b.title)}</a>
    <div class="pagehead">
      <div>
        <div class="eyebrow">${esc(b.title)} · ${unitName(key)} ${n}</div>
        <h1>${esc(chapterTitle(key, n))}</h1>
        <p class="lede">${s.total} cards · ${s.known} known · ${s.learn} learning · ${s.fresh} new</p>
      </div>
    </div>
    <div class="panel">${bar(s.known, s.learn, s.total)}${LEGEND}</div>
    <div class="section actions">
      <a class="action" href="#/study${q}" aria-disabled="${!canStudy}">
        <span class="i" data-i="layers"></span><b>Study</b>
        <span>${canStudy ? studyLine(s) : `Nothing due in this ${unit} today`}</span>
      </a>
      <a class="action" href="#/browse${q}">
        <span class="i" data-i="book"></span><b>Browse all cards</b>
        <span>Flip through every card without affecting your schedule</span>
      </a>
      <a class="action" href="#/quiz${q}">
        <span class="i" data-i="timer"></span><b>Quiz this ${unit}</b>
        <span>Random questions, self-graded, with a score at the end</span>
      </a>
    </div>`;
}
