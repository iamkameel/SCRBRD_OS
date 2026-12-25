// rejudge.mjs (the Laws audit F4, db/121): which later balls' strikers the
// fold re-judges after an amendment voids an older one.
//   node services/api/write/rejudge.test.mjs
import { toRow } from "@scrbrd/scoring";
import { inningsStart, batters, bowler, ball, voidEvent, overCall } from "@scrbrd/scoring";
import { rejudgedStrikers } from "./rejudge.mjs";
import { movesTheOvers } from "./events-api.mjs";
import { MatchFold } from "@scrbrd/scoring";
import { readFileSync } from "node:fs";

let pass = 0, fail = 0;
/** @param {string} n @param {boolean} c @param {string} [d] */
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d); } };
const A = "aaaaaaaa-0000-0000-0000-000000000001", B = "aaaaaaaa-0000-0000-0000-000000000002";
/** Rows as the route reads them: toRow() with seq and the key. @param {any[]} evs */
const rows = (evs) => evs.map((/** @type {any} */ e, /** @type {number} */ k) => ({ ...toRow({ ...e, innings: e.innings ?? 0 }), seq: k + 1, idempotency_key: `k${k + 1}` }));
const base = [inningsStart({ battingTeam: "H", bowlingTeam: "W" }), batters({ striker: A, nonStriker: B }), bowler({ bowler: "Bowler" })];

{
  // 4 a single (A), 5 a four (B), 6 a single (B), 7 two (A); 8 voids 4.
  const evs = [...base, ball({ type: "run", value: 1, striker: A }), ball({ type: "run", value: 4, striker: B }),
    ball({ type: "run", value: 1, striker: B }), ball({ type: "run", value: 2, striker: A })];
  const r = rows(evs);
  r.push({ ...toRow({ ...voidEvent({ target: "k4" }), innings: 0 }), seq: 8, idempotency_key: "k8" });
  const got = rejudgedStrikers(r, {}, { innings: 0, afterSeq: 4 });
  ok("after the void, 5 and 6 are A's and 7 is B's", JSON.stringify(got) === JSON.stringify([{ seq: 5, striker_id: A }, { seq: 6, striker_id: A }, { seq: 7, striker_id: B }]), JSON.stringify(got));
  ok("...nothing before the target, nothing where the stamp is right", rejudgedStrikers(rows(evs), {}, { innings: 0, afterSeq: 4 }).length === 0);
}
{
  // No batters event: the fold has nobody on strike, and re-judges nothing.
  const evs = [inningsStart({ battingTeam: "H", bowlingTeam: "W" }), ball({ type: "run", value: 1, striker: A }), ball({ type: "run", value: 4, striker: B })];
  const r = rows(evs);
  r.push({ ...toRow({ ...voidEvent({ target: "k2" }), innings: 0 }), seq: 4, idempotency_key: "k4" });
  ok("a log with nobody on strike keeps its stamps", rejudgedStrikers(r, {}, { innings: 0, afterSeq: 2 }).length === 0);
}
{
  // A typed-name striker the fold has, where the stamp named a player: NULL.
  const evs = [...base.slice(0, 1), batters({ striker: "T Typed", nonStriker: A }), bowler({ bowler: "Bowler" }),
    ball({ type: "run", value: 1, striker: "T Typed" }), ball({ type: "run", value: 1, striker: A })];
  const r = rows(evs);
  r.push({ ...toRow({ ...voidEvent({ target: "k4" }), innings: 0 }), seq: 6, idempotency_key: "k6" });
  const got = rejudgedStrikers(r, {}, { innings: 0, afterSeq: 4 });
  ok("a typed name faced it: not attributable, NULL", JSON.stringify(got) === JSON.stringify([{ seq: 5, striker_id: null }]), JSON.stringify(got));
}
{
  // The review's B2: db/99 §98 runs the precheck's query word for word, so a
  // seeded database's zero is the query the lead runs on production.
  const marked = (/** @type {string} */ file) => {
    const t = readFileSync(new URL(file, import.meta.url), "utf8");
    const a = t.indexOf("-- precheck:begin"), b = t.indexOf("-- precheck:end");
    return a >= 0 && b > a ? t.slice(a, b) : null;
  };
  const tool = marked("../../../tools/sql/laws121-precheck.sql"), verify = marked("../../../db/99_rls_verify.sql");
  ok("the precheck's query is marked in tools/sql/laws121-precheck.sql", tool != null && tool.includes("ball_event_live"));
  ok("db/99 §98's copy is the precheck's query, word for word", tool != null && tool === verify);
}
{
  // Which removals an approval refuses: one of the over's six with balls after it.
  const at = (/** @type {any[]} */ evs) => evs.map((e, k) => ({ ...e, innings: e.innings ?? 0, id: `k${k + 1}` }));
  const log = at([...base, ball({ type: "run", value: 1 }), ball({ type: "Wd", value: 0 }), ball({ type: "Nb", value: 2 }),
    { ...ball({ type: "run", value: 0 }), notInOver: "fielder_returning" }, ball({ type: "run", value: 2 }), ball({ type: "run", value: 0 })]);
  const moves = (/** @type {string} */ target, l = log) => movesTheOvers(new MatchFold(l, {}).view(), { ...voidEvent({ target }), innings: 0 });
  ok("an older ball of the over moves the overs", moves("k4") === true && moves("k8") === true);
  ok("a wide, a no-ball and a ball the umpire did not count do not", !moves("k5") && !moves("k6") && !moves("k7"));
  ok("...nor the innings' last ball, nor an event that is no ball", !moves("k9") && !moves("k3"));
  // The umpire's word on an over's count is no ball, and moves every later over all the same (Law 17.5).
  const called = at([...base, ball({ type: "run", value: 1 }), overCall({ call: "over", bowler: "b1" }), ball({ type: "run", value: 0 })]);
  ok("the umpire's word on the count moves them, and with nothing after it does not", moves("k5", called) && !moves("k5", called.slice(0, 5)));
  ok("a ball whose later balls were all undone is the last", moves("k8", [...log, { ...voidEvent({ target: "k9" }), innings: 0, id: "k10" }]) === false);
}

console.log(`\nrejudge: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
