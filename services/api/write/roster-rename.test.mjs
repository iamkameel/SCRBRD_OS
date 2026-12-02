#!/usr/bin/env node
/**
 * Correcting a player's name (POST /api/players/:id/name), with no database:
 * the name rule, and that a refused name is refused before anything is asked
 * of Postgres. Who may rename is player_update's answer (db/09); the roster
 * smoke (tools/smoke-roster.mjs) proves that against a real database.
 *
 *   node services/api/write/roster-rename.test.mjs
 */
import { readFileSync } from "node:fs";
import { cleanPlayerName, NAME_MAX, rosterRoutes } from "./roster-api.mjs";

let pass = 0, fail = 0;
/** @param {string} n @param {unknown} c @param {unknown} [d] */
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };
const group = (/** @type {string} */ t) => console.log("\n" + t);

/** @param {unknown} v */
const nameOf = (v) => { const c = cleanPlayerName(v); return c.ok ? c.name : null; };
/** @param {unknown} v */
const reasonOf = (v) => { const c = cleanPlayerName(v); return c.ok ? null : c.reason; };

group("The name rule");
{
  ok("a name is trimmed", nameOf("  Test Boy  ") === "Test Boy");
  ok("...and runs of spaces become one", nameOf("Test \t  Boy") === "Test Boy");
  ok("an empty name is refused", reasonOf("") === "name_required");
  ok("...as is one of spaces only", reasonOf("   ") === "name_required");
  ok("...and a missing one", reasonOf(undefined) === "name_required" && reasonOf(null) === "name_required");
  ok("one letter is refused, as adding a player refuses it", reasonOf("A") === "name_required");
  ok("two letters are taken", cleanPlayerName("Al").ok === true);
  ok(`${NAME_MAX} characters are taken`, cleanPlayerName("a".repeat(NAME_MAX)).ok === true);
  ok(`${NAME_MAX + 1} are refused`, reasonOf("a".repeat(NAME_MAX + 1)) === "name_too_long");
  ok("the limit is counted after trimming", cleanPlayerName(`  ${"a".repeat(NAME_MAX)}  `).ok === true);
  ok("a name with an apostrophe or hyphen is kept as typed", nameOf("Test O'Boy-Name") === "Test O'Boy-Name");
}

group("A refused name never reaches the database");
{
  let asked = 0;
  const pool = { connect: async () => { asked++; throw new Error("no database in this test"); }, query: async () => { asked++; throw new Error("no"); } };
  const { rename } = rosterRoutes({ pool: /** @type {any} */ (pool), secret: "x" });
  /** @param {unknown} body */
  const call = async (body) => {
    /** @type {{ status: number, body: any }} */
    const got = { status: 200, body: null };
    const res = { status(/** @type {number} */ s) { got.status = s; return res; }, json(/** @type {any} */ b) { got.body = b; return res; } };
    await rename(/** @type {any} */ ({ params: { id: "00000000-0000-0000-0000-000000000001" }, body, headers: {} }), /** @type {any} */ (res));
    return got;
  };
  const empty = await call({ fullName: "  " });
  ok("an empty name is a 400 with its code", empty.status === 400 && empty.body?.error === "name_required", empty);
  const long = await call({ fullName: "b".repeat(NAME_MAX + 5) });
  ok("a long one is a 400 with its code", long.status === 400 && long.body?.error === "name_too_long", long);
  const none = await call(undefined);
  ok("no body at all is a 400 too", none.status === 400 && none.body?.error === "name_required", none);
  ok("...and none of them asked Postgres anything", asked === 0, asked);
}

group("It writes the column and only the column");
{
  const src = readFileSync(new URL("./roster-api.mjs", import.meta.url), "utf8");
  const body = src.slice(src.indexOf("rename: async"));
  const updates = [...body.matchAll(/update player set ([^\n]+?) where/g)].map((m) => m[1]);
  ok("one UPDATE, of full_name alone", updates.length === 1 && updates[0].trim() === "full_name = $2", updates);
  ok("no INSERT and no other table written", !/insert into|delete from/i.test(body));
  ok("nothing is logged by the route", !/console\.|log\(/.test(body));
  const server = readFileSync(new URL("../server.mjs", import.meta.url), "utf8");
  ok("the route is POST /api/players/:id/name", /\[\/\^\\\/api\\\/players\\\/\(\[\^\/\]\+\)\\\/name\$\/,\s+"POST", roster\.rename\]/.test(server));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
