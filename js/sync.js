// Signs in to Supabase and keeps the progress on this device and online in step.
import { config } from "./config.js";
import { getState, adopt, onSave } from "./store.js";
import { merge, same } from "./merge.js";

const SESSION = "mbbs4-prep-session";
const OWNER = "mbbs4-prep-owner"; // whose progress is on this device
const BACKUP = "mbbs4-prep-before-switch";

export const enabled = () => !!(config.url && config.key);

const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } };
let session = read(SESSION);
let status = { state: "idle", at: null, message: "" };

export const user = () => session?.user || null;
export const syncStatus = () => status;

const emit = (name) => window.dispatchEvent(new CustomEvent(name));
function setStatus(state, message = "") {
  status = { state, message, at: state === "ok" ? new Date() : state === "idle" ? null : status.at };
  emit("sync-status");
}

function keep(next) {
  session = next;
  if (next) localStorage.setItem(SESSION, JSON.stringify(next));
  else localStorage.removeItem(SESSION);
}

async function call(path, { method = "GET", body, token, prefer } = {}) {
  const headers = { apikey: config.key };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers["Content-Type"] = "application/json";
  if (prefer) headers.Prefer = prefer;
  const res = await fetch(config.url.replace(/\/+$/, "") + path, { method, headers, body: body && JSON.stringify(body), cache: "no-store" });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch {}
  if (!res.ok) {
    const err = new Error(json?.msg || json?.error_description || json?.message || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return json;
}

const toSession = (r) => ({
  access_token: r.access_token,
  refresh_token: r.refresh_token,
  expires_at: Date.now() + (r.expires_in || 3600) * 1000,
  user: { id: r.user.id, email: r.user.email },
});

async function token() {
  if (session.expires_at - Date.now() > 60000) return session.access_token;
  try {
    keep(toSession(await call("/auth/v1/token?grant_type=refresh_token", { method: "POST", body: { refresh_token: session.refresh_token } })));
  } catch (err) {
    if ([400, 401, 403].includes(err.status)) { keep(null); err.message = "Your sign-in expired. Please sign in again."; }
    throw err;
  }
  return session.access_token;
}

export async function signIn(email, password) {
  const r = await call("/auth/v1/token?grant_type=password", { method: "POST", body: { email, password } });
  keep(toSession(r));
  await sync();
}

export async function signOut() {
  const t = session?.access_token;
  await sync().catch(() => {});
  keep(null);
  setStatus("idle");
  if (t) call("/auth/v1/logout?scope=local", { method: "POST", token: t }).catch(() => {});
}

async function once() {
  const access = await token();
  const id = session.user.id;
  const rows = await call(`/rest/v1/progress?select=data,updated_at&user_id=eq.${id}`, { token: access });
  const row = rows[0];
  if (session?.user.id !== id) return true; // signed out or switched while waiting

  // From here to adopt() nothing awaits, so no study can slip in between reading and writing.
  const local = getState();
  const owner = localStorage.getItem(OWNER);
  const switched = owner && owner !== id; // someone else's progress is on this device: don't mix it in
  if (switched) localStorage.setItem(BACKUP, JSON.stringify({ owner, ...local }));
  const next = switched ? { ...(row?.data || {}), settings: { ...local.settings, ...(row?.data.settings || {}) } }
    : row ? merge(local, row.data) : local;
  if (!same(local, next)) { adopt(next); emit("progress-synced"); }
  localStorage.setItem(OWNER, id);

  if (row && same(getState(), row.data)) return true;
  const data = JSON.parse(JSON.stringify(getState()));
  if (!row) {
    await call("/rest/v1/progress", { method: "POST", token: access, body: { user_id: id, data } });
    return true;
  }
  // Only overwrite the version we just read; if another device saved in between, go round again.
  const updated = await call(`/rest/v1/progress?user_id=eq.${id}&updated_at=eq.${encodeURIComponent(row.updated_at)}`,
    { method: "PATCH", token: access, body: { data }, prefer: "return=representation" });
  return updated.length > 0;
}

let running = null, again = false;

export function sync() {
  if (!enabled() || !session) return Promise.resolve();
  if (running) { again = true; return running; }
  running = (async () => {
    setStatus("busy");
    try {
      let tries = 0;
      do {
        again = false;
        if (!(await once())) again = true;
      } while (again && session && ++tries < 4);
      setStatus("ok");
    } catch (err) {
      setStatus("error", navigator.onLine === false || !err.status && err instanceof TypeError
        ? "Couldn't reach the server. Your progress is safe on this device and will sync later."
        : err.message);
      throw err;
    } finally {
      running = null;
    }
  })();
  return running;
}

export function startSync() {
  if (!enabled()) return;
  const quietly = () => sync().catch(() => {});
  let timer = null;
  onSave(() => { clearTimeout(timer); timer = setTimeout(quietly, 4000); });
  window.addEventListener("online", quietly);
  document.addEventListener("visibilitychange", quietly);
  quietly();
}
