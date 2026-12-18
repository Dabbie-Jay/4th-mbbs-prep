// Settings: daily new-card limit, theme, backup/restore, reset.
import { getState, save, exportJSON, replaceState, resetProgress, dayKey, today } from "../store.js";
import { paintIcons } from "../icons.js";
import { toast } from "../ui.js";
import { totalCards } from "../data.js";

export function applyTheme(theme) {
  if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
}

export function settings(el) {
  const st = getState();
  el.innerHTML = `
    <div class="pagehead"><div><div class="eyebrow">Settings</div><h1>Settings</h1></div></div>
    <div class="panel form">
      <div class="field">
        <label for="npd">New cards per day</label>
        <input type="number" id="npd" min="0" max="500" step="5" value="${st.settings.newPerDay}" inputmode="numeric">
        <span class="help">How many unseen cards are introduced each day across all subjects. At ${st.settings.newPerDay || 20} a day, all ${totalCards()} cards take about ${Math.ceil(totalCards() / (st.settings.newPerDay || 20) / 7)} weeks to introduce.</span>
      </div>
      <div class="field">
        <label for="theme">Appearance</label>
        <select id="theme" style="max-width:240px">
          <option value="system" ${st.settings.theme === "system" ? "selected" : ""}>Match my device</option>
          <option value="light" ${st.settings.theme === "light" ? "selected" : ""}>Light</option>
          <option value="dark" ${st.settings.theme === "dark" ? "selected" : ""}>Dark</option>
        </select>
      </div>
    </div>

    <section class="section panel form">
      <div class="field">
        <span class="label">Back up or move your progress</span>
        <span class="help">Progress is stored in this browser only. Export a file to keep a backup, then import it on your phone or another computer.</span>
        <div class="row">
          <button class="btn" type="button" id="export"><span class="i" data-i="download"></span>Export progress</button>
          <label class="btn" for="importFile" style="cursor:pointer"><span class="i" data-i="upload"></span>Import progress</label>
          <input type="file" id="importFile" accept="application/json,.json" hidden>
        </div>
      </div>
      <div class="field">
        <span class="label">Start over</span>
        <span class="help">Clears every card's schedule, your activity history and quiz scores on this device. Settings are kept.</span>
        <div class="row"><button class="btn danger" type="button" id="reset"><span class="i" data-i="rotate"></span>Reset all progress</button></div>
      </div>
    </section>`;
  paintIcons(el);

  el.onchange = async (e) => {
    if (e.target.id === "npd") {
      const v = Math.max(0, Math.min(500, parseInt(e.target.value, 10) || 0));
      e.target.value = v;
      st.settings.newPerDay = v;
      save();
      toast(`New cards per day set to ${v}`);
    } else if (e.target.id === "theme") {
      st.settings.theme = e.target.value;
      save();
      applyTheme(e.target.value);
    } else if (e.target.id === "importFile") {
      const file = e.target.files[0];
      e.target.value = "";
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        if (!data || typeof data.cards !== "object") throw new Error("not a progress file");
        const n = Object.keys(data.cards).length;
        if (!confirm(`Replace the progress on this device with the imported file (${n} cards with history)? This can't be undone.`)) return;
        replaceState(data);
        applyTheme(getState().settings.theme);
        toast("Progress imported");
        settings(el);
      } catch {
        toast("That file isn't a 4th MBBS Prep progress export");
      }
    }
  };

  el.onclick = (e) => {
    const t = e.target.closest("button");
    if (!t) return;
    if (t.id === "export") {
      const blob = new Blob([exportJSON()], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `4th-mbbs-prep-progress-${dayKey(today())}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } else if (t.id === "reset") {
      if (t.dataset.armed) {
        resetProgress();
        toast("All progress cleared");
        settings(el);
      } else {
        t.dataset.armed = "1";
        t.lastChild.textContent = "Tap again to clear everything";
        setTimeout(() => { if (t.isConnected && t.dataset.armed) { delete t.dataset.armed; t.lastChild.textContent = "Reset all progress"; } }, 4000);
      }
    }
  };
}
