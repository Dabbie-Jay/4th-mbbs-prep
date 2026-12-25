// Past Questions: per subject, three parts — MCQs (practice/exam), Essays (write on paper, then
// compare with model answers), and OSCE/OSPE stations (practise one, or run a timed mock circuit).
import { getSubjects, getSubject, loadPast } from "../data.js";
import { getState, save, addQuiz, logEntry } from "../store.js";
import { paintIcons } from "../icons.js";
import { esc, shuffle, fmtDuration, toast, isTyping } from "../ui.js";
import { runMcq, savedTest, figureHTML } from "../mcqRunner.js";
import { loadRun, saveRun, clearRun, confirmQuit, onPageHide, onScreen } from "../session.js";
import { setupChips, applyChip, filterSeen } from "./mcq.js";

const TYPES = [
  { key: "mcq", label: "MCQs" },
  { key: "essay", label: "Essays" },
  { key: "osce", label: "OSCE / OSPE" },
];
const RATINGS = [
  { key: "good", label: "Nailed it", cls: "known" },
  { key: "partly", label: "Partly", cls: "hard" },
  { key: "work", label: "Needs work", cls: "learn" },
];

/* ---------- helpers ---------- */
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
// sources: [{year, exam}]; tolerate a single object or nested arrays from older data files.
const srcList = (item) => [item.sources || { year: item.year, exam: item.exam }].flat(3).filter(Boolean);
const yearsOf = (item) => srcList(item).map((s) => String(s.year || "Not stated"));
const sourceText = (item) => srcList(item)
  .map((s) => `${s.year && s.year !== "Not stated" ? s.year + " " : ""}${s.exam || ""}`.trim()).join(" · ");
const timesSeen = (item) => Math.max(1, srcList(item).length);

function allYears(list) {
  const set = new Set(list.flatMap(yearsOf));
  return [...set].sort((a, b) => (a === "Not stated") - (b === "Not stated") || b.localeCompare(a));
}
function yearChips(years, current, attr = "year") {
  if (years.length < 2) return "";
  return `<div class="field"><span class="label" id="${attr}L">Year</span>
    <div class="chips" role="group" aria-labelledby="${attr}L">
      <button type="button" class="chip" data-${attr}="" aria-pressed="${!current}">All years</button>
      ${years.map((y) => `<button type="button" class="chip" data-${attr}="${esc(y)}" aria-pressed="${current === y}">${esc(y)}</button>`).join("")}
    </div></div>`;
}
const byYear = (list, y) => (y ? list.filter((i) => yearsOf(i).includes(y)) : list);
const paperKeys = (item) => srcList(item).map((s) => `${s.year || "Not stated"}|${s.exam || ""}`);
/** Distinct papers (year + exam) with question counts, newest first. */
function paperList(list) {
  const m = new Map();
  list.forEach((q) => paperKeys(q).forEach((k) => m.set(k, (m.get(k) || 0) + 1)));
  return [...m.entries()].map(([key, count]) => {
    const [year, exam] = key.split("|");
    return { key, count, year, label: `${year !== "Not stated" ? year + " " : ""}${exam}${year === "Not stated" && !/year not stated/i.test(exam) ? " (year not stated)" : ""}` };
  }).sort((a, b) => (a.year === "Not stated") - (b.year === "Not stated") || b.year.localeCompare(a.year) || a.label.localeCompare(b.label));
}
const multiline = (s) => esc(s || "").replace(/\n/g, "<br>");

function imagesHTML(images) {
  return (images || []).map((img) => `
    <div class="station-img">
      ${figureHTML(img)}
      ${img.explanation ? `<details class="imgnote"><summary>What this image shows</summary><p>${multiline(img.explanation)}</p></details>` : ""}
    </div>`).join("");
}

function emptyState(type, subjectName) {
  const what = { mcq: "MCQs", essay: "essay questions", osce: "OSCE or OSPE stations" }[type];
  return `<div class="panel done"><h2>No past ${what} yet</h2>
    <p class="muted">Send your ${esc(subjectName)} past ${what} (forwarded messages, screenshots, PDFs or photos) and they'll appear here.</p></div>`;
}

