#!/usr/bin/env node
/**
 * Correcting an adult's name (POST /api/auth/users/:id/name, db/203), with no
 * database: the name rule, that a refused name is refused before Postgres is
 * asked, and that the route passes the database's answer on in words. Who may
 * rename whom, the record and the notice are db/99 §182's; the walks
 * (tools/smoke-accounts.mjs, tools/smoke-browser-accounts.mjs) prove the route.
 *
 *   node services/api/write/account-rename.test.mjs
 */
import { readFileSync } from "node:fs";
import { cleanPersonName, PERSON_NAME_MAX } from "@scrbrd/policy/person-name";
import { signToken } from "../auth/auth.mjs";
import { RENAME_REFUSALS, SIGN_IN_REFUSALS, signInRoutes } from "../auth/signin-api.mjs";

let pass = 0, fail = 0;
/** @param {string} n @param {unknown} c @param {unknown} [d] */
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };
const group = (/** @type {string} */ t) => console.log("\n" + t);
/** @param {unknown} v */
const said = (v) => { const c = cleanPersonName(v); return c.ok ? `=${c.name}` : c.reason; };

group("The name rule");
{
  for (const n of ["P Moodley", "Dr. N Mkhize", "J.P. van der Merwe", "J.-P. Dupont", "Anne-Marie O'Brien", "D\u2019Arcy", "'t Hooft",
                   "Zo\u00EB M\u00FCller", "!X\u00F3bile Khoi", "N!xau Toma", "Tshi\u1E71angano \u1E12\u1E3D\u1E4Bu", "S\u00F8ren \u0141ukasz", "\u1EB9\u0301b\u1ECD", "T Bekker Jnr.", "Al", "a".repeat(PERSON_NAME_MAX)])
    ok(`${n.slice(0, 24)} is taken as typed`, said(n) === `=${n}`, said(n));
  ok("trimmed, one space between words", said("  P \t Moodley\n") === "=P Moodley");
  ok("a letter and its accent typed apart are stored as one", said("Zoe\u0308 Smith") === "=Zo\u00EB Smith");
  for (const v of ["", "   ", "A", "A.", undefined, null, 42, {}]) ok(`${JSON.stringify(v)} is not a name`, said(v) === "name_required", said(v));
  ok(`${PERSON_NAME_MAX + 1} characters are refused`, said("a".repeat(PERSON_NAME_MAX + 1)) === "name_too_long");
  for (const [what, v] of [["a digit", "P Moodley 2"], ["a web address", "www.example.invalid"], ["a short one", "t.co"], ["a scheme", "https://a"],
                           ["markup", "<b>P</b>"], ["an email", "p@example.invalid"], ["a bell", "P Moo\u0007dley"], ["a direction override", "P \u202Eyeldoom"],
                           ["a zero-width space", "P Moo\u200Bdley"], ["a look-alike letter", "\u0420 Moodley"],
                           ["a click letter that reads as an l", "\u01C0an Moodley"], ["click letters alone", "\u01C3\u01C3 \u01C3\u01C3"], ["two clicks", "!!Xu"], ["a click before nothing", "Xu!"],
                           ["a struck-through letter", "P\u0336 M\u0336oodley"], ["a stroked letter", "\u0180ob"], ["a dotless i", "\u0131an"], ["a doubled dot", "i\u0307an"],
                           ["a long s", "Mi\u017Fs Smith"], ["no letter of A to Z", "\u00D8\u00D8"], ["two hyphens", "Smith--Jones"], ["an emoji", "P \u{1F3CF}"]])
    ok(`${what} is refused`, said(v) === "name_letters", said(v));
}

