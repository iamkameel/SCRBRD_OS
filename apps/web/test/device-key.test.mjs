/**
 * A phone's own key (lib/deviceKey.js) and when a request asks it (lib/api.js): the
 * next token, a refusal sent once more, no answer, two tabs, and a page left alone.
 */
import { verify, createPublicKey } from "node:crypto";

// A phone: storage of one record, touches, and a clock that can be moved.
/** @type {Map<string, any>} */
const store = new Map();
const later = (/** @type {any} */ req, /** @type {any} */ result) => { queueMicrotask(() => { req.result = result; req.onsuccess?.(); }); return req; };
/** @type {any} */ (globalThis).indexedDB = {
  open: () => later({}, { close() {}, transaction: () => {
    /** @type {any} */ const tx = { objectStore: () => ({ get: (/** @type {string} */ k) => ({ result: store.get(k) }), put: (/** @type {any} */ v, /** @type {string} */ k) => { store.set(k, v); return {}; } }) };
    queueMicrotask(() => queueMicrotask(() => tx.oncomplete?.()));
    return tx;
  } }),
  deleteDatabase: () => { store.clear(); return {}; },
};
const kept = new Map();
/** @type {any} */ (globalThis).localStorage = { getItem: (/** @type {string} */ k) => kept.get(k) ?? null, setItem: (/** @type {string} */ k, /** @type {string} */ v) => kept.set(k, v), removeItem: (/** @type {string} */ k) => kept.delete(k) };
/** @type {Record<string, () => void>} */
const heardBy = {};
/** @type {any} */ (globalThis).addEventListener = (/** @type {string} */ n, /** @type {() => void} */ f) => { heardBy[n] = f; };
const clock = Date.now; let moved = 0;
Date.now = () => clock() + moved;
const MIN = 60_000;

const { api, getToken, readShared, resetApi, setToken, signedIn, timeIsUp } = await import("../src/lib/api.js");
const { keyKept, onStanding, ranOut, signalNow } = await import("../src/lib/standing.js");
const { hold, newKey, renew, resume } = await import("../src/lib/deviceKey.js");
const { setWho } = await import("../src/lib/secondStep.js");

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {any} */ c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d); } };
const refusal = (/** @type {Promise<any>} */ p) => p.then(() => null, (e) => e);
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
/** @type {string[]} */ const news = [];
onStanding((n) => news.push(n));

// The server: tokens t1, t2...; `good` is the one it takes; `says` its answer to a renewal.
let n = 1, good = "", down = false;
/** @type {[number, any] | null} */ let says = null;
/** @type {{ path: string, method: string, auth: string | null, body: any }[]} */ let asked = [];
/** @type {any} */ let jwk = null;
const tokenOf = (/** @type {string} */ sid) => `h.${Buffer.from(JSON.stringify({ sid, n: n++ })).toString("base64url")}.s`;
let signed = 0;
globalThis.fetch = /** @type {any} */ (async (/** @type {any} */ url, /** @type {any} */ o = {}) => {
  const path = new URL(url).pathname, auth = o.headers?.authorization ?? null, body = o.body ? JSON.parse(o.body) : null;
  if (down) throw new TypeError("Failed to fetch");
  const answer = (/** @type {number} */ status, /** @type {any} */ b) => ({ ok: status < 400, status, headers: { get: () => null }, json: async () => b });
  if (path === "/api/health") return answer(200, { ok: true });
  asked.push({ path, method: o.method, auth, body });
  if (path.endsWith("/stay/challenge")) return answer(200, { challenge: "chal" });
  if (path.endsWith("/stay/renew")) {
    if (verify("sha256", Buffer.from(`scrbrd-stay-1.${body.key}.chal.${body.session ?? "-"}`), { key: createPublicKey({ key: jwk, format: "jwk" }), dsaEncoding: "ieee-p1363" }, Buffer.from(body.sig, "base64url"))) signed++;
    if (says) return answer(...says);
    good = tokenOf(body.session ?? "s-new");
    return answer(200, { token: good, resumed: !body.session });
  }
  return auth === `Bearer ${good}` ? answer(200, { rows: [1] }) : answer(401, { error: "token_expired" });
});
const count = (/** @type {string} */ end) => asked.filter((a) => a.path.endsWith(end)).length;
const signIn = async (keep = true, key = "k1") => {
  const made = /** @type {any} */ (await newKey()); jwk = made.jwk;
  good = tokenOf("s1"); setToken(good); await hold({ key, privateKey: made.privateKey, kept: keep });
  asked = []; news.length = 0; says = null; down = false;
};

await signIn();
ok("kept on the phone, and the page can't read the private half", keyKept() && store.get("me")?.key === "k1" && store.get("me").privateKey.extractable === false);
await api("/api/read/a");
ok("while the token is good nothing is asked of the key", count("/stay/renew") === 0 && !timeIsUp());

