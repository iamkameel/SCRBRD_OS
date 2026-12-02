/**
 * The public pages' in-app switch (PLATFORM_CONTROLS §4.4, D16; db/179), in
 * the API: the cache that holds the platform's answer, and the router that
 * asks it on every request.
 *
 *   - FAIL CLOSED: an answer that is not `true` is off; an error, or no
 *     answer in time, is "unreadable", which serves nothing either (K6: 503,
 *     not 404, and "unreadable" on /api/health, so an outage reads apart from
 *     a decision); a failure is held for a second, an answer for five.
 *   - A MONOTONIC CLOCK by default; an injected clock that goes back drops
 *     what is held (F10).
 *   - ASKED AGAIN before the log or a shell is sent: a request that waited on
 *     the database while the switch went off answers not_available (F11).
 *   - ONE READ for every request in the window, and none while it is held.
 *   - A CHANGE IS THE NEXT REQUEST: forget() (this process's own change, or
 *     another instance's notification) drops the held answer, and a read that
 *     was under way when it came is neither held nor handed to a request that
 *     arrives after it.
 *   - THE ROUTER: the variable is the outer gate (off: the one not-found, and
 *     the switch is never asked); on, switched off in the app, every public
 *     path answers 404 with one line, the same for every path; it comes back
 *     on the next request after the switch does; a follower's Today is null.
 *
 *   node services/api/public/public-switch.test.mjs
 */
import { createServer } from "node:http";
import {
  publicPages, publicSwitch, NOT_FOUND, NOT_AVAILABLE, NOT_AVAILABLE_HTML, UNAVAILABLE, SWITCH_TTL_MS, SWITCH_FAIL_TTL_MS, SWITCH_READ_MS,
} from "./public-api.mjs";

let passes = 0, fails = 0;
const ok = (/** @type {string} */ label, /** @type {unknown} */ cond, detail = "") => {
  if (cond) passes++;
  else { fails++; console.log(`  ✗ ${label}${detail ? ` — ${String(detail).slice(0, 300)}` : ""}`); }
};

