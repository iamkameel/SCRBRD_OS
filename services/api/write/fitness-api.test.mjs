#!/usr/bin/env node
/**
 * A boy's fitness tests (db/268), with no database: what each route passes on, what it never does, and what each of the
 * database's words becomes. Who may, and every limit, is db/99 §247's; the screens are the walk's (browser-fitness).
 *
 *   node services/api/write/fitness-api.test.mjs
 */
import { fitnessRoutes } from "./fitness-api.mjs";
import { READ_QUERIES, RESTRICTED_FIELDS, NOT_EXPORTED, readIsNoStore } from "../read/read-api.mjs";
import { GUARDED } from "../auth/second-step-routes.mjs";
import { signToken } from "../auth/auth.mjs";

let pass = 0, fail = 0;
/** @param {string} n @param {unknown} c @param {unknown} [d] */
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };
const group = (/** @type {string} */ t) => console.log("\n" + t);

const SECRET = "test-not-a-key-test-not-a-key-00", BOY = "00000000-0000-0000-0000-000000000001", TEST = "00000000-0000-0000-0000-000000000002";
const token = signToken({ userId: "00000000-0000-0000-0000-0000000000aa", deviceId: "d", sessionId: "00000000-0000-0000-0000-0000000000bb", epoch: 0 }, SECRET);
/** @type {{ sql: string, args: any[] }[]} */
let asked = [];
let row = /** @type {any} */ ({ ok: true, reason: null, test_id: TEST, value: "2.05" });
const client = {
  query: async (/** @type {any} */ q, /** @type {any[]} */ args = []) => {
    const sql = typeof q === "string" ? q : q.text;
    if (/fitness_/.test(sql)) { asked.push({ sql, args }); return { rows: [row] }; }
    return { rows: [] };
  },
  release() {}, on() {}, removeListener() {},
};
const routes = fitnessRoutes({ pool: /** @type {any} */ ({ connect: async () => client, query: client.query }), secret: SECRET });
/** @param {"record" | "correct"} what @param {any} [body] @param {string} [id] */
const call = async (what, body, id = what === "record" ? BOY : TEST) => {
  asked = [];
  const got = { status: 0, body: /** @type {any} */ (null) };
  const res = { status(/** @type {number} */ s) { got.status = s; return res; }, json(/** @type {any} */ b) { got.body = b; return res; } };
  await routes[what](/** @type {any} */ ({ params: { id }, body, headers: { authorization: `Bearer ${token}` } }), /** @type {any} */ (res));
  return got;
};

group("What is asked of the database");
{
  const r = await call("record", { kind: "hop", side: "left", value: 150, on: "2026-12-01", note: "looked tired", playerName: "x", recordedBy: BOY });
  ok("one result, and nothing else that was sent", r.status === 200 && JSON.stringify(asked.map((a) => a.args)) === JSON.stringify([[BOY, "hop", "left", 150, "2026-12-01"]]), asked);
  ok("...answered with the figure that stands", r.body.ok === true && r.body.id === TEST && r.body.value === 2.05, r.body);
  await call("record", { kind: "beep", value: 9.04 });
  ok("no day is today, which the database says", asked[0].args[4] === null && asked[0].args[2] === null);
  for (const v of ["2.05", null, NaN, Infinity, { a: 1 }, [2]]) {
    await call("record", { kind: "beep", value: v });
    ok(`${JSON.stringify(v)} is passed as no figure`, asked[0]?.args[3] === null, asked);
  }
  ok("a side of the body that is none is refused here", (await call("record", { kind: "hop", side: "both", value: 150 })).status === 422 && asked.length === 0);
  ok("a day that is none is refused here", (await call("record", { kind: "hop", side: "left", value: 150, on: "yesterday" })).status === 400 && asked.length === 0);
  ok("an address that is no id asks nothing, in the word for a boy who is not hers", (await call("record", {}, "x")).body.error === "not_permitted" && asked.length === 0);
  await call("correct", { value: 2.07 });
  ok("one put right", JSON.stringify(asked[0].args) === JSON.stringify([TEST, 2.07]));
  await call("correct", { takeBack: true, value: 2.07 });
  ok("one taken back", JSON.stringify(asked[0].args) === JSON.stringify([TEST, null]));
  const none = await call("correct", {});
  ok("a figure that did not arrive takes nothing back", none.status === 422 && asked.length === 0, none);
}

group("What each word becomes");
for (const [c, status] of /** @type {[string, number][]} */ ([["not_signed_in", 401], ["not_permitted", 403], ["second_step_needed", 403], ["not_under_support", 403], ["switched_off", 403], ["no_yes", 409], ["he_is_out", 409],
  ["record_joined", 409], ["already_changed", 409], ["out_of_range", 422], ["wrong_side", 422], ["not_yet", 422], ["too_long_ago", 422], ["no_such_test", 422]])) {
  row = { ok: false, reason: c, test_id: null, value: null };
  const r = await call("record", { kind: "beep", value: 8 });
  ok(`${c} is ${status}`, r.status === status && r.body.error === c && !("stands" in r.body), r);
}
row = { ok: false, reason: "already_down", test_id: TEST, value: "8" };
{ const r = await call("record", { kind: "beep", value: 9 }); ok("a figure on top of another is told what stands", r.status === 409 && r.body.stands?.id === TEST && r.body.stands?.value === 8, r); }

group("The three reads");
{
  const { fitness, fitness_sheet: sheet, fitness_kinds: kinds } = READ_QUERIES;
  ok("a boy's results come through the table's own rows, and only those that stand", /join capacity_test t on t\.player_id in \(select f from fitness_ids/.test(fitness.text) && /t\.ended_at is null/.test(fitness.text));
  ok("...with nobody's name in them, who recorded it included", !/recorded_by|full_name|app_user/.test(fitness.text));
  ok("the sheet is the database's, in its order", /from fitness_sheet\(/.test(sheet.text) && !/order by/.test(sheet.text));
  ok("none is put in an order of its figures, and none compares two boys", [fitness, sheet, kinds].every((r) => !/rank|avg\(|percent|order by[^)]*value/i.test(r.text)));
  ok("a staff read of either is logged by boy", RESTRICTED_FIELDS.fitness.includes("value") && RESTRICTED_FIELDS.fitness_sheet.includes("done") && typeof fitness.logsReads === "function" && typeof sheet.logsReads === "function");
  ok("neither is kept by a browser or leaves as a file", readIsNoStore("fitness") && readIsNoStore("fitness_sheet") && NOT_EXPORTED.has("fitness") && NOT_EXPORTED.has("fitness_sheet"));
  ok("the second sign-in step is said for both", GUARDED["/api/read/fitness"].covers.join() === "wellness.read" && GUARDED["/api/read/fitness_sheet"].covers.join() === "fitness.test.write");
  ok("a family may say yes where only the tests are on", /feature_enabled\('fitness_tests', player_school\(c\.player_id\), null\)\) as module_on/.test(READ_QUERIES.consents.text));
}

console.log(`\nFITNESS TESTS: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
