/**
 * SCRBRD — offline app shell.
 *
 * Without this, a reload on a ground with no signal fails at the first
 * request: the ball log survives in IndexedDB, but the scorer stares at a
 * browser error page and cannot get back to it. Durable data is only half of
 * "works offline"; the app has to load too.
 *
 * Strategy is deliberately plain — runtime caching, network-first for
 * navigations, cache-first for hashed build assets:
 *
 *   - Build assets carry a content hash in their filename, so a cached one is
 *     never stale. Serving them from cache first is both correct and fast.
 *   - Navigations go to the network first so a deployed update is picked up on
 *     the next load, falling back to the cached shell when offline.
 *   - Nothing is precached from a manifest. The asset names change on every
 *     build, and a precache list that drifts out of step with them is worse
 *     than no precache at all: it fails closed at exactly the wrong moment.
 *
 * API calls are never cached. A stale score is worse than no score, and the
 * scoring path does not read from the network anyway.
 */

// v2 (SCRBRD-142): the app moved to /app and / became the public home page.
// A v1 worker still in charge when / first answered with the home page
// stored THAT as its shell, so v1's cache is dropped on activate below and
// the shell is fetched afresh from where the app now lives. "/app" is the
// app's page on every server: Hosting rewrites it to /app.html, serveClient
// and the dev server answer it with index.html.
const CACHE = "scrbrd-shell-v2";
const SHELL = "/app";
/**
 * The server sleeps when nobody has used it for a while, and until it is up its host answers every address with a page
 * of the host's own, a 503 marked "hibernate". That page is never shown and never kept: a phone that has this worker
 * shows WAKING (ui/wakingPage.js), which opens what was asked for as soon as the server answers.
 */
const WAKING = "/waking.html";
const asleep = (r) => /^hibernate/.test(r.headers.get("x-render-routing") ?? "");
const orWaking = async (r) => (asleep(r) ? (await caches.match(WAKING)) ?? r : r);
/**
 * The public home page (home.html, at / and /privacy). Not the app: never
 * stored as the shell, and never answered from the cache while the network
 * answers. Offline, a returning user — someone who has used the app on this
 * device, since only the app registers this worker — gets the app's shell
 * rather than the browser's error page: a scorer whose bookmark is / still
 * reaches the pad with no signal. A stranger has no worker and never sees it.
 */
const HOME = new Set(["/", "/home.html", "/privacy", "/privacy/"]);

/**
 * The demo (/app/demo, src/demo/index.jsx): handed to a person at a ground, so
 * it opens with no signal and never waits for a sleeping server. For these
 * addresses alone the shell kept on this phone answers when the network has
 * not in DEMO_WAIT_MS. It is the demo's OWN copy of the shell, stored by
 * keepDemo() only after every file it names: the app's shell above moves on at
 * each release, to files the demo may never have fetched.
 */
const DEMO = /^\/app\/demo(\/|$)/;
const DEMO_SHELL = "/app/demo";
// With the pad's own second to draw, open inside three.
const DEMO_WAIT_MS = 1500;
const FONTS = new Set(["https://fonts.googleapis.com", "https://fonts.gstatic.com"]);
/** The pages opened on a demo address: the only ones whose fonts this worker answers. */
const demoPages = new Set();

async function openDemo(request) {
  const kept = (await caches.match(DEMO_SHELL)) ?? (await caches.match(SHELL));
  const net = fetch(request);
  if (!kept) return net.then(orWaking).catch(() => Response.error());
  return Promise.race([
    // A host that answers for a server still waking (a 502, a 503) has not answered with the demo.
    net.then((r) => (r.ok ? r : kept), () => kept),
    new Promise((done) => { setTimeout(() => done(kept), DEMO_WAIT_MS); }),
  ]);
}

/** Keep every file the demo's page names, then the page itself. True when it will open with no signal. */
async function keepDemo(urls) {
  const cache = await caches.open(CACHE);
  const all = urls.map((u) => new URL(u, self.location.origin));
  const files = all.filter((u) => u.origin === self.location.origin && u.pathname.startsWith("/assets/"));
  const keep = async (u) => {
    if (await cache.match(u.href)) return;
    const r = await fetch(u.href);
    if (!r.ok) throw new Error(`not kept: ${u.pathname}`);
    await cache.put(u.href, r);
  };
  // The type is a nicety: without it the demo opens in the phone's own.
  await Promise.allSettled(all.filter((u) => FONTS.has(u.origin)).map(keep));
  await Promise.all(files.map(keep));
  const page = await fetch(DEMO_SHELL);
  const html = page.ok ? await page.clone().text() : "";
  // A page opened from the kept copy after a release names older files than the server's page does: the
  // server's is not stored until a page of its own release asks.
  const named = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
  if (named.length && named.every((p) => files.some((u) => u.pathname === p))) await cache.put(DEMO_SHELL, page);
  return !!(await cache.match(DEMO_SHELL));
}

