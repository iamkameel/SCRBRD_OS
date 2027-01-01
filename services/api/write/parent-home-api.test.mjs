#!/usr/bin/env node
/**
 * A parent asking from home (db/266), the route module with no database: a
 * sentence for every code db/266's doors answer; one answer, after one time,
 * whatever was found; nothing of the look-up said; and the second person's card.
 *
 * Every decision is the database's (db/99 §245, tools/smoke-browser-parent-home.mjs).
 *
 *   node services/api/write/parent-home-api.test.mjs
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { signToken } from "../auth/auth.mjs";
import { CLAIM_MS } from "./pupil-claim-api.mjs";
import { HOME_MS, HOME_REFUSALS, cardRow, parentHomeRoutes } from "./parent-home-api.mjs";

let pass = 0, fail = 0;
/** @param {string} n @param {unknown} c @param {unknown} [why] */
const ok = (n, c, why = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, why); } };
const SQL = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "db", "266_parent_from_home.sql"), "utf8");
const SECRET = "parent-home-test-secret-0123456789abcdef", ME = "11111111-1111-4111-8111-111111111111", ID = "22222222-2222-4222-8222-222222222222", TOK = "AbCdEfGhIjKlMnOpQrSt-_";

{
  const codes = new Set([...SQL.matchAll(/SELECT false, '([a-z_]+)'(?:::text)?/g)].map((m) => m[1]));
  for (const fn of ["parent_home_refusal(p_asking", "home_letters_refusal(p_invite", "home_letters_make(p_invite"]) {
    const at = SQL.indexOf(`FUNCTION ${fn}`), body = SQL.slice(at, SQL.indexOf("\n$$;", at) > 0 ? Math.min(...["\n$$;", "\nEND $$;"].map((e) => SQL.indexOf(e, at)).filter((n) => n > 0)) : undefined);
    for (const m of body.matchAll(/(?:THEN|ELSE) '([a-z_]+)'(?!,)/g)) codes.add(m[1]);
  }
  codes.add("no_letters");
  ok("db/266 names its refusals", codes.size >= 20, [...codes].join(" "));
  for (const c of codes) ok(`${c} has a sentence`, Array.isArray(HOME_REFUSALS[c]));
  for (const [c, [status, words]] of Object.entries(HOME_REFUSALS)) ok(`${c}: a 4xx, and words`, status >= 400 && status < 500 && /\s/.test(words) && !/_/.test(words) && /[.]$/.test(words));
  ok("nothing she can be refused with is about the child she typed", ["pupil_account", "request_cooldown", "name_required", "born_required", "link_ended", "link_paused", "try_tomorrow"].every((c) => !/found|no boy|list|school has/i.test(HOME_REFUSALS[c][1])));
}

