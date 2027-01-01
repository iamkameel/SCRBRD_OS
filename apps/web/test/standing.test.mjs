/**
 * Whether somebody is signed in here, was, or chose the demo (lib/standing.js),
 * and the one place a sign-in is seen to end (lib/api.js).
 */
import { api, setToken, signedIn, resetApi } from "../src/lib/api.js";
import { carryOn, choseDemo, drop, endingOf, inDemo, keepPage, leftDemo, askAgain, onStanding, ranOut, signalNow, usedForReal } from "../src/lib/standing.js";
import { onStep, stepPassed, stepSignedOut } from "../src/lib/secondStep.js";

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d); } };
const real = globalThis.fetch;
/** @type {{ path: string, auth: string | null }[]} */
let asked = [];
/** @type {(path: string, auth: string | null) => [number, any] | null} */
let server = () => [200, {}];
globalThis.fetch = /** @type {any} */ (async (/** @type {any} */ url, /** @type {any} */ o) => {
  const path = new URL(url).pathname, auth = o.headers?.authorization ?? null;
  if (path !== "/api/health") asked.push({ path, auth });
  const a = server(path, auth);
  if (!a) throw new TypeError("Failed to fetch");
  return { ok: a[0] < 400, status: a[0], headers: { get: () => null }, json: async () => a[1] };
});
/** @type {string[]} */
const news = [];
onStanding((n) => news.push(n));
const tick = () => new Promise((r) => setTimeout(r, 0));
const refusal = (/** @type {Promise<any>} */ p) => p.then(() => null, (e) => e);

ok("nobody has used it, and it is not the demo", !inDemo() && !usedForReal() && !signedIn());
choseDemo(); ok("Demo is a choice", inDemo() && !signedIn());
setToken("walk-one"); ok("a real sign-in ends it, and only that is kept", !inDemo() && usedForReal());
leftDemo(); ok("leaving the demo forgets no real use", usedForReal());

for (const [status, code] of /** @type {[number, any][]} */ ([[429, "rate_limited"], [500, "session_revoked"], [503, "busy"], [401, undefined], [401, "not_signed_in"], [401, "pad_expired"], [403, "token_expired"]])) {
  ok(`${status} ${code} ends nothing`, endingOf(status, code) === null);
}
ok("the two named endings", endingOf(401, "token_expired") === "ranOut" && endingOf(401, "session_revoked") === "ended");

// No answer.
server = () => null;
await refusal(api("/api/read/matches")); await tick();
ok("no answer is the signal, not the sign-in", signedIn() && !ranOut() && signalNow().lost && !signalNow().unsaved && news.join() === "signal");
await refusal(api("/api/x", { method: "POST", body: {} })); await tick();
ok("a save with none is said as a save", signalNow().unsaved);
server = () => [500, { error: "internal" }];
await refusal(api("/api/read/matches"));
ok("any answer is a signal", !signalNow().lost && signedIn() && !ranOut());

news.length = 0;
server = (p) => (p === "/api/health" ? [200, { ok: true }] : null);
await refusal(api("/api/read/availability")); await tick();
ok("one read that fails while the server answers is not no signal", !signalNow().lost && !news.length);

