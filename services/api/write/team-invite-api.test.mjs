#!/usr/bin/env node
/**
 * Team invite links' route module (db/196, INVITE_LINKS.md), with no
 * database: a sentence for every code db/196's doors answer, the token's
 * shape, the tag tried only for a token of that shape, and the signed-out
 * read answering the school's name and the side and nothing else.
 *
 * Every decision is the database's (db/99 §176, tools/smoke-invite.mjs).
 *
 *   node services/api/write/team-invite-api.test.mjs
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { signToken } from "../auth/auth.mjs";
import { INVITE_REFUSALS, JOIN_HEADERS, JOIN_RATE, JOIN_WORDS, TOKEN, inviteTag, inviteTagClaim, joinWords, teamInviteRoutes } from "./team-invite-api.mjs";

let pass = 0, fail = 0;
/** @param {string} n @param {unknown} c */
const ok = (n, c) => { if (c) pass++; else { fail++; console.log("  ✗", n); } };
const group = (/** @type {string} */ t) => console.log("\n" + t);

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const SQL = readFileSync(join(ROOT, "db", "196_team_invite.sql"), "utf8");

group("A. Every refusal db/196 answers has a status and words");
{
  const codes = [...new Set([...SQL.matchAll(/SELECT false, '([a-z_]+)'::text/g)].map((m) => m[1]))];
  ok("db/196 names its refusals", codes.length >= 14);
  for (const c of codes) ok(`${c} has a sentence`, Array.isArray(INVITE_REFUSALS[c]));
  for (const [c, [status, words]] of Object.entries(INVITE_REFUSALS)) {
    ok(`${c}: a 4xx`, status >= 400 && status < 500);
    ok(`${c}: words, not a code`, /\s/.test(words) && !/_/.test(words) && /[.]$/.test(words));
  }
  ok("the coach's decline is no door here (Q2)", !/decline/i.test(Object.keys(INVITE_REFUSALS).join(" ")));
}

group("B. The token: 22 characters of base64url, nothing else tried");
{
  ok("a token", TOKEN.test("AbCdEfGhIjKlMnOpQrSt-_"));
  ok("not a token", ["", "short", "AbCdEfGhIjKlMnOpQrSt-_x", "AbCdEfGhIjKlMnOpQrSt+/", "../../../../etc/passwd"].every((t) => !TOKEN.test(t)));
  /** @type {string[]} */
  const asked = [];
  const client = { query: async (/** @type {string} */ sql) => { asked.push(sql); return { rows: [{ t: "tagged" }] }; } };
  ok("no invite: nothing asked", await inviteTag(client, "r", undefined) === "untagged" && asked.length === 0);
  ok("a malformed invite: nothing asked", await inviteTagClaim(client, "x y") === "untagged" && asked.length === 0);
  ok("a token is tried", await inviteTag(client, "r", "AbCdEfGhIjKlMnOpQrSt-_") === "tagged" && asked.length === 1);
}

group("C. The signed-out read: the name and the side, or nothing");
{
  /** @param {any} row */
  const routes = (row) => teamInviteRoutes({ pool: /** @type {any} */ ({ query: async () => ({ rows: [row] }), connect: async () => { throw new Error("no"); } }), secret: "s" });
  const call = async (/** @type {any} */ row, token = "AbCdEfGhIjKlMnOpQrSt-_") => {
    /** @type {{ status: number, body: any }} */
    const out = { status: 200, body: null };
    const res = { status(/** @type {number} */ c) { out.status = c; return res; }, json(/** @type {any} */ b) { out.body = b; return res; } };
    await routes(row).open(/** @type {any} */ ({ params: { id: token }, headers: {}, socket: { remoteAddress: "198.51.100.7" } }), /** @type {any} */ (res));
    return out;
  };
  const live = await call({ state: "live", school_name: "Hilton College", team_code: "U14A", school_id: "x", made_by: "y" });
  ok("live: three keys, the state, the name, the side", JSON.stringify(Object.keys(live.body).sort()) === '["schoolName","state","teamCode"]');
  const ended = await call({ state: "ended", school_name: null, team_code: null });
  ok("ended: the sentence, no name", ended.body.state === "ended" && ended.body.words === JOIN_WORDS.ended && !("schoolName" in ended.body));
  // db/252: a poster's code before its day, and after it.
  const early = await call({ state: "early", school_name: "Hilton College", team_code: "U14A", day: "Thursday 4 February", school_id: "x" });
  ok("a poster before its day: the day, the school and the side, and no id", early.body.state === "early" && early.body.words === "This poster works on Thursday 4 February. Scan it again on that day."
     && JSON.stringify(Object.keys(early.body).sort()) === '["day","schoolName","state","teamCode","words"]');
  const over = await call({ state: "ended", school_name: null, team_code: null, day: "Thursday 4 February" });
  ok("...after it: the day and the way on, and no school", over.body.state === "ended" && /^This code was for Thursday 4 February\. You can still join/.test(over.body.words) && !("schoolName" in over.body));
  ok("...paused, or a side's own link: the words as they were", joinWords("paused", "Thursday 4 February") === JOIN_WORDS.paused && joinWords("ended", null) === JOIN_WORDS.ended && joinWords("early", null) === JOIN_WORDS.early);
  ok("...somebody signed in already isn't told to sign in", !/sign in/.test(joinWords("ended", "Thursday 4 February", true)));
  const bad = await call({ state: "live", school_name: "Leak" }, "bad token!");
  ok("a malformed token reads ended, the database never asked", bad.body.state === "ended");
  ok("the headers: noindex, no-store, no referrer",
     JOIN_HEADERS["x-robots-tag"] === "noindex, nofollow" && JOIN_HEADERS["cache-control"] === "no-store" && JOIN_HEADERS["referrer-policy"] === "no-referrer");
}

