/**
 * Careers kept, the server's part (db/255; read/career-keeper.mjs).
 *
 *   - At start it looks for missed marks, then keeps one match a statement
 *     until the database says none is left; each later turn only keeps, and
 *     the look comes round once an hour.
 *   - A failure is logged with its code and nothing else; the next turn runs.
 *   - Turns never overlap; stop() clears the timer and ends a turn in hand; the
 *     timer never keeps the process up.
 *
 *   node services/api/read/career-keeper.test.mjs
 */
import { KEEP_EVERY_MS, MOST_A_TURN, TURNS_A_LOOK, startCareerKeeper } from "./career-keeper.mjs";

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {unknown} */ c, /** @type {unknown} */ d = undefined) => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 240)}` : ""); } };
const group = (/** @type {string} */ t) => console.log("\n" + t);
const LOOK = "select career_keep_missed() as n", KEEP = "select career_keep(1) as n";

/** A database with `left` stale matches, and an interval that never fires by itself. @param {number} left */
function stage(left) {
  const t = { left, asked: /** @type {string[]} */ ([]), logged: /** @type {string[]} */ ([]), ms: 0, cleared: false, unrefd: false, bad: /** @type {Error | null} */ (null) };
  const pool = { query: async (/** @type {string} */ text) => {
    t.asked.push(text);
    if (t.bad) { const e = t.bad; t.bad = null; throw e; }
    return { rows: [{ n: text === KEEP && t.left > 0 ? (t.left--, 1) : 0 }] };
  } };
  const opts = {
    setInterval: (/** @type {() => any} */ _fn, /** @type {number} */ ms) => { t.ms = ms; return { unref() { t.unrefd = true; } }; },
    clearInterval: () => { t.cleared = true; }, log: (/** @type {string} */ m) => { t.logged.push(m); } };
  return { t, start: () => startCareerKeeper(pool, opts) };
}

group("At start, then every fifteen seconds");
{
  const { t, start } = stage(3);
  const k = start();
  ok("it keeps the three there are", (await k.first) === 3);
  ok("after one look, one match a statement, until none is left", t.asked.join("|") === [LOOK, KEEP, KEEP, KEEP, KEEP].join("|"), t.asked.join("|"));
  ok("the period is fifteen seconds, and the timer does not keep the process up", t.ms === KEEP_EVERY_MS && KEEP_EVERY_MS === 15_000 && t.unrefd);
  t.asked.length = 0; t.left = 1;
  ok("the next turn keeps, and does not look", (await k.keep()) === 1 && t.asked.join("|") === [KEEP, KEEP].join("|"), t.asked.join("|"));
  t.asked.length = 0;
  for (let i = 2; i < TURNS_A_LOOK; i++) await k.keep();
  ok("no look within the hour", !t.asked.includes(LOOK));
  await k.keep();
  ok("the look comes round once an hour", t.asked.filter((q) => q === LOOK).length === 1 && TURNS_A_LOOK * KEEP_EVERY_MS === 3_600_000);
  k.stop();
  ok("stop() clears it, and nothing more is asked", t.cleared && (await k.keep()) === null);
}

group("One at a time, and never without end");
{
  const { t, start } = stage(1000);
  const k = start();
  ok("a turn asked for while one runs does nothing", (await k.keep()) === null);
  ok(`a turn keeps ${MOST_A_TURN} at most`, (await k.first) === MOST_A_TURN && t.left === 1000 - MOST_A_TURN);
  const again = k.keep(); k.stop();
  ok("stop() ends the turn in hand", Number(await again) < MOST_A_TURN);
}

group("A failure is logged, never thrown, and the next turn looks again");
{
  const { t, start } = stage(1);
  t.bad = Object.assign(new Error("a match and a name"), { code: "57P01" });
  const k = start();
  ok("the failed turn answers null", (await k.first) === null);
  ok("...and says so with the code and nothing of the error's words", t.logged.length === 1 && t.logged[0].includes("57P01") && !/match and|name/.test(t.logged[0]), t.logged.join("|"));
  t.asked.length = 0;
  ok("the next turn looks, and keeps", (await k.keep()) === 1 && t.asked[0] === LOOK);
  k.stop();
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
