#!/usr/bin/env node
/**
 * The routing of / (SCRBRD-142 §6.2, phase 1): one mistake here serves a
 * stranger the app shell, or a returning user a blank page.
 *
 *   1. firebase.json — Hosting answers an existing file before any rewrite,
 *      and answers / with index.html, so index.html is not uploaded; / and
 *      /privacy rewrite to the home page BEFORE the catch-all, which goes to
 *      app.html (vite.config.js writes it); the public shells still reach the
 *      API, the ground display's among them.
 *   2. sw.js, run against a fake worker scope — the home page is never stored
 *      as the app's offline shell, online it is always the network's answer,
 *      offline a returning user gets the app rather than nothing; the shell
 *      is fetched from /app and the v1 cache (which may hold the home page)
 *      is dropped.
 *      A sleeping server's page is never shown while ours is kept, and never
 *      stored; nor is any other fault's.
 *   3. the demo's own shell (/app/demo), which answers for a server
 *      that is down, asleep or waking.
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${d}` : ""); } };

// ── 1 · Hosting ──
const hosting = JSON.parse(readFileSync(join(ROOT, "firebase.json"), "utf8")).hosting;
const rewrites = hosting.rewrites;
const at = (source) => rewrites.findIndex((r) => r.source === source);
ok("index.html is not uploaded, so Hosting cannot answer / with the app", hosting.ignore.includes("index.html"));
ok("/ is the home page", rewrites[at("/")]?.destination === "/home.html");
ok("/privacy is the home page", rewrites[at("/privacy")]?.destination === "/home.html");
ok("...both before the catch-all", at("/") >= 0 && at("/privacy") >= 0 && at("/") < at("**") && at("/privacy") < at("**"));
ok("the catch-all is the app, under the name that is uploaded", rewrites[at("**")]?.destination === "/app.html");
ok("the catch-all is last", at("**") === rewrites.length - 1);
for (const p of ["/api/**", "/live/**", "/scorecard/**", "/display/**", "/table/**", "/fixtures/**"]) {
  ok(`${p} reaches the API`, rewrites[at(p)]?.run?.serviceId === "scrbrd-api" && at(p) < at("/"));
}
const vite = readFileSync(join(ROOT, "apps", "web", "vite.config.js"), "utf8");
ok("the build writes app.html beside index.html", /copyFileSync\(join\(out, "index\.html"\), join\(out, "app\.html"\)\)/.test(vite));
ok("...and has the home entry", /home:\s*"home\.html"/.test(vite));

// ── 2 · The service worker ──
const src = readFileSync(join(ROOT, "apps", "web", "public", "sw.js"), "utf8");
/** A worker scope: listeners, a cache store, and a network that is up or down. */
function worker() {
  /** @type {Record<string, Function>} */
  const on = {};
  /** @type {Map<string, Map<string, any>>} */
  const stores = new Map([["scrbrd-shell-v1", new Map([["/index.html", "HOME-PAGE-STORED-BY-V1"]])]]);
  const net = { up: true, asleep: false, status: 200, fetched: /** @type {string[]} */ ([]) };
  const keyOf = (r) => (typeof r === "string" ? r : new URL(r.url).pathname);
  const caches = {
    open: async (name) => {
      if (!stores.has(name)) stores.set(name, new Map());
      const m = stores.get(name);
      return {
        add: async (r) => { const v = await fetch(r); if (!v.ok) throw new TypeError("not added"); m.set(keyOf(r), v); },
        put: async (r, v) => { m.set(keyOf(r), v); },
      };
    },
    match: async (r) => { for (const m of stores.values()) if (m.has(keyOf(r))) return m.get(keyOf(r)); return undefined; },
    keys: async () => [...stores.keys()],
    delete: async (k) => stores.delete(k),
  };
  const fetch = async (r) => {
    const path = keyOf(r);
    net.fetched.push(path);
    if (!net.up) throw new TypeError("offline");
    if (net.asleep) return { ok: false, status: 503, headers: new Headers({ "x-render-routing": "hibernate-pending-wake" }), body: "THE-HOST'S-PAGE", clone() { return this; } };
    if (net.status !== 200) return { ok: false, status: net.status, headers: new Headers(), body: "A-FAULT", clone() { return this; } };
    const body = path === "/waking.html" ? "WAITING-PAGE" : path === "/" || path === "/home.html" || path === "/privacy" ? "HOME-PAGE" : "APP-SHELL";
    return { ok: true, status: 200, headers: new Headers(), body, clone() { return this; } };
  };
  const self = {
    location: { origin: "https://scrbrd.test" },
    addEventListener: (k, f) => { on[k] = f; },
    skipWaiting: () => {}, clients: { claim: async () => {} },
  };
  vm.runInNewContext(src, { self, caches, fetch, URL, Set, Promise, Response: { error: () => "ERROR" } });
  /** Dispatch a fetch; the response, or "network" when the worker left it alone. */
  const request = async (path, mode = "navigate") => {
    let answered = null;
    on.fetch({ request: { method: "GET", url: `https://scrbrd.test${path}`, mode }, respondWith: (p) => { answered = p; } });
    if (!answered) return "network";
    const r = await answered;
    return typeof r === "string" ? r : r?.body;
  };
  const lifecycle = async (k) => { let w; on[k]({ waitUntil: (p) => { w = p; } }); await w; };
  return { stores, net, request, lifecycle };
}

