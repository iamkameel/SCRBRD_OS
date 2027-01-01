/**
 * One answer per question on a screen (demo, 4 Dec 2026: the director of
 * sport's Today made 208 requests and settled in 33 seconds).
 *
 * Held here, with a fake fetch and no server:
 *
 *   - readShared(): the same question asked twice while the first is on its
 *     way is one request; asked again while the screen is still opening (a
 *     shared read on its way, or the last answered under QUIET_MS ago) it is
 *     answered from memory; once the screen is quiet, a card opened later
 *     reads afresh; each caller gets its own copy
 *   - nothing is kept past a write, a change of sign-in, forgetReads(), or
 *     SHARE_MS; a failure is never kept; `fresh` (a Retry) asks again
 *   - keyed by the bearer: another sign-in is never given this one's answer
 *   - readOnce(), readLive() and useSummary() read through it; a bumped
 *     nonce is `fresh`
 *   - the cards of a list (lib/matchCards.js): every card asked for in the
 *     same moment is ONE GET /api/match-cards, at most MAX_IDS ids each; a
 *     match asked twice is asked once; a refused match is a card with no
 *     result; a failed read is no card, and is asked again next time
 *   - the app forgets the shared reads on every move and role switch, and the
 *     homes' list readers no longer ask /result or /events a row
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/shared-reads.test.mjs
 */
import { readFileSync } from "node:fs";
import { QUIET_MS, SHARE_MS, api, forgetReads, readShared, resetApi, setToken } from "../src/lib/api.js";
import { readLive, readOnce } from "../src/lib/live.js";
import { FIRST_PART, MAX_IDS, NEXT_PART, cardOf } from "../src/lib/matchCards.js";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };
const group = (t) => console.log("\n" + t);
const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

// ── A fake server ───────────────────────────────────────────────────
let server = (/** @type {string} */ _path, /** @type {string} */ _method) => ({ status: 200, body: { rows: [] } });
/** @type {{path: string, method: string, auth: string | null}[]} */
const calls = [];
/** Requests held until released, to keep a read on its way. */
let hold = null;
globalThis.fetch = async (url, init = {}) => {
  const path = String(url).replace(/^https?:\/\/[^/]+/, "");
  calls.push({ path, method: init.method ?? "GET", auth: init.headers?.authorization ?? null });
  if (hold) await hold;
  const answer = server(path, init.method ?? "GET");
  return { ok: answer.status < 300, status: answer.status, json: async () => structuredClone(answer.body) };
};
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const gets = (p) => calls.filter((c) => c.method === "GET" && c.path === p).length;
const realNow = Date.now;
let skew = 0;
Date.now = () => realNow() + skew;

// ═════════════════════════════════════════════════════
group("Two parts of a screen asking the same question: one request");
{
  resetApi(); calls.length = 0; setToken("token-a");
  server = (path) => (path === "/api/results/to-confirm" ? { status: 200, body: { rows: [{ match_id: "m1" }] } } : { status: 404, body: {} });
  let release;
  hold = new Promise((r) => { release = r; });
  const a = readShared("/api/results/to-confirm");
  const b = readShared("/api/results/to-confirm");
  await tick();
  ok("asked once while the first is on its way", gets("/api/results/to-confirm") === 1, calls);
  release(); hold = null;
  const [ra, rb] = await Promise.all([a, b]);
  ok("both have the answer", ra.rows[0].match_id === "m1" && rb.rows[0].match_id === "m1");
  ra.rows[0].match_id = "changed";
  ok("each caller has its own copy: changing one changes nothing another holds", rb.rows[0].match_id === "m1");
  const c = await readShared("/api/results/to-confirm");
  ok("asked again a moment later: answered from memory, nothing sent", gets("/api/results/to-confirm") === 1 && c.rows[0].match_id === "m1");
  ok("...and the kept answer was not changed by a caller", c.rows[0].match_id === "m1");
  ok("the request carried this sign-in's bearer", calls.every((x) => x.auth === "Bearer token-a"));
}

