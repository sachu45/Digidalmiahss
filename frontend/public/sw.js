/* Keeps the app itself on the phone: it opens instantly, and an exam in
 * progress can be reloaded without a connection. Exam data is not handled here
 * (see src/lib/phoneStore.ts); requests to /api always go to the network. */
const CACHE = "digidalmia-app-1";
const SHELL = "/";

/** Store the page together with the files it needs, so both always match. */
async function keepShell(response) {
  const cache = await caches.open(CACHE);
  const html = await response.clone().text();
  const files = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
  if (!files.length) return; // not our page (e.g. a login wall)
  const old = await cache.match(SHELL);
  if (old && (await old.text()) === html) return;
  await cache.addAll(files);
  await cache.put(SHELL, response.clone());
  for (const request of await cache.keys()) {
    const { pathname } = new URL(request.url);
    if (pathname !== SHELL && !files.includes(pathname)) await cache.delete(request);
  }
}

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(fetch(SHELL, { cache: "no-cache" }).then((r) => (r.ok ? keepShell(r) : undefined)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

async function page(event) {
  const network = fetch(event.request).then((response) => {
    if (response.ok) event.waitUntil(keepShell(response.clone()).catch(() => {}));
    return response;
  });
  const kept = await caches.match(SHELL);
  if (!kept) return network;
  // weak signal: do not make the student wait for a page the phone already has
  const slow = new Promise((resolve) => setTimeout(() => resolve(kept), 3000));
  return Promise.race([network.catch(() => kept), slow]);
}

async function asset(request) {
  // the page asks with an Origin header, the copy was stored without one
  const kept = await caches.match(request, { ignoreVary: true });
  if (kept) return kept;
  const response = await fetch(request);
  if (response.ok) (await caches.open(CACHE)).put(request, response.clone());
  return response;
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  if (event.request.mode === "navigate") event.respondWith(page(event));
  else if (url.pathname.startsWith("/assets/")) event.respondWith(asset(event.request));
});