/* ---------- #/past ---------- */
export function pastHome(el) {
  const subjects = getSubjects();
  el.innerHTML = `
    <div class="pagehead"><div>
      <div class="eyebrow">Past questions</div><h1>Past questions</h1>
      <p class="lede">Your school's past MCQs, essays and OSCE/OSPE stations, with model answers. Practise them one at a time or sit them as an exam.</p>
    </div></div>
    <div class="books" id="pastSubjects">${subjects.map((s) => `
      <a class="bookcard" data-book="${s.books[0]?.key || ""}" href="#/past/${s.key}">
        <div class="eyebrow">Past questions</div>
        <h3>${esc(s.name)}</h3>
        <div class="meta" data-counts="${s.key}">Loading…</div>
      </a>`).join("")}</div>`;
  subjects.forEach((s) => loadPast(s.key).then((p) => {
    const m = el.querySelector(`[data-counts="${s.key}"]`);
    if (m) m.textContent = `${plural(p.mcq.length, "MCQ")} · ${plural(p.essay.length, "essay")} · ${plural(p.osce.length, "OSCE station")}`;
  }).catch(() => {}));
}

/* ---------- #/past/:subject?t=mcq|essay|osce ---------- */
export function pastSubject(el, params, m) {
  const subject = getSubject(m[1]);
  if (!subject) { location.replace("#/past"); return; }
  const accent = subject.books[0]?.key || "";
  let type = TYPES.some((t) => t.key === params.get("t")) ? params.get("t") : null;
  let data = null;
  let stop = null;
  let alive = true;
  const cfg = { mcq: { year: "", len: 20, mins: 0, filter: "all", mode: "practice", fmt: "all", negative: true, paper: "" }, essay: { year: "", mins: 0 }, osce: { year: "", section: "", count: 6, mins: 5 } };

  const head = () => `
    <a class="back" href="#/past"><span class="i" data-i="arrow-left"></span>Past questions</a>
    <div class="pagehead"><div><div class="eyebrow">Past questions</div><h1>${esc(subject.name)}</h1></div></div>
    <nav class="tabs" aria-label="Question type">
      ${TYPES.map((t) => `<a href="#/past/${subject.key}?t=${t.key}" data-type="${t.key}" ${type === t.key ? 'aria-current="page"' : ""}>${t.label} <span class="count-badge">${data[t.key].length}</span></a>`).join("")}
    </nav>`;

  function render() {
    if (stop) { stop(); stop = null; }
    el.dataset.book = accent;
    if (type === "mcq") return renderMcq();
    if (type === "essay") return renderEssay();
    return renderOsce();
  }

  const runKey = (t) => `past:${subject.key}:${t}`;
  const runHash = (t) => `#/past/${subject.key}?t=${t}`;

  function beginMcq(run) {
    stop = runMcq(el, {
      ...run,
      key: runKey("mcq"), hash: runHash("mcq"),
      recordType: "past-mcq",
      tabs: head(),
      tagFor: (q) => esc(sourceText(q)),
      bookOf: () => accent,
      onNew: render,
    });
  }

  /* ----- MCQs ----- */
  function renderMcq() {
    const c = cfg.mcq;
    const list = data.mcq;
    if (!list.length) { el.innerHTML = head() + emptyState("mcq", subject.name); return paintIcons(el); }
    const saved = savedTest(runKey("mcq"), list);
    if (saved) return beginMcq({ ...saved.meta, resume: saved });
    const papers = paperList(list);
    const formats = new Set(list.map((q) => q.format || "sba"));
    let base = c.paper ? list.filter((q) => paperKeys(q).includes(c.paper)) : byYear(list, c.year);
    if (c.fmt !== "all") base = base.filter((q) => (q.format || "sba") === c.fmt);
    const pool = filterSeen(base, c.filter);
    const n = Math.min(c.len || pool.length, pool.length);
    el.innerHTML = `${head()}
      <div class="panel form">
        <div class="field">
          <label for="paper">Paper</label>
          <select id="paper">
            <option value="">Mix questions from all papers</option>
            ${papers.map((p) => `<option value="${esc(p.key)}" ${c.paper === p.key ? "selected" : ""}>${esc(p.label)} (${p.count})</option>`).join("")}
          </select>
          <span class="help">${c.paper ? "The paper's questions stay in their original order. Choose a number below to sit just some of them." : "Or pick one paper to sit it, in its original order."}</span>
        </div>
        ${c.paper ? "" : yearChips(allYears(list), c.year)}
        ${formats.size > 1 ? `<div class="field"><span class="label" id="fmtL">Question type</span><div class="chips" role="group" aria-labelledby="fmtL">
          ${[["all", "Both"], ["sba", "Single best answer"], ["mtf", "True / false"]].map(([k, l]) => `<button type="button" class="chip" data-fmt="${k}" aria-pressed="${c.fmt === k}">${l}</button>`).join("")}</div></div>` : ""}
        ${formats.has("mtf") ? `<div class="field"><span class="label" id="negL">True/false marking</span><div class="chips" role="group" aria-labelledby="negL">
          <button type="button" class="chip" data-neg="1" aria-pressed="${c.negative}">Negative marking: −½ per wrong statement</button>
          <button type="button" class="chip" data-neg="0" aria-pressed="${!c.negative}">No negative marking</button></div></div>` : ""}
        ${setupChips(c, pool.length)}
        <div class="row"><button class="btn primary big" type="button" id="go" ${n ? "" : "disabled"}><span class="i" data-i="play"></span>${n ? `Start · ${plural(n, "question")}` : "No questions match"}</button></div>
      </div>`;
    paintIcons(el);
    // Picking a paper starts on "All" (the whole paper); going back to the mix returns to 20.
    el.onchange = (e) => { if (e.target.id === "paper") { c.paper = e.target.value; c.len = c.paper ? 0 : 20; renderMcq(); } };
    el.onclick = (e) => {
      const t = e.target.closest("button");
      if (!t) return;
      if (t.dataset.year !== undefined) { c.year = t.dataset.year; return renderMcq(); }
      if (t.dataset.fmt) { c.fmt = t.dataset.fmt; return renderMcq(); }
      if (t.dataset.neg !== undefined) { c.negative = t.dataset.neg === "1"; return renderMcq(); }
      if (applyChip(c, t)) return renderMcq();
      if (t.id === "go") {
        let p = c.paper ? pool : shuffle(pool);
        if (c.paper && c.len && c.len < pool.length) {
          // a random few from the paper, kept in the paper's own order
          const keep = new Set(shuffle([...pool]).slice(0, c.len));
          p = pool.filter((q) => keep.has(q));
        }
        const paperLabel = c.paper ? papers.find((x) => x.key === c.paper)?.label : "";
        beginMcq({
          questions: c.paper ? p : c.len ? p.slice(0, c.len) : p,
          mode: c.mode, mins: c.mins, negative: c.negative,
          label: paperLabel || `${subject.name} past MCQs${c.year ? ` · ${c.year}` : ""}`,
        });
      }
    };
  }

  /* ----- Essays ----- */
  function renderEssay() {
    const c = cfg.essay;
    const list = data.essay;
    if (!list.length) { el.innerHTML = head() + emptyState("essay", subject.name); return paintIcons(el); }
    const saved = savedTest(runKey("essay"), list);
    if (saved) { stop = essayExam(saved.questions, saved); return; }
    const pool = byYear(list, c.year);
    el.innerHTML = `${head()}
      <div class="panel form">
        <p class="muted">The app shows the questions and a timer. Write your answers on paper, then reveal the model answers and tick the key points you covered.</p>
        ${yearChips(allYears(list), c.year)}
        <div class="field"><span class="label" id="emL">Time allowed</span>
          <div class="chips" role="group" aria-labelledby="emL">
            ${[0, 30, 60, 90, 120, 180].map((x) => `<button type="button" class="chip" data-emins="${x}" aria-pressed="${c.mins === x}">${x ? `${x} min` : "Off"}</button>`).join("")}
          </div></div>
        <div class="row"><button class="btn primary big" type="button" id="go"><span class="i" data-i="play"></span>Start essay exam · ${plural(pool.length, "question")}</button></div>
      </div>
      <section class="section"><h2>All essay questions</h2><div class="results">
        ${pool.map((q, i) => `<details class="result"><summary><span class="tag">${esc(sourceText(q))}${q.marks ? ` · ${esc(String(q.marks))} marks` : ""}</span><span class="q">${multiline(q.question)}</span></summary>
          <div class="a">${figureHTML(q.image)}${essayAnswerHTML(q, i, false)}</div></details>`).join("")}
      </div></section>`;
    paintIcons(el);
    el.onchange = null;
    el.onclick = (e) => {
      const t = e.target.closest("button");
      if (!t) return;
      if (t.dataset.year !== undefined) { c.year = t.dataset.year; return renderEssay(); }
      if (t.dataset.emins !== undefined) { c.mins = +t.dataset.emins; return renderEssay(); }
      if (t.id === "go") stop = essayExam(pool);
    };
  }

  function essayAnswerHTML(q, i, checkable) {
    const pts = q.keyPoints || [];
    return `${pts.length ? `<div class="keypoints"><b>Key points</b>${pts.map((p, j) => checkable
        ? `<label class="kp"><input type="checkbox" data-kp="${i}-${j}"> <span>${esc(p)}</span></label>`
        : `<div class="kp"><span>• ${esc(p)}</span></div>`).join("")}</div>` : ""}
      <div class="model"><b>Model answer</b><p>${multiline(q.modelAnswer)}</p></div>`;
  }

  function essayExam(qs, saved) {
    const mins = saved ? saved.mins : cfg.essay.mins;
    const startAt = mins && saved?.start ? saved.start : Date.now() - (saved?.used || 0);
    const deadline = mins ? (saved ? saved.deadline ?? Date.now() + saved.left : Date.now() + mins * 60000) : 0;
    let tick = null, stage = "write", secs = saved?.secs || 0, ticks = saved?.ticks || [];
    let scored = !!saved?.scored;
    onScreen.add(runKey("essay"));
    const keep = () => {
      if (stage === "done") return;
      saveRun(runKey("essay"), runHash("essay"), { ids: qs.map((q) => q.id), mins, stage, secs, ticks, scored, start: startAt, deadline,
        used: Date.now() - startAt, left: deadline ? Math.max(0, deadline - Date.now()) : 0 });
    };
    const drop = () => { stage = "done"; clearRun(runKey("essay")); };
    const offHide = onPageHide(keep);
    const left = () => Math.max(0, Math.round((deadline - Date.now()) / 1000));
    el.innerHTML = `
      <div class="pagehead"><div><div class="eyebrow">Essay exam · ${esc(subject.name)}</div><h2>${plural(qs.length, "question")}</h2></div>
        <div class="row">${deadline ? `<span class="pill learn num"><span id="clock">${fmtDuration(left())}</span> left</span>` : ""}
        <button class="btn" type="button" id="quit">Quit</button>
        <button class="btn primary" type="button" id="reveal">I've finished: show model answers</button></div></div>
      <div class="panel instructions"><b>Instructions.</b> Answer on paper. Number your answers as below. ${deadline ? `You have ${mins} minutes.` : "There is no time limit."} When you finish, reveal the model answers and mark yourself.</div>
      <ol class="essay-list">${qs.map((q) => `<li><div class="tag">${esc(sourceText(q))}${q.marks ? ` · ${esc(String(q.marks))} marks` : ""}</div><p>${multiline(q.question)}</p>${figureHTML(q.image)}</li>`).join("")}</ol>`;
    paintIcons(el);
    window.scrollTo({ top: 0 });
    if (deadline) tick = setInterval(() => {
      const cl = el.querySelector("#clock");
      if (deadline <= Date.now()) { toast("Time's up: pens down"); return review(); }
      if (cl) cl.textContent = fmtDuration(left());
    }, 1000);

    function review() {
      clearInterval(tick);
      stage = "review";
      secs = secs || Math.round(((deadline ? Math.min(Date.now(), deadline) : Date.now()) - startAt) / 1000);
      const total = qs.reduce((a, q) => a + (q.keyPoints || []).length, 0);
      el.innerHTML = `
        <div class="pagehead"><div><div class="eyebrow">Essay exam · mark yourself</div><h2>Model answers</h2></div>
          <div class="row"><span class="pill known num" id="kpScore">0 / ${total} key points</span>
          <button class="btn primary" type="button" id="saveEssay">Save my score</button></div></div>
        <p class="muted">Time taken: ${fmtDuration(secs)}. Tick each key point your answer covered.</p>
        <ol class="essay-list">${qs.map((q, i) => `<li><div class="tag">${esc(sourceText(q))}</div><p class="q">${multiline(q.question)}</p>${figureHTML(q.image)}${essayAnswerHTML(q, i, true)}</li>`).join("")}</ol>
        <div class="row" style="margin-top:16px"><button class="btn" type="button" id="back">Back to essays</button></div>`;
      paintIcons(el);
      window.scrollTo({ top: 0 });
      const count = () => el.querySelectorAll("[data-kp]:checked").length;
      el.querySelectorAll("[data-kp]").forEach((b) => (b.checked = ticks.includes(b.dataset.kp)));
      const score = () => { el.querySelector("#kpScore").textContent = `${count()} / ${total} key points`; };
      el.onchange = () => { ticks = [...el.querySelectorAll("[data-kp]:checked")].map((b) => b.dataset.kp); score(); keep(); };
      score();
      keep();
      const markSaved = () => { const b = el.querySelector("#saveEssay"); b.disabled = true; b.textContent = "Saved"; };
      if (scored) markSaved();
      el.onclick = (e) => {
        const t = e.target.closest("button");
        if (!t) return;
        if (t.id === "saveEssay") {
          if (total) addQuiz({ at: new Date().toISOString(), type: "essay", scope: `${subject.name} past essays`, total, correct: count(), secs });
          logEntry().quiz += qs.length; save();
          // a timed exam keeps its result until you go back to the essays
          scored = true;
          if (deadline) keep(); else drop();
          markSaved();
          toast("Essay score saved to your stats");
        }
        if (t.id === "back") { drop(); render(); }
      };
    }
    el.onchange = null;
    el.onclick = (e) => {
      if (e.target.closest("#reveal")) return review();
      if (e.target.closest("#quit") && confirmQuit()) { drop(); render(); }
    };
    if (saved?.stage === "review" || (deadline && deadline <= Date.now())) review();
    else keep();
    return () => { keep(); offHide(); onScreen.delete(runKey("essay")); clearInterval(tick); };
  }

  /* ----- OSCE ----- */
  function osceFiltered() {
    const c = cfg.osce;
    return byYear(data.osce, c.year).filter((s) => !c.section || s.section === c.section);
  }
  function renderOsce() {
    const c = cfg.osce;
    const list = data.osce;
    if (!list.length) { el.innerHTML = head() + emptyState("osce", subject.name); return paintIcons(el); }
    const saved = savedTest(runKey("osce"), list);
    if (saved) { stop = mockOsce(saved.questions, saved); return; }
    const sections = [...new Set(list.map((s) => s.section).filter(Boolean))];
    const shown = osceFiltered().slice().sort((a, b) => timesSeen(b) - timesSeen(a) || a.title.localeCompare(b.title));
    const ratings = getState().osce;
    el.innerHTML = `${head()}
      <div class="panel form">
        ${sections.length > 1 ? `<div class="field"><span class="label" id="secL">Section</span><div class="chips" role="group" aria-labelledby="secL">
          <button type="button" class="chip" data-sec="" aria-pressed="${!c.section}">All</button>
          ${sections.map((s) => `<button type="button" class="chip" data-sec="${esc(s)}" aria-pressed="${c.section === s}">${esc(s)}</button>`).join("")}</div></div>` : ""}
        ${yearChips(allYears(list), c.year)}
        <div class="field"><span class="label" id="ocL">Mock OSCE: number of stations</span><div class="chips" role="group" aria-labelledby="ocL">
          ${[4, 6, 8, 0].map((x) => `<button type="button" class="chip" data-count="${x}" aria-pressed="${c.count === x}">${x || `All ${shown.length}`}</button>`).join("")}</div></div>
        <div class="field"><span class="label" id="omL">Minutes per station</span><div class="chips" role="group" aria-labelledby="omL">
          ${[0, 5, 7, 10].map((x) => `<button type="button" class="chip" data-omins="${x}" aria-pressed="${c.mins === x}">${x ? `${x} min` : "No timer"}</button>`).join("")}</div></div>
        <div class="row"><button class="btn primary big" type="button" id="go" ${shown.length ? "" : "disabled"}><span class="i" data-i="play"></span>Start mock OSCE</button></div>
      </div>
      <section class="section"><h2>Stations <span class="muted" style="font-size:15px;font-weight:500">· most frequent first</span></h2>
        <div class="grid">${shown.map((s) => `
          <a class="tile station" href="#/past/${subject.key}/osce/${encodeURIComponent(s.id)}">
            <span class="chnum">${timesSeen(s)}×</span>
            <span><h3>${esc(s.title)}</h3>
              <div class="meta">${esc(s.section || "")}${s.section ? " · " : ""}${esc(s.type || "")}</div>
              <div class="meta">${esc(sourceText(s))}</div>
              ${ratings[s.id] ? `<span class="pill ${RATINGS.find((r) => r.key === ratings[s.id].rating)?.cls}" style="margin-top:8px">${RATINGS.find((r) => r.key === ratings[s.id].rating)?.label}</span>` : ""}
            </span></a>`).join("")}</div>
        <p class="muted" style="margin-top:10px;font-size:13px">The number on each station is how many past exams it came up in.</p>
      </section>`;
    paintIcons(el);
    el.onchange = null;
    el.onclick = (e) => {
      const t = e.target.closest("button");
      if (!t) return;
      if (t.dataset.year !== undefined) { c.year = t.dataset.year; return renderOsce(); }
      if (t.dataset.sec !== undefined) { c.section = t.dataset.sec; return renderOsce(); }
      if (t.dataset.count !== undefined) { c.count = +t.dataset.count; return renderOsce(); }
      if (t.dataset.omins !== undefined) { c.mins = +t.dataset.omins; return renderOsce(); }
      if (t.id === "go") { const p = shuffle(osceFiltered()); stop = mockOsce(c.count ? p.slice(0, c.count) : p); }
    };
  }

  function mockOsce(stations, saved) {
    const mins = saved ? saved.mins : cfg.osce.mins;
    let idx = saved?.idx || 0, tick = null, deadline = 0, stage = "run";
    // The station clock keeps running while you're away, so stations that timed out are passed over.
    let resumeAt = mins && saved && saved.stage !== "review" ? saved.deadline ?? Date.now() + saved.left : 0;
    if (resumeAt && resumeAt <= Date.now()) {
      const passed = 1 + Math.floor((Date.now() - resumeAt) / (mins * 60000));
      idx += passed;
      resumeAt += passed * mins * 60000;
    }
    const timedOut = idx >= stations.length;
    idx = Math.min(idx, stations.length - 1);
    onScreen.add(runKey("osce"));
    const left = () => Math.max(0, Math.round((deadline - Date.now()) / 1000));
    const keep = () => {
      if (stage === "done") return;
      saveRun(runKey("osce"), runHash("osce"), { ids: stations.map((s) => s.id ?? s.title), mins, idx, stage, deadline, stations: stations.length,
        left: deadline ? Math.max(0, deadline - Date.now()) : 0 });
    };
    const drop = () => { stage = "done"; clearRun(runKey("osce")); };
    const offHide = onPageHide(keep);
    function show() {
      clearInterval(tick);
      const s = stations[idx];
      deadline = mins ? resumeAt || Date.now() + mins * 60000 : 0;
      resumeAt = 0;
      el.innerHTML = `
        <div class="pagehead"><div><div class="eyebrow">Mock OSCE · ${esc(subject.name)}</div><h2>Station ${idx + 1} of ${stations.length}</h2></div>
          <div class="row">${deadline ? `<span class="pill learn num"><span id="clock">${fmtDuration(left())}</span> left</span>` : ""}
          <button class="btn" type="button" id="quit">Quit</button>
          <button class="btn" type="button" id="endMock">End circuit</button></div></div>
        <div class="studybar"><span>${idx} done</span><div class="bar"><i style="width:${(idx / stations.length) * 100}%"></i></div><span>${stations.length - idx} left</span></div>
        ${stationBody(s, false)}
        <div class="row" style="margin-top:16px"><button class="btn primary big" type="button" id="nextSt">${idx === stations.length - 1 ? "Finish and see answers" : "Next station"}</button></div>`;
      paintIcons(el);
      window.scrollTo({ top: 0 });
      if (deadline) tick = setInterval(() => {
        if (left() <= 0) { clearInterval(tick); toast("Time: move to the next station"); return advance(); }
        const cl = el.querySelector("#clock"); if (cl) cl.textContent = fmtDuration(left());
      }, 1000);
      keep();
    }
    function advance() { if (idx >= stations.length - 1) return reviewAll(); idx++; show(); }
    function reviewAll(again) {
      clearInterval(tick);
      stage = "review"; deadline = 0; keep();
      if (!again) { logEntry().quiz += stations.length; save(); }
      el.innerHTML = `
        <div class="pagehead"><div><div class="eyebrow">Mock OSCE · review</div><h2>Answers for all ${stations.length} stations</h2></div></div>
        <p class="muted">Open each station, compare with the model answers, and rate yourself.</p>
        <div class="results">${stations.map((s, i) => `<details class="result" ${i === 0 ? "open" : ""}><summary><span class="tag">Station ${i + 1} · ${esc(s.section || "")} · ${esc(s.type || "")}</span><span class="q">${esc(s.title)}</span></summary>
          <div class="a">${stationBody(s, true)}</div></details>`).join("")}</div>
        <div class="row" style="margin-top:16px"><button class="btn" type="button" id="backOsce">Back to stations</button></div>`;
      paintIcons(el);
      window.scrollTo({ top: 0 });
    }
    el.onchange = null;
    el.onclick = (e) => {
      const t = e.target.closest("button");
      if (!t) return;
      if (t.id === "nextSt") return advance();
      if (t.id === "endMock") return reviewAll();
      if (t.id === "backOsce") { drop(); return render(); }
      if (t.id === "quit") { if (confirmQuit()) { drop(); render(); } return; }
      stationClick(t, el);
    };
    if (saved?.stage === "review") reviewAll(true);
    else if (timedOut) { toast("Time's up"); reviewAll(); }
    else show();
    return () => { keep(); offHide(); onScreen.delete(runKey("osce")); clearInterval(tick); };
  }

  el.innerHTML = `<p class="loading">Loading past questions…</p>`;
  loadPast(subject.key).then((d) => {
    if (!alive) return;
    data = d;
    if (!type) type = TYPES.map((t) => t.key).find((k) => loadRun(runKey(k)));
    if (!type) type = d.osce.length && !d.mcq.length ? "osce" : d.mcq.length ? "mcq" : d.essay.length ? "essay" : "osce";
    render();
  }).catch(() => { if (alive) el.innerHTML = `<p class="loading">Past questions couldn't load. Check your connection and try again.</p>`; });

  return () => { alive = false; if (stop) stop(); };
}

