#!/usr/bin/env node
/**
 * The gaps db/10 and db/11 could only warn about, over the real API.
 *
 * db/99_rls_verify.sql already proves dob_gaps() as SQL, against the two
 * fixtures the file already carries. This walk proves the other half: the
 * HTTP route a person actually uses. POST /api/players/:id/date-of-birth is
 * new — nothing has ever written player.born after the row was created — and
 * it needs its own walk for the same reason every write route here gets one:
 * a capability check that is correct in the model and never exercised over
 * HTTP is a check nobody has actually run.
 *
 *   1. dob_gaps() answers per capability, not per role name
 *   2. the write closes a gap and refuses to overwrite an existing birthday
 *   3. resolveBirthDate()'s refusals arrive as the same codes the client reads
 *   4. capturing a birthday and re-establishing a guardian link is one
 *      sequence, through two existing, separately-authorized routes
 *   5. db/172: a date that disagrees with the ID number on his record is
 *      refused at capture; correcting a recorded date is the office's alone,
 *      through POST …/date-of-birth/correction; every change is read back
 *      through GET …/date-of-birth/changes, by the office only
 *   6. db/188: a correction that makes him 18 within 60 days names what was
 *      seen; an end the correction makes earlier moves at once; one it makes
 *      later waits on the office's list, "After a correction", for its tap
 *      (reopen) or "Leave it ended"; "Seen" for the rest; the office's alone
 *   7. db/190: who is told (each guardian, the boy, the side's staff) in the
 *      design's words and nobody else; the office's preview equals what the
 *      save does and writes nothing; the family's and the boy's day; the
 *      coach's sheet; bowling limits held until the office's tap; a duty
 *      held by a closed pupil's account reads so to the office alone
 *   8. db/237: the family's access-request pack, run as SCRBRD runs it
 *      (tools/access-request-pack.sql), carries each correction with its
 *      reason and no staff name, less a line held back; the audit log says
 *      what followed, to the principal and not to a coach, never the reason
 *
 *   node tools/migrate.mjs --reset --seed
 *   node tools/smoke-dob-gaps.mjs
 */
import { sealedNumber, walkKeys } from "./walk-keys.mjs";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import pg from "pg";
import { bornFromSaId } from "@scrbrd/policy/sa-id";
import { majorityOn as majorityOf, correctedWords, shortDay } from "@scrbrd/policy/date-of-birth";
import { ownerUrl, appUrl, port } from "./db-url.mjs";

const PORT = port(8827);
const BASE = `http://127.0.0.1:${PORT}`;
const DB = ownerUrl();
const HIL       = "11111111-1111-1111-1111-111111111111";
const P_INJURED = "aaaaaaaa-0000-0000-0000-000000000005";  // R Pillay, 1XI — guardian: D Pillay
const PARENT    = "88888888-0000-0000-0000-000000000005";  // D Pillay
const P_U13     = "aaaaaaaa-0000-0000-0000-000000000013";  // B Khumalo, U13A — unlinked
const P_U16     = "aaaaaaaa-0000-0000-0000-000000000006";  // K Dlamini, U16B — no ID number on file
const WHY       = "Verify walk: birth certificate seen";

let pass = 0, fail = 0;
const ok = (n, c, extra) => { if (c) pass++; else { fail++; console.log("  ✗", n, extra ?? ""); } };
const group = (t) => console.log("\n" + t);

const server = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "smoke-dob-gaps-secret", ...walkKeys() },
  stdio: ["ignore", "pipe", "pipe"],
});
const serverErr = [];
server.stderr.on("data", (d) => serverErr.push(d.toString()));

