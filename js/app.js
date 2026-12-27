// Entry point: loads the decks, then routes #/hash URLs to views.
import { loadData } from "./data.js";
import { getState } from "./store.js";
import { paintIcons } from "./icons.js";
import { home, book, chapter } from "./views/home.js";
import { study, browse } from "./views/study.js";
import { quiz } from "./views/quiz.js";
import { mcq } from "./views/mcq.js";
import { pastHome, pastSubject, pastStation } from "./views/past.js";
import { search } from "./views/search.js";
import { stats } from "./views/stats.js";
import { settings, applyTheme } from "./views/settings.js";
import { startSync } from "./sync.js";
import { resumeHash, expireRuns } from "./session.js";
import { toast } from "./ui.js";

const ROUTES = [
  [/^\/$/, home, "home"],
  [/^\/book\/([a-z0-9-]+)$/, book, "home"],
  [/^\/book\/([a-z0-9-]+)\/(\d+)$/, chapter, "home"],
  [/^\/study$/, study, "home"],
  [/^\/browse$/, browse, "home"],
  [/^\/quiz$/, quiz, "quiz"],
  [/^\/mcq$/, mcq, "quiz"],
  [/^\/past$/, pastHome, "past"],
  [/^\/past\/([a-z0-9-]+)$/, pastSubject, "past"],
  [/^\/past\/([a-z0-9-]+)\/osce\/(.+)$/, pastStation, "past"],
  [/^\/search$/, search, "search"],
  [/^\/stats$/, stats, "stats"],
  [/^\/settings$/, settings, "settings"],
];

const view = document.getElementById("view");
let cleanup = null;
let lastPath = null;
// The last screen seen in the Home section (a book, chapter or flashcard deck), so Home can return to it.
let homeAt = sessionStorage.getItem("mbbs4-home-at") || "#/";

function route() {
  const raw = location.hash.replace(/^#/, "") || "/";
  const [path, qs = ""] = raw.split("?");
  const match = ROUTES.map(([re, fn, nav]) => ({ m: path.match(re), fn, nav })).find((r) => r.m);
  if (!match) { location.replace("#/"); return; }

  if (cleanup) { try { cleanup(); } catch {} cleanup = null; }
  view.onclick = view.onchange = null;
  delete view.dataset.book;
  view.innerHTML = "";

  cleanup = match.fn(view, new URLSearchParams(qs), match.m) || null;
  paintIcons(view);

  // From another section, the Home button goes back to where you were; pressed again it goes to Home itself.
  if (match.nav === "home") {
    homeAt = location.hash || "#/";
    sessionStorage.setItem("mbbs4-home-at", homeAt);
  }
  document.querySelector('.nav [data-nav="home"]').setAttribute("href", match.nav === "home" ? "#/" : homeAt);
  document.querySelectorAll("[data-nav]").forEach((a) => {
    if (a.dataset.nav === match.nav) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  if (path !== lastPath) {
    window.scrollTo(0, 0);
    if (lastPath !== null) view.focus({ preventScroll: true });
  }
  lastPath = path;
}

// While a test is unfinished, its section's button in the navigation goes straight back to it.
function pointNavAtTests() {
  for (const [nav, home, prefixes] of [["quiz", "#/quiz", ["#/quiz", "#/mcq"]], ["past", "#/past", ["#/past/"]]]) {
    document.querySelectorAll(`[data-nav="${nav}"]`).forEach((a) => a.setAttribute("href", resumeHash(prefixes) || home));
  }
}

async function boot() {
  applyTheme(getState().settings.theme);
  paintIcons(document);
  try {
    await loadData();
  } catch (err) {
    view.innerHTML = `<p class="loading">The cards couldn't load (${String(err.message || err)}). If you opened index.html straight from a folder, serve it over http instead — see README.md.</p>`;
    return;
  }
  window.addEventListener("runs-changed", pointNavAtTests);
  pointNavAtTests();
  window.addEventListener("hashchange", route);
  route();
  // Redraw overview screens when progress arrives from another device; never interrupt a quiz or study run.
  window.addEventListener("progress-synced", () => {
    if (/^(\/|\/stats|\/book\/.*)$/.test(location.hash.replace(/^#/, "").split("?")[0] || "/")) route();
  });
  startSync();
  const watch = () => expireRuns((msg) => toast(msg, 8000));
  watch();
  setInterval(watch, 1000);
}

boot();

if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
}