/* ---------- station rendering (shared by station page and mock circuit) ---------- */
function stationBody(s, withAnswers, open = false) {
  const rating = getState().osce[s.id]?.rating;
  return `
    <article class="panel station-card">
      <div class="tag">${esc(s.section || "")}${s.section ? " · " : ""}${esc(s.type || "")}</div>
      <h3 class="station-title">${esc(s.title)}</h3>
      ${s.scenario ? `<div class="scenario"><b>Candidate instructions</b><p>${multiline(s.scenario)}</p></div>` : ""}
      ${imagesHTML(s.images)}
      <ol class="tasks">${(s.tasks || []).map((t, i) => `
        <li class="task">
          <p class="tq">${multiline(t.q)}</p>
          ${withAnswers ? `
            <div class="ta" ${open ? "" : "hidden"} id="ta-${esc(s.id)}-${i}">${t.fromRecall ? `<span class="pill known">From the recall</span> ` : ""}${multiline(t.a)}</div>
            ${open ? "" : `<button type="button" class="btn small" data-show="ta-${esc(s.id)}-${i}">Show answer</button>`}` : ""}
        </li>`).join("")}</ol>
      ${withAnswers && (s.tasks || []).length > 1 && !open ? `<button type="button" class="btn" data-showall="${esc(s.id)}">Show all answers</button>` : ""}
      ${withAnswers && s.marking?.length ? `<details class="extra"><summary>Marking scheme (from your group) · ${s.marking.reduce((a, m) => a + (+m.marks || 0), 0)} marks</summary>
        <table><tbody>${s.marking.map((m, i) => `<tr><td class="n">${i + 1}</td><td>${esc(m.step)}</td><td class="n">${m.marks || "–"}</td></tr>`).join("")}</tbody></table></details>` : ""}
      ${withAnswers && s.script ? `<details class="extra"><summary>Sample commentary (from your group)</summary><p>${multiline(s.script)}</p></details>` : ""}
      ${withAnswers && s.tips ? `<div class="tips"><b>Examiner tips</b><p>${multiline(s.tips)}</p></div>` : ""}
      ${withAnswers && s.recall ? `<details class="extra"><summary>Original recall</summary><p>${multiline(s.recall)}</p></details>` : ""}
      ${withAnswers ? `<div class="rate"><span class="label">How did you do?</span><div class="chips" role="group" aria-label="Rate yourself">
        ${RATINGS.map((r) => `<button type="button" class="chip" data-rate="${r.key}" data-station="${esc(s.id)}" aria-pressed="${rating === r.key}">${r.label}</button>`).join("")}</div></div>` : ""}
    </article>`;
}

