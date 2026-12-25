// Settings: daily new-card limit, theme, backup/restore, reset.
import { getState, save, exportJSON, replaceState, resetProgress, dayKey, today } from "../store.js";
import { paintIcons } from "../icons.js";
import { toast, esc } from "../ui.js";
import { totalCards } from "../data.js";
import { enabled, user, syncStatus, sync, signIn, signOut } from "../sync.js";

export function applyTheme(theme) {
  if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
}

// What the sync panel shows: a sign-in form, or who is signed in and when it last synced.
function syncPanel() {
  const s = syncStatus(), u = user();
  const note = s.state === "busy" ? "Syncing…" : s.state === "error" ? s.message
    : s.at ? `Last synced at ${s.at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.` : "";
  const line = `<span class="help" id="syncNote" role="status">${esc(note)}</span>`;
  if (u) return `
    <div class="field">
      <span class="label">Sync across devices</span>
      <span class="help">Signed in as <b>${esc(u.email)}</b>. Your progress is saved to your account and follows you to any device you sign in on.</span>
      ${line}
      <div class="row"><button class="btn" type="button" id="syncNow">Sync now</button><button class="btn" type="button" id="signOut">Sign out</button></div>
    </div>`;
  return `
    <form class="field" id="signInForm">
      <span class="label">Sync across devices</span>
      <span class="help">Sign in to keep the same progress on your phone and computer.</span>
      <label for="email">Email</label>
      <input type="email" id="email" autocomplete="username" required style="max-width:320px">
      <label for="password">Password</label>
      <input type="password" id="password" autocomplete="current-password" required style="max-width:320px">
      ${line}
      <div class="row"><button class="btn" type="submit">Sign in</button></div>
    </form>`;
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

    ${enabled() ? `<section class="section panel form" id="syncBox">${syncPanel()}</section>` : ""}

    <section class="section panel form">
      <div class="field">
        <span class="label">Back up or move your progress</span>
        <span class="help">${user() ? "Export a file to keep your own backup of your progress." : "Progress is stored in this browser only. Export a file to keep a backup, then import it on your phone or another computer."}</span>
        <div class="row">
          <button class="btn" type="button" id="export"><span class="i" data-i="download"></span>Export progress</button>
          <label class="btn" for="importFile" style="cursor:pointer"><span class="i" data-i="upload"></span>Import progress</label>
          <input type="file" id="importFile" accept="application/json,.json" hidden>
        </div>
      </div>
      <div class="field">
        <span class="label">Start over</span>
        <span class="help">Clears every card's schedule, your activity history and quiz scores ${user() ? "on all your synced devices" : "on this device"}. Settings are kept.</span>
        <div class="row"><button class="btn danger" type="button" id="reset"><span class="i" data-i="rotate"></span>Reset all progress</button></div>
      </div>
    </section>`;
  paintIcons(el);

  // Redraw the panel when sync finishes, without wiping a half-typed password.
  const box = el.querySelector("#syncBox");
  const refresh = () => {
    if (!box.isConnected) return window.removeEventListener("sync-status", refresh);
    const note = box.querySelector("#syncNote");
    if (!user() && box.querySelector("#signInForm")) return;
    if (user() && note && syncStatus().state === "busy") note.textContent = "Syncing…";
    else box.innerHTML = syncPanel();
  };
  if (box) {
    window.addEventListener("sync-status", refresh);
    box.onsubmit = async (e) => {
      e.preventDefault();
      const note = box.querySelector("#syncNote");
      const button = box.querySelector("[type=submit]");
      button.disabled = true;
      note.textContent = "Signing in…";
      try {
        await signIn(box.querySelector("#email").value.trim(), box.querySelector("#password").value);
        toast("Signed in and synced");
        if (box.isConnected) box.innerHTML = syncPanel();
      } catch (err) {
        if (user()) { box.innerHTML = syncPanel(); return; } // signed in, but the first sync failed
        button.disabled = false;
        note.textContent = /not confirmed/i.test(err.message) ? "This account hasn't been confirmed yet. Delete it in Supabase and add it again with Auto Confirm ticked." : err.status === 400 ? "That email or password is not right." : err.status ? err.message : "Couldn't reach the server. Check your connection.";
      }
    };
  }

  el.onchange = async (e) => {
    if (e.target.id === "npd") {
      const v = Math.max(0, Math.min(500, parseInt(e.target.value, 10) || 0));
      e.target.value = v;
      st.settings.newPerDay = v;
      st.settingsAt = Date.now();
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

  el.onclick = async (e) => {
    const t = e.target.closest("button");
    if (!t) return;
    if (t.id === "syncNow") { sync().catch(() => {}); return; }
    if (t.id === "signOut") {
      t.disabled = true;
      await signOut();
      toast("Signed out");
      if (box.isConnected) box.innerHTML = syncPanel();
      return;
    }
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
  return () => window.removeEventListener("sync-status", refresh);
}
