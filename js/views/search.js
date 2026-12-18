// Keyword search across every subject.
import { getCards, getBook, getBooks, unitName, unitShort } from "../data.js";
import { status } from "../srs.js";
import { paintIcons } from "../icons.js";
import { esc, highlight, pill } from "../ui.js";

const MAX = 80;

export function search(el, params) {
  let q = params.get("q") || "";
  let book = params.get("book") || "";

  el.innerHTML = `
    <div class="pagehead"><div>
      <div class="eyebrow">Search</div><h1>Find a card</h1>
      <p class="lede">Searches every question and answer. Every word you type must appear.</p>
    </div></div>
    <div class="searchbox"><span class="i" data-i="search"></span>
      <input type="search" id="q" placeholder="e.g. pre-eclampsia magnesium" value="${esc(q)}" autocomplete="off" aria-label="Search cards">
    </div>
    <div class="chips" role="group" aria-label="Filter by book" style="margin-top:12px">
      <button class="chip" type="button" data-b="">Everything</button>
      ${getBooks().map((b) => `<button class="chip" type="button" data-b="${b.key}">${esc(b.title)}</button>`).join("")}
    </div>
    <p class="muted" id="count" aria-live="polite" style="margin-top:14px"></p>
    <div class="results" id="results"></div>`;
  paintIcons(el);

  const input = el.querySelector("#q");

  function run() {
    el.querySelectorAll("[data-b]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.b === book)));
    const terms = q.toLowerCase().split(/\s+/).filter((t) => t.length > 1 || /\d/.test(t));
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (book) p.set("book", book);
    history.replaceState(null, "", `#/search${p.toString() ? `?${p}` : ""}`);

    if (!terms.length) {
      el.querySelector("#count").textContent = "Type at least two letters to search.";
      el.querySelector("#results").innerHTML = "";
      return;
    }
    const hits = getCards(book ? { book } : {}).filter((c) => {
      const hay = `${c.q} ${c.a}`.toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
    el.querySelector("#count").textContent =
      hits.length ? `${hits.length} card${hits.length === 1 ? "" : "s"}${hits.length > MAX ? `, showing the first ${MAX}` : ""}` : "No cards match. Try fewer or shorter words.";
    el.querySelector("#results").innerHTML = hits.slice(0, MAX).map((c) => `
      <details class="result" data-book="${c.book}">
        <summary>
          <span class="tag">${esc(getBook(c.book).title)} · ${unitShort(c.book)} ${c.c} ${pill(status(c.id))}</span>
          <span class="q">${highlight(c.q, terms)}</span>
        </summary>
        <p class="a">${highlight(c.a, terms)}<br><a class="back" style="margin:10px 0 0" href="#/book/${c.book}/${c.c}">Open ${unitName(c.book).toLowerCase()} ${c.c}</a></p>
      </details>`).join("");
  }

  let t;
  input.oninput = () => { clearTimeout(t); t = setTimeout(() => { q = input.value.trim(); run(); }, 120); };
  el.onclick = (e) => {
    const b = e.target.closest("[data-b]");
    if (b) { book = b.dataset.b; run(); }
  };
  run();
  input.focus({ preventScroll: true });
  return () => clearTimeout(t);
}