function stationClick(t, root) {
  if (t.dataset.show) {
    const box = root.querySelector(`#${CSS.escape(t.dataset.show)}`);
    if (box) { box.hidden = false; t.remove(); }
    return true;
  }
  if (t.dataset.showall) {
    const card = t.closest(".station-card");
    card.querySelectorAll(".ta").forEach((b) => (b.hidden = false));
    card.querySelectorAll("[data-show]").forEach((b) => b.remove());
    t.remove();
    return true;
  }
  if (t.dataset.rate) {
    getState().osce[t.dataset.station] = { rating: t.dataset.rate, at: new Date().toISOString() };
    save();
    t.parentElement.querySelectorAll("[data-rate]").forEach((b) => b.setAttribute("aria-pressed", String(b === t)));
    toast("Saved");
    return true;
  }
  return false;
}

/* ---------- #/past/:subject/osce/:id ---------- */
export function pastStation(el, params, m) {
  const subject = getSubject(m[1]);
  const id = decodeURIComponent(m[2]);
  if (!subject) { location.replace("#/past"); return; }
  let alive = true;
  el.dataset.book = subject.books[0]?.key || "";
  el.innerHTML = `<p class="loading">Loading station…</p>`;
  loadPast(subject.key).then((d) => {
    if (!alive) return;
    const list = d.osce.slice().sort((a, b) => timesSeen(b) - timesSeen(a) || a.title.localeCompare(b.title));
    const i = list.findIndex((s) => s.id === id);
    if (i < 0) { location.replace(`#/past/${subject.key}?t=osce`); return; }
    const s = list[i];
    const prev = list[i - 1], next = list[i + 1];
    el.innerHTML = `
      <a class="back" href="#/past/${subject.key}?t=osce"><span class="i" data-i="arrow-left"></span>${esc(subject.name)} OSCE stations</a>
      <div class="pagehead"><div><div class="eyebrow">Came up ${timesSeen(s)}× · ${esc(sourceText(s))}</div></div></div>
      <p class="muted" style="margin-bottom:12px">Try each task out loud or on paper first, then show the answer.</p>
      ${stationBody(s, true)}
      <div class="navrow">
        ${prev ? `<a class="btn" href="#/past/${subject.key}/osce/${encodeURIComponent(prev.id)}" aria-label="Previous station"><span class="i" data-i="chevron-left"></span></a>` : `<span></span>`}
        <a class="btn" href="#/past/${subject.key}?t=osce">All stations</a>
        ${next ? `<a class="btn" href="#/past/${subject.key}/osce/${encodeURIComponent(next.id)}" aria-label="Next station"><span class="i" data-i="chevron-right"></span></a>` : `<span></span>`}
      </div>`;
    paintIcons(el);
    el.onclick = (e) => { const t = e.target.closest("button"); if (t) stationClick(t, el); };
  });
  const onKey = (e) => { if (!isTyping(e) && e.key === "Escape") location.hash = `#/past/${subject.key}?t=osce`; };
  document.addEventListener("keydown", onKey);
  return () => { alive = false; document.removeEventListener("keydown", onKey); };
}
