#!/usr/bin/env node
/**
 * A sponsor's placement ended early (db/269), with no database: what the route passes on, what each answer becomes, and
 * what is dropped once it is down. Who may, and every limit, is db/99 §248's; the screen is the walk's (browser-sponsor-end).
 *
 *   node services/api/write/sponsor-end-api.test.mjs
 */
import { readFileSync } from "node:fs";
import { sponsorRoutes } from "./scouting-api.mjs";
import { READ_QUERIES } from "../read/read-api.mjs";
import { signToken } from "../auth/auth.mjs";

let pass = 0, fail = 0;
/** @param {string} n @param {unknown} c @param {unknown} [d] */
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };

const SECRET = "test-not-a-key-test-not-a-key-00", ID = "00000000-0000-0000-0000-00000000000a", MATCH = "00000000-0000-0000-0000-00000000000b";
const token = signToken({ userId: "00000000-0000-0000-0000-0000000000aa", deviceId: "d", sessionId: "00000000-0000-0000-0000-0000000000bb", epoch: 0 }, SECRET);
/** @type {any[][]} */ let asked = [];
/** @type {any[]} */ let told = [];
let row = /** @type {any} */ (null);
const client = {
  query: async (/** @type {any} */ q, /** @type {any[]} */ args = []) => {
    const sql = typeof q === "string" ? q : q.text;
    if (/sponsorship_end\(/.test(sql)) { asked.push(args); return { rows: [row] }; }
    return { rows: [] };
  },
  release() {}, on() {}, removeListener() {},
};
const routes = sponsorRoutes({ pool: /** @type {any} */ ({ connect: async () => client, query: client.query }), secret: SECRET, onChange: (n) => told.push(n) });
/** @param {any} body @param {any} answer @param {string} [id] */
const call = async (body, answer, id = ID) => {
  asked = []; told = []; row = answer;
  const got = { status: 200, body: /** @type {any} */ (null) };
  const res = { status(/** @type {number} */ s) { got.status = s; return res; }, json(/** @type {any} */ b) { got.body = b; return res; } };
  await routes.end(/** @type {any} */ ({ params: { id }, body, headers: { authorization: `Bearer ${token}` } }), /** @type {any} */ (res));
  return got;
};
const done = { ok: true, reason: null, already: false, word: null, match_id: null }, no = (/** @type {string} */ reason, /** @type {any} */ word = null) => ({ ok: false, reason, already: false, word, match_id: null });

let r = await call({ reason: "The school asked for it", endedBy: MATCH, endedAt: "2020-01-01" }, done);
ok("the placement and the reason, and nothing else that was sent", r.status === 200 && JSON.stringify(asked) === JSON.stringify([[ID, "The school asked for it"]]), asked);
ok("done, and not before", r.body.ok === true && r.body.already === false, r.body);
ok("the school's in general: every public page is asked afresh", told.length === 1 && told[0].k !== "match", told);
await call({ reason: "The school asked for it" }, { ...done, match_id: MATCH });
ok("one fixture's: that fixture's page is", JSON.stringify(told) === JSON.stringify([{ k: "match", id: MATCH }]), told);
r = await call({ reason: "again, please" }, { ...done, already: true });
ok("sent twice is done once, and says so", r.status === 200 && r.body.already === true, r);
for (const v of [undefined, null, 7, ["x"], { a: 1 }]) {
  await call({ reason: v }, no("reason_too_short"));
  ok(`${JSON.stringify(v)} is passed as no reason`, asked[0]?.[1] === null, asked);
}
for (const [code, status] of /** @type {[string, number][]} */ ([["not_signed_in", 401], ["not_permitted", 403], ["not_under_support", 403], ["already_over", 409], ["reason_too_short", 422], ["reason_too_long", 422]])) {
  r = await call({ reason: "x" }, no(code));
  ok(`${code} is ${status}, and nothing is dropped`, r.status === status && r.body.error === code && !("word" in r.body) && told.length === 0, r);
}
r = await call({ reason: "Pillay's mother wrote" }, no("names_pupils", "Pillay"));
ok("a boy's name is refused with the word that was written", r.status === 422 && r.body.error === "names_pupils" && r.body.word === "Pillay", r);
r = await call({ reason: "The school asked for it" }, done, "x");
ok("an address that is no id asks nothing, in the word for one that is not hers", r.status === 403 && r.body.error === "not_permitted" && asked.length === 0, r);

const server = readFileSync(new URL("../server.mjs", import.meta.url), "utf8");
ok("ending one is not behind the Sponsors module, and placing one is", /sponsorships\\\/\(\[\^\/\]\+\)\\\/end\$\/,\s+"POST", sponsors\.end\]/.test(server) && /"POST", sponsors\.place,\s+"sponsors"\]/.test(server));
const sql = READ_QUERIES.sponsorships.text;
ok("the list reads the money through the mask as before", /from sponsorship_masked sm/.test(sql) && !/\bfrom sponsorship\b|\bjoin sponsorship\b/.test(sql));
ok("...and one that was ended doesn't run", /e\.sponsorship_id is null\) as is_running/.test(sql));

console.log(`\nSPONSOR END API: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
