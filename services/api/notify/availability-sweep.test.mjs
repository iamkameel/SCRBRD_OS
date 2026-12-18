/**
 * The availability reminders' sweep (db/201; notify/availability-sweep.mjs).
 *
 *   - It asks the database once at start and then every fifteen minutes, with the one
 *     statement and nothing of its own.
 *   - A failed sweep is logged and does not throw; the next one still runs.
 *   - Two never overlap; stop() clears the timer; the timer never keeps the
 *     process up.
 *   - Production always sweeps; a dev-login server (every walk) only when
 *     AVAILABILITY_REMINDERS=on; off stops it anywhere.
 *
 *   node services/api/notify/availability-sweep.test.mjs
 */
import { SWEEP_EVERY_MS, startAvailabilitySweep, remindersOn } from "./availability-sweep.mjs";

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

group("Once at start, then every fifteen minutes, with the one statement");
{
  /** @type {string[]} */
  const asked = [];
  const pool = { query: async (/** @type {string} */ text) => { asked.push(text); return { rows: [{ n: 2 }] }; } };
  const timers = fakeTimers();
  const s = startAvailabilitySweep(pool, { ...timers, log: () => {} });
  ok("the first sweep runs at start and counts what it wrote", (await s.first) === 2);
  ok("...with the database's sweep and nothing else", asked.length === 1 && asked[0] === "select availability_reminders() as n");
  ok("the period is fifteen minutes", timers.t.ms === SWEEP_EVERY_MS && SWEEP_EVERY_MS === 900_000);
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
  const s = startAvailabilitySweep(pool, { ...timers, log: (m) => logged.push(m) });
  ok("the failed sweep answers null", (await s.first) === null);
  ok("...and says so in the server's log, with the code", logged.length === 1 && logged[0].includes("57P01"));
  ok("...naming no match, no school and no person", !/[0-9a-f]{8}-[0-9a-f]{4}/.test(logged[0]));
  ok("the next one runs", (await s.sweep()) === 0 && calls === 2);
  s.stop();
}

group("Two never overlap");
{
  /** @type {() => void} */
  let release = () => {}; let calls = 0;
  const pool = { query: () => { calls++; return new Promise((r) => { release = () => r({ rows: [{ n: 1 }] }); }); } };
  const timers = fakeTimers();
  const s = startAvailabilitySweep(pool, { ...timers, log: () => {} });
  const second = await s.sweep();
  ok("a sweep asked while one runs does nothing", second === null && calls === 1);
  release();
  ok("...and the first finishes", (await s.first) === 1);
  s.stop();
}

group("Who sweeps");
ok("production (no dev login) sweeps", remindersOn({ NODE_ENV: "production" }) === true);
ok("a dev-login server does not, unless asked", remindersOn({ ALLOW_DEV_LOGIN: "1" }) === false);
ok("production sweeps even with ALLOW_DEV_LOGIN=1, which it never honours",
   remindersOn({ NODE_ENV: "production", ALLOW_DEV_LOGIN: "1" }) === true);
ok("...and does when asked", remindersOn({ ALLOW_DEV_LOGIN: "1", AVAILABILITY_REMINDERS: "on" }) === true);
ok("off stops it anywhere", remindersOn({ AVAILABILITY_REMINDERS: "off" }) === false && remindersOn({ AVAILABILITY_REMINDERS: " OFF " }) === false);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