group("The route");
{
  const SECRET = "account-rename-test";
  const ID = "88888888-0000-0000-0000-00000000000a";
  const bearer = `Bearer ${signToken({ userId: "88888888-0000-0000-0000-00000000000c", deviceId: "devA",
                                       sessionId: "5e551011-0000-4000-8000-000000000001", epoch: 0 }, SECRET)}`;
  /** Run one route over a pool that answers the db/203 call with `row`. @param {string} name @param {any} row @param {any} [req] */
  const call = async (name, row, req = {}) => {
    /** @type {{ text: string, params: any }[]} */
    const log = [];
    const client = { query: async (/** @type {string} */ text, /** @type {any} */ params) => {
      log.push({ text, params });
      return { rows: /account_(rename|address)/.test(text) ? [row] : [] };
    }, release: () => {} };
    const pool = /** @type {any} */ ({ connect: async () => client, query: client.query });
    const routes = /** @type {any} */ (signInRoutes({ pool, secret: SECRET, verifier: /** @type {any} */ ({}) }));
    let status = 200, body = null;
    const res = { status: (/** @type {number} */ s) => { status = s; return res; }, json: (/** @type {any} */ b) => { body = b; return res; } };
    await routes[name]({ headers: { authorization: bearer }, params: { id: ID }, ...req }, res);
    return { status, body: /** @type {any} */ (body), asked: log.find((l) => /account_(rename|address)/.test(l.text)) };
  };
  const done = { ok: true, reason: null, name: "P Moodley", was: "P Moodly", sheets: 1, told: true };
  let r = await call("rename", done, { body: { name: " P  Moodley ", from: "P  Moodly ", reason: "Misspelt" } });
  ok("asks account_rename(id, name, from, reason), the name tidied, the one it was opened on as it came", r.asked?.text.includes("account_rename($1, $2, $3, $4)")
     && JSON.stringify(r.asked?.params) === JSON.stringify([ID, "P Moodley", "P  Moodly ", "Misspelt"]), r.asked);
  ok("...and answers what changed, and whether they were told", r.status === 200
     && JSON.stringify(r.body) === JSON.stringify({ name: "P Moodley", was: "P Moodly", sheets: 1, told: true }), r.body);
  r = await call("rename", done, { body: { name: "P Moodley", reason: 7 } });
  ok("a reason that is not text goes as none, and so does a missing `from`", r.asked?.params?.[3] === null && r.asked?.params?.[2] === null);
  r = await call("rename", { ok: false, reason: "name_in_use" }, { body: { name: " P  Moodley ", from: "P Moodly" } });
  ok("another adult's name: 409, saying which name and what to do", r.status === 409 && r.body?.error === "name_in_use"
     && r.body?.detail === "There is already a P Moodley here. Say why, and save again.", r.body);
  for (const [name, code] of /** @type {[any, string][]} */ ([["", "name_required"], [undefined, "name_required"], ["a".repeat(81), "name_too_long"], ["P 2", "name_letters"]])) {
    r = await call("rename", done, { body: { name } });
    ok(`${code}: 422 in words, and Postgres is not asked`, r.status === 422 && r.body?.error === code && r.body?.detail === SIGN_IN_REFUSALS[code][1] && !r.asked, r.body);
  }
  r = await call("rename", done, {});
  ok("no body at all is name_required", r.status === 422 && r.body?.error === "name_required" && !r.asked);
  r = await call("rename", done, { params: { id: "nobody" }, body: { name: "P Moodley" } });
  ok("an id that is not one: 404, and nothing asked", r.status === 404 && !r.asked);
  for (const [code, status] of /** @type {[string, number][]} */ ([["not_permitted", 403], ["superadmin_only", 403], ["other_school", 403],
      ["cannot_rename_yourself", 403], ["pupils_name", 409], ["name_unchanged", 422], ["name_changed", 409], ["reason_too_long", 422]])) {
    for (const route of ["rename", "namePreview"]) {
      r = await call(route, { ok: false, reason: code }, { body: { name: "P Moodley" } });
      ok(`${route}: ${code} is a ${status} with a rename's own words`, r.status === status && r.body?.error === code
         && r.body?.detail === (RENAME_REFUSALS[code] ?? SIGN_IN_REFUSALS[code][1]) && !/disabled|signs in/.test(r.body?.detail), r.body);
    }
  }
  ok("another school is never named, only said", /another school/.test(RENAME_REFUSALS.other_school) && !/\{|\$/.test(RENAME_REFUSALS.other_school));
  ok("who may is said the same whoever it is about, and names no role that keeps children safe",
     [RENAME_REFUSALS.not_permitted, SIGN_IN_REFUSALS.cannot_rename_yourself[1]].every((s) => /the principal corrects senior staff's, and SCRBRD corrects a principal's\./.test(s))
     && !/safeguarding|DSO/i.test(JSON.stringify(RENAME_REFUSALS)));
  // db/230: the address, on the same rule.
  r = await call("correctEmail", { ok: true, reason: null, email: "a@example.invalid", was: "b@example.invalid", parent: true, lines: 1, unread: 1 },
                 { body: { email: "A@example.invalid", from: "b@example.invalid" } });
  ok("asks account_address_correct(id, email, from), and answers what is undone", r.status === 200 && r.asked?.text.includes("account_address_correct($1, $2, $3)")
     && JSON.stringify(r.asked.params) === JSON.stringify([ID, "A@example.invalid", "b@example.invalid"]) && r.body?.unread === 1 && r.body?.parent === true, r.body);
  for (const [code, status] of /** @type {[string, number][]} */ ([["not_permitted", 403], ["superadmin_only", 403], ["other_school", 403], ["office_only", 403],
      ["cannot_correct_your_own", 403], ["has_signed_in", 409], ["email_invalid", 422], ["address_unchanged", 422], ["address_changed", 409], ["address_in_use", 409]])) {
    for (const route of ["correctEmail", "emailPreview"]) {
      r = await call(route, { ok: false, reason: code }, { body: { email: "a@example.invalid", from: "b@example.invalid" } });
      ok(`${route}: ${code} is a ${status} in an address's own words`, r.status === status && r.body?.error === code && / address/.test(r.body?.detail) && !/disabled from here/.test(r.body?.detail), r.body);
    }
  }
  r = await call("namePreview", { ok: true, reason: null, name: "P Moodly", sheets: 2 });
  ok("the preview answers the name on record and the sheets", r.status === 200 && JSON.stringify(r.body) === JSON.stringify({ name: "P Moodly", sheets: 2 }), r.body);
}

group("The database's rule is this one, and the plain door is shut");
{
  const sql = readFileSync(new URL("../../../db/203_adult_rename.sql", import.meta.url), "utf8");
  const js = readFileSync(new URL("../../../packages/policy/src/person-name.mjs", import.meta.url), "utf8");
  const [letters, marks] = ["B", "M"].map((k) => sql.match(new RegExp(`\\n  ${k} constant text := '([^']+)';`))?.[1] ?? "none");
  ok("the same letters and marks in both", /^\[A-Za-z/.test(letters) && /^\[.u0300/.test(marks)
     && [letters, marks].every((c) => js.includes(`"${c.replaceAll("\\", "\\\\")}"`)), [letters, marks]);
  ok("the application may not write app_user.name", /REVOKE UPDATE \(name\) ON app_user FROM scrbrd_app;/.test(sql));
  const act = sql.slice(sql.indexOf("FUNCTION account_rename(p_user"), sql.indexOf("-- ── 6"));
  ok("authority is asked before the name", act.indexOf("account_rename_refusal(p_user)") > 0
     && act.indexOf("account_rename_refusal(p_user)") < act.indexOf("adult_name_refusal(v_name)"));
  const server = readFileSync(new URL("../server.mjs", import.meta.url), "utf8");
  ok("the routes are GET and POST /api/auth/users/:id/name",
     server.includes('users\\/([^/]+)\\/name$/,           "GET",  signIn.namePreview]') && server.includes('users\\/([^/]+)\\/name$/,           "POST", signIn.rename]'));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