self.addEventListener("message", (event) => {
  if (event.data?.type !== "demo-keep" || !Array.isArray(event.data.urls)) return;
  event.waitUntil(keepDemo(event.data.urls).catch(() => false).then((ok) => event.ports[0]?.postMessage({ ok })));
});

self.addEventListener("install", (event) => {
  // Take over as soon as possible: a scorer who reloads should get the new
  // worker immediately rather than on some later visit.
  event.waitUntil(caches.open(CACHE).then((c) => Promise.allSettled([c.add(SHELL), c.add(WAKING)])).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) { // fonts, and anything third-party
    if (FONTS.has(url.origin) && demoPages.has(event.clientId)) {
      event.respondWith(caches.match(url.href, { ignoreVary: true }).then((hit) => hit ?? fetch(request)));
    }
    return;
  }
  if (url.pathname.startsWith("/api/")) return;    // never serve a stale score
  // The public match pages (SCRBRD-083) are not the app: their shells are
  // served by the API per fixture, and their bundle has a fixed name. Left to
  // the network, so a public page is never cached as the app's offline shell
  // below, and a stale public bundle is never served from cache.
  // The ground display (/display/, SCRBRD-133) is one of them.
  // Only a sleeping server's page is answered here, with ours.
  if (url.pathname === "/public-app.js") return;
  if (/^\/(live|scorecard|display|table|fixtures)\//.test(url.pathname)) {
    if (request.mode === "navigate") event.respondWith(fetch(request).then(orWaking));
    return;
  }

  // The manifest and the push worker are asked for by the browser itself, and
  // have fixed names: kept here, an old one would be served for ever.
  if (url.pathname === "/manifest.webmanifest" || url.pathname === "/firebase-messaging-sw.js") return;
  // Three pages stand on their own: kept as SHELL, any would open in the app's place offline.
  if (url.pathname === WAKING || url.pathname === "/recover.html" || url.pathname === "/try-your-lock.html" || url.pathname === "/try-your-lock.js") return;

  // The home page: the network's answer, never stored; offline, the app.
  if (HOME.has(url.pathname)) {
    if (request.mode !== "navigate") return;
    event.respondWith(fetch(request).then(orWaking).catch(async () => (await caches.match(SHELL)) ?? Response.error()));
    return;
  }

  // The demo: the network's answer, or the kept shell after DEMO_WAIT_MS. Never stored as the app's shell.
  if (request.mode === "navigate" && DEMO.test(url.pathname)) {
    if (event.resultingClientId) demoPages.add(event.resultingClientId);
    event.respondWith(openDemo(request));
    return;
  }

  // Navigations: network first, cached shell when offline or when the server answers with a fault. Only a page that
  // came back whole is kept: a fault's page kept as the shell would be all a scorer had once his signal went.
  if (request.mode === "navigate") {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(request);
        if (asleep(fresh)) return orWaking(fresh);
        if (fresh.status >= 500) return (await caches.match(SHELL)) ?? fresh;
        if (fresh.ok) (await caches.open(CACHE)).put(SHELL, fresh.clone());
        return fresh;
      } catch {
        return (await caches.match(SHELL)) ?? Response.error();
      }
    })());
    return;
  }

  // Everything else: cache first, then network, caching what comes back.
  event.respondWith((async () => {
    const hit = await caches.match(request);
    if (hit) return hit;
    try {
      const fresh = await fetch(request);
      // A file that is gone is answered with the app's page (firebase.json): kept, that would be the file for ever.
      const page = url.pathname.startsWith("/assets/") && /html/.test(fresh.headers.get("content-type") ?? "");
      if (fresh.ok && !page) (await caches.open(CACHE)).put(request, fresh.clone());
      return fresh;
    } catch {
      return hit ?? Response.error();
    }
  })());
});
