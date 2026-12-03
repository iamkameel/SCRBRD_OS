#!/usr/bin/env node
/**
 * A pupil leaving the school and coming back (POST /api/players/:id/leave and
 * /return, db/180), with no database: the request rules, that a refused
 * request never reaches Postgres, how each of the doors' refusals is
 * answered, and that the routes call the two doors and write nothing else.
 * Who may, the date rules held by the database and every consequence are
 * db/99 §155.
 *
 *   node services/api/write/roster-leave.test.mjs
 */
import { readFileSync } from "node:fs";
import { LEAVE_KINDS, NOTE_MAX, leaveRequest, leaveStatus, returnRequest, rosterRoutes } from "./roster-api.mjs";

let pass = 0, fail = 0;
/** @param {string} n @param {unknown} c @param {unknown} [d] */
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };
const group = (/** @type {string} */ t) => console.log("\n" + t);
/** @param {any} v */
const why = (v) => (v.ok ? null : v.reason);

group("A leaving request");
{
  const good = leaveRequest({ leftOn: "2026-11-30", kind: "moved" });
  ok("a day and a kind are enough", good.ok === true && good.ok && good.kind === "moved" && good.toSchoolId === null
     && good.note === null && good.publicNameOff === false && good.tellParents === true, good);
  ok("his parents are told unless the office says it will tell them",
     leaveRequest({ leftOn: "2026-11-30", kind: "moved", tellParents: false }).ok
     && /** @type {any} */ (leaveRequest({ leftOn: "2026-11-30", kind: "moved", tellParents: false })).tellParents === false);
  ok("...and that tick is a yes or no", why(leaveRequest({ leftOn: "2026-11-30", kind: "moved", tellParents: "no" })) === "tell_parents_invalid");
  ok("no day is refused", why(leaveRequest({ kind: "moved" })) === "left_on_required");
  ok("...as is a day that is not one", why(leaveRequest({ leftOn: "30/11/2026", kind: "moved" })) === "left_on_invalid");
  ok("...or one the calendar does not have", why(leaveRequest({ leftOn: "2026-02-30", kind: "moved" })) === "left_on_invalid");
  ok("the five kinds, and only those", LEAVE_KINDS.join() === "finished,moved,withdrawn,transferred,other");
  ok("a kind outside them is refused", why(leaveRequest({ leftOn: "2026-11-30", kind: "expelled" })) === "kind_not_allowed");
  ok("...as is no kind", why(leaveRequest({ leftOn: "2026-11-30" })) === "kind_not_allowed");
  ok("a kind is read in any case", leaveRequest({ leftOn: "2026-11-30", kind: " Finished " }).ok === true);
  ok("a transfer needs a school", why(leaveRequest({ leftOn: "2026-11-30", kind: "transferred" })) === "to_school_required");
  ok("...and only a transfer names one",
     why(leaveRequest({ leftOn: "2026-11-30", kind: "moved", toSchoolId: "22222222-2222-2222-2222-222222222222" })) === "to_school_not_for_kind");
  ok("a school that is not an id is no school",
     why(leaveRequest({ leftOn: "2026-11-30", kind: "transferred", toSchoolId: "Westville" })) === "to_school_unknown");
  ok("a transfer to a school is taken",
     leaveRequest({ leftOn: "2026-11-30", kind: "transferred", toSchoolId: "22222222-2222-2222-2222-222222222222" }).ok === true);
  ok(`a note of ${NOTE_MAX} characters is taken`, leaveRequest({ leftOn: "2026-11-30", kind: "other", note: "n".repeat(NOTE_MAX) }).ok === true);
  ok(`...and one of ${NOTE_MAX + 1} refused`, why(leaveRequest({ leftOn: "2026-11-30", kind: "other", note: "n".repeat(NOTE_MAX + 1) })) === "note_too_long");
  const blank = leaveRequest({ leftOn: "2026-11-30", kind: "other", note: "   " });
  ok("a note of spaces is no note", blank.ok && blank.note === null, blank);
  ok("the tick is a yes or no", why(leaveRequest({ leftOn: "2026-11-30", kind: "moved", publicNameOff: "yes" })) === "public_name_off_invalid");
  const tick = leaveRequest({ leftOn: "2026-11-30", kind: "moved", publicNameOff: true });
  ok("...and taken when it is", tick.ok && tick.publicNameOff === true, tick);
  ok("no body at all is refused, not thrown", why(leaveRequest(undefined)) === "left_on_required");
}

group("A return request");
{
  ok("a day and a side are enough", returnRequest({ joinedOn: "2026-12-01", teamCode: "U15A" }).ok === true);
  ok("no day is refused", why(returnRequest({ teamCode: "U15A" })) === "joined_on_required");
  ok("...a day that is not one", why(returnRequest({ joinedOn: "2026-13-01", teamCode: "U15A" })) === "joined_on_invalid");
  ok("no side is refused", why(returnRequest({ joinedOn: "2026-12-01", teamCode: "  " })) === "team_required");
  ok("...nor one past twenty characters", why(returnRequest({ joinedOn: "2026-12-01", teamCode: "x".repeat(21) })) === "team_required");
}