{
  const w = worker();
  await w.lifecycle("install");
  await w.lifecycle("activate");
  ok("the shell is fetched from /app", w.net.fetched.includes("/app"));
  ok("...into a cache of its own", w.stores.get("scrbrd-shell-v2")?.get("/app") != null);
  ok("the v1 cache, which may hold the home page as its shell, is dropped", !w.stores.has("scrbrd-shell-v1"));

  for (const path of ["/", "/home.html", "/privacy"]) {
    const before = [...w.stores.get("scrbrd-shell-v2").values()].map((v) => v.body).join(",");
    ok(`online, ${path} is the network's home page`, (await w.request(path)) === "HOME-PAGE");
    const after = [...w.stores.get("scrbrd-shell-v2").values()].map((v) => v.body).join(",");
    ok(`...and is never stored as the app's shell`, before === after && !/HOME-PAGE/.test(after), after);
  }
  ok("the app at /app is network first", (await w.request("/app")) === "APP-SHELL");
  ok("the home page's assets are not the worker's to answer from cache as a page",
     (await w.request("/", "no-cors")) === "network");
  for (const path of ["/public-app.js", "/api/public/live", "/try-your-lock.html", "/recover.html", "/waking.html"]) {
    ok(`${path} is left to the network`, (await w.request(path)) === "network");
  }
  const kept = () => w.stores.get("scrbrd-shell-v2")?.get("/app")?.body;
  const PUBLIC = ["/live/x", "/scorecard/x", "/display/x", "/table/x", "/fixtures/x"];
  for (const path of PUBLIC) {
    const before = w.stores.get("scrbrd-shell-v2")?.size;
    ok(`${path} is the network's own answer, and not kept`, (await w.request(path)) === "APP-SHELL" && w.stores.get("scrbrd-shell-v2")?.size === before);
    ok(`...and what it asks for is left alone`, (await w.request(path, "cors")) === "network");
  }

  // The server asleep: its host answers with a page of the host's own.
  w.net.asleep = true;
  for (const path of ["/", "/app", "/app/matches/x", ...PUBLIC]) {
    ok(`asleep, ${path} shows our waiting page`, (await w.request(path)) === "WAITING-PAGE", await w.request(path));
    ok("...and the host's page is not kept as the app", kept() === "APP-SHELL", kept());
  }
  w.net.up = false;
  ok("asleep, then no signal: the app, not the host's page", (await w.request("/app")) === "APP-SHELL");
  w.net.up = true; w.net.asleep = false; w.net.status = 502;
  ok("a fault opens the kept app, and is not kept", (await w.request("/app")) === "APP-SHELL" && kept() === "APP-SHELL");
  w.net.status = 404;
  ok("a page that is not there is said, and is not kept", (await w.request("/app")) === "A-FAULT" && kept() === "APP-SHELL");
  w.net.status = 200;

  w.net.up = false;
  ok("offline, a returning user at / gets the app, not an error page", (await w.request("/")) === "APP-SHELL");
  ok("offline, /app gets the app", (await w.request("/app")) === "APP-SHELL");
}