/** @param {(sql: string) => any[]} rows @param {number} [homeMs] @param {number} [slow] how long the look-up takes */
const routes = (rows, homeMs = 40, slow = 0) => {
  /** @type {any[][]} */ const asked = [];
  const client = { query: async (/** @type {any} */ sql, /** @type {any[]} */ params = []) => {
    const text = typeof sql === "string" ? sql : sql.text; asked.push([text, params]);
    if (/parent_home_send/.test(text) && slow) await new Promise((r) => { setTimeout(r, slow); });
    return { rows: /parent_home|home_letters/.test(text) ? rows(text) : [] };
  }, release() {} };
  return { asked, r: parentHomeRoutes({ pool: /** @type {any} */ ({ connect: async () => client, query: client.query }), secret: SECRET, homeMs }) };
};
const call = async (/** @type {any} */ route, /** @type {any} */ { id = TOK, body = {} } = {}) => {
  /** @type {{ status: number, body: any, ms: number }} */ const out = { status: 200, body: null, ms: 0 };
  const res = { status(/** @type {number} */ c) { out.status = c; return res; }, json(/** @type {any} */ b) { out.body = b; return res; } };
  const at = Date.now();
  await route({ params: { id }, body, headers: { authorization: `Bearer ${signToken({ userId: ME, deviceId: "t", sessionId: ID, epoch: 0 }, SECRET)}` }, socket: {} }, res);
  out.ms = Date.now() - at;
  return out;
};
{
  const good = { name: "Sipho Dlamini", born: "2013-02-03", code: "K7MN4PQR" };
  const yes = routes(() => [{ ok: true, reason: null }]), a = await call(yes.r.ask, { body: good });
  ok("asked: ok, and nothing else", a.status === 200 && JSON.stringify(a.body) === '{"ok":true}', JSON.stringify(a));
  const sent = yes.asked.find(([t]) => /parent_home_send/.test(t));
  ok("the name, the date and the code go to the database as typed", JSON.stringify(sent?.[1]) === JSON.stringify([TOK, good.name, good.born, good.code]), JSON.stringify(sent));
  ok("it takes its whole time", a.ms >= 38, a.ms);
  const slow = await call(routes(() => [{ ok: true }], 80, 30).r.ask, { body: good }), quick = await call(routes(() => [{ ok: true }], 80, 0).r.ask, { body: good });
  ok("a slow look-up and a quick one take the same", Math.abs(slow.ms - quick.ms) < 25, `${slow.ms} ${quick.ms}`);
  const no = await call(routes(() => [{ ok: false, reason: "try_tomorrow" }], 60).r.ask, { body: good });
  ok("a fourth: in words, and no sooner", no.status === 429 && no.body.error === "try_tomorrow" && /tomorrow/.test(no.body.detail) && no.ms >= 58, JSON.stringify(no));
  ok("as long as a boy's own asking", HOME_MS === CLAIM_MS);
  const bad = routes(() => [{ ok: true }]);
  ok("a date that is none asks nothing", (await call(bad.r.ask, { body: { ...good, born: "3 Feb" } })).body.error === "born_required" && !bad.asked.some(([t]) => /parent_home_send/.test(t)));
  ok("a token of the wrong shape asks nothing", (await call(bad.r.ask, { id: "nope", body: good })).body.error === "link_ended" && !bad.asked.some(([t]) => /parent_home_send/.test(t)));
}
{
  const row = { id: ID, school_id: ID, school_name: "Verify", asks_name: "N Dlamini", address: "n@example.invalid", typed_name: "Sipho D", player_name: "Sipho Dlamini", team_code: "U14A", works_as: [], asked_on: "2026-01-02", born_right: true,
    listed_on: "2025-12-01", listed_by: "T Office", listed_today: false, letter_said: null, letter_on: null, letter_by: null, refusal: null };
  const c = cardRow(row);
  ok("somebody who may say yes", c.mayYes && c.mayNo && !("detail" in c) && c.listedBy === "T Office");
  const l = cardRow({ ...row, refusal: "you_listed" }), n = cardRow({ ...row, refusal: "nothing_ties" }), e = cardRow({ ...row, refusal: "link_ended" });
  ok("whoever listed her: neither yes nor no, and why", !l.mayYes && !l.mayNo && /put them on/.test(l.detail ?? ""));
  ok("nothing ties her: a no alone, and what is missing", !n.mayYes && n.mayNo && /Nothing ties/.test(n.detail ?? ""));
  ok("a link ended before is not the side's link", /before/.test(e.detail ?? "") && !/coach/.test(e.detail ?? ""));
}
{
  const waits = routes(() => [{ ok: true, reason: null, waits: true }]);
  ok("a yes that waits for the officer says so", JSON.stringify((await call(waits.r.say, { id: ID, body: { yes: true } })).body) === '{"ok":true,"waits":true}');
  ok("no answer is not a no", (await call(waits.r.say, { id: ID, body: {} })).status === 400);
  const shut = await call(routes(() => [{ refusal: "letters_need_link" }]).r.print, { id: ID });
  ok("letters without the side's link: what to do", shut.status === 409 && /link first/.test(shut.body.detail));
}
console.log(fail ? `\n✗ parent from home: ${fail} failed, ${pass} passed` : `✓ parent from home: ${pass} checks`);
process.exit(fail ? 1 : 0);