// Slow, and gone: a read that ran out of time, and whether the server answers.
/** Every request but the health's waits until it is given up. @param {boolean} there  the server's health answers */
const waits = (there) => { const was = globalThis.fetch;
  globalThis.fetch = /** @type {any} */ ((/** @type {any} */ url, /** @type {any} */ o) => (new URL(url).pathname === "/api/health" ? (there ? Promise.resolve({ ok: true }) : Promise.reject(new TypeError("Failed to fetch")))
    : new Promise((_, no) => o.signal.addEventListener("abort", () => no(new DOMException("Aborted", "AbortError"))))));
  return () => { globalThis.fetch = was; }; };
{
  let back = waits(true);
  await refusal(api("/api/read/ratings", { timeoutMs: 5 })); await tick();
  ok("a read out of time while the server answers is a slow page, not no signal", signalNow().slow > 0 && !signalNow().lost && signedIn() && news.join() === "signal");
  const n = signalNow().back;
  askAgain();
  ok("Try again clears it, and what went unanswered is asked again", !signalNow().slow && signalNow().back === n + 1);
  await refusal(api("/api/x", { method: "POST", body: {}, timeoutMs: 5 })); await tick();
  ok("a save out of time is its own screen's to say", !signalNow().slow && !signalNow().lost);
  await refusal(api("/api/read/ratings", { timeoutMs: 5 })); await tick(); await new Promise((r) => setTimeout(r, 5));
  back(); server = () => [200, { rows: [] }];
  const m = signalNow().back; await api("/api/read/matches");
  ok("a request sent since, answered, ends the slowness, and asks nothing again by itself", !signalNow().slow && signalNow().back === m);
  back = waits(false);
  await refusal(api("/api/read/ratings", { timeoutMs: 5 })); await tick();
  ok("a read out of time with no answer from the server's health is no signal", signalNow().lost && !signalNow().slow && signedIn());
  back(); await api("/api/read/matches");
  ok("...until something answers", !signalNow().lost && !signalNow().slow);
}

// The time runs out.
news.length = 0; asked = []; keepPage(true);
server = (_p, auth) => (auth === "Bearer walk-one" ? [401, { error: "token_expired" }] : [200, { rows: [1] }]);
const reads = [api("/api/read/matches"), api("/api/read/users")];
const write = await refusal(api("/api/x", { method: "POST", body: {} }));
await tick();
ok("said once, and the token stays, so nothing reads as the demo", news.join() === "ranOut" && ranOut() && signedIn());
ok("a save is refused, in words that hold once she is back", write?.code === "token_expired" && /^Not saved: .*Press it again\.$/.test(write.detail));
setToken("walk-two");
ok("a new token alone asks nothing again: it may be anybody's", !ranOut() && asked.length === 3, String(asked.length));
carryOn();
ok("the same person: each read is asked once more, as her, and answers", (await Promise.all(reads)).every((r) => r.rows.length === 1)
  && asked.length === 5 && asked.slice(3).every((a) => a.auth === "Bearer walk-two" && a.path.startsWith("/api/read/")));

server = () => [401, { error: "token_expired" }];
const his = refusal(api("/api/read/matches")); await tick(); drop();
ok("anybody else: refused, and never asked again", (await his)?.code === "token_expired" && asked.length === 6);
setToken("walk-three"); keepPage(false);
ok("with no page to keep (the pad's), nothing waits", (await refusal(api("/api/read/matches")))?.code === "token_expired");

setToken("walk-four"); news.length = 0;
await refusal(api("/api/auth/firebase", { method: "POST", body: {} }));
ok("Google's own token running out is not hers", !ranOut() && !news.length);
await refusal(api("/api/matches/1/session/heartbeat", { method: "POST", body: {}, authorize: async () => "ScrbrdPad x" }));
ok("nor is a pad's key", !ranOut() && !news.length);
server = () => [401, { error: "session_revoked" }];
const late = refusal(api("/api/read/matches")); setToken("walk-five"); await late;
ok("nor a late answer to the sign-in before", !news.length && signedIn());
await refusal(api("/api/read/matches"));
ok("ended on purpose is said", news.join() === "ended");

// The second step: a page that may hold what it opened is locked when the sign-in runs out.
/** @type {string[]} */
const steps = [];
onStep((n) => steps.push(n));
stepSignedOut(); ok("never passed: nothing to lock", !steps.length);
stepPassed(new Date(Date.now() - 1000).toISOString()); await tick(); steps.length = 0;
stepSignedOut(); ok("passed, and since run out: locked all the same", steps.join() === "away");
steps.length = 0; stepSignedOut(); ok("...once", !steps.length);

resetApi(); globalThis.fetch = real;
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
