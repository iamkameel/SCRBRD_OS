/**
 * The asks' clock (db/238; notify/asks-sweep.mjs): lifts at every turn, the rest
 * at every third; one failing never stops the other; two never overlap; the
 * server says whether identity numbers can be kept; never on a dev-login server
 * unless asked. What is asked, and when, is the database's (db/99 §218).
 *
 *   node services/api/notify/asks-sweep.test.mjs
 */
import { ASKS_EVERY_TURNS, TURN_MS, asksOn, startAsksSweep } from "./asks-sweep.mjs";

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {unknown} */ c, /** @type {unknown} */ d = undefined) => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 240)}` : ""); } };

const timers = () => {
  /** @type {{ fn: () => any, ms: number, cleared: boolean, unrefd: boolean }} */
  const t = { fn: () => null, ms: 0, cleared: false, unrefd: false };
  return { t, setInterval: (/** @type {() => any} */ fn, /** @type {number} */ ms) => { t.fn = fn; t.ms = ms; return { unref() { t.unrefd = true; } }; }, clearInterval: () => { t.cleared = true; } };
};
const LIFTS = "lift_missed_told()", ASKS = "asks_told($1)", AID = "first_aid_watch()", REMIND = "first_aid_remind()", HOME = "parent_home_sweep()";

{
  /** @type {[string, any[] | undefined][]} */ const asked = [];
  const pool = { query: async (/** @type {string} */ text, /** @type {any[] | undefined} */ params = undefined) => { asked.push([text, params]); return { rows: [{ n: text.includes(LIFTS) ? 1 : 4 }] }; } };
  const w = timers(), s = startAsksSweep(pool, { numbersKept: true, setInterval: w.setInterval, clearInterval: w.clearInterval, log: () => {} });
  const first = await s.first;
  ok("at the start: the lifts, the first-aiders, their reminders, then everything else", first?.lifts === 1 && first?.aid === 4 && first?.reminded === 4 && first?.asks === 4 && first?.home === 4 && asked.length === 5 && asked[0][0].includes(LIFTS) && asked[1][0].includes(AID) && asked[2][0].includes(REMIND) && asked[3][0].includes(ASKS) && asked[4][0].includes(HOME), JSON.stringify(asked));
  ok("...saying that numbers can be kept", asked[3][1]?.[0] === true);
  ok("every five minutes, and it never keeps the process up", w.t.ms === TURN_MS && TURN_MS === 300_000 && w.t.unrefd);
  await w.t.fn(); await w.t.fn();
  ok("the two turns after ask about lifts, first-aiders and the parents to be told alone", asked.length === 13 && asked.slice(5).every(([q], i) => q.includes([LIFTS, AID, REMIND, HOME][i % 4])));
  await w.t.fn();
  ok("and the next asks everything again: fifteen minutes", ASKS_EVERY_TURNS === 3 && asked.length === 18 && asked[16][0].includes(ASKS));
  s.stop(); ok("stop() clears it", w.t.cleared);
}
{
  /** @type {string[]} */ const logged = [];
  let bad = LIFTS;
  const pool = { query: async (/** @type {string} */ text) => { if (text.includes(bad)) throw Object.assign(new Error("Rohan Pillay"), { code: "57P01" }); return { rows: [{ n: 2 }] }; } };
  const w = timers(), s = startAsksSweep(pool, { numbersKept: false, setInterval: w.setInterval, clearInterval: w.clearInterval, log: (m) => logged.push(m) });
  const first = await s.first;
  ok("lifts that could not be read stop nothing else", first?.lifts === null && first?.aid === 2 && first?.asks === 2);
  ok("the log has the code and nothing the database said", logged.length === 1 && logged[0].includes("57P01") && !logged[0].includes("Rohan"), logged[0]);
  bad = ASKS; await s.sweep(); await s.sweep(); const again = await s.sweep();
  ok("asks that failed are tried at their next turn, and the lifts still go", again?.lifts === 2 && again?.asks === null && logged.length === 2);
  s.stop();
}
{
  let open = () => {}, calls = 0;
  const held = new Promise((r) => { open = () => r(null); });
  const pool = { query: async () => { calls++; await held; return { rows: [{ n: 0 }] }; } };
  const w = timers(), s = startAsksSweep(pool, { numbersKept: false, setInterval: w.setInterval, clearInterval: w.clearInterval, log: () => {} });
  ok("a slow sweep is not joined by a second", (await w.t.fn()) === null && calls === 1);
  open(); await s.first; s.stop();
}
ok("production asks", asksOn({ NODE_ENV: "production" }) && asksOn({ NODE_ENV: "production", ALLOW_DEV_LOGIN: "1" }));
ok("a dev-login server does not, unless told to", !asksOn({ ALLOW_DEV_LOGIN: "1" }) && asksOn({ ALLOW_DEV_LOGIN: "1", SCRBRD_ASKS: "on" }));
ok("off is off anywhere", !asksOn({ NODE_ENV: "production", SCRBRD_ASKS: "off" }));

console.log(fail ? `\n✗ asks sweep: ${fail} failed, ${pass} passed` : `✓ asks sweep: ${pass} checks`);
process.exit(fail ? 1 : 0);