group("What forgets: SHARE_MS, a Retry, a write, another sign-in, forgetReads()");
{
  resetApi(); calls.length = 0; setToken("token-a");
  let n = 0;
  server = (path, method) => (method === "POST" ? { status: 200, body: { ok: true } } : path === "/api/read/summary" ? { status: 200, body: { rows: [{ n: ++n }] } } : { status: 404, body: {} });
  await readShared("/api/read/summary");
  skew = SHARE_MS + 1;
  const late = await readShared("/api/read/summary");
  ok(`older than ${SHARE_MS / 1000} s: asked again`, gets("/api/read/summary") === 2 && late.rows[0].n === 2);
  // Fifteen quiet seconds: that screen has long opened. A new one opens (a move).
  skew = 0; forgetReads();
  const retry = await readShared("/api/read/summary", { fresh: true });
  ok("a Retry (fresh) asks the server, not memory", gets("/api/read/summary") === 3 && retry.rows[0].n === 3);
  await readShared("/api/read/summary");
  ok("...and its answer is the one kept", gets("/api/read/summary") === 3);
  await api("/api/notifications/x/read", { method: "POST", body: {} });
  const after = await readShared("/api/read/summary");
  ok("after a write, the next read asks the server", gets("/api/read/summary") === 4 && after.rows[0].n === 4);
  setToken("token-b");
  await readShared("/api/read/summary");
  ok("another sign-in is never given the last one's answer", gets("/api/read/summary") === 5 && calls.at(-1).auth === "Bearer token-b");
  setToken("token-a");
  await readShared("/api/read/summary");
  ok("...nor the first's back, once it signs in again", gets("/api/read/summary") === 6);
  forgetReads();
  await readShared("/api/read/summary");
  ok("forgetReads() (a move, a role switch) forgets", gets("/api/read/summary") === 7);
}

group("Kept while the screen opens, and no longer (a card opened later reads afresh)");
{
  resetApi(); calls.length = 0; setToken("token-a");
  let n = 0;
  server = (path) => (path === "/api/read/passport_union_reads" ? { status: 200, body: { rows: [{ n: ++n }] } }
    : path === "/api/read/matches" ? { status: 200, body: { rows: [] } } : { status: 404, body: {} });
  await readShared("/api/read/passport_union_reads");
  // Another read of the screen still on its way: the screen is opening, so the kept answer is given.
  let release;
  hold = new Promise((r) => { release = r; });
  const slow = readShared("/api/read/matches");
  await tick();
  skew = QUIET_MS + 50;
  hold = null;
  const mid = await readShared("/api/read/passport_union_reads");
  ok("a part mounting while another read is on its way: given the kept answer", gets("/api/read/passport_union_reads") === 1 && mid.rows[0].n === 1);
  release(); await slow;
  skew += QUIET_MS + 50;
  const later = await readShared("/api/read/passport_union_reads");
  ok(`the screen quiet for ${QUIET_MS} ms: a card opened now reads afresh, and sees what changed`, gets("/api/read/passport_union_reads") === 2 && later.rows[0].n === 2);
  // Opened once is opened: a sheet tapped open later asks two reads together, and neither is given a kept answer.
  hold = new Promise((r) => { release = r; });
  const other = readShared("/api/read/matches");
  await tick();
  hold = null;
  const tapped = await readShared("/api/read/passport_union_reads");
  release(); await other;
  ok("after the screen has opened, a read beside another on its way still asks afresh", gets("/api/read/passport_union_reads") === 3 && tapped.rows[0].n === 3);
  forgetReads();
  await readShared("/api/read/passport_union_reads"); await readShared("/api/read/passport_union_reads");
  ok("...until the next screen opens (a move, a write): then shared again", gets("/api/read/passport_union_reads") === 4);
  skew = 0;
}

group("A read that set out before a write is not kept");
{
  resetApi(); calls.length = 0; setToken("token-a");
  let n = 0;
  server = (path, method) => (method === "POST" ? { status: 200, body: {} } : { status: 200, body: { rows: [{ n: ++n }] } });
  let release;
  hold = new Promise((r) => { release = r; });
  const early = readShared("/api/read/matches");
  await tick();
  const write = api("/api/fixtures", { method: "POST", body: {} });
  release(); hold = null;
  await Promise.all([early, write]);
  await readShared("/api/read/matches");
  ok("the read after the write asks the server again", gets("/api/read/matches") === 2, calls.map((c) => c.path));
}

group("A failure is never kept; signed out nothing is shared");
{
  resetApi(); calls.length = 0; setToken("token-a");
  let up = false;
  server = () => (up ? { status: 200, body: { rows: [1] } } : { status: 503, body: { error: "down" } });
  let threw = false;
  try { await readShared("/api/read/weather"); } catch { threw = true; }
  ok("the failure reaches the caller", threw);
  up = true;
  const again = await readShared("/api/read/weather");
  ok("...and the next ask asks again, and is answered", gets("/api/read/weather") === 2 && again.rows.length === 1);
  resetApi(); calls.length = 0;
  await readShared("/api/read/weather"); await readShared("/api/read/weather");
  ok("signed out: each ask is its own request (no bearer to share under)", gets("/api/read/weather") === 2);
}

