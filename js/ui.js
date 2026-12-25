// Small shared view helpers.
import { getBook } from "./data.js";
export const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function highlight(text, terms) {
  const safe = esc(text);
  if (!terms.length) return safe;
  const re = new RegExp(`(${terms.map((t) => esc(t).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
  return safe.replace(re, "<mark>$1</mark>");
}

export function bar(known, learn, total) {
  const k = total ? (known / total) * 100 : 0;
  const l = total ? (learn / total) * 100 : 0;
  return `<div class="bar" role="img" aria-label="${known} known, ${learn} learning, ${total - known - learn} new"><i class="k" style="width:${k}%"></i><i class="l" style="width:${l}%"></i></div>`;
}

export const LEGEND = `<div class="legend"><span class="k">Known</span><span class="l">Learning</span><span>New</span></div>`;

export function pill(st) {
  const label = { new: "New", learn: "Learning", known: "Known" }[st];
  return `<span class="pill ${st}">${label}</span>`;
}

let toastTimer;
export function toast(msg, ms = 2600) {
  let el = document.querySelector(".toast");
  if (!el) {
    el = document.createElement("div");
    el.className = "toast";
    el.setAttribute("role", "status");
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), ms);
}

export function shuffle(list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Parse a scope from route params: { book, ch } */
export function scopeFrom(params) {
  const scope = {};
  if (getBook(params.get("book"))) scope.book = params.get("book");
  const ch = parseInt(params.get("ch"), 10);
  if (scope.book && ch > 0) scope.ch = ch;
  return scope;
}

export function scopeQuery(scope) {
  const p = new URLSearchParams();
  if (scope.book) p.set("book", scope.book);
  if (scope.ch) p.set("ch", scope.ch);
  const s = p.toString();
  return s ? `?${s}` : "";
}

export function fmtDuration(secs) {
  const m = Math.floor(secs / 60), s = secs % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** Ignore hotkeys while typing in a field or when a modifier is held. */
export function isTyping(e) {
  return e.ctrlKey || e.metaKey || e.altKey || e.target.matches("input, textarea, select");
}