group("How a refusal is answered");
{
  ok("not signed in is 401", leaveStatus("not_signed_in") === 401);
  ok("not the office is 403", leaveStatus("not_permitted") === 403 && leaveStatus("public_name_not_permitted") === 403);
  ok("the boy's state is 409", leaveStatus("already_left") === 409 && leaveStatus("not_departed") === 409);
  ok("...and so is a live match he is scoring", leaveStatus("scoring_now") === 409);
  ok("a date the database refuses is 422", ["left_on_in_future", "left_on_too_early", "left_before_joining",
     "joined_before_left", "joined_before_season", "to_school_unknown", "refused"].every((r) => leaveStatus(r) === 422));
}

group("A refused request never reaches the database");
{
  let asked = 0;
  const pool = { connect: async () => { asked++; throw new Error("no database in this test"); }, query: async () => { asked++; throw new Error("no"); } };
  const routes = rosterRoutes({ pool: /** @type {any} */ (pool), secret: "x" });
  /** @param {"leave"|"return"} which @param {string} id @param {unknown} body */
  const call = async (which, id, body) => {
    /** @type {{ status: number, body: any }} */
    const got = { status: 200, body: null };
    const res = { status(/** @type {number} */ s) { got.status = s; return res; }, json(/** @type {any} */ b) { got.body = b; return res; } };
    await routes[which](/** @type {any} */ ({ params: { id }, body, headers: {} }), /** @type {any} */ (res));
    return got;
  };
  const id = "00000000-0000-0000-0000-000000000001";
  const a = await call("leave", id, { kind: "moved" });
  ok("leave with no day is a 400 with its code", a.status === 400 && a.body?.error === "left_on_required", a);
  const b = await call("leave", id, { leftOn: "2026-11-30", kind: "transferred", toSchoolId: "nowhere" });
  ok("...a school that is not an id a 422", b.status === 422 && b.body?.error === "to_school_unknown", b);
  const c = await call("leave", "not-a-uuid", { leftOn: "2026-11-30", kind: "moved" });
  ok("...a player id that is not one is not_permitted", c.status === 403 && c.body?.error === "not_permitted", c);
  const d = await call("return", id, { joinedOn: "2026-12-01" });
  ok("return with no side is a 400", d.status === 400 && d.body?.error === "team_required", d);
  ok("...and none of them asked Postgres anything", asked === 0, asked);
  const e = await call(/** @type {any} */ ("preview"), "not-a-uuid", undefined);
  ok("the sheet's preview for an id that is not one is not_permitted", e.status === 403 && e.body?.error === "not_permitted" && asked === 0, e);
}

group("The routes call the two doors, and write nothing else");
{
  const src = readFileSync(new URL("./roster-api.mjs", import.meta.url), "utf8");
  const leave = src.slice(src.indexOf("leave: async"), src.indexOf("return: async"));
  const back = src.slice(src.indexOf("return: async"));
  ok("leave calls player_leave() alone, with the office's choice to tell his parents",
     /from player_leave\(\$1::uuid, \$2::date, \$3, \$4::uuid, \$5, \$6, \$7\)/.test(leave)
     && /v\.tellParents\]/.test(leave) && !/insert into|update |delete from/i.test(leave));
  const pre = src.slice(src.indexOf("preview: async"), src.indexOf("leave: async"));
  ok("the preview reads player_leave_preview() alone", /select player_leave_preview\(\$1::uuid\) as p/.test(pre)
     && !/insert into|update |delete from/i.test(pre));
  ok("return calls player_return() alone", /from player_return\(\$1::uuid, \$2::date, \$3\)/.test(back)
     && !/insert into|update |delete from/i.test(back));
  ok("neither answer carries the note", !/note:/.test(leave.slice(leave.indexOf("res.json"))) && !/\bnote\b/.test(back));
  const server = readFileSync(new URL("../server.mjs", import.meta.url), "utf8");
  ok("the preview is GET /api/players/:id/leave-preview",
     /\[\/\^\\\/api\\\/players\\\/\(\[\^\/\]\+\)\\\/leave-preview\$\/,\s+"GET",\s+roster\.preview\]/.test(server));
  ok("the routes are POST /api/players/:id/leave and /return",
     /\[\/\^\\\/api\\\/players\\\/\(\[\^\/\]\+\)\\\/leave\$\/,\s+"POST", roster\.leave\]/.test(server)
     && /\[\/\^\\\/api\\\/players\\\/\(\[\^\/\]\+\)\\\/return\$\/,\s+"POST", roster\.return\]/.test(server));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