// ── 3 · The demo (/app/demo) ──
/** A worker scope with real Responses, a network that can be up, down, asleep (never answering) or waking (a 502), and a clock at speed. */
function demoWorker() {
  /** @type {Record<string, Function>} */
  const on = {};
  const m = new Map();
  const at = (r) => new URL(typeof r === "string" ? r : r.url, "https://scrbrd.test").href;
  const net = { state: "up", release: "one", fetched: /** @type {string[]} */ ([]) };
  const fetch = (r) => {
    net.fetched.push(at(r));
    if (net.state === "down") return Promise.reject(new TypeError("offline"));
    if (net.state === "asleep") return new Promise(() => {});
    if (net.state === "waking") return Promise.resolve(new Response("bad gateway", { status: 502 }));
    return Promise.resolve(new Response(/\/app/.test(at(r)) ? `<script src="/assets/index-${net.release}.js"></script>` : `file ${at(r)}`));
  };
  const cache = { match: async (r) => m.get(at(r))?.clone(), put: async (r, v) => { m.set(at(r), v); }, add: async (r) => { m.set(at(r), await fetch(r)); } };
  const self = { location: { origin: "https://scrbrd.test" }, addEventListener: (k, f) => { on[k] = f; }, skipWaiting: () => {}, clients: { claim: async () => {} } };
  vm.runInNewContext(src, { self, fetch, URL, Set, Response, Promise, Error, setTimeout: (/** @type {() => void} */ f) => setTimeout(f, 20),
    caches: { open: async () => cache, match: cache.match, keys: async () => ["scrbrd-shell-v2"], delete: async () => true } });
  const request = async (url, mode = "navigate", client = "") => {
    let answered = null;
    on.fetch({ request: { method: "GET", url: new URL(url, "https://scrbrd.test").href, mode }, clientId: client, resultingClientId: "page-1", respondWith: (p) => { answered = p; } });
    return answered ? (await answered).text() : "network";
  };
  const keep = (urls) => new Promise((done) => { on.message({ data: { type: "demo-keep", urls }, ports: [{ postMessage: (r) => done(r.ok) }], waitUntil: () => {} }); });
  return { net, m, request, keep, install: async () => { let w; on.install({ waitUntil: (p) => { w = p; } }); await w; } };
}
{
  const w = demoWorker();
  await w.install();
  const CSS = "https://fonts.googleapis.com/css2?family=X", ONE = "https://scrbrd.test/assets/index-one.js";
  ok("the demo is kept: its files, its type, then its page", (await w.keep([ONE, "https://scrbrd.test/assets/pad-one.js", CSS, "https://elsewhere.test/x.js", "https://scrbrd.test/api/x"])) === true
     && w.m.has("https://scrbrd.test/assets/pad-one.js") && w.m.has(CSS) && w.m.has("https://scrbrd.test/app/demo"));
  ok("...and nothing else it was asked for", ![...w.m.keys()].some((k) => /elsewhere|\/api\//.test(k)), [...w.m.keys()].join(" "));
  w.net.release = "two";
  ok("online, the demo is the server's page", /index-two/.test(await w.request("/app/demo?home=A")));
  ok("a font on any other page is left alone", (await w.request(CSS, "no-cors", "page-2")) === "network");
  ok("a page of the last release does not store this release's page", (await w.keep([ONE])) === true && /index-one/.test(await w.m.get("https://scrbrd.test/app/demo").clone().text()));
  await w.request("/app");
  for (const state of ["down", "asleep", "waking"]) {
    w.net.state = state;
    ok(`${state}: the demo's own kept page, not the app's newer one`, /index-one/.test(await w.request("/app/demo/coach")));
  }
  ok("...with its type from the phone", /^file/.test(await w.request(CSS, "no-cors", "page-1")));
  w.net.state = "waking";
  ok("the app opens from the phone too, and the fault is not kept", /index-two/.test(await w.request("/app")) && /index-two/.test(await w.m.get("https://scrbrd.test/app").clone().text()));
  w.net.state = "down";
  const fresh = demoWorker(); await fresh.install(); fresh.net.state = "down";
  ok("a file that will not come: not kept, and it says so", (await fresh.keep([ONE])) === false && !fresh.m.has("https://scrbrd.test/app/demo"));
}
const noindex = hosting.headers.filter((h) => h.headers.some((x) => x.key === "X-Robots-Tag" && /noindex/.test(x.value))).map((h) => h.source);
ok("the demo is not for a search engine, on Hosting", noindex.includes("/app/demo") && noindex.includes("/app/demo/**"));

console.log(`\n${"─".repeat(52)}\nHOME ROUTING: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
