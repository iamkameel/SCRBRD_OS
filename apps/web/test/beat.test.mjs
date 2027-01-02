/**
 * A page left open catches up (lib/beat.js), and what must never ask again by itself: a driver's lift card, whose
 * every read is written down. A hand clock and a hand-made document; no DOM, no database.
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/beat.test.mjs
 */
import { readFileSync } from "node:fs";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };

const heard = new Map();
globalThis.document = /** @type {any} */ ({ hidden: false, addEventListener: (k, f) => heard.set(k, f), removeEventListener: (k) => heard.delete(k) });
let clock = 1_000_000, every = null;
const real = { now: Date.now, set: globalThis.setInterval, clear: globalThis.clearInterval };
Date.now = () => clock;
globalThis.setInterval = /** @type {any} */ ((f, ms) => { every = { f, ms }; return 1; });
globalThis.clearInterval = /** @type {any} */ (() => { every = null; });

const { onBeat, BEAT_MS } = await import("../src/lib/beat.js");
let a = 0, b = 0;
const stopA = onBeat(() => a++), stopB = onBeat(() => b++);
ok("one clock for every listener, a minute apart", every?.ms === BEAT_MS && BEAT_MS === 60_000);
every.f();
ok("each is called once a beat", a === 1 && b === 1, [a, b]);
document.hidden = true; every.f();
ok("nothing while the page is hidden", a === 1);
document.hidden = false; clock += 5_000; heard.get("visibilitychange")();
ok("back after a moment: nothing read again", a === 1);
clock += 30_000; heard.get("visibilitychange")();
ok("back after a while: at once", a === 2);
stopA(); every.f();
ok("a listener that stopped is not called", a === 2 && b === 3, [a, b]);
stopB();
ok("with nobody listening, the clock stops", every === null && !heard.has("visibilitychange"));
Date.now = real.now; globalThis.setInterval = real.set; globalThis.clearInterval = real.clear; delete globalThis.document;

const { mayKeepAsking } = await import("../src/views/lifts.jsx");
ok("a waiting family's lift card asks again", mayKeepAsking({ m: [{ as: "family" }] }) === true);
ok("a driver's never does: each read of it is written down", mayKeepAsking({ m: [{ as: "driver" }] }) === false && mayKeepAsking({ m: [{ as: "family" }], n: [{ as: "driver" }] }) === false);
ok("nor a card with nothing on it, or a read that failed", !mayKeepAsking({}) && !mayKeepAsking({ m: null }) && !mayKeepAsking({ m: [] }));
ok("the card asks by that rule", /waiting = state\.key === key && mayKeepAsking\(state\.day\)/.test(readFileSync(new URL("../src/views/lifts.jsx", import.meta.url), "utf8")));

console.log(`\nBEAT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
