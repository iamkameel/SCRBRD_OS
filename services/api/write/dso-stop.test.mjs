/**
 * The officer's stop, as the server says it (db/251; docs/design/SAFEGUARDING_DSO.md §5), with no database: the words and
 * the status each door answers with, and that every query of the server's own that reads role_assignment for what a person
 * may do now asks whether his work is stopped. That a stopped person can do nothing is the database's, and db/99 §230's.
 *
 *   node services/api/write/dso-stop.test.mjs
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { signToken } from "../auth/auth.mjs";
import { sessionProfile } from "../auth/auth-db.mjs";
import { safeguardingRoutes } from "./safeguarding-api.mjs";

let pass = 0, fail = 0;
/** @param {string} n @param {unknown} c @param {string} [d] */
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d); } };

const SECRET = "walk-not-a-key";
const bearer = `Bearer ${signToken({ userId: "11111111-0000-4000-8000-000000000001", deviceId: "d", sessionId: "11111111-0000-4000-8000-000000000002", epoch: 1 }, SECRET)}`;
/** A pool whose client answers by what the query says. @param {(text: string, params: unknown[]) => any} answer @returns {any} */
const poolOf = (answer) => {
  const query = async (/** @type {any} */ t, /** @type {any} */ p) => {
    const text = typeof t === "string" ? t : t.text, params = p ?? t.params ?? t.values ?? [];
    const got = answer(text, params);
    if (got instanceof Error) throw got;
    return { rows: got ?? [], rowCount: (got ?? []).length };
  };
  return { query, connect: async () => ({ query, release() {}, on() {}, removeListener() {} }) };
};
/** @param {any} handler @param {any} req */
const call = async (handler, req) => {
  /** @type {any} */ const out = { status: 200 };
  /** @type {any} */ const res = { status: (/** @type {number} */ s) => { out.status = s; return res; }, json: (/** @type {any} */ b) => { out.body = b; return res; }, setHeader() {} };
  await handler({ headers: { authorization: bearer }, params: {}, body: {}, ...req }, res);
  return out;
};
const routes = (/** @type {(t: string, p: unknown[]) => any} */ answer) => safeguardingRoutes(/** @type {any} */ ({ pool: poolOf(answer), secret: SECRET }));

// ── The words, and the status, of each answer ──
for (const [reason, status] of /** @type {[string, number][]} */ ([["not_signed_in", 401], ["not_permitted", 403], ["no_such_concern", 404], ["no_such_person", 404], ["concern_closed", 422], ["not_yourself", 422], ["not_an_adult", 422], ["already_stopped", 422]])) {
  const r = await call(routes((t) => (t.includes("safeguarding_suspend(") ? [{ ok: false, reason, suspension_id: null }] : [])).stop, { params: { id: "c" }, body: { personId: "p", schoolId: "s" } });
  ok(`stop: ${reason}`, r.status === status && JSON.stringify(r.body) === JSON.stringify({ error: reason }), JSON.stringify(r));
}
for (const [reason, status] of /** @type {[string, number][]} */ ([["no_such_suspension", 404], ["already_lifted", 422], ["note_required", 422]])) {
  const r = await call(routes((t) => (t.includes("safeguarding_suspension_lift(") ? [{ ok: false, reason }] : [])).stopLift, { params: { id: "z" }, body: {} });
  ok(`lift: ${reason}`, r.status === status && r.body.error === reason, JSON.stringify(r));
}
{
  /** @type {unknown[]} */ let sent = [];
  const r = await call(routes((t, p) => { if (t.includes("safeguarding_suspend(")) { sent = p; return [{ ok: true, reason: null, suspension_id: "z1" }]; } return []; }).stop, { params: { id: "c1" }, body: { personId: "p1", schoolId: "s1" } });
  ok("a stop is asked of the person, the school and the concern, and answers its id alone", JSON.stringify(sent) === '["p1","s1","c1"]' && JSON.stringify(r.body) === '{"id":"z1"}', JSON.stringify([sent, r]));
  const none = await call(routes(() => [{ c: null }]).stopCard, { params: { id: "c1" } });
  ok("no card is no concern", none.status === 404 && none.body.error === "no_such_concern");
}
{
  // Whichever table refused him something new, one word, and nothing of the database's.
  const refused = Object.assign(new Error("This person cannot be given work at this school at present."), { code: "23514", constraint: "not_at_present", detail: "Failing row contains (secret)" });
  const r = await call(routes((t) => (t.includes("safeguarding_stops_open") ? refused : [])).stops, {});
  ok("work given to him anywhere: 409 not_at_present, and no more", r.status === 409 && JSON.stringify(r.body) === '{"error":"not_at_present"}', JSON.stringify(r));
}

// ── His own session ──
{
  /** His session, from a database that says he is stopped here; and what was asked of it. @param {any[]} stops */
  const session = async (stops) => {
    /** @type {string[]} */
    const asked = [];
    const pool = poolOf((t) => {
      asked.push(t);
      if (t.includes("my_work_stops")) return stops;
      if (t.includes("from app_user where id")) return [{ id: "u", name: "V Person", email: "v@example.invalid" }];
      if (t.includes("role_assignment a")) return [{ id: "a", role: "guardian", school_id: "s", school_name: "S", subjects: [], live_subjects: [], left_subjects: [] }];
      return [{}];
    });
    return { s: /** @type {any} */ (await sessionProfile(pool, SECRET, bearer)), asked };
  };
  const { s, asked } = await session([{ school_id: "s", school_name: "S", since: "2026-01-02T03:04:05Z" }]);
  ok("his app is told which school, and since when", JSON.stringify(s.workStops) === '[{"school":"s","schoolName":"S","since":"2026-01-02T03:04:05Z"}]', JSON.stringify(s));
  ok("...and never by whom, or why", !/note|concern|set_by|reason/.test(JSON.stringify(s.workStops)));
  ok("what is stopped is not drawn", asked.some((t) => t.includes("role_assignment a") && t.includes("not assignment_stopped(a.id)")));
  ok("to anybody else, not a word", !("workStops" in (await session([])).s));
}

// ── Every query of the server's own that reads who holds what ──
{
  /** Where a role is read for what it was or whom it names, not for what somebody may do now. @type {Record<string, string>} */
  const REASONED = {
    "read/control-log-api.mjs": "the role somebody acted in, on the platform's own log",
  };
  const ROOT = join(import.meta.dirname, "..");
  const files = readdirSync(ROOT, { recursive: true }).map(String).filter((f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs") && !f.includes("node_modules") && !f.startsWith("rls/"));
  let read = 0;
  for (const f of files) {
    const s = readFileSync(join(ROOT, f), "utf8");
    for (const m of s.matchAll(/\b(?:from|join)\s+role_assignment\b/gi)) {
      read++;
      // The statement it stands in: the template string around it.
      const text = s.slice(s.lastIndexOf("`", m.index), s.indexOf("`", m.index));
      const near = text.slice(m.index - s.lastIndexOf("`", m.index)).slice(0, 1500);
      const family = /\.role\s*(?:=\s*'(?:guardian|selfaccess|player)'|in\s*\('guardian', 'selfaccess'\)|in\s*\('player', 'selfaccess'\))/i.test(near);
      ok(`${f}: "${near.slice(0, 60).replace(/\s+/g, " ")}…" asks whether his work is stopped`,
        text.includes("assignment_stopped(") || text.includes("suspension_status(") || family || f in REASONED);
    }
  }
  ok("the server's queries were found", read >= 15, String(read));
}

console.log(`dso-stop: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