// From twenty minutes: beside the request, not before it.
moved += 21 * MIN; const first = getToken();
ok("App is told to ask", timeIsUp());
await api("/api/read/a"); await tick();
ok("late in its half hour the next token is asked for beside the request", count("/stay/renew") === 1 && asked.find((a) => a.path === "/api/read/a")?.auth === `Bearer ${first}` && getToken() !== first);
ok("signed over the server's words, for the session it holds", signed === 1 && asked.find((a) => a.path.endsWith("/renew"))?.body.session === "s1");

// Refused though the phone thought it good: a read and a save are each sent once more.
good = "h.other.s"; asked = [];
const [r, w] = await Promise.all([api("/api/read/a"), api("/api/x", { method: "POST", body: { typed: 1 } })]);
ok("refused as over: renewed once for both, and each sent again", r.rows && w.rows && count("/stay/renew") === 1 && count("/api/x") === 2 && news.length === 0, JSON.stringify(asked.map((a) => a.path)));

// Shared reads are the person's, not the token's.
asked = []; const a1 = readShared("/api/read/shared"); await a1; await renew(); await readShared("/api/read/shared");
ok("a renewed token forgets no shared read", count("/read/shared") === 1);

// Over by the phone's clock: it is renewed before it is sent.
moved += 45 * MIN; asked = [];
await api("/api/x", { method: "POST", body: {} });
ok("once the half hour is over a request waits for the next token", asked.map((a) => a.path).join() === "/api/auth/stay/challenge,/api/auth/stay/renew,/api/x");

// No answer ends nothing.
moved += 45 * MIN; down = true; asked = [];
const none = await refusal(api("/api/x", { method: "POST", body: {} })); await tick();
ok("no signal: refused as that, still signed in, and said as a save", none && !none.status && signedIn() && !ranOut() && signalNow().lost && signalNow().unsaved);
down = false; says = [429, { error: "rate_limited" }];
ok("too many ends nothing", (await refusal(api("/api/read/a")))?.status === 429 && !ranOut());
says = [401, { error: "stay_proof" }]; asked = [];
ok("a proof that was not right is asked for once more, and ends nothing", (await refusal(api("/api/read/a")))?.code === "stay_proof" && count("/stay/renew") === 2 && !ranOut());
says = null; ok("and then it goes on", (await api("/api/read/a")).rows);

// The server's two endings.
moved += 45 * MIN; says = [401, { error: "stay_over" }]; news.length = 0;
const over = await refusal(api("/api/x", { method: "POST", body: {} }));
ok("time is up: the page is kept, the save said", ranOut() && news.includes("ranOut") && /^Not saved: /.test(over?.detail) && signedIn());
ok("and no refresh asks with it again", store.get("me")?.over === true && (await resume()).how === "over");
await signIn(); moved += 45 * MIN; says = [401, { error: "session_revoked" }];
await refusal(api("/api/read/a"));
ok("ended on purpose is said as that", news.includes("ended") && !ranOut());

// After a refresh.
await signIn(); const back = await resume();
ok("a refresh: a token for a new session", back.how === "renewed" && back.token && asked.at(-1)?.body.session === null);
setToken(back.token, { sameKey: true }); back.resumed?.();
ok("which leaves the key where it is", store.get("me")?.key === "k1" && keyKept());
setToken("h.another.s");
ok("anybody else's token, or none, takes it off the phone", !store.size && !keyKept());
await signIn(); resetApi();
ok("signing out takes it at once, asking nobody", !store.size && !keyKept() && !asked.length);

// Another tab signed somebody else in.
await signIn(true, "k2"); store.set("me", { key: "k3" }); moved += 45 * MIN;
await refusal(api("/api/read/a"));
ok("a tab whose key is no longer the phone's renews no more", ranOut() && count("/stay/renew") === 0 && store.get("me").key === "k3");

// Left untouched.
await signIn(false);
ok("not kept: in this page alone", !store.size && !keyKept());
moved += 21 * MIN; heardBy.pointerdown(); await api("/api/read/a"); await tick();
ok("it renews while somebody is there", count("/stay/renew") === 1);
moved += 31 * MIN; ok("untouched for half an hour: App is told", timeIsUp());
heardBy.pointerdown(); await refusal(api("/api/read/a"));
ok("and a touch after that does not open it", ranOut() && count("/stay/renew") === 1);
await signIn(); moved += 31 * MIN; await api("/api/read/a");
ok("a parent's kept phone waits for no touch", !ranOut());
setWho(() => ({ assignments: [], officer: false, asked: true }));
await signIn(); moved += 31 * MIN; await refusal(api("/api/read/a"));
ok("staff with private records are covered when they leave it", ranOut() && count("/stay/renew") === 0);
news.length = 0; heardBy.pointerdown(); await tick();
ok("and a touch asks the server, whose word it is", !ranOut() && news.includes("again") && count("/stay/renew") === 1);

resetApi(); Date.now = clock;
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
