#!/usr/bin/env node
/**
 * A player says how he bats and bowls (db/261), with no database: what the route passes on, what it never does, and
 * what each of the database's words becomes. Who may say it is db/99 §240's and the walk's (browser-own-hand).
 *
 *   node services/api/write/own-hand-api.test.mjs
 */
import { readFileSync } from "node:fs";
import { ownHandRoutes } from "./own-hand-api.mjs";
import { signToken } from "../auth/auth.mjs";

let pass = 0, fail = 0;
/** @param {string} n @param {unknown} c @param {unknown} [d] */
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };
const group = (/** @type {string} */ t) => console.log("\n" + t);

const SECRET = "test-not-a-key-test-not-a-key-00", BOY = "00000000-0000-0000-0000-000000000001";
const token = signToken({ userId: "00000000-0000-0000-0000-0000000000aa", deviceId: "d", sessionId: "00000000-0000-0000-0000-0000000000bb", epoch: 0 }, SECRET);
/** @type {{ sql: string, args: any[] }[]} */
let asked = [];
let code = "done", hand = /** @type {any} */ ({ bat: "L", arm: null, bowl: null, may: true, whyNot: null });
const client = {
  query: async (/** @type {any} */ q, /** @type {any[]} */ args = []) => {
    const sql = typeof q === "string" ? q : q.text;
    if (/player_hand/.test(sql)) asked.push({ sql, args });
    return /player_hand_say/.test(sql) ? { rows: [{ code }] } : /from player_hand\(/.test(sql) ? { rows: hand ? [hand] : [] } : { rows: [] };
  },
  release() {}, on() {}, removeListener() {},
};
const routes = ownHandRoutes({ pool: /** @type {any} */ ({ connect: async () => client, query: client.query }), secret: SECRET });
/** @param {"read" | "say"} what @param {any} [body] @param {string} [id] */
const call = async (what, body, id = BOY) => {
  asked = [];
  const got = { status: 200, body: /** @type {any} */ (null) };
  const res = { status(/** @type {number} */ s) { got.status = s; return res; }, json(/** @type {any} */ b) { got.body = b; return res; } };
  await routes[what](/** @type {any} */ ({ params: { id }, body, headers: { authorization: `Bearer ${token}` } }), /** @type {any} */ (res));
  return got;
};

group("What is asked of the database");
{
  const r = await call("say", { what: "bat", to: "L", seen: { bat: null, arm: "R", bowl: "S", full_name: "x" }, teamCode: "1XI", fullName: "Somebody Else", batting_style: "R" });
  const say = asked.find((a) => /say/.test(a.sql));
  ok("one answer, and what he saw", r.status === 200 && r.body.ok === true && JSON.stringify(say?.args) === JSON.stringify([BOY, "bat", "L", JSON.stringify({ bat: null, arm: "R", bowl: "S" })]), say?.args);
  ok("...and nothing else he sent", !/Somebody|1XI|full_name/.test(JSON.stringify(say?.args)));
  ok("he is answered with what stands", r.body.hand?.bat === "L");
  await call("say", { what: { a: 1 }, to: ["L"], seen: { bat: { $: 1 }, arm: "R".repeat(400) } });
  ok("anything but a short word is passed as nothing", JSON.stringify(asked[0].args) === JSON.stringify([BOY, null, null, JSON.stringify({ bat: null, arm: null, bowl: null })]), asked[0]?.args);
  await call("say", undefined);
  ok("no body at all is asked as nothing", asked[0].args[1] === null);
}

group("What each word becomes");
for (const [c, status, withHand] of /** @type {[string, number, boolean][]} */ ([["moved", 409, true], ["own_sign_in", 403, true], ["bad_answer", 422, true], ["not_found", 404, false], ["something_new", 500, false]])) {
  code = c;
  const r = await call("say", { what: "bat", to: "R", seen: {} });
  ok(`${c} is ${status}`, r.status === status && r.body.error === (c === "something_new" ? "error" : c) && !!r.body.hand === withHand, r);
}
code = "done";

group("A boy he may not touch is a boy who is not there");
{
  hand = null;
  const none = await call("read"), odd = await call("read", undefined, "not-an-id");
  ok("no row is 404", none.status === 404 && none.body.error === "not_found", none);
  ok("...and so is an id that is none, with nothing asked", odd.status === 404 && JSON.stringify(odd.body) === JSON.stringify(none.body) && asked.length === 0, odd);
}

group("Mounted, and only the two");
{
  const server = readFileSync(new URL("../server.mjs", import.meta.url), "utf8"), src = readFileSync(new URL("./own-hand-api.mjs", import.meta.url), "utf8");
  ok("GET and POST /api/players/:id/hand", (server.match(/players\\\/\(\[\^\/\]\+\)\\\/hand\$\/,\s+"(GET|POST)",\s+ownHand\.(read|say)\]/g) ?? []).length === 2);
  ok("the route writes no table itself", !/\b(update|insert into|delete from)\s+[a-z_]+\s/i.test(src.replace(/^[\s\S]*?\*\//, "")));
}

console.log("\n" + "─".repeat(52));
console.log(`OWN HAND: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