console.log("\n── The switch's cache ──");
{
  let t = 1_000_000;
  const now = () => t;
  let answer = true, reads = 0;
  const sw = publicSwitch({ read: async () => { reads++; return answer; }, now });
  ok("the defaults are a few seconds: held 5 s, a failure 1 s, a read given 2 s",
     SWITCH_TTL_MS === 5_000 && SWITCH_FAIL_TTL_MS === 1_000 && SWITCH_READ_MS === 2_000);
  ok("nothing held before the first ask", sw.peek() === null);
  ok("on, as the database says", (await sw.on()) === true && reads === 1);
  answer = false;
  ok("held: the next ask within five seconds reads nothing", (await sw.on()) === true && reads === 1 && sw.peek() === "on");
  t += SWITCH_TTL_MS - 1;
  ok("...still held a millisecond before five seconds", (await sw.on()) === true && reads === 1);
  t += 1;
  ok("at five seconds it is asked again, and the change is seen", (await sw.on()) === false && reads === 2);

  answer = true;
  sw.forget();
  ok("forget(): the very next ask reads, no wait", sw.peek() === null && (await sw.on()) === true && reads === 3);
}
{
  let t = 0;
  const now = () => t;
  let mode = "throw", reads = 0;
  const sw = publicSwitch({ now, read: async () => {
    reads++;
    if (mode === "throw") throw new Error("connection refused");
    if (mode === "null") return /** @type {any} */ (null);
    if (mode === "string") return /** @type {any} */ ("on");
    return true;
  } });
  ok("FAIL CLOSED: the database errs, the pages are off", (await sw.on()) === false && reads === 1);
  ok("...and on() never throws", true);
  ok("K6: an error is \"unreadable\", not \"off\"", (await sw.state()) === "unreadable" && sw.peek() === "unreadable" && reads === 1);
  t += SWITCH_FAIL_TTL_MS - 1;
  ok("a failure is held for a second, not five", (await sw.on()) === false && reads === 1);
  t += 1; mode = "ok";
  ok("...and after it the database is asked again", (await sw.on()) === true && reads === 2);
  ok("...as \"on\"", (await sw.state()) === "on");
  sw.forget(); mode = "null";
  ok("an answer that is not true (no row, null) is off", (await sw.on()) === false && (await sw.state()) === "off");
  sw.forget(); mode = "string";
  ok("...nor is the word \"on\": only true", (await sw.on()) === false && (await sw.state()) === "off");
}
{
  // No answer in time is off, held as a failure.
  let t = 0;
  /** @type {(v: boolean) => void} */
  let release = () => {};
  const sw = publicSwitch({ now: () => t, readMs: 30, read: () => new Promise((r) => { release = r; }) });
  const started = Date.now();
  const got = await sw.on();
  ok("FAIL CLOSED: a database that does not answer within the read's time is off", got === false && Date.now() - started < 1000, String(Date.now() - started));
  release(true);
  await new Promise((r) => setTimeout(r, 5));
  ok("...and the late answer is not held as on", sw.peek() === "unreadable");
}
{
  // One read for every request in the window.
  let reads = 0;
  /** @type {(v: boolean) => void} */
  let release = () => {};
  const sw = publicSwitch({ read: () => { reads++; return new Promise((r) => { release = r; }); } });
  const asks = [sw.on(), sw.on(), sw.on(), sw.on()];
  await new Promise((r) => setTimeout(r, 0));
  release(true);
  const got = await Promise.all(asks);
  ok("four requests at once share one read", reads === 1 && got.every((x) => x === true), `${reads} ${got}`);
}
{
  // forget() while a read is under way: the old answer is neither held nor
  // handed to a request that came after the change.
  let reads = 0;
  /** @type {((v: boolean) => void)[]} */
  const pending = [];
  const sw = publicSwitch({ read: () => { reads++; return new Promise((r) => { pending.push(r); }); } });
  const before = sw.on();
  await new Promise((r) => setTimeout(r, 0));
  sw.forget();
  const after = sw.on();
  await new Promise((r) => setTimeout(r, 0));
  ok("a request after forget() starts a read of its own", reads === 2, String(reads));
  pending[0](true);   // the read from before the change says on
  pending[1](false);  // the read after it says off
  ok("...the request before the change gets the old read's answer", (await before) === true);
  ok("...the request after it gets the new one", (await after) === false);
  ok("...and what is held is the new one", sw.peek() === "off");
}
{
  // F10: the default clock is monotonic, and a clock that goes back drops what is held.
  const src = publicSwitch.toString();
  ok("the switch's own clock is performance.now(), not the wall clock", /now = \(\) => performance\.now\(\)/.test(src), src.slice(0, 200));
  let t = 1_000_000, reads = 0, answer = true;
  const sw = publicSwitch({ now: () => t, read: async () => { reads++; return answer; } });
  ok("on, read once", (await sw.on()) === true && reads === 1);
  answer = false;
  t -= 60_000;   // the clock steps back a minute
  ok("a clock that goes back: what was held is dropped, and the switch is read again", (await sw.on()) === false && reads === 2, String(reads));
  t += 1;
  ok("...and the new answer is held from the new time", (await sw.on()) === false && reads === 2);
  // performance.now() as given: an answer is held, and a real switch reads.
  let r2 = 0;
  const real = publicSwitch({ read: async () => { r2++; return true; } });
  ok("with the default clock, one read is held", (await real.on()) === true && (await real.on()) === true && r2 === 1);
}

console.log("\n── The router ──");
const M1 = "77777777-0000-0000-0000-000000000004";
let queries = 0;
const fakePool = {
  query: async () => ({ rows: [] }),
  connect: async () => ({
    release() {},
    async query(/** @type {string} */ text) {
      if (/^(BEGIN|COMMIT|ROLLBACK)/.test(text) || /set_config|app_session_begin/.test(text)) return { rows: [] };
      queries++;
      // The live strip, empty: enough for the router to answer 200.
      if (/public_live_fixtures/.test(text)) return { rows: [] };
      return { rows: [] };
    },
  }),
};
let switchOn = true, switchReads = 0, switchThrows = false;
let clock = 5_000_000;
/** @param {Partial<import("./public-api.mjs").PublicOptions>} o */
async function serve(o) {
  const site = publicPages({ pool: /** @type {any} */ (fakePool), enabled: true, secret: "s".repeat(40), trustProxyHops: 0, now: () => clock,
    inApp: async () => { switchReads++; if (switchThrows) throw new Error("db down"); return switchOn; }, ...o });
  const srv = createServer(async (req, res) => { if (!(await site.handle(req, res))) { res.writeHead(599); res.end(); } });
  await new Promise((r) => srv.listen(0, "127.0.0.1", () => r(null)));
  const port = /** @type {any} */ (srv.address()).port;
  let ip = 0;
  const get = async (/** @type {string} */ path, method = "GET") => {
    const r = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { "x-forwarded-for": `10.0.0.${++ip % 250}` } });
    return { status: r.status, body: await r.text(), cache: r.headers.get("cache-control"), robots: r.headers.get("x-robots-tag") };
  };
  return { site, get, close: () => new Promise((r) => { site.close(); srv.close(() => r(null)); }) };
}