group("The read layer reads through it");
{
  resetApi(); calls.length = 0; setToken("token-a");
  server = (path) => (path.startsWith("/api/read/weather") ? { status: 200, body: { rows: [{ match_id: "m1", temp_c: 21 }] } } : { status: 404, body: {} });
  const [x, y] = await Promise.all([readOnce("weather"), readLive("weather")]);
  ok("readOnce() and readLive() asking together: one request", gets("/api/read/weather") === 1 && x.rows.length === 1 && y.length === 1);
  await readOnce("weather", "", { fresh: true });
  ok("readOnce(…, { fresh }) asks again", gets("/api/read/weather") === 2);
  const live = src("../src/lib/live.js");
  ok("useLive's nonce is a fresh read", /readOnce\(resource, query, \{ fresh: nonce > 0 \}\)/.test(live));
  ok("useSummary reads through readShared, fresh on its nonce", /readShared\("\/api\/read\/summary", \{ fresh: nonce > 0 \}\)/.test(live));
  ok("live.js no longer calls api() for a read", !/\bawait api\(/.test(live));
}

group("A list's cards: one GET /api/match-cards for the moment's asks");
{
  resetApi(); calls.length = 0; setToken("token-a");
  const ID = (n) => `99999999-0000-0000-0000-${String(n).padStart(12, "0")}`;
  /** @type {string[]} */
  const asked = [];
  server = (path) => {
    if (!path.startsWith("/api/match-cards?")) return { status: 404, body: {} };
    const q = new URLSearchParams(path.split("?")[1]);
    const ids = q.get("ids").split(",");
    asked.push(path);
    return { status: 200, body: { cards: ids.map((id) => ({ matchId: id,
      result: id === ID(9) ? null : { matchId: id, result: { text: `Result ${id.slice(-2)}` }, innings: [] },
      ...(q.get("lines") === "1" ? { lines: { innings: [{ runs: 100, batsmen: [], bowlers: [] }], correctedAt: null } } : {}) })) } };
  };
  const [a, b, c, again] = await Promise.all([cardOf(ID(1)), cardOf(ID(2), { lines: true }), cardOf(ID(9)), cardOf(ID(1))]);
  const cardCalls = calls.filter((x) => x.path.startsWith("/api/match-cards"));
  ok("four asks in one moment, two of them the same match: no per-match request", calls.every((x) => !/\/api\/matches\/[^/]+\/(result|events)/.test(x.path)));
  ok("...a request with lines for the one that wanted them, one without for the rest", cardCalls.length === 2
     && asked.some((p) => /ids=99999999-0000-0000-0000-000000000002&lines=1$/.test(p))
     && asked.some((p) => /ids=99999999-0000-0000-0000-000000000001,99999999-0000-0000-0000-000000000009$/.test(p)), asked);
  ok("each card carries its result route's answer", a.result.result.text === "Result 01" && b.result.result.text === "Result 02" && again.result.result.text === "Result 01");
  ok("...the lines where asked for", b.lines?.innings?.[0]?.runs === 100 && a.lines === null);
  ok("a match the route refused is a card with no result", c.result === null);
  a.result.result.text = "changed";
  ok("each asker has its own copy of a card", again.result.result.text === "Result 01" && (await cardOf(ID(1))).result.result.text === "Result 01");
  calls.length = 0;
  await cardOf(ID(2));
  await cardOf(ID(2), { lines: true });
  ok("asked again in the same screen: answered from memory (lines answer an ask without)", calls.length === 0);
  await cardOf(ID(1), { lines: true });
  ok("a card kept without lines does not answer an ask with them", calls.length === 1 && /lines=1/.test(calls[0].path));
  await cardOf(ID(2), { lines: true, fresh: true });
  ok("a Retry (fresh) asks again", calls.length === 2);
  forgetReads(); calls.length = 0;
  await cardOf(ID(2));
  ok("forgotten with the screen's other reads", calls.length === 1);
  calls.length = 0; asked.length = 0;
  await Promise.all(Array.from({ length: MAX_IDS + 1 }, (_, i) => cardOf(ID(100 + i))));
  ok(`more than ${MAX_IDS} at once: asked in parts of ${MAX_IDS}`, asked.length === 2 && asked[0].split("ids=")[1].split(",").length === MAX_IDS, asked.map((p) => p.length));
  // With a scorecard: the first three, then six at a time, one part after another, in the order asked.
  forgetReads(); asked.length = 0;
  const many = Array.from({ length: 11 }, (_, i) => cardOf(ID(200 + i), { lines: true }));
  await many[0];
  ok("with a scorecard: the first three are answered before the rest are", asked.length <= 2 && asked[0].includes(`ids=${[200, 201, 202].map(ID).join(",")}&lines=1`), asked);
  await Promise.all(many);
  ok(`...then ${NEXT_PART} at a time, each match once, in the order asked`, asked.map((p) => new URLSearchParams(p.split("?")[1]).get("ids").split(",").length).join() === [FIRST_PART, NEXT_PART, 2].join()
     && asked.flatMap((p) => new URLSearchParams(p.split("?")[1]).get("ids").split(",")).join() === Array.from({ length: 11 }, (_, i) => ID(200 + i)).join(), asked);
  // Somebody else signs in between two parts: the rest are never asked as them.
  forgetReads(); asked.length = 0;
  const halves = Array.from({ length: 5 }, (_, i) => cardOf(ID(300 + i), { lines: true }).then(() => "read", () => "not read"));
  await halves[0]; setToken("token-z");
  const ends = await Promise.all(halves);
  ok("a part not yet sent when somebody else signs in is not read", ends.slice(0, 3).every((e) => e === "read") && asked.length <= 2 && (asked.length === 1) === (ends[4] === "not read"), [asked, ends]);
  setToken("token-a");
  // A failed read is no card, and is not kept.
  forgetReads(); calls.length = 0;
  const down = server;
  server = () => ({ status: 500, body: { error: "error" } });
  let failed = false;
  try { await cardOf(ID(3)); } catch { failed = true; }
  ok("a failed read rejects (the list says the read failed)", failed);
  server = down;
  const back = await cardOf(ID(3));
  ok("...and is asked again next time", calls.length === 2 && back.result?.result?.text === "Result 03");
  setToken("token-b"); calls.length = 0;
  await cardOf(ID(3));
  ok("another sign-in asks for itself", calls.length === 1 && calls[0].auth === "Bearer token-b");
  // Review N2: an ask queued under one sign-in, and another sign-in before it is sent: never sent under the new one.
  calls.length = 0;
  const queued = cardOf(ID(4)).then(() => "answered", () => "not read");
  setToken("token-c");
  ok("an ask queued under the last sign-in is not sent under the next, and says it was not read",
     (await queued) === "not read" && calls.length === 0, calls);
}

group("Wired: the app forgets on a move, and the homes' lists read their cards in one read");
{
  const app = src("../src/App.jsx");
  // The moves are lib/steps.js's (held one by one in steps.test.mjs); the shell's own, before anybody's steps begin.
  ok("every move of the page forgets the shared reads", /if \(by\(at, section, to\)\) return;\s+forgetReads\(\); setPut\(/.test(app)
     && /const setPage = [^\n]*move\(stepTo,/.test(app) && /const replacePage = [^\n]*move\(stepOver,/.test(app) && (app.match(/setPut\(/g) ?? []).length === 3 && (app.match(/forgetReads\(\);[^\n]*setPut\(/g) ?? []).length === 3);
  ok("...and a role switch begins his steps again, so it forgets too", /const beginAgain = [^\n]*forgetSteps\(\); forgetReads\(\);/.test(app)
     && /handleRoleChange = [\s\S]{0,560}beginAgain\(/.test(app) && /handleShow = [\s\S]{0,200}beginAgain\(/.test(app));
  const dash = src("../src/views/DashboardView.jsx");
  ok("Today's This week reads its results as cards", /function useWeekResults[\s\S]{0,400}useMatchCards\(ids\)/.test(dash) && !/api\(`\/api\/matches\/\$\{id\}\/result`\)/.test(dash));
  const recent = src("../src/views/cockpit/RecentMatches.jsx");
  ok("Recent matches and Last match: one cards read with lines, no result or events read a match",
     /useMatchCards\(ids, \{ lines: true, nonce \}\)/.test(recent) && !/\/api\/matches\/\$\{match\.id\}\/(result|events)/.test(recent));
  const folds = src("../src/lib/liveFolds.js");
  ok("the scorer's home: results as cards", /export function useResultsSaid[\s\S]{0,700}useMatchCards\(ids, \{ nonce \}\)/.test(folds) && !/\/result`\)/.test(folds));
  for (const f of ["../src/views/MatchCentreView.jsx", "../src/views/LeagueView.jsx"]) {
    ok(`${f.split("/").pop()}: a list's results as cards`, /cardOf\(id\)/.test(src(f)) && !/\/api\/matches\/\$\{id\}\/result/.test(src(f)));
  }
  const queue = src("../src/views/cockpit/useQueue.js");
  ok("the queue's results to confirm are a shared read, fresh on its Retry", /readShared\("\/api\/results\/to-confirm", \{ fresh: resultsAgain > 0 \}\)/.test(queue));
  ok("...and so is each fixture's playing conditions", /readShared\(`\/api\/matches\/\$\{match\.id\}\/playing-conditions`, \{ fresh \}\)/.test(queue));
  const cockpit = src("../src/views/cockpit/useCockpit.js");
  ok("the cockpit's live reads (the log moved) are fresh", /readLive\("bowling_spells", q, \{ fresh: true \}\)/.test(cockpit) && /readLive\("bowler_day"[^\n]*\{ fresh: true \}\)/.test(cockpit));
}

Date.now = realNow;
console.log(`\n${"─".repeat(52)}\nSHARED READS: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
