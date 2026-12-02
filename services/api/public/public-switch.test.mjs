/**
 * The public pages' in-app switch (PLATFORM_CONTROLS §4.4, D16; db/179), in
 * the API: the cache that holds the platform's answer, and the router that
 * asks it on every request.
 *
 *   - FAIL CLOSED: an error, an answer that is not `true`, or no answer in
 *     time is off; a failure is held for a second, an answer for five.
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
  publicPages, publicSwitch, NOT_FOUND, NOT_AVAILABLE, NOT_AVAILABLE_HTML, SWITCH_TTL_MS, SWITCH_FAIL_TTL_MS, SWITCH_READ_MS,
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
  ok("held: the next ask within five seconds reads nothing", (await sw.on()) === true && reads === 1 && sw.peek() === true);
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
  t += SWITCH_FAIL_TTL_MS - 1;
  ok("a failure is held for a second, not five", (await sw.on()) === false && reads === 1);
  t += 1; mode = "ok";
  ok("...and after it the database is asked again", (await sw.on()) === true && reads === 2);
  sw.forget(); mode = "null";
  ok("an answer that is not true (no row, null) is off", (await sw.on()) === false);
  sw.forget(); mode = "string";
  ok("...nor is the word \"on\": only true", (await sw.on()) === false);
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
  ok("...and the late answer is not held as on", sw.peek() === false);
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
  ok("...and what is held is the new one", sw.peek() === false);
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

  // The database cannot answer: fail closed.
  switchOn = true; switchThrows = true;
  clock += SWITCH_TTL_MS;
  const down = await on.get("/api/public/live");
  ok("FAIL CLOSED: the switch cannot be read, every public path is off", down.status === 404 && down.body === NOT_AVAILABLE);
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

console.log(`\nPUBLIC SWITCH: ${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