{
  const off = await serve({ enabled: false, secret: null, inApp: undefined });
  const r = await off.get("/api/public/live");
  ok("the variable off: the one not-found, as before, and the switch is never asked", r.status === 404 && r.body === NOT_FOUND && switchReads === 0);
  ok("...and its state for /api/health is off", (await off.site.switchState()) === "off");
  await off.close();
}
{
  const on = await serve({});
  switchOn = true; switchReads = 0;
  const live = await on.get("/api/public/live");
  ok("both on: the pages are served", live.status === 200, live.body);
  ok("...after one read of the switch", switchReads === 1);
  await on.get("/api/public/live");
  ok("...and the next request inside five seconds reads it no more", switchReads === 1);

  // Switched off in the app; this process changed it (the route's onSwitch).
  switchOn = false;
  on.site.switchChanged();
  const paths = ["/api/public/live", "/api/public/news", `/api/public/matches/${M1}`, `/api/public/matches/${M1}/log`,
                 "/api/public/matches/not-a-uuid", "/api/public/competitions/77777777-0000-0000-0000-000000000099/standings"];
  const answers = await Promise.all(paths.map((p) => on.get(p)));
  ok("switched off: every public path answers 404 on the next request, with no restart",
     answers.every((a) => a.status === 404), answers.map((a) => a.status).join());
  ok("...the same one line for every path, a fixture or none: {\"error\":\"not_available\"}",
     answers.every((a) => a.body === NOT_AVAILABLE) && NOT_AVAILABLE === JSON.stringify({ error: "not_available" }), answers.map((a) => a.body).join(" | "));
  ok("...no-store and noindex on each", answers.every((a) => a.cache === "no-store" && /noindex/.test(a.robots ?? "")));
  const qBefore = queries;
  const shells = await Promise.all([`/live/${M1}`, `/display/${M1}`, `/scorecard/${M1}`].map((p) => on.get(p)));
  ok("...the shells: 404 and \"Not available right now.\", nothing more (§5)",
     shells.every((s) => s.status === 404 && s.body === NOT_AVAILABLE_HTML) && /Not available right now\./.test(NOT_AVAILABLE_HTML)
     && !/link may be wrong|not be public|See today's matches/.test(NOT_AVAILABLE_HTML), shells.map((s) => s.status).join());
  ok("...and nothing behind them was read", queries === qBefore, `${queries - qBefore} queries`);
  ok("...a pavilion screen left on the line looks again each minute", /<meta http-equiv="refresh" content="60" \/>/.test(NOT_AVAILABLE_HTML));
  ok("a POST is still the one not-found", (await on.get("/api/public/live", "POST")).body === NOT_FOUND);
  ok("a follower's Today is null while off", (await on.site.followedToday(["HIL"])) === null);
  ok("/api/health's state: off", (await on.site.switchState()) === "off");

  // Back on, told by another instance (db/179's trigger, through LISTEN).
  switchOn = true;
  on.site.changed({ k: "control", id: "public_pages" });
  ok("a control note from another instance: on again on the next request", (await on.get("/api/public/live")).status === 200);
  ok("/api/health's state: on", (await on.site.switchState()) === "on");

  // Off in the database, told nobody: within five seconds of the clock.
  switchOn = false;
  ok("told nobody: the held answer stands until its five seconds are up", (await on.get("/api/public/live")).status === 200);
  clock += SWITCH_TTL_MS;
  ok("...and at five seconds the pages are off", (await on.get("/api/public/live")).body === NOT_AVAILABLE);

  // The database cannot answer: fail closed, and say so apart from "off" (K6).
  switchOn = true; switchThrows = true;
  clock += SWITCH_TTL_MS;
  const downs = await Promise.all(paths.map((p) => on.get(p)));
  ok("FAIL CLOSED: the switch cannot be read, every public path answers 503 unavailable, nothing served",
     downs.every((d) => d.status === 503 && d.body === UNAVAILABLE && d.cache === "no-store") && UNAVAILABLE === JSON.stringify({ error: "unavailable" }),
     downs.map((d) => `${d.status} ${d.body}`).join(" | "));
  const qDown = queries;
  const downShells = await Promise.all([`/live/${M1}`, `/display/${M1}`].map((p) => on.get(p)));
  ok("...a shell: 503 with the public's same one line", downShells.every((d) => d.status === 503 && d.body === NOT_AVAILABLE_HTML),
     downShells.map((d) => d.status).join());
  ok("...and nothing behind them was read", queries === qDown, `${queries - qDown} queries`);
  ok("/api/health's state: unreadable, not off", (await on.site.switchState()) === "unreadable");
  ok("a follower's Today is null while unreadable", (await on.site.followedToday(["HIL"])) === null);
  ok("...and a 404 not_available stays the answer for a switch that says off", NOT_AVAILABLE !== UNAVAILABLE);
  switchThrows = false;
  clock += SWITCH_FAIL_TTL_MS;
  ok("...and a second later, the database back, they are on", (await on.get("/api/public/live")).status === 200);
  // A school's note drops the cache and leaves the switch's answer held.
  const n = switchReads;
  on.site.changed({ k: "school", id: "11111111-1111-1111-1111-111111111111" });
  await on.get("/api/public/live");
  ok("a school's note does not ask the switch again", switchReads === n);
  await on.close();
}

console.log("\n── Asked again before the log and the shells (F11) ──");
{
  // The header answers at once; the log's read (and, for the shell, the
  // header's) is held open while the switch goes off.
  const M2 = "77777777-0000-0000-0000-000000000005";
  /** @type {(() => void)[]} */
  const gates = [];
  let holdHeader = false, holdLog = false;
  const wait = () => new Promise((r) => { gates.push(() => r(null)); });
  const slowPool = {
    query: async () => ({ rows: [] }),
    connect: async () => ({
      release() {},
      async query(/** @type {string} */ text) {
        if (/^(BEGIN|COMMIT|ROLLBACK)/.test(text) || /set_config|app_session_begin/.test(text)) return { rows: [] };
        if (/public_match_header/.test(text)) {
          if (holdHeader) await wait();
          return { rows: [{ home_label: "Home XI", away_label: "Away XI", home_code: "HOM", status: "scheduled", served_on: "2026-12-02",
                            home_published: true, away_published: false, scores: [] }] };
        }
        if (/public_match_people/.test(text) && holdLog) await wait();
        return { rows: [] };
      },
    }),
  };
  let sOn = true;
  const site = publicPages({ pool: /** @type {any} */ (slowPool), enabled: true, secret: "s".repeat(40), now: () => clock,
    inApp: async () => sOn });
  const srv = createServer(async (req, res) => { if (!(await site.handle(req, res))) { res.writeHead(599); res.end(); } });
  await new Promise((r) => srv.listen(0, "127.0.0.1", () => r(null)));
  const port = /** @type {any} */ (srv.address()).port;
  const get = async (/** @type {string} */ path) => {
    const r = await fetch(`http://127.0.0.1:${port}${path}`, { headers: { "x-forwarded-for": "10.0.1.1" } });
    return { status: r.status, body: await r.text() };
  };
  const settle = () => new Promise((r) => setTimeout(r, 20));

  const plain = await get(`/api/public/matches/${M2}/log`);
  ok("the fixture's log is served while the switch is on", plain.status === 200, `${plain.status} ${plain.body.slice(0, 120)}`);

  site.cache.drop(null);
  holdLog = true;
  const pending = get(`/api/public/matches/${M2}/log`);
  await settle();
  ok("...a log read is under way, past the gate", gates.length === 1, String(gates.length));
  sOn = false;
  site.switchChanged();
  gates.splice(0).forEach((g) => g());
  const late = await pending;
  ok("F11: the switch went off while it waited: the log is not sent, the request answers not_available",
     late.status === 404 && late.body === NOT_AVAILABLE, `${late.status} ${late.body.slice(0, 120)}`);
  holdLog = false;

  sOn = true; site.switchChanged(); site.cache.drop(null);
  holdHeader = true;
  const shellPending = get(`/live/${M2}`);
  await settle();
  sOn = false;
  site.switchChanged();
  gates.splice(0).forEach((g) => g());
  const shell = await shellPending;
  ok("F11: the same for a shell: \"Not available right now.\" and nothing more", shell.status === 404 && shell.body === NOT_AVAILABLE_HTML,
     `${shell.status} ${shell.body.slice(0, 120)}`);
  holdHeader = false;
  site.close();
  await new Promise((r) => srv.close(() => r(null)));
}

// F12's open part (db/181's slice): the switch is read on a connection of
// its own, so a queue on the shared pool cannot time it out.
{
  const { readFileSync } = await import("node:fs");
  const server = readFileSync(new URL("../server.mjs", import.meta.url), "utf8");
  ok("the server reads the switch on a pool of its own, one connection",
     /const switchPool = PUBLIC_ON \? new pg\.Pool\(\{ connectionString: DATABASE_URL, max: 1/.test(server)
     && /inApp: \(\) => readPlatformPublicOn\(switchPool \?\? pool\)/.test(server)
     && !/inApp: \(\) => readPlatformPublicOn\(pool\)/.test(server));
  ok("...which logs a dropped connection rather than crashing, and gives up in two seconds",
     /switchPool\?\.on\("error", \(e\) => console\.error\("public switch pool:", safeErr\(e\)\)\)/.test(server)
     && /connectionTimeoutMillis: 2000, statement_timeout: 2000/.test(server));
}

console.log(`\nPUBLIC SWITCH: ${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