const api = async (path, { method = "GET", token, body } = {}) => {
  const res = await fetch(BASE + path, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const login = async (email) => (await api("/api/auth/dev-login", {
  method: "POST", body: { email, deviceId: "device-dob-gaps" } })).body?.token;

const gaps = async (token) => (await api("/api/read/dob_gaps", { token })).body?.rows || [];
const capture = (playerId, token, body) =>
  api(`/api/players/${playerId}/date-of-birth`, { method: "POST", token, body });
const correct = (playerId, token, body) =>
  api(`/api/players/${playerId}/date-of-birth/correction`, { method: "POST", token, body });
const changes = (playerId, token) => api(`/api/players/${playerId}/date-of-birth/changes`, { token });
const relink = (playerId, token, body) =>
  api(`/api/players/${playerId}/guardians`, { method: "POST", token, body });

const pool = new pg.Pool({ connectionString: DB });
const q = async (t, p) => (await pool.query(t, p)).rows;

// db/11's constraint stands from the moment migrate seeds the demo database,
// so this is the only way to reach the state it exists to prevent — the same
// trick db/99_rls_verify.sql's own _born_constraint() plays, done here
// directly because that helper is only ever created by --verify and this
// walk gets a plain --reset --seed.
const dropBornConstraint = () => pool.query(`alter table player drop constraint if exists player_born_required`);
const restoreBornConstraint = () => pool.query(
  `alter table player add constraint player_born_required check (born is not null) not valid`);

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await api("/api/health"); if (r.body?.db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }

  const registrar = await login("registrar@example.invalid");  // schooladmin: user.role.assign, guardian.link.manage, player.profile.manage
  const coach     = await login("coach@example.invalid");      // 1XI coach: none of the three
  const director  = await login("sarah@example.invalid");      // director of sport: player.profile.manage, not the office
  const principal = await login("principal@example.invalid");  // guardian.link.manage, not the office
  const wesOffice = await login("registrar.wes@example.invalid");
  // R Pillay's ID number is on file (db/98); the date it carries is the only
  // date of birth db/172 lets anyone record for him.
  const pillayId = (await q(`select id_number from player where id = $1`, [P_INJURED]))[0].id_number;
  const pillayBorn = bornFromSaId(pillayId);
  ok("the fixture: R Pillay has an ID number that carries a date", !!pillayBorn, String(pillayId));

  // ── The fixture: R Pillay loses his birthday, and his live guardian
  // link with it — exactly db/10's effect, produced the same way rather than
  // asserted for the test's sake.
  const linkBefore = (await q(
    `select s.id, s.relationship, s.valid_until from assignment_subject s
       join role_assignment a on a.id = s.assignment_id and a.role = 'guardian'
      where a.person_id = $1 and s.player_id = $2`, [PARENT, P_INJURED]))[0];
  // Live: open, because R Pillay is at school (db/62), or dated ahead.
  ok("the fixture starts with a live guardian link to build the walk on",
     linkBefore && (linkBefore.valid_until === null || new Date(linkBefore.valid_until) > new Date()), JSON.stringify(linkBefore));

  await dropBornConstraint();
  await pool.query(`update player set born = null where id = $1`, [P_INJURED]);
  // Wound back to its own start date, exactly as db/99's _expire_link()
  // does: subject_dates requires valid_from <= valid_until, and the seed
  // links start today, so "yesterday" is not a date this row can hold.
  await pool.query(`update assignment_subject set valid_until = valid_from where id = $1`, [linkBefore.id]);
  await restoreBornConstraint();

  group("dob_gaps() answers per capability, not per role name");
  const asRegistrar = await gaps(registrar);
  ok("a plain gap: no date of birth on record",
     asRegistrar.some((r) => r.kind === "no_dob" && r.player_id === P_INJURED));
  ok("...and the guardian link db/10 would have had to end",
     asRegistrar.some((r) => r.kind === "guardian_link_ended" && r.player_id === P_INJURED
       && r.guardian_id === PARENT && r.relationship === linkBefore.relationship));
  const asCoach = await gaps(coach);
  ok("a coach — who holds neither user.role.assign nor guardian.link.manage — sees neither row",
     !asCoach.some((r) => r.player_id === P_INJURED));
  ok("an unauthenticated read is refused, not answered empty",
     [401, 403].includes((await api("/api/read/dob_gaps")).status));

  group("resolveBirthDate()'s refusals arrive as the same codes the client reads");
  ok("neither a birthday nor an ID number", (await capture(P_INJURED, registrar, {})).body?.error === "date_of_birth_required");
  ok("the wrong shape", (await capture(P_INJURED, registrar, { born: "2011/04/07" })).body?.error === "born_must_be_yyyy_mm_dd");
  ok("outside a school pupil's plausible age", (await capture(P_INJURED, registrar, { born: "1970-01-01" })).body?.error === "born_not_plausible_for_a_school_pupil");
  ok("none of that captured anything",
     (await q(`select born from player where id = $1`, [P_INJURED]))[0].born === null);

  group("who may write it is the row's own policy, not this route's");
  ok("a coach — player.profile.manage is not a coaching capability — is refused",
     [403, 401].includes((await capture(P_INJURED, coach, { born: "2013-06-01" })).status));
  ok("...and nothing landed", (await q(`select born from player where id = $1`, [P_INJURED]))[0].born === null);
  ok("an unauthenticated write is refused rather than silently ignored",
     [401, 403].includes((await capture(P_INJURED, undefined, { born: "2013-06-01" })).status));

  group("the write closes a gap and refuses to reopen a birthday already captured");
  // db/172: the ID number already on his record decides, not only one typed beside the date.
  // To one who may not read ID numbers, the refusal says neither that one is
  // on file nor what it carries (review N1).
  const notReader = await capture(P_INJURED, director, { born: "2013-06-01" });
  ok("the director of sport is told only that the office must record it",
     notReader.status === 422 && notReader.body?.error === "born_needs_the_office", JSON.stringify(notReader.body));
  const against = await capture(P_INJURED, registrar, { born: "2013-06-01" });
  ok("a date that disagrees with the ID number on his record is refused, by the database",
     against.status === 422 && against.body?.error === "id_number_disagrees_with_date_of_birth", JSON.stringify(against.body));
  ok("...and nothing landed", (await q(`select born from player where id = $1`, [P_INJURED]))[0].born === null);
  const captured = await capture(P_INJURED, registrar, { born: pillayBorn });
  ok("the office captures the date his ID number carries", captured.status === 200 && captured.body?.born === pillayBorn, JSON.stringify(captured.body));
  ok("...and it is on the record", (await q(`select to_char(born,'YYYY-MM-DD') b from player where id = $1`, [P_INJURED]))[0].b === pillayBorn);
  const again = await capture(P_INJURED, registrar, { born: "2010-01-01" });
  ok("capturing it a second time is refused — WHERE born IS NULL, not a check that could be forgotten",
     again.status === 403 && again.body?.error === "not_permitted", JSON.stringify(again.body));
  ok("...and the first birthday stands", (await q(`select to_char(born,'YYYY-MM-DD') b from player where id = $1`, [P_INJURED]))[0].b === pillayBorn);
  const pillayLog = await changes(P_INJURED, registrar);
  ok("the capture is on his record of changes, and so is the owner's clearing it for this walk",
     pillayLog.status === 200 && pillayLog.body?.changes?.[0]?.how === "capture" && pillayLog.body.changes[0].became === pillayBorn
       && pillayLog.body.changes[0].was === null && /\S/.test(pillayLog.body.changes[0].by ?? "")
       && pillayLog.body.changes.some((c) => c.how === "owner" && c.became === null), JSON.stringify(pillayLog.body));

  group("closing the birthday gap closes both rows dob_gaps() showed — the guardian link needs its own step");
  const afterCapture = await gaps(registrar);
  ok("no date of birth gap is gone", !afterCapture.some((r) => r.kind === "no_dob" && r.player_id === P_INJURED));
  ok("the guardian-link-ended row is gone too — its condition is p.born IS NULL, the same fact just closed",
     !afterCapture.some((r) => r.kind === "guardian_link_ended" && r.player_id === P_INJURED));
  const linkCountBefore = (await q(
    `select count(*)::int n from assignment_subject s
       join role_assignment a on a.id = s.assignment_id and a.role = 'guardian'
      where a.person_id = $1 and s.player_id = $2`, [PARENT, P_INJURED]))[0].n;

  group("re-establishing the link is the second, separately-authorized call");
  const relinked = await relink(P_INJURED, registrar, { guardianId: PARENT, relationship: linkBefore.relationship });
  ok("the same guardian, the same relationship, now that the birthday exists", relinked.status === 200 && relinked.body?.ok === true, JSON.stringify(relinked.body));
  const linkCountAfter = (await q(
    `select count(*)::int n from assignment_subject s
       join role_assignment a on a.id = s.assignment_id and a.role = 'guardian'
      where a.person_id = $1 and s.player_id = $2`, [PARENT, P_INJURED]))[0].n;
  ok("a new link was recorded rather than the ended one being revived", linkCountAfter === linkCountBefore + 1);
  // Since db/62 a link made for a pupil at school is open until he leaves
  // (and ends at the later of that day and his majority); one made for a boy
  // out of school ends on the new birthday's own majority. R Pillay is at
  // school, so it is open — and asserted with the reason it may be.
  const newLink = (await q(
    `select s.valid_until, still_at_school(s.player_id) as at_school from assignment_subject s
       join role_assignment a on a.id = s.assignment_id and a.role = 'guardian'
      where a.person_id = $1 and s.player_id = $2
      order by s.created_at desc limit 1`, [PARENT, P_INJURED]))[0];
  ok("...open while he is at school, not ended and not dated past his majority",
     newLink.valid_until === null && newLink.at_school === true, JSON.stringify(newLink));

  group("an ID number is enough on its own — the same door the roster form uses");
  await dropBornConstraint();
  await pool.query(`update player set born = null where id = $1`, [P_U13]);
  await restoreBornConstraint();
  ok("B Khumalo is now a plain gap", (await gaps(registrar)).some((r) => r.kind === "no_dob" && r.player_id === P_U13));
  // db/173 (Kameel, 25 Nov 2026): an ID number, first or not, is the office's
  // to write, and so is a first date that makes him 18.
  const dirId = await capture(P_U13, director, { idNumber: "1104075900083" });
  ok("the director of sport may not record an ID number (db/173)",
     dirId.status === 403 && dirId.body?.error === "id_number_needs_the_office", JSON.stringify(dirId.body));
  const adultDay = (await q(`select to_char(sa_today() - interval '19 years', 'YYYY-MM-DD') d`))[0].d;
  const dirAdult = await capture(P_U13, director, { born: adultDay });
  ok("...nor a first date that makes him 18, in the words a non-office caller is always given",
     dirAdult.status === 422 && dirAdult.body?.error === "born_needs_the_office", JSON.stringify(dirAdult.body));
  ok("...and nothing landed", (await q(`select born, id_number from player where id = $1`, [P_U13]))[0].born === null);
  const add = (token, body) => api("/api/players", { method: "POST", token, body: { schoolId: HIL, teamCode: "U16A", ...body } });
  const dirAdd = await add(director, { fullName: "Adult Addboy", born: adultDay });
  ok("the director's Add Player with a date that makes him 18 is refused",
     dirAdd.status === 422 && dirAdd.body?.error === "born_needs_the_office", JSON.stringify(dirAdd.body));
  const dirAddId = await add(director, { fullName: "Id Addboy", idNumber: "1104075900083" });
  ok("...and with an ID number", dirAddId.status === 403 && dirAddId.body?.error === "id_number_needs_the_office", JSON.stringify(dirAddId.body));
  const offAdd = await add(registrar, { fullName: "Adult Addboy", born: adultDay });
  ok("...while the office's goes in, recorded as its capture",
     offAdd.status === 200 && (await q(`select c.how, c.by_office from player_born_change c where c.player_id = $1`, [offAdd.body?.id]))
       .map((r) => `${r.how}:${r.by_office}`).join() === "capture:true", JSON.stringify(offAdd.body));
  const byId = await capture(P_U13, registrar, { idNumber: "1104075900083" });
  ok("the birthday is read out of the ID number", byId.status === 200 && byId.body?.bornFrom === "id_number", JSON.stringify(byId.body));
  ok("...the date it decodes to", (await q(`select to_char(born,'YYYY-MM-DD') b from player where id = $1`, [P_U13]))[0].b === "2011-04-07");
  ok("...and the number itself is kept, sealed", (await sealedNumber(q, P_U13)) === "1104075900083"
     && (await q(`select id_number from player where id = $1`, [P_U13]))[0].id_number === null);
  ok("the gap is gone", !(await gaps(registrar)).some((r) => r.player_id === P_U13));

  group("\"Record it\": three refused tries a day for a boy, each one recorded (db/176; Kameel, 26 Nov 2026, Q2)");
  // A boy with no date and an ID number on file that carries 2012-05-05.
  await dropBornConstraint();
  const triesBoy = (await q(
    `insert into player (school_id, team_code, full_name, squad_no, playing_role, born, id_number)
     values ($1, 'U16A', 'Tries Boy', 176, 'batter', null, '1205055800082') returning id`, [HIL]))[0].id;
  await restoreBornConstraint();
  const tries = [];
  for (const d of ["2012-05-06", "2012-05-07", "2012-05-08"]) tries.push(await capture(triesBoy, director, { born: d }));
  ok("the director's three wrong dates are each refused in the one sentence",
     tries.every((t) => t.status === 422 && t.body?.error === "born_needs_the_office"), JSON.stringify(tries.map((t) => t.body)));
  const fourth = await capture(triesBoy, director, { born: "2012-05-05" });
  ok("...and a fourth, the right one, is not tried today",
     fourth.status === 429 && fourth.body?.error === "born_tries_used", JSON.stringify(fourth.body));
  ok("...nothing landed", (await q(`select born from player where id = $1`, [triesBoy]))[0].born === null);
  const sarahId = (await q(`select id from app_user where lower(email) = 'sarah@example.invalid'`))[0].id;
  const rec = await q(`select by_id, by_office, school_id from player_born_refusal where player_id = $1 order by at`, [triesBoy]);
  ok("each refusal is recorded: who, which boy, his school, not the office",
     rec.length === 3 && rec.every((r) => r.by_id === sarahId && r.by_office === false && r.school_id === HIL), JSON.stringify(rec));
  const cols = await q(`select column_name, data_type from information_schema.columns
                         where table_schema = 'public' and table_name = 'player_born_refusal' order by column_name`);
  ok("...and never the date typed: the record has no date of any kind but its own time",
     cols.map((c) => c.column_name).join() === "at,by_id,by_name,by_office,id,player_id,school_id"
       && !cols.some((c) => c.data_type === "date"), JSON.stringify(cols));
  const officeTry = await capture(triesBoy, registrar, { born: "2012-05-05" });
  ok("the office, which reads the number on file, is not counted: its date goes in",
     officeTry.status === 200 && officeTry.body?.born === "2012-05-05", JSON.stringify(officeTry.body));

  group("correcting a recorded date is the office's, and every change is kept (db/172)");
  const u16 = (await q(`select to_char(born,'YYYY-MM-DD') b from player where id = $1`, [P_U16]))[0].b;
  const u16New = `${u16.slice(0, 5)}${u16.slice(5, 7) === "03" ? "04" : "03"}${u16.slice(7)}`;
  for (const [who, token] of [["a coach", coach], ["the director of sport", director], ["the principal", principal],
                              ["another school's office", wesOffice]]) {
    const r = await correct(P_U16, token, { born: u16New, reason: WHY });
    ok(`${who} may not correct it`, r.status === 403 && r.body?.error === "not_permitted", JSON.stringify(r.body));
    const h = await changes(P_U16, token);
    ok(`...nor read its changes`, h.status === 403, JSON.stringify(h.body));
  }
  ok("an unauthenticated correction is refused", [401, 403].includes((await correct(P_U16, undefined, { born: u16New, reason: WHY })).status));
  ok("...and his date stands", (await q(`select to_char(born,'YYYY-MM-DD') b from player where id = $1`, [P_U16]))[0].b === u16);
  ok("the wrong shape is refused before the database is asked",
     (await correct(P_U16, registrar, { born: "2011/04/07", reason: WHY })).body?.error === "born_must_be_yyyy_mm_dd");
  ok("...and a date outside a pupil's age", (await correct(P_U16, registrar, { born: "1970-01-01", reason: WHY })).body?.error === "born_not_plausible_for_a_school_pupil");
  for (const [label, reason] of [["none", undefined], ["blank", "   "], ["invisible", "\u200b"], ["over 200 characters", "x".repeat(201)]]) {
    const r = await correct(P_U16, registrar, { born: u16New, reason });
    const long = label.startsWith("over");
    ok(`a correction with its reason ${label} is refused`,
       r.status === (long ? 400 : 422) && r.body?.error === (long ? "reason_too_long" : "reason_required"), JSON.stringify(r.body));
  }
  ok("a player id that is not one is not found", (await correct("not-a-player", registrar, { born: u16New, reason: WHY })).status === 404);
  const fixed = await correct(P_U16, registrar, { born: u16New, reason: WHY });
  ok("the office corrects it", fixed.status === 200 && fixed.body?.born === u16New && fixed.body?.was === u16 && fixed.body?.unchanged === false,
     JSON.stringify(fixed.body));
  ok("...and the record says so", (await q(`select to_char(born,'YYYY-MM-DD') b from player where id = $1`, [P_U16]))[0].b === u16New);
  const same = await correct(P_U16, registrar, { born: u16New, reason: WHY });
  ok("the date already on record is answered unchanged", same.status === 200 && same.body?.unchanged === true, JSON.stringify(same.body));
  const log = await changes(P_U16, registrar);
  // Two rows since db/173: the correction, and before it the seed's first date (the owner's).
  ok("the office reads the change: before, after, how, by whom; and the first date before it",
     log.status === 200 && log.body?.born === u16New && log.body?.changes?.length === 2
       && log.body.changes[1].how === "owner" && log.body.changes[1].was === null && log.body.changes[1].became === u16
       && log.body.changes[0].was === u16 && log.body.changes[0].became === u16New
       && log.body.changes[0].how === "correction" && /\S/.test(log.body.changes[0].by ?? "")
       && log.body.changes[0].reason === WHY, JSON.stringify(log.body));
  // Kameel, 25 Nov 2026: the changes join the audit log, for its readers.
  const auditOf = async (token) => (await api("/api/read/audit_log?kinds=dob", { token })).body?.rows ?? [];
  const asHead = await auditOf(principal);
  // His name is masked as audit_log() masks every pupil's (db/79; "K Dlamini"
  // is already an initial and a surname); db/99 §147 (audit) holds a longer one.
  ok("the principal reads the correction in the audit log, about a pupil, never the reason",
     asHead.some((r) => r.kind === "dob" && r.action === "Corrected a date of birth" && r.detail?.became === u16New
                        && r.subjectKind === "pupil")
       && !JSON.stringify(asHead).includes(WHY), JSON.stringify(asHead).slice(0, 400));
  ok("...and a coach reads none of it", (await auditOf(coach)).length === 0);
  // db/173: "Coming of age", the office's: the seed's S Naidoo, 18 on a date
  // nobody at the office wrote. Nobody else reads or confirms it.
  const NAIDOO = "aaaaaaaa-0000-0000-0000-000000000003";
  const coa = async (token) => api(`/api/schools/${HIL}/coming-of-age`, { token });
  const listed = await coa(registrar);
  ok("the office reads Coming of age, the seed's adult on it",
     listed.status === 200 && (listed.body?.rows ?? []).some((r) => r.playerId === NAIDOO && r.how === "owner"), JSON.stringify(listed.body).slice(0, 300));
  for (const [who, token] of [["the director of sport", director], ["the principal", principal], ["a coach", coach], ["another school's office", wesOffice]]) {
    ok(`${who} may not read it`, (await coa(token)).status === 403);
    const c = await api(`/api/players/${NAIDOO}/date-of-birth/confirm`, { method: "POST", token, body: {} });
    ok(`...nor confirm his date`, c.status === 403 && c.body?.error === "not_permitted", JSON.stringify(c.body));
  }
  const conf = await api(`/api/players/${NAIDOO}/date-of-birth/confirm`, { method: "POST", token: registrar, body: {} });
  ok("the office confirms his date", conf.status === 200 && conf.body?.confirmed === true && conf.body?.unchanged === false, JSON.stringify(conf.body));
  ok("...and he is off the list", !((await coa(registrar)).body?.rows ?? []).some((r) => r.playerId === NAIDOO));
  const twice = await api(`/api/players/${NAIDOO}/date-of-birth/confirm`, { method: "POST", token: registrar, body: {} });
  ok("...a second confirm is answered unchanged", twice.status === 200 && twice.body?.unchanged === true, JSON.stringify(twice.body));

  // db/176 (the re-dating design §3.2, Q4; Kameel, 25 Nov 2026): after a
  // correction, the guardian links whose end date the old date set are
  // listed for the office, in the correction's answer and on the school's
  // list, and none is changed. A boy who left school at sixteen and a half:
  // his parent's link ends on his 18th birthday by the date on record.
  const LEFT = (await q(`insert into player (school_id, team_code, full_name, squad_no, playing_role, born)
                         values ($1, 'U16A', 'Fake Leaver Onesevensix', 176, 'batter', (current_date - interval '16 years 6 months')::date)
                         returning id, to_char(born, 'YYYY-MM-DD') as born`, [HIL]))[0];
  const MUM = (await q(`insert into app_user (school_id, email, name, role) values ($1, 'fake.leaver.mum@example.invalid', 'Fake Leaver Mum', 'guardian')
                        returning id`, [HIL]))[0].id;
  const asg = (await q(`insert into role_assignment (person_id, role, school_id, valid_from) values ($1, 'guardian', $2, current_date - 30) returning id`,
                       [MUM, HIL]))[0].id;
  const REGISTRAR = (await q(`select id from app_user where email = 'registrar@example.invalid'`))[0].id;
  const link = (await q(`insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at,
                                                         consent_state, consent_version, consent_at, created_by, valid_from)
                         values ($1, $2, 'parent', 'verified', $3, now(), 'granted', 'popia-2026-01', now(), $3, current_date - 30) returning id`,
                        [asg, LEFT.id, REGISTRAR]))[0].id;
  // He left: his membership closes, and db/62 dates his parent's link (as a
  // leaving does; db/188's after-step reads db/62's rule, which asks).
  const leave = async (boy, days) => {
    await q(`update team_membership set joined_on = least(joined_on, sa_today() - $2::int - 30), left_on = sa_today() - $2::int
              where player_id = $1 and left_on is null`, [boy, days]);
    await q(`select guardian_links_close_on_leaving($1, sa_today() - $2::int)`, [boy, days]);
  };
  await leave(LEFT.id, 10);
  const endsOn = (await q(`select to_char(valid_until, 'YYYY-MM-DD') d from assignment_subject where id = $1`, [link]))[0].d;
  ok("the fixture: his parent's link ends on his 18th birthday", endsOn === majorityOf(LEFT.born), `${endsOn} / ${LEFT.born}`);
  const older = `${Number(LEFT.born.slice(0, 4)) - 1}${LEFT.born.slice(4)}`;
  const redated = await correct(LEFT.id, registrar, { born: older, reason: WHY });
  const said = redated.body?.links ?? [];
  ok("the office's correction answers with the link the old date dated",
     redated.status === 200 && said.length === 1 && said[0].linkId === link && said[0].why === "eighteenth_birthday"
       && said[0].endsOn === endsOn && said[0].oldOfAgeOn === endsOn && said[0].ofAgeOn === majorityOf(older)
       && said[0].guardianName === "Fake Leaver Mum", JSON.stringify(redated.body));
  // db/188 (§3.2, §9 Q1): an end the correction makes earlier moves with it, at once.
  ok("...and moves its end to his corrected 18th birthday at once (db/188)",
     (await q(`select to_char(valid_until, 'YYYY-MM-DD') d from assignment_subject where id = $1`, [link]))[0].d === majorityOf(older));
  // db/188's kinds: a hold of his bowling limits (db/190) is the db/190 group's.
  const linkFollowups = (redated.body?.followups ?? []).filter((f) => f.what !== "limits_held");
  ok("...and answers what followed: the moved link, with both its ends",
     linkFollowups.length === 1 && linkFollowups[0].what === "link_moved"
       && linkFollowups[0].thingId === link && linkFollowups[0].beforeOn === endsOn
       && linkFollowups[0].afterOn === majorityOf(older) && redated.body.schoolId === HIL, JSON.stringify(redated.body?.followups));
  const linksOf = async (token) => api(`/api/schools/${HIL}/date-of-birth/links`, { token });
  const listedLinks = await linksOf(registrar);
  ok("the school's list holds it for the office", listedLinks.status === 200
     && (listedLinks.body?.rows ?? []).some((r) => r.linkId === link && r.playerId === LEFT.id), JSON.stringify(listedLinks.body).slice(0, 300));
  for (const [who, token] of [["the director of sport", director], ["the principal", principal], ["a coach", coach], ["another school's office", wesOffice]]) {
    ok(`${who} may not read the list`, (await linksOf(token)).status === 403);
  }

  // ── db/188: what was seen, and "After a correction" ──────────────────
  group("db/188: what was seen, and what followed a correction");
  const followupsOf = async (token, player) =>
    api(`/api/schools/${HIL}/date-of-birth/followups${player ? `?player=${player}` : ""}`, { token });
  const settle = (item, token, body) => api(`/api/date-of-birth/followups/${item}/settle`, { method: "POST", token, body });
  const reopen = (item, token) => api(`/api/date-of-birth/followups/${item}/reopen`, { method: "POST", token, body: {} });
  const notHeld = (/** @type {any[]} */ rows) => rows.filter((r) => r.what !== "limits_held");
  const followed = notHeld((await followupsOf(registrar, LEFT.id)).body?.rows ?? []);
  ok("the office's list holds the moved link", followed.length === 1 && followed[0].what === "link_moved" && followed[0].guardianName === "Fake Leaver Mum",
     JSON.stringify(followed));
  for (const [who, token] of [["the director of sport", director], ["the principal", principal], ["a coach", coach], ["another school's office", wesOffice]]) {
    ok(`${who} may not read "After a correction"`, (await followupsOf(token)).status === 403);
    const r = await settle(followed[0]?.itemId, token, { how: "seen" });
    ok(`...nor settle a row of it`, r.status === 403 && r.body?.error === "not_permitted", JSON.stringify(r.body));
  }
  const seenIt = await settle(followed[0]?.itemId, registrar, { how: "seen" });
  ok("the office marks it seen, and it leaves the list", seenIt.status === 200
     && notHeld((await followupsOf(registrar, LEFT.id)).body?.rows ?? []).length === 0, JSON.stringify(seenIt.body));

  // A boy of sixteen and a half, corrected to eighteen: the tick is asked.
  const TEEN = (await q(`insert into player (school_id, team_code, full_name, squad_no, playing_role, born)
                         values ($1, 'U16A', 'Fake Teen Oneeighteight', 188, 'batter', (sa_today() - interval '16 years 6 months')::date)
                         returning id`, [HIL]))[0].id;
  const eighteen = (await q(`select to_char(sa_today() - interval '18 years 6 months', 'YYYY-MM-DD') d`))[0].d;
  const noTick = await correct(TEEN, registrar, { born: eighteen, reason: WHY });
  ok("a correction that makes him 18 asks what was seen", noTick.status === 422 && noTick.body?.error === "seen_required", JSON.stringify(noTick.body));
  const oddTick = await correct(TEEN, registrar, { born: eighteen, reason: WHY, seen: "a selfie" });
  ok("...and refuses anything but the three", oddTick.status === 422 && oddTick.body?.error === "seen_unknown", JSON.stringify(oddTick.body));
  const ticked = await correct(TEEN, registrar, { born: eighteen, reason: WHY, seen: "birth_certificate" });
  ok("...and takes it with the tick, recorded with the change", ticked.status === 200
     && (await q(`select seen from player_born_change where player_id = $1 and how = 'correction'`, [TEEN]))[0]?.seen === "birth_certificate",
     JSON.stringify(ticked.body));

  // An adult who left school ten days ago, his mother's link ended that day,
  // corrected to sixteen and a half: the link waits for the office's tap.
  const ADULT = (await q(`insert into player (school_id, team_code, full_name, squad_no, playing_role, born)
                          values ($1, 'U16A', 'Fake Adult Oneeighteight', 188, 'batter', (sa_today() - interval '18 years 6 months')::date)
                          returning id`, [HIL]))[0].id;
  const adultLink = (await q(`insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at,
                                                              consent_state, consent_version, consent_at, created_by, valid_from)
                              values ($1, $2, 'parent', 'verified', $3, now(), 'granted', 'popia-2026-01', now(), $3, sa_today() - 900) returning id`,
                             [asg, ADULT, REGISTRAR]))[0].id;
  await leave(ADULT, 10);
  const sixteen = (await q(`select to_char(sa_today() - interval '16 years 6 months', 'YYYY-MM-DD') d`))[0].d;
  const younger = await correct(ADULT, registrar, { born: sixteen, reason: WHY });
  const waits = (younger.body?.followups ?? [])[0];
  ok("corrected younger, his mother's ended link waits for the tap, not moved",
     younger.status === 200 && waits?.what === "link_to_reopen" && waits?.thingId === adultLink && waits?.afterOn === majorityOf(sixteen)
       && (await q(`select valid_until < sa_today() as ended from assignment_subject where id = $1`, [adultLink]))[0].ended,
     JSON.stringify(younger.body?.followups));
  const justSeen = await settle(waits?.itemId, registrar, { how: "seen" });
  ok("...\"Seen\" is not an answer to it", justSeen.status === 422 && justSeen.body?.error === "act_required", JSON.stringify(justSeen.body));
  const tooShort = await settle(waits?.itemId, registrar, { how: "left_ended", reason: "short" });
  ok("...nor \"Leave it ended\" without a reason", tooShort.status === 422 && tooShort.body?.error === "reason_required", JSON.stringify(tooShort.body));
  ok("...nor anyone's tap but the office's", (await reopen(waits?.itemId, coach)).status === 403 && (await reopen(waits?.itemId, director)).status === 403);
  const tapped = await reopen(waits?.itemId, registrar);
  ok("the office's tap reopens it to his corrected 18th birthday", tapped.status === 200 && tapped.body?.endsOn === majorityOf(sixteen)
     && (await q(`select to_char(valid_until, 'YYYY-MM-DD') d, consent_state c from assignment_subject where id = $1`, [adultLink]))[0].d === majorityOf(sixteen),
     JSON.stringify(tapped.body));
  const twiceTapped = await reopen(waits?.itemId, registrar);
  ok("...once", twiceTapped.status === 403 && twiceTapped.body?.error === "not_permitted", JSON.stringify(twiceTapped.body));
  ok("...and it leaves the list", !((await followupsOf(registrar)).body?.rows ?? []).some((r) => r.itemId === waits?.itemId));

  // ── db/190: who is told, the preview, the coach's sheet, the duty screen ──
  group("db/190: who is told, the office's preview, the coach's sheet, limits held, the duty screen");
  const today = (await q(`select to_char(sa_today(), 'YYYY-MM-DD') d`))[0].d;
  const noticesOf = async (token) => (await api("/api/read/notifications", { token })).body?.rows ?? [];
  const mum = await login("fake.leaver.mum@example.invalid");
  const told = (await noticesOf(mum)).filter((n) => n.title === "A date of birth was corrected");
  ok("his mother is told of the correction, in the design's words, with no date of birth",
     told.some((n) => n.body === correctedWords(today, "Fake Leaver Onesevensix")), JSON.stringify(told.map((n) => n.body)));
  for (const [who, token] of [["a coach", coach], ["the director of sport", director], ["the principal", principal], ["another school's office", wesOffice]]) {
    // (The director is K Dlamini's guardian: she is told of his, as a guardian.)
    ok(`${who} is not told of his`, !(await noticesOf(token)).some((n) => /Fake Leaver/.test(n.body ?? "")));
  }
  const dayOf = (token, player) => api(`/api/date-of-birth/corrected${player ? `?player=${player}` : ""}`, { token });
  ok("his mother reads the day of the correction", (await dayOf(mum, LEFT.id)).body?.on === today);
  for (const [who, token] of [["a coach", coach], ["the director of sport", director], ["the office", registrar]]) {
    ok(`...${who} is answered nothing`, (await dayOf(token, LEFT.id)).body?.on === null);
  }

  // A boy of sixteen and a half who left school ten days ago, with his own
  // account, his mother's link, a coming U16A sheet: corrected to twenty and
  // a half, the preview says what the save does, and writes nothing.
  const PREV = (await q(`insert into player (school_id, team_code, full_name, squad_no, playing_role, born)
                         values ($1, 'U16A', 'Fake Preview Oneninety', 190, 'batter', (sa_today() - interval '16 years 6 months')::date)
                         returning id`, [HIL]))[0].id;
  await q(`insert into app_user (school_id, email, name, role, player_id) values ($1, 'fake.preview.boy@example.invalid', 'Fake Preview Boy', 'player', $2)`, [HIL, PREV]);
  await q(`insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at,
                                           consent_state, consent_version, consent_at, created_by, valid_from)
           values ($1, $2, 'parent', 'verified', $3, now(), 'granted', 'popia-2026-01', now(), $3, sa_today() - 900)`, [asg, PREV, REGISTRAR]);
  await leave(PREV, 10);
  const FIX = (await q(`insert into match (school_id, team_code, opponent, starts_at, format, overs, status)
                        values ($1, 'U16A', 'Fake Oneninety XI', now() + interval '6 days', 'T20', 20, 'scheduled') returning id`, [HIL]))[0].id;
  await q(`insert into match_squad (match_id, player_id, side) values ($1, $2, 'home')`, [FIX, PREV]);
  const twenty = (await q(`select to_char(sa_today() - interval '20 years 6 months', 'YYYY-MM-DD') d`))[0].d;
  const preview = (token, born) => api(`/api/players/${PREV}/date-of-birth/correction/preview`, { method: "POST", token, body: { born } });
  for (const [who, token] of [["a coach", coach], ["the director of sport", director], ["the principal", principal], ["another school's office", wesOffice], ["his mother", mum]]) {
    const r = await preview(token, twenty);
    ok(`${who} may not preview it`, r.status === 403 && r.body?.error === "not_permitted", JSON.stringify(r.body));
  }
  const before = (await q(`select (select count(*) from player_born_change where player_id = $1)::int c,
                                  (select count(*) from player_born_notice where player_id = $1)::int n`, [PREV]))[0];
  const pv = await preview(registrar, twenty);
  ok("the office's preview: her link ends, his sign-in opens, a sheet is lost, his limits wait, three are told",
     pv.status === 200 && pv.body?.seenAsked === true && JSON.stringify(pv.body?.linksEnd) === '["Fake Leaver Mum"]'
       && pv.body?.signinOpens === true && pv.body?.sheetsOff === 1 && pv.body?.limitsHeld === true
       && pv.body?.guardiansTold === 1 && pv.body?.boyTold === true && pv.body?.sidesTold === 1, JSON.stringify(pv.body));
  const after = (await q(`select (select count(*) from player_born_change where player_id = $1)::int c,
                                 (select count(*) from player_born_notice where player_id = $1)::int n,
                                 to_char((select born from player where id = $1), 'YYYY-MM-DD') b`, [PREV]))[0];
  ok("...and wrote nothing", after.c === before.c && after.n === before.n && after.b !== twenty, JSON.stringify({ before, after }));
  const saved = await correct(PREV, registrar, { born: twenty, reason: WHY, seen: "passport" });
  const kinds = (saved.body?.followups ?? []).map((f) => f.what).sort().join(",");
  ok("the save does what the preview said", saved.status === 200 && kinds === "limits_held,link_moved,sheet_withdrawn", kinds);
  const ended = (await noticesOf(mum)).filter((n) => /your link to him has ended/.test(n.body ?? ""));
  ok("his mother reads that her link has ended, after it has",
     ended.length === 1 && ended[0].body === `The school office corrected the date of birth on Fake Preview Oneninety's record on ${shortDay(today)}. By the corrected date he is 18, and your link to him has ended. If the date is wrong, tell the office.`,
     JSON.stringify(ended.map((n) => n.body)));
  const boy = await login("fake.preview.boy@example.invalid");
  ok("he reads his own", (await noticesOf(boy)).some((n) => n.body === correctedWords(today, null)));
  ok("...and the day, on his own record", (await dayOf(boy)).body?.on === today);
  // A side's notice is tiered (player.roster.read): its words are db/99 §169's to prove; here, who has it.
  const sideOf = async (token) => (await noticesOf(token)).filter((n) => n.title === "Taken off a team sheet" && n.team_code === "U16A");
  ok("the side's staff are told to pick again", (await sideOf(director)).length === 1 && (await sideOf(registrar)).length === 1);
  for (const [who, token] of [["his mother", mum], ["he", boy], ["the 1XI coach", coach]]) {
    ok(`...${who} is not`, (await sideOf(token)).length === 0);
  }
  const takenOff = (token) => api(`/api/matches/${FIX}/taken-off`, { token });
  ok("the coach's sheet names him", JSON.stringify((await takenOff(director)).body?.rows) === JSON.stringify([{ playerId: PREV, fullName: "Fake Preview Oneninety" }]));
  for (const [who, token] of [["the 1XI coach", coach], ["his mother", mum], ["he", boy], ["another school's office", wesOffice]]) {
    ok(`...not to ${who}`, ((await takenOff(token)).body?.rows ?? []).length === 0);
  }
  const held = (saved.body?.followups ?? []).find((f) => f.what === "limits_held");
  ok("his bowling limits hold until the office says", (await q(`select age_band from bowling_directive_for($1)`, [PREV]))[0].age_band
     === (await q(`select age_band((sa_today() - interval '16 years 6 months')::date) b`))[0].b);
  const follows = await settle(held?.itemId, registrar, { how: "seen" });
  ok("...\"His limits follow the corrected date\"", follows.status === 200
     && (await q(`select age_band from bowling_directive_for($1)`, [PREV]))[0].age_band === "open", JSON.stringify(follows.body));

  // A duty held by a pupil's account whose own sign-in is closed.
  const CLOSED = (await q(`insert into player (school_id, team_code, full_name, squad_no, playing_role, born)
                           values ($1, 'U16A', 'Fake Closed Oneninety', 190, 'batter', (sa_today() - interval '16 years 6 months')::date)
                           returning id`, [HIL]))[0].id;
  const closedAcct = (await q(`insert into app_user (school_id, email, name, role, player_id)
                               values ($1, 'fake.closed.boy@example.invalid', 'Fake Closed Boy', 'player', $2) returning id`, [HIL, CLOSED]))[0].id;
  await q(`insert into match_official (match_id, school_id, duty, person_name, person_id) values ($1, $2, 'scorer', 'Fake Closed Boy', $3)`,
          [FIX, HIL, closedAcct]);
  const duty = async (token) => ((await api(`/api/read/officials?matchId=${FIX}`, { token })).body?.rows ?? [])
    .find((r) => r.person_id === closedAcct);
  ok("the office reads \"His own sign-in is closed\" on his duty", (await duty(registrar))?.signin_closed === true);
  ok("...a coach does not", (await duty(coach))?.signin_closed !== true);

  // B Khumalo now carries 1104075900083: only its own date may stand.
  const offId = await correct(P_U13, registrar, { born: "2011-04-08", reason: WHY });
  ok("a correction that disagrees with his ID number is refused",
     offId.status === 422 && offId.body?.error === "id_number_disagrees_with_date_of_birth", JSON.stringify(offId.body));
  ok("...and his date stands", (await q(`select to_char(born,'YYYY-MM-DD') b from player where id = $1`, [P_U13]))[0].b === "2011-04-07");
  ok("the refusals wrote nothing to his record of changes",
     (await q(`select count(*)::int n from player_born_change where player_id = $1 and how = 'correction'`, [P_U13]))[0].n === 0);

  // ── db/237: what answers for a correction afterwards ──
  group("db/237: the family's pack and the audit log");
  const PACK = readFileSync(new URL("./access-request-pack.sql", import.meta.url), "utf8");
  const TITLE = "Corrections to his date of birth";
  const packOf = async (boy, school, held = []) => (await q(PACK.replace("<his id>", boy).replace("<asker''s account id, or empty>", "")
    .replace("<the school''s id>", school).replace("'{}'::text[] held", `'{${held.join(",")}}'::text[] held`))).filter((r) => r.part === TITLE).map((r) => r.line);
  const lines = await packOf(ADULT, HIL);
  const office = (await q(`select name from app_user where id = $1`, [REGISTRAR]))[0]?.name;
  ok("the pack carries his correction: both dates, the reason as written, what was seen, what followed",
     lines.length === 4 && /^[0-9a-f]{8}\.1 changed from .+ to .+$/.test(lines[0]) && lines[1].endsWith(`.2 the reason, as written: ${WHY}`)
       && /\.3 what was seen: /.test(lines[2]) && /\.4 what followed: .*and the office reopened it/.test(lines[3]), JSON.stringify(lines));
  ok("...and no name of who corrected it", !!office && !lines.join(" ").includes(office), office);
  const less = await packOf(ADULT, HIL, [lines[1]?.split(" ")[0]]);
  ok("a line held back is absent, and the other three stay", less.length === 3 && !less.join(" ").includes(WHY)
     && JSON.stringify(less) === JSON.stringify(lines.filter((_, i) => i !== 1)), JSON.stringify(less));
  ok("...a code that is no line of his stops the pack", await packOf(ADULT, HIL, ["00000000.2"]).then(() => false, (e) => /no line of his/.test(e.message)));
  const WES = (await q(`select school_id from app_user where email = $1`, ["registrar.wes@example.invalid"]))[0]?.school_id;
  ok("another school's pack carries none of it", !!WES && WES !== HIL && (await packOf(ADULT, WES)).length === 0);
  const logged = await auditOf(principal);
  for (const action of ["Reopened a link after a correction", "Withdrew from a team sheet after a correction"]) {
    ok(`the principal reads "${action}", by whom and about a pupil`, logged.some((r) => r.action === action && r.actor === office && r.subjectKind === "pupil"),
       JSON.stringify(logged.map((r) => [r.action, r.actor, r.subject])).slice(0, 600));
  }
  ok("...never the reason", !JSON.stringify(logged).includes(WHY));
  ok("...and a coach reads none of it", (await auditOf(coach)).length === 0);

} catch (e) {
  fail++; console.log("\n  ✗ threw:", e.message);
  if (serverErr.length) console.log(serverErr.join("").slice(-1500));
} finally {
  await pool.end().catch(() => {});
  server.kill();
  console.log("\n" + "─".repeat(52));
  console.log(`DOB GAPS SMOKE: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
