import { user } from "../sync.js";
// Progress overview: totals, streak, daily activity, upcoming reviews, per-chapter progress, quiz history.
import { getBooks } from "../data.js";
import { summary, forecast } from "../srs.js";
import { getState, streak, today, peekLog, dayKey } from "../store.js";
import { esc, bar, LEGEND, fmtDuration } from "../ui.js";

const DAYS = 30;
const weekday = (n) => new Date(n * 86400000).toLocaleDateString(undefined, { weekday: "short", timeZone: "UTC" });
const shortDate = (n) => new Date(n * 86400000).toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" });

export function stats(el) {
  const s = summary({});
  const t = today();
  const days = Array.from({ length: DAYS }, (_, i) => t - (DAYS - 1) + i);
  const activity = days.map((n) => { const e = peekLog(n); return e.reviews + e.quiz; });
  const peak = Math.max(1, ...activity);
  const todayLog = peekLog(t);
  const total30 = activity.reduce((a, b) => a + b, 0);
  const fc = forecast(7);
  const quizzes = getState().quizzes.slice(-10).reverse();

  el.innerHTML = `
    <div class="pagehead"><div><div class="eyebrow">Stats</div><h1>Your progress</h1>
      <p class="lede">${user() ? "Progress is saved to your account and syncs across your devices." : "Progress is saved on this device. Use Settings → Export to back it up or move it to another device."}</p></div></div>

    <div class="tiles">
      <div class="stat"><b>${s.total}</b><span>Cards</span></div>
      <div class="stat k"><b>${s.known}</b><span>Known</span></div>
      <div class="stat l"><b>${s.learn}</b><span>Learning</span></div>
      <div class="stat"><b>${s.fresh}</b><span>Not started</span></div>
      <div class="stat s"><b>${streak()}</b><span>Day streak</span></div>
      <div class="stat"><b>${todayLog.reviews + todayLog.quiz}</b><span>Answered today</span></div>
    </div>

    <section class="section panel">
      <h2 style="font-size:18px">Last ${DAYS} days</h2>
      <p class="muted" style="font-size:14px">${total30} cards answered (study and quizzes)</p>
      <div class="chart" role="img" aria-label="Cards answered per day over the last ${DAYS} days">
        ${days.map((n, i) => `<div class="col ${activity[i] ? "" : "zero"} ${n === t ? "today" : ""}" title="${shortDate(n)}: ${activity[i]}"><i style="height:${(activity[i] / peak) * 100}%"></i></div>`).join("")}
      </div>
      <div class="axis"><span>${shortDate(days[0])}</span><span>Today</span></div>
    </section>

    <section class="section">
      <h2>Reviews coming up</h2>
      <div class="forecast">
        ${fc.map((c, i) => `<div><b>${c}</b><span>${i === 0 ? "Today" : weekday(t + i)}</span></div>`).join("")}
      </div>
    </section>

    ${getBooks().map((b) => `
      <section class="section panel" data-book="${b.key}">
        <h2 style="font-size:18px">${esc(b.title)}</h2>
        <div class="tablewrap"><table>
          <thead><tr><th>${b.unit}</th><th class="n">Known</th><th class="n">Due</th><th style="width:30%">Progress</th></tr></thead>
          <tbody>
            ${b.chapters.map((ch) => {
              const cs = summary({ book: b.key, ch: ch.n });
              return `<tr><td><a href="#/book/${b.key}/${ch.n}">${ch.n}. ${esc(ch.title)}</a></td><td class="n">${cs.known}/${cs.total}</td><td class="n">${cs.due || "–"}</td><td>${bar(cs.known, cs.learn, cs.total)}</td></tr>`;
            }).join("")}
          </tbody>
        </table></div>
        ${LEGEND}
      </section>`).join("")}

    <section class="section">
      <h2>Recent quizzes</h2>
      ${quizzes.length
        ? `<div class="panel tablewrap"><table>
            <thead><tr><th>Date</th><th>Type</th><th>Scope</th><th class="n">Score</th><th class="n">Time</th></tr></thead>
            <tbody>${quizzes.map((q) => `<tr><td>${new Date(q.at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</td><td>${({ mcq: "MCQ", "past-mcq": "Past MCQ", essay: "Past essay", cards: "Flashcards" })[q.type] || "Flashcards"}</td><td>${esc(q.scope)}</td><td class="n">${q.correct}/${q.total} (${Math.round((q.correct / q.total) * 100)}%)</td><td class="n">${fmtDuration(q.secs)}</td></tr>`).join("")}</tbody>
          </table></div>`
        : `<p class="muted">No quizzes yet. <a href="#/quiz">Take one</a>.</p>`}
    </section>`;
}
