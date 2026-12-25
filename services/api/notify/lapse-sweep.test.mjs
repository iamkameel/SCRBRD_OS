/**
 * The lapse notices' hourly sweep (db/178; notify/lapse-sweep.mjs).
 *
 *   - It asks the database once at start and then every hour, with the one
 *     statement and nothing of its own.
 *   - A failed sweep is logged and does not throw; the next one still runs.
 *   - The concerns nobody has opened (db/213) are asked for on the same clock,
 *     after it, whether or not it failed; their own failure says nothing of them.
 *   - Two never overlap; stop() clears the timer; the timer never keeps the
 *     process up.
 *
 *   node services/api/notify/lapse-sweep.test.mjs
 */
import { SWEEP_EVERY_MS, startLapseSweep } from "./lapse-sweep.mjs";
import { tellWaitingConcerns } from "./waiting-concern.mjs";
import { tellUnreadLinks } from "./unread-links.mjs";

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {unknown} */ c, /** @type {unknown} */ d = undefined) => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 240)}` : ""); } };
const group = (/** @type {string} */ t) => console.log("\n" + t);

/** A fake interval: records its function and period; never fires by itself. */
function fakeTimers() {
  /** @type {{ fn: () => any, ms: number | null, cleared: boolean, unrefd: boolean }} */
  const t = { fn: () => null, ms: null, cleared: false, unrefd: false };
  return {
    t,
    setInterval: (/** @type {() => any} */ fn, /** @type {number} */ ms) => { t.fn = fn; t.ms = ms; return { unref() { t.unrefd = true; } }; },
    clearInterval: () => { t.cleared = true; },
  };
}

group("Once at start, then every hour, with the one statement");
{
  /** @type {string[]} */
  const asked = [];
  const pool = { query: async (/** @type {string} */ text) => { asked.push(text); return { rows: [{ n: 2 }] }; } };
  const timers = fakeTimers();
  const s = startLapseSweep(pool, { ...timers, log: () => {} });
  ok("the first sweep runs at start and counts what it wrote", (await s.first) === 2);
  ok("...with the database's sweep and nothing else", asked.length === 1 && asked[0] === "select feature_grant_lapse_notices() as n");
  ok("the period is an hour", timers.t.ms === SWEEP_EVERY_MS && SWEEP_EVERY_MS === 3_600_000);
  ok("the timer does not keep the process up", timers.t.unrefd);
  await timers.t.fn();
  ok("the timer runs the same sweep", asked.length === 2);
  s.stop();
  ok("stop() clears it", timers.t.cleared);
}

group("A failure is logged, never thrown, and the next sweep still runs");
{
  let calls = 0;
  /** @type {string[]} */
  const logged = [];
  const pool = { query: async () => { calls++; if (calls === 1) throw Object.assign(new Error("boom"), { code: "57P01" }); return { rows: [{ n: 0 }] }; } };
  const timers = fakeTimers();
  const s = startLapseSweep(pool, { ...timers, log: (m) => logged.push(m) });
  ok("the failed sweep answers null", (await s.first) === null);
  ok("...and says so in the server's log, with the code", logged.length === 1 && logged[0].includes("57P01"));
  ok("...naming no grant, no school and no person", !/[0-9a-f]{8}-[0-9a-f]{4}/.test(logged[0]));
  ok("the next one runs", (await s.sweep()) === 0 && calls === 2);
  s.stop();
}

group("On the same clock: the concerns nobody has opened in a day (db/213)");
{
  /** @type {string[]} */
  const asked = [], logged = /** @type {string[]} */ ([]);
  let bad = "";
  const pool = { query: async (/** @type {string} */ text) => { asked.push(text); if (bad && text.includes(bad)) throw Object.assign(new Error("V213 One College"), { code: "57P01" }); return { rows: [{ n: 3 }] }; } };
  const log = (/** @type {string} */ m) => { logged.push(m); };
  const timers = fakeTimers();
  const s = startLapseSweep(pool, { ...timers, log, also: () => tellWaitingConcerns(pool, log) });
  await s.first;
  ok("asked at start, after the lapse notices, with one statement", asked.join("|") === "select feature_grant_lapse_notices() as n|select safeguarding_waiting_told() as n", asked.join("|"));
  await timers.t.fn();
  ok("and again with the hour", asked.length === 4);
  bad = "feature_grant"; await s.sweep();
  ok("asked though the lapse notices failed", asked.length === 6 && logged.length === 1);
  bad = "safeguarding"; const n = await s.sweep();
  ok("its own failure leaves the lapse notices' answer", n === 3 && logged.length === 2);
  ok("...and says the code, and nothing the database said", logged[1].includes("57P01") && !logged[1].includes("V213"), logged[1]);
  bad = "";
  ok("the next one runs", (await tellWaitingConcerns(pool, log)) === 3 && (await s.sweep()) === 3);
  s.stop();
}

group("On the same clock: parent links unread for fourteen days (db/216)");
{
  const logged = /** @type {string[]} */ ([]);
  const log = (/** @type {string} */ m) => { logged.push(m); };
  ok("answers how many notices were written", (await tellUnreadLinks({ query: async (t) => ({ rows: [{ n: t === "select guardian_links_unread_told() as n" ? 2 : -1 }] }) }, log)) === 2);
  ok("a failure is null, with the code and nothing the database said",
    (await tellUnreadLinks({ query: async () => { throw Object.assign(new Error("V216 College"), { code: "57P01" }); } }, log)) === null
      && logged.length === 1 && logged[0].includes("57P01") && !logged[0].includes("V216"));
}

group("Two never overlap");
{
  /** @type {() => void} */
  let release = () => {}; let calls = 0;
  const pool = { query: () => { calls++; return new Promise((r) => { release = () => r({ rows: [{ n: 1 }] }); }); } };
  const timers = fakeTimers();
  const s = startLapseSweep(pool, { ...timers, log: () => {} });
  const second = await s.sweep();
  ok("a sweep asked while one runs does nothing", second === null && calls === 1);
  release();
  ok("...and the first finishes", (await s.first) === 1);
  s.stop();
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
