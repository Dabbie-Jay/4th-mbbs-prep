// Offline support. Network first so updates show up straight away when online; cached copy when offline.
const CACHE = "mbbs4-prep-v100";
const SHELL = [
  "./",
  "index.html",
  "css/styles.css",
  "js/app.js", "js/config.js", "js/merge.js", "js/sync.js", "js/session.js", "js/data.js", "js/store.js", "js/srs.js", "js/ui.js", "js/icons.js",
  "js/views/home.js", "js/views/study.js", "js/views/quiz.js", "js/views/search.js", "js/views/stats.js", "js/views/settings.js",
  "data/index.json", "data/obstetrics.json", "data/gynaecology.json", "data/paediatrics-1.json", "data/paediatrics-2.json", "data/og-part1.json", "data/og-part2.json", "data/mcq/ogp1.json", "data/mcq/ogp2.json",
  "data/mcq/obs.json", "data/mcq/gyn.json", "data/mcq/paeds1.json", "data/mcq/paeds2.json", "js/views/mcq.js",
  "js/mcqRunner.js", "js/views/past.js", "data/past/og.json", "data/past/paeds.json",
  "manifest.webmanifest", "icons/icon.svg",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  const isFont = url.hostname.endsWith("fonts.googleapis.com") || url.hostname.endsWith("fonts.gstatic.com");
  if (!sameOrigin && !isFont) return;

  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok || res.type === "opaque") {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => {
        if (!hit) return caches.match("index.html");
        // Tag the offline copy so the app can warn that it may be out of date.
        const headers = new Headers(hit.headers);
        headers.set("X-From-Cache", "1");
        return new Response(hit.body, { status: hit.status, statusText: hit.statusText, headers });
      }))
  );
});