group("E. The poster's day (db/252)");
{
  /** @type {any[][]} */
  const sent = [];
  const client = { async query(/** @type {string} */ sql, /** @type {any[]} */ params = []) { if (sql.includes("team_poster_make(")) { sent.push(params); return { rows: [{ ok: true, reason: null, invite_id: "p1" }] }; } return { rows: [{}] }; }, release() {} };
  const bearer = `Bearer ${signToken({ userId: "00000000-0000-4000-8000-0000000001a3", deviceId: "test-device", sessionId: "00000000-0000-4000-8000-0000000000ab", epoch: 0 }, "team-invite-api-test")}`;
  const { poster } = teamInviteRoutes({ pool: /** @type {any} */ ({ connect: async () => client }), secret: "team-invite-api-test" });
  const make = async (/** @type {any} */ body) => {
    /** @type {{ status: number, body: any }} */
    const out = { status: 200, body: null };
    const res = { status(/** @type {number} */ c) { out.status = c; return res; }, json(/** @type {any} */ b) { out.body = b; return res; } };
    await poster(/** @type {any} */ ({ body, headers: { authorization: bearer }, params: {} }), /** @type {any} */ (res));
    return out;
  };
  const SCH = "11111111-1111-1111-1111-111111111111";
  const a = await make({ schoolId: SCH, teamCode: " u14a ", day: "2027-02-04" }), b = await make({ schoolId: SCH, teamCode: "U14A" });
  ok("a day is sent as it is, and no day is the database's own today", a.body?.id === "p1" && sent[0].join() === `${SCH},U14A,2027-02-04` && b.status === 200 && sent[1][2] === null, JSON.stringify([a, sent]));
  const n = sent.length, c = await make({ schoolId: SCH, teamCode: "U14A", day: "tomorrow" }), d = await make({ teamCode: "U14A" });
  ok("a word for a day, or no school, never reaches the database", c.status === 422 && /next two weeks/.test(c.body?.detail) && d.status === 400 && sent.length === n, JSON.stringify([c, d]));
}

group("D. The signed-out read's limit: one bucket an address, and none for an address that cannot be trusted");
{
  /** @param {number} hops */
  const opener = (hops) => {
    const r = teamInviteRoutes({ pool: /** @type {any} */ ({ query: async () => ({ rows: [{ state: "ended" }] }) }), secret: "s", trustProxyHops: hops, production: true, now: () => 0 });
    return async (/** @type {string} */ ip) => {
      let status = 200;
      const res = { status(/** @type {number} */ c) { status = c; return res; }, json() { return res; } };
      await r.open(/** @type {any} */ ({ params: { id: "x" }, headers: { "x-forwarded-for": ip }, socket: { remoteAddress: "10.9.9.9" } }), /** @type {any} */ (res));
      return status;
    };
  };
  const one = opener(1);
  for (let i = 0; i < JOIN_RATE.burst; i++) await one("198.51.100.1");
  ok("an address past its burst: 429", await one("198.51.100.1") === 429);
  ok("...another address is served", await one("198.51.100.2") === 200);
  const none = opener(0);
  let served = 0;
  for (let i = 0; i < JOIN_RATE.burst * 3; i++) if (await none("198.51.100.1") === 200) served++;
  ok("no trusted address, no shared bucket", served === JOIN_RATE.burst * 3);
}

console.log(`\nTEAM INVITE API: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
