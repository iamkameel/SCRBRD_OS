#!/usr/bin/env node
/**
 * Two forms that used to close their own modal and throw the form away:
 * adding a boy to the roster one at a time, and putting a session on the
 * training calendar. Both had a table and a policy already; neither had a
 * route. This walk is the route.
 *
 *   node tools/migrate.mjs --reset --seed
 *   node tools/smoke-roster-add.mjs
 */
import { sealedNumber, walkKeys } from "./walk-keys.mjs";
import { spawn } from "node:child_process";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
const PORT = port(8874), BASE = `http://127.0.0.1:${PORT}`;
const DB = ownerUrl();
const HIL = "11111111-1111-1111-1111-111111111111";
const WES = "22222222-2222-2222-2222-222222222222";
let pass = 0, fail = 0;
const ok = (n, c) => { if (c) pass++; else { fail++; console.log("  ✗", n); } };
const group = (t) => console.log("\n" + t);
const server = spawn(process.execPath, ["services/api/server.mjs"], { env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(PORT), NODE_ENV: "development", ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "smoke-roster-add", ...walkKeys() }, stdio: ["ignore", "pipe", "pipe"] });
const serverErr = []; server.stderr.on("data", (d) => serverErr.push(d.toString()));
const api = async (path, { method = "GET", token, body } = {}) => {
  const res = await fetch(BASE + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const login = async (email) => (await api("/api/auth/dev-login", { method: "POST", body: { email, deviceId: "device-roster-add" } })).body?.token;
const rows = async (path, tok) => (await api(path, { token: tok })).body?.rows ?? [];
const pool = new pg.Pool({ connectionString: DB });
const q = async (t, p) => (await pool.query(t, p)).rows;

try {
  for (let i = 0; i < 60; i++) { try { const r = await api("/api/health"); if (r.body?.db === "ok") break; } catch {} await new Promise((r) => setTimeout(r, 250)); }
  const head = await login("sarah@example.invalid");          // directorofsport, Hilton
  const coach = await login("coach@example.invalid");         // coach, Hilton 1XI
  const wesHead = await login("registrar.wes@example.invalid"); // schooladmin, Westville
  const watcher = await login("watcher@example.invalid");
  const office = await login("registrar@example.invalid");    // schooladmin, Hilton: the school office

  group("A boy joins the roster, once — the office's job, not the coach's");
  {
    const add = (tok, body) => api("/api/players", { method: "POST", token: tok, body });
    const r = await add(head, { schoolId: HIL, fullName: "Themba Nkosi", teamCode: "U15A", playingRole: "bowler",
      battingStyle: "R", bowlingArm: "L", bowlingStyle: "F", born: "2011-03-14" });
    ok("the director of sport adds him", r.status === 200 && r.body?.id);
    const boyId = r.body?.id;
    ok("...he is really in the database, at the right school", (await q(`select school_id, team_code, playing_role from player where id = $1`, [boyId]))[0]?.school_id === HIL);
    ok("...and the roster read carries him", (await rows("/api/read/players", head)).some((p) => p.id === boyId));
    // An arm is independent of the hand he bats with — a right-hand bat can
    // be a left-arm bowler, which is exactly what was just asked for. If the
    // write ever collapsed the two into one field this comes back wrong.
    ok("...and his bowling arm was NOT taken from his batting hand",
       (await q(`select batting_style, bowling_arm, bowling_style from player where id = $1`, [boyId]))[0]?.bowling_arm === "L");

    // The vocabulary the CHECK constraints enforce — validated here too, so
    // the refusal is a clean 400 naming the field rather than a raw
    // constraint-violation message reaching a school office.
    ok("a batting hand outside R/L is refused",
       (await add(head, { schoolId: HIL, fullName: "Style Boy", teamCode: "U15A", battingStyle: "RHB" })).status === 400);
    ok("a bowling style outside F/M/S is refused",
       (await add(head, { schoolId: HIL, fullName: "Pace Boy", teamCode: "U15A", bowlingStyle: "left-arm orthodox" })).status === 400);
    ok("a date of birth outside a school pupil's plausible age is refused",
       (await add(head, { schoolId: HIL, fullName: "Old Boy", teamCode: "U15A", born: "1970-01-01" })).status === 400);

    // Every fixture above carries a birthday because one is now REQUIRED — and
    // that requirement gets its own assertions rather than being visible only
    // as an argument everybody remembered to pass.
    ok("a boy with neither a birthday nor an ID number is refused",
       (await add(head, { schoolId: HIL, fullName: "No Birthday", teamCode: "U15A" })).body?.error
         === "date_of_birth_required");
    ok("...and nothing landed",
       (await q(`select count(*)::int c from player where full_name = 'No Birthday'`))[0].c === 0);
    {
      // An ID number, first or not, is the office's to write (db/173; Kameel,
      // 25 Nov 2026): the director of sport is refused one, and the office adds him.
      const byDirector = await add(head, { schoolId: HIL, fullName: "Id Only", teamCode: "U15A", idNumber: "1104075800085" });
      ok("the director of sport may not record an ID number", byDirector.status === 403 && byDirector.body?.error === "id_number_needs_the_office",
         JSON.stringify(byDirector.body));
      // The ID number carries the birthday, so it is enough on its own.
      const byId = await add(office, { schoolId: HIL, fullName: "Id Only", teamCode: "U15A",
                                     idNumber: "1104075800085" });
      ok("an ID number alone is enough", byId.status === 200);
      ok("...the birthday is read out of it, and the office is told where it came from",
         byId.body?.bornFrom === "id_number"
         && (await q(`select to_char(born,'YYYY-MM-DD') b from player where id = $1`, [byId.body.id]))[0].b
              === "2011-04-07");
      // db/232: sealed, under the server's own keys, and never in the plain column.
      ok("...and the number itself is kept, sealed",
         (await sealedNumber(q, byId.body.id)) === "1104075800085"
         && (await q(`select id_number from player where id = $1`, [byId.body.id]))[0].id_number === null);
      const again = await add(office, { schoolId: HIL, fullName: "Another Name", teamCode: "U14A", idNumber: "110407 5800 085" });
      ok("the same number under another name is refused, with who has it",
         again.status === 409 && again.body?.error === "number_twice" && again.body?.other?.fullName === "Id Only"
         && (await q(`select count(*)::int c from player where full_name = 'Another Name'`))[0].c === 0, JSON.stringify(again.body));
    }
    ok("a birthday that disagrees with the ID number beside it is refused",
       (await add(head, { schoolId: HIL, fullName: "Clashing", teamCode: "U15A",
                          born: "2012-01-01", idNumber: "1104075800085" })).body?.error
         === "id_number_disagrees_with_date_of_birth");
    ok("an unreadable ID number is refused rather than stored",
       (await add(head, { schoolId: HIL, fullName: "Bad Id", teamCode: "U15A",
                          idNumber: "123" })).body?.error === "id_number_unreadable");
    {
      // db/232 (IDENTITY_NUMBERS §2): refused. No number is needed to add a boy, so nobody is held up by one.
      const wrong = await add(office, { schoolId: HIL, fullName: "Check Digit", teamCode: "U15A",
                                       idNumber: "1104075800089" });
      ok("a failed check digit is refused, and nothing lands",
         wrong.status === 422 && wrong.body?.error === "id_number_digit_wrong"
         && (await q(`select count(*)::int c from player where full_name = 'Check Digit'`))[0].c === 0, JSON.stringify(wrong.body));
    }

    ok("a coach cannot — the roster is not his to write", [403, 401].includes((await add(coach, { schoolId: HIL, fullName: "Second Boy", teamCode: "U15A", born: "2011-03-14" })).status));
    ok("a spectator cannot", [403, 401].includes((await add(watcher, { schoolId: HIL, fullName: "Third Boy", teamCode: "U15A", born: "2011-03-14" })).status));
    ok("Westville's admin cannot add him at Hilton", [403, 401].includes((await add(wesHead, { schoolId: HIL, fullName: "Fourth Boy", teamCode: "U15A", born: "2011-03-14" })).status));

    const dupe = await add(head, { schoolId: HIL, fullName: "themba nkosi", teamCode: "U16A", born: "2011-03-14" });
    ok("the same name at the same school is refused, not silently doubled", dupe.status === 422 && dupe.body?.error === "same_boy");
    // Two boys of one name (Kameel, 24 Dec 2026; db/223): asked about, shown who has it, and each his own record.
    const other = { schoolId: HIL, fullName: "Themba  NKOSI", teamCode: "U16A", born: "2010-09-02" };
    const asked = await add(office, other);
    ok("the same name with another date of birth is a question, showing the other boy's side and year",
       asked.status === 409 && asked.body?.error === "same_name" && asked.body.others?.length === 1
       && asked.body.others[0].teamCode === "U15A" && asked.body.others[0].bornYear === 2011, JSON.stringify(asked.body));
    ok("...and never his date of birth", !/2011-|03-14/.test(JSON.stringify(asked.body)));
    const twin = await add(office, { ...other, fullName: "Themba Nkosi", differentBoy: true });
    ok("\"A different boy\" gives him his own record", twin.status === 200 && twin.body?.id && twin.body.id !== asked.body.others[0].playerId, JSON.stringify(twin.body));
    ok("...and saying it of the same date of birth is still refused",
       (await add(office, { ...other, differentBoy: true })).body?.error === "same_boy");
    await q(`delete from player where id = $1`, [twin.body.id]);
    ok("...and there is still only one of him", Number((await q(`select count(*)::int c from player where school_id = $1 and lower(full_name) = 'themba nkosi'`, [HIL]))[0].c) === 1);

    ok("a name too short is refused", (await add(head, { schoolId: HIL, fullName: "T", teamCode: "U15A" })).status === 400);
    ok("an unknown playing role is refused", (await add(head, { schoolId: HIL, fullName: "Fifth Boy", teamCode: "U15A", playingRole: "captain" })).status === 400);
    ok("a malformed team code is refused", (await add(head, { schoolId: HIL, fullName: "Sixth Boy", teamCode: "u15a!" })).status === 400);
    ok("no school named is refused", (await add(head, { fullName: "Seventh Boy" })).status === 400);
  }

  group("A session goes on the calendar, under the same authority as kit and drills");
  {
    const schedule = (tok, body) => api("/api/training", { method: "POST", token: tok, body });
    const r = await schedule(coach, { schoolId: HIL, teamCode: "1XI", title: "Pre-season fitness block", sessionType: "fitness",
      startsAt: "2026-11-02T15:30:00.000Z", durationMin: 75, venue: "Main Field", notes: "Bleep test, then throw-downs" });
    ok("the coach schedules one for his own side", r.status === 200 && r.body?.id);
    const sessionId = r.body?.id;
    ok("...it is really on the calendar, with the school stamped by the policy, not the caller", (await q(`select school_id, team_code, session_type from training_session where id = $1`, [sessionId]))[0]?.school_id === HIL);
    ok("...and the training read carries it", (await rows("/api/read/training", coach)).some((s) => s.id === sessionId));

    ok("a spectator cannot schedule one", [403, 401].includes((await schedule(watcher, { schoolId: HIL, teamCode: "1XI", title: "Nope", sessionType: "fitness", startsAt: "2026-11-03T10:00:00.000Z", durationMin: 60 })).status));
    ok("Westville's admin cannot schedule one at Hilton", [403, 401].includes((await schedule(wesHead, { schoolId: HIL, teamCode: "1XI", title: "Nope", sessionType: "fitness", startsAt: "2026-11-03T10:00:00.000Z", durationMin: 60 })).status));

    ok("a title too short is refused", (await schedule(coach, { schoolId: HIL, teamCode: "1XI", title: "Hi", sessionType: "fitness", startsAt: "2026-11-04T10:00:00.000Z", durationMin: 60 })).status === 400);
    ok("an unknown session type is refused", (await schedule(coach, { schoolId: HIL, teamCode: "1XI", title: "Something real", sessionType: "yoga", startsAt: "2026-11-04T10:00:00.000Z", durationMin: 60 })).status === 400);
    ok("a garbage date is refused", (await schedule(coach, { schoolId: HIL, teamCode: "1XI", title: "Something real", sessionType: "fitness", startsAt: "not a date", durationMin: 60 })).status === 400);
    ok("a duration outside the constraint's range is refused", (await schedule(coach, { schoolId: HIL, teamCode: "1XI", title: "Something real", sessionType: "fitness", startsAt: "2026-11-04T10:00:00.000Z", durationMin: 900 })).status === 400);
    ok("no team named is refused", (await schedule(coach, { schoolId: HIL, title: "Something real", sessionType: "fitness", startsAt: "2026-11-04T10:00:00.000Z", durationMin: 60 })).status === 400);
  }

  ok("the server logged no errors", serverErr.join("").trim() === "");
  if (serverErr.length) console.log(serverErr.join("").slice(0, 600));
} catch (e) {
  fail++;
  console.log("  ✗ threw:", e.message);
} finally {
  server.kill();
  await pool.end();
}
console.log(`\n${"─".repeat(52)}\nROSTER-ADD SMOKE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
