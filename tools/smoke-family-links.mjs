#!/usr/bin/env node
/**
 * A child's links, and the reason for an ending, through the API (account
 * lifecycle slice 3, db/109; docs/design/ACCOUNT_LIFECYCLE.md §4, D12–D14).
 *
 *   1. `child_links?playerId` gives the office every link of a child with its
 *      standing, never his date of birth, and puts the read on the access log
 *      naming him. The principal and the director of sport read it too. A
 *      coach, the DSO, the boy's own parent and another school's office read
 *      nothing. A playerId that is not one is a 400.
 *   2. POST /api/players/:id/guardians/:link/revoke { kind, reason }: refused
 *      for the parent and the director of sport (403), for a link that is not this
 *      child's (404), without a kind, with an automatic kind, or without a
 *      ten-character reason (422); signed out, 401; a coach, who may not
 *      read the link, is told it is not there (404). Nothing moves.
 *   3. The office revokes Mum's link (custody). The read now shows it ended,
 *      how, by whom and why; the director of sport reads the reason too.
 *   3b. The platform administrator (Kameel, 15 October 2026): nothing with no
 *      support session, nothing inside one at Westville; inside one at Hilton
 *      both links and the reason, logged under the session; ended, nothing.
 *      The owner's key may not end a link with no support session (403).
 *   4. Mum, signed in, reads one notice: the school and the date, not the
 *      child, not the reason. Dad does not read it.
 *   5. D14: before, the public-name rule names him through Mum's consent;
 *      after, he is "Batter" (db/47, unchanged).
 *   4b. GA-I20 A2 (N4): before, Mum's my_links reads her one link live with
 *      her son; after, the same link ended today at Hilton College, with no
 *      child's id or name and no reason; my_children nothing. Dad reads his
 *      own live link and not hers; Sarah (staff, a parent elsewhere) and the
 *      office read none of hers.
 *   6. The link again: 409 no_open_link. Dad's, now his only one, by the old
 *      route (POST …/guardians/revoke { guardianId }) and the new: 409
 *      last_verified_link, in the function's words; nothing moves.
 *   7. A brother leaves and a brother stays (db/187, DEPARTED_FAMILY §4): Dad
 *      is linked to the younger boy too; the office records the elder's
 *      leaving. Dad's my_children reads the elder 'left' with the day and the
 *      younger 'enrolled'; his session names the elder among leftSubjects;
 *      he still reads the school (its grounds, its news) through the younger;
 *      his notice is §6's second body, naming nothing else. The elder's
 *      sheets are readable to him (child_sheets), nobody else's.
 *   8. Whose guardian has agreed to the terms (Kameel, 23 Dec 2026): the
 *      office's figure and its list, on a boy for each case. What counts, who
 *      may ask, two numbers and no name in the figure, the list logged.
 *
 *   node tools/migrate.mjs --reset --seed
 *   node tools/smoke-family-links.mjs
 */
import { spawn } from "node:child_process";
import pg from "pg";
import { publicName } from "@scrbrd/policy/public";
import { ownerUrl, appUrl, port } from "./db-url.mjs";

const PORT = port(8941);
const BASE = `http://127.0.0.1:${PORT}`;
const HILTON = "11111111-1111-1111-1111-111111111111";
const OFFICE_ID = "88888888-0000-0000-0000-00000000000c";   // B Naicker, the school office
const WHY = "Custody order of the High Court, 3 October";

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 300)}` : ""); } };
const group = (t) => console.log("\n" + t);

const server = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "smoke-family-links-secret" },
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
const tokenFor = async (email) =>
  (await api("/api/auth/dev-login", { method: "POST", body: { email, deviceId: "device-family-links" } })).body?.token;
const myLinks = async (token) => (await api("/api/read/my_links", { token })).body?.rows ?? null;
const links = (token, playerId) => api(`/api/read/child_links?playerId=${playerId}`, { token });
const revoke = (token, player, link, body) =>
  api(`/api/players/${player}/guardians/${link}/revoke`, { method: "POST", token, body });

const pool = new pg.Pool({ connectionString: ownerUrl() });
const q = async (t, p) => (await pool.query(t, p)).rows;

/** A boy at Hilton, 15, with Mum and Dad verified and agreed; Mum said yes to his name. */
async function stage() {
  const [boy] = await q(`insert into player (school_id, team_code, full_name, squad_no, playing_role, born)
                          values ($1, 'U15A', 'Walk Familylinks', 1094, 'batter', current_date - interval '15 years 2 months')
                          returning id`, [HILTON]);
  const [other] = await q(`insert into player (school_id, team_code, full_name, squad_no, playing_role, born)
                            values ($1, 'U14A', 'Walk Otherboy', 1095, 'bowler', current_date - interval '14 years')
                            returning id`, [HILTON]);
  /** @type {Record<string, string>} */
  const ids = { boy: boy.id, other: other.id };
  for (const k of ["mum", "dad"]) {
    const [u] = await q(`insert into app_user (school_id, email, name, role) values ($1, $2, $3, 'parent') returning id`,
                        [HILTON, `fl.${k}@example.invalid`, `FL ${k === "mum" ? "Mum" : "Dad"}`]);
    const [a] = await q(`insert into role_assignment (person_id, role, school_id) values ($1, 'guardian', $2) returning id`, [u.id, HILTON]);
    const [l] = await q(`insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by,
                           verified_at, consent_state, consent_version, consent_at, created_by, valid_from)
                         values ($1, $2, 'parent', 'verified', $3, now() - interval '20 days', 'granted', 'popia-2026-01',
                                 now() - interval '20 days', $3, current_date - 30) returning id`, [a.id, boy.id, OFFICE_ID]);
    ids[k] = u.id; ids[`a_${k}`] = a.id; ids[`l_${k}`] = l.id;
  }
  await q(`insert into public_name_consent (player_id, given_by, giver_assignment_id, giver_link_id, version, given_on, recorded_by)
           values ($1, 'guardian', $2, $3, 'popia-2026-01', current_date - 10, $4)`, [boy.id, ids.a_mum, ids.l_mum, OFFICE_ID]);
  return ids;
}

/** His name as a public page would say it, every fact but the consents in favour. */
async function nameOf(boy) {
  const [{ f }] = await q(`select public_name_facts($1) as f`, [boy]);
  return publicName({ on: new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" }),
    fullName: "Walk Familylinks", label: "Batter", typed: false, schoolOnPlatform: true, schoolPublished: true,
    neverPublic: false, namesOff: false, consents: f.consents ?? [] });
}

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await api("/api/health"); if (r.body?.db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  const S = await stage();
  const office = await tokenFor("registrar@example.invalid");
  const principal = await tokenFor("principal@example.invalid");
  const sarah = await tokenFor("sarah@example.invalid");
  const coach = await tokenFor("coach@example.invalid");
  const dso = await tokenFor("dso@example.invalid");
  const wesOffice = await tokenFor("registrar.wes@example.invalid");
  const mum = await tokenFor("fl.mum@example.invalid");
  const dad = await tokenFor("fl.dad@example.invalid");
  ok("everybody is signed in", [office, principal, sarah, coach, dso, wesOffice, mum, dad].every(Boolean));

  // ── 1. The read ────────────────────────────────────────────────
  group("child_links: the office's read of a child's links (D12)");
  const r1 = await links(office, S.boy);
  const rows = r1.body?.rows ?? [];
  ok("the office reads both links", r1.status === 200 && rows.length === 2, JSON.stringify(r1.body).slice(0, 200));
  ok("...each with its guardian, state, deciders, dates and standing; never his date of birth",
     ["link_id", "guardian_name", "guardian_email", "verification_state", "verified_by_name", "consent_state",
      "valid_from", "valid_until", "live", "ending_kind", "ending_reason", "standing", "is_minor", "live_links"]
       .every((c) => c in (rows[0] ?? {})) && !rows.some((r) => "born" in r),
     Object.keys(rows[0] ?? {}).join(","));
  ok("...the standing line's facts: active, a minor, two verified links",
     rows.every((r) => r.standing === "active" && r.is_minor === true && r.live_links === 2 && r.live === true));
  const logged = await q(`select record_ids, school_id from access_log where resource = 'child_links' and person_id = $1`, [OFFICE_ID]);
  ok("the read is on the access log, at Hilton, naming the boy",
     logged.length === 1 && logged[0].school_id === HILTON && logged[0].record_ids.includes(S.boy), JSON.stringify(logged));
  for (const [name, token] of [["the principal", principal], ["the director of sport", sarah]]) {
    const r = await links(token, S.boy);
    ok(`${name} reads both links`, r.status === 200 && (r.body?.rows ?? []).length === 2, r.status);
  }
  for (const [name, token] of [["a coach", coach], ["the DSO (not by standing)", dso], ["his own mother", mum],
                               ["Westville's office", wesOffice]]) {
    const r = await links(token, S.boy);
    ok(`${name} reads nothing`, r.status === 200 && (r.body?.rows ?? []).length === 0, JSON.stringify(r.body).slice(0, 160));
  }
  ok("a playerId that is not one: 400", (await links(office, "not-a-uuid")).status === 400);
  ok("no playerId: nothing", ((await api("/api/read/child_links", { token: office })).body?.rows ?? []).length === 0);
  ok("signed out: refused", (await links(undefined, S.boy)).status === 401);

  // ── 2. Refusals ────────────────────────────────────────────────
  group("POST /api/players/:id/guardians/:link/revoke: refused, nothing moves");
  const body = { kind: "custody", reason: WHY };
  let r;
  for (const [name, token] of [["the parent herself", mum], ["the director of sport", sarah]]) {
    const r = await revoke(token, S.boy, S.l_mum, body);
    ok(`${name}: 403 not_permitted`, r.status === 403 && r.body?.error === "not_permitted", JSON.stringify(r.body));
  }
  // A coach may not even read the link, so it is not there for him: the same
  // answer as for a link that does not exist.
  r = await revoke(coach, S.boy, S.l_mum, body);
  ok("a coach: 404 no_such_link (he cannot tell it is there)", r.status === 404 && r.body?.error === "no_such_link", JSON.stringify(r.body));
  ok("signed out: 401", (await revoke(undefined, S.boy, S.l_mum, body)).status === 401);
  r = await revoke(office, S.other, S.l_mum, body);
  ok("a link that is not this child's: 404 no_such_link", r.status === 404 && r.body?.error === "no_such_link", JSON.stringify(r.body));
  r = await revoke(office, S.boy, "not-a-uuid", body);
  ok("a link id that is not one: 404", r.status === 404, r.status);
  for (const [name, b, code] of [["no kind", { reason: WHY }, "kind_required"],
                                 ["an automatic kind", { kind: "majority", reason: WHY }, "kind_not_allowed"],
                                 ["a short reason", { kind: "custody", reason: "  custody  " }, "reason_required"]]) {
    r = await revoke(office, S.boy, S.l_mum, b);
    ok(`${name}: 422 ${code}`, r.status === 422 && r.body?.error === code, JSON.stringify(r.body));
  }
  ok("...and the link is still verified, with no ending row",
     (await q(`select verification_state from assignment_subject where id = $1`, [S.l_mum]))[0].verification_state === "verified"
     && (await q(`select count(*)::int n from guardian_link_ending where link_id = $1`, [S.l_mum]))[0].n === 0);

  // ── 2b. my_links before (GA-I20 A2, N4) ───────────────────────
  group("my_links before: Mum's own link, live, with her son");
  const before = await myLinks(mum);
  ok("one row, live, carrying her son", before?.length === 1 && before[0].id === S.l_mum && before[0].status === "live"
     && before[0].player_id === S.boy && before[0].school_name === "Hilton College" && before[0].current === true, JSON.stringify(before));

  // ── 3. The office revokes ─────────────────────────────────────
  group("The office ends Mum's link, with a kind and a reason");
  ok("before: his name is public through Mum's consent", (await nameOf(S.boy)) === "W Familylinks", await nameOf(S.boy));
  r = await revoke(office, S.boy, S.l_mum, body);
  ok("200 ok", r.status === 200 && r.body?.ok === true, JSON.stringify(r.body));
  const after = (await links(office, S.boy)).body?.rows ?? [];
  const mumRow = after.find((x) => x.link_id === S.l_mum);
  ok("the read shows it ended: revoked, custody, the reason, the office's name, today",
     mumRow && mumRow.live === false && mumRow.verification_state === "revoked" && mumRow.ending_kind === "custody"
     && mumRow.ending_reason === WHY && mumRow.ended_by_name === "B Naicker" && !!mumRow.ending_on, JSON.stringify(mumRow));
  ok("...and his standing: one verified link left", after.every((x) => x.live_links === 1 && x.standing === "active"));
  const sarahRow = ((await links(sarah, S.boy)).body?.rows ?? []).find((x) => x.link_id === S.l_mum);
  // READERS_child_data Q2 (db/116): audit.read opens the access log and no
  // reason; the office's words about a family are guardian.link.manage's.
  // She still reads the link (user.role.assign), revoked, with no ending row.
  ok("the director of sport (audit.read, no guardian.link.manage) reads the link revoked, and neither the kind nor the reason",
     !!sarahRow && sarahRow.verification_state === "revoked" && sarahRow.ending_kind == null && sarahRow.ending_reason == null,
     JSON.stringify(sarahRow));

  // ── 3b. The platform administrator (Kameel, 15 October 2026) ─────
  group("The platform administrator reads a child's links only inside a support session at his school");
  const platform = await tokenFor("platform@example.invalid");
  const session = async (schoolId, reason) =>
    api("/api/support/access", { method: "POST", token: platform, body: { schoolId, role: "schooladmin", reason, minutes: 30 } });
  const endSession = (id) => api(`/api/support/access/${id}/end`, { method: "POST", token: platform });
  ok("with no support session, it reads nothing", ((await links(platform, S.boy)).body?.rows ?? []).length === 0);
  const wes = await session("22222222-2222-2222-2222-222222222222", "Westville asked for help with a roster");
  ok("a support session at Westville begins", !!wes.body?.id, JSON.stringify(wes.body));
  ok("...inside it, Hilton's boy's links are not there", ((await links(platform, S.boy)).body?.rows ?? []).length === 0);
  await endSession(wes.body?.id);
  const hil = await session(HILTON, "Hilton asked for help with a family's links");
  ok("a support session at Hilton begins", !!hil.body?.id, JSON.stringify(hil.body));
  const inside = (await links(platform, S.boy)).body?.rows ?? [];
  ok("...inside it, both links, the ending's kind and reason among them",
     inside.length === 2 && inside.some((x) => x.link_id === S.l_mum && x.ending_kind === "custody" && x.ending_reason === WHY),
     JSON.stringify(inside.map((x) => [x.ending_kind, x.ending_reason])));
  const stamped = await q(`select support_access_id from access_log where resource = 'child_links' and person_id = (select id from app_user where email = 'platform@example.invalid')`);
  ok("...on the access log under the session", stamped.length >= 1 && stamped.every((l) => l.support_access_id === hil.body?.id), JSON.stringify(stamped));
  await endSession(hil.body?.id);
  ok("the session ended: nothing again", ((await links(platform, S.boy)).body?.rows ?? []).length === 0);
  r = await revoke(await tokenFor("owner@example.invalid"), S.boy, S.l_dad, body);
  ok("the owner's key, with no support session, may not end a link: 403 not_permitted", r.status === 403 && r.body?.error === "not_permitted", JSON.stringify(r.body));

  // ── 4. The notice ──────────────────────────────────────────────
  group("Mum is told: the school and the date; not the child, not the reason");
  const mine = ((await api("/api/read/notifications", { token: mum })).body?.rows ?? [])
    .filter((n) => n.title === "A link to a child has ended");
  ok("Mum reads one notice", mine.length === 1, JSON.stringify(mine).slice(0, 200));
  ok("...naming the school and the date",
     /^Your link to a child at Hilton College ended on \d{1,2} \w+ \d{4}\. The school office can say why; the platform does not\.$/.test(mine[0]?.body ?? ""),
     mine[0]?.body);
  ok("...and not the child or the reason",
     !/Familylinks|High Court/.test(JSON.stringify(mine)) && mine[0]?.subject_person_id == null);
  ok("Dad does not read it",
     !((await api("/api/read/notifications", { token: dad })).body?.rows ?? []).some((n) => n.title === "A link to a child has ended"));

  // ── 4b. my_links after (GA-I20 A2, N4; §3.4) ─────────────────
  group("my_links after: Mum reads her ended link, and nothing of the child");
  const ended = await myLinks(mum);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" });
  ok("one row: ended today, at Hilton College, a parent's, still current",
     ended?.length === 1 && ended[0].id === S.l_mum && ended[0].status === "ended" && ended[0].verification_state === "revoked"
     && String(ended[0].ended_on).slice(0, 10) === today && ended[0].school_name === "Hilton College"
     && ended[0].relationship === "parent" && ended[0].current === true, JSON.stringify(ended));
  ok("...no child's id or name, and no reason anywhere in it",
     ended?.[0]?.player_id == null && ended?.[0]?.full_name == null
     && !JSON.stringify(ended).includes(S.boy) && !/Familylinks|High Court|custody/i.test(JSON.stringify(ended)), JSON.stringify(ended));
  ok("...and my_children gives her nothing", ((await api("/api/read/my_children", { token: mum })).body?.rows ?? []).length === 0);
  const dads = await myLinks(dad);
  ok("Dad reads his own link, live, and not hers", dads?.length === 1 && dads[0].id === S.l_dad && dads[0].status === "live", JSON.stringify(dads));
  for (const [name, token] of [["Sarah (staff, a parent at two schools)", sarah], ["the office", office], ["a coach", coach]]) {
    const theirs = await myLinks(token);
    ok(`${name} reads none of the family's links`, Array.isArray(theirs) && !theirs.some((x) => x.id === S.l_mum || x.id === S.l_dad),
       JSON.stringify(theirs).slice(0, 200));
  }
  ok("signed out: refused", (await api("/api/read/my_links")).status === 401);

  // ── 5. D14 ─────────────────────────────────────────────────────
  group("What went with it (D14)");
  ok("his name is off public pages: he is \"Batter\"", (await nameOf(S.boy)) === "Batter", await nameOf(S.boy));

  // ── 6. Again, and the last link ───────────────────────────────
  group("An ended link, and his last verified link");
  r = await revoke(office, S.boy, S.l_mum, body);
  ok("the same link again: 409 no_open_link", r.status === 409 && r.body?.error === "no_open_link", JSON.stringify(r.body));
  r = await revoke(office, S.boy, S.l_dad, body);
  ok("Dad's, now his only verified link: 409 last_verified_link", r.status === 409 && r.body?.error === "last_verified_link", JSON.stringify(r.body));
  r = await api(`/api/players/${S.boy}/guardians/revoke`, { method: "POST", token: office, body: { guardianId: S.dad } });
  ok("...and by the old route, in the same words", r.body?.error === "last_verified_link", JSON.stringify(r.body));
  ok("...and Dad's link is still verified",
     (await q(`select verification_state from assignment_subject where id = $1`, [S.l_dad]))[0].verification_state === "verified");

  // ── 7. A brother leaves, a brother stays (db/187) ─────────────
  group("A brother leaves and a brother stays: the school through the one at it (db/187)");
  await q(`insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by,
             verified_at, consent_state, consent_version, consent_at, created_by, valid_from)
           values ($1, $2, 'parent', 'verified', $3, now() - interval '5 days', 'granted', 'popia-2026-01',
                   now() - interval '5 days', $3, current_date - 10)`, [S.a_dad, S.other, OFFICE_ID]);
  const schoolBefore = {
    grounds: ((await api("/api/read/grounds", { token: dad })).body?.rows ?? []).length,
    news: ((await api("/api/read/news", { token: dad })).body?.rows ?? []).length,
  };
  ok("before: Dad reads the school's grounds", schoolBefore.grounds > 0, JSON.stringify(schoolBefore));
  r = await api(`/api/players/${S.boy}/leave`, { method: "POST", token: office, body: { leftOn: today, kind: "moved", note: "Walk: a note for the office" } });
  ok("the office records the elder's leaving", r.status === 200 && r.body?.ok === true, JSON.stringify(r.body));
  const kids = (await api("/api/read/my_children", { token: dad })).body?.rows ?? [];
  const elder = kids.find((k) => k.player_id === S.boy), younger = kids.find((k) => k.player_id === S.other);
  ok("Dad's my_children: the elder 'left' on today, the younger 'enrolled'",
     elder?.standing === "left" && String(elder?.left_on).slice(0, 10) === today && younger?.standing === "enrolled" && younger?.left_on == null,
     JSON.stringify(kids));
  ok("...and no kind, note or school he went to in either row", !/moved|note for the office|Westville/i.test(JSON.stringify(kids)));
  const dadSession = (await api("/api/session", { token: dad })).body;
  const dadHil = (dadSession?.assignments ?? []).find((a) => a.role === "guardian" && a.school === HILTON);
  ok("his session names the elder among the links' leftSubjects, and the younger not",
     dadHil?.leftSubjects?.includes(S.boy) && !dadHil?.leftSubjects?.includes(S.other) && dadHil?.liveSubjects?.includes(S.other), JSON.stringify(dadHil));
  const schoolAfter = {
    grounds: ((await api("/api/read/grounds", { token: dad })).body?.rows ?? []).length,
    news: ((await api("/api/read/news", { token: dad })).body?.rows ?? []).length,
  };
  ok("after: Dad still reads the school through the younger", schoolAfter.grounds === schoolBefore.grounds && schoolAfter.news === schoolBefore.news,
     JSON.stringify([schoolBefore, schoolAfter]));
  const told = ((await api("/api/read/notifications", { token: dad })).body?.rows ?? []).filter((n) => n.title === "Recorded as having left Hilton College");
  ok("Dad's notice is the second body: his record stays, in Family; nothing about the school's fixtures",
     told.length === 1 && /^The school office recorded that Walk Familylinks left Hilton College on \d{1,2} \w+ \d{4}\. His record there stays yours to read, in Family\.$/.test(told[0]?.body ?? ""),
     JSON.stringify(told));
  ok("...and no kind, note or other child in it", !/moved|note|Otherboy/i.test(JSON.stringify(told)));
  r = await api(`/api/read/child_sheets?playerId=${S.boy}`, { token: dad });
  ok("child_sheets answers Dad for the elder (an array, his own rows only)",
     r.status === 200 && Array.isArray(r.body?.rows) && r.body.rows.every((x) => x.player_id === S.boy), JSON.stringify(r.body).slice(0, 200));
  r = await api(`/api/read/child_sheets?playerId=${S.boy}`, { token: coach });
  ok("...and a coach of another side reads none of his sheets through it", (r.body?.rows ?? []).length === 0 || r.status === 403, JSON.stringify(r.body).slice(0, 160));
  ok("child_sheets with no playerId is refused, not every sheet", (await api("/api/read/child_sheets", { token: dad })).status === 400);

  // ── 8. The terms, counted ─────────────────────────────────────
  group("guardian_terms_count and guardian_terms_missing: how many boys have a guardian who has agreed");
  const count = async (token, school = HILTON) => {
    const x = await api(`/api/read/guardian_terms_count?schoolId=${school}`, { token });
    return { status: x.status, rows: x.body?.rows ?? null };
  };
  const missing = async (token, school = HILTON) => (await api(`/api/read/guardian_terms_missing?schoolId=${school}`, { token })).body?.rows ?? null;
  const figure = async () => (await count(office)).rows?.[0];
  const start = await figure();
  // The database's own count, as the owner, by the plain facts: a check on the read, not a copy of its text.
  const truth = (await q(`select p.id, p.born > current_date - interval '18 years' as minor,
      exists (select 1 from player_departure d where d.player_id = p.id and d.returned_on is null) as gone,
      exists (select 1 from assignment_subject g join role_assignment a on a.id = g.assignment_id
               where g.player_id = p.id and a.role = 'guardian' and a.active and g.verification_state = 'verified'
                 and g.consent_state = 'granted' and (g.valid_until is null or g.valid_until > current_date)) as yes
    from player p where p.school_id = $1`, [HILTON])).filter((x) => x.minor && !x.gone);
  ok("the office reads the figure: the database's boys, and those with a yes", start?.boys === truth.length && start?.agreed === truth.filter((x) => x.yes).length && start.boys > 0,
     `${JSON.stringify(start)} db ${truth.length}, ${truth.filter((x) => x.yes).length}`);
  ok("...two numbers and nothing else: no name, no id", Object.keys(start ?? {}).sort().join() === "agreed,boys", JSON.stringify(start));
  ok("...and the elder brother, who left above, is not in it", !truth.some((x) => x.id === S.boy) && !(await missing(office)).some((x) => x.player_id === S.boy));

  const guardians = [];
  /** A boy, and the links to put on him: [verification, consent, extra]. Counted against the figure before him. */
  const boyWith = async (name, links, { age = "14 years" } = {}) => {
    const [p] = await q(`insert into player (school_id, team_code, full_name, born) values ($1, 'U14A', $2, current_date - $3::interval) returning id`, [HILTON, name, age]);
    for (const [state, consent, o = {}] of links) {
      const n = guardians.length;
      const [u] = await q(`insert into app_user (school_id, email, name, role) values ($1, $2, $3, 'parent') returning id`, [HILTON, `fl.terms${n}@example.invalid`, `FL Terms ${n}`]);
      const [a] = await q(`insert into role_assignment (person_id, role, school_id, active) values ($1, 'guardian', $2, $3) returning id`, [u.id, HILTON, o.active !== false]);
      const [l] = await q(`insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at, consent_state, consent_version, consent_at, created_by, valid_from, valid_until)
          values ($1, $2, 'parent', $3, case when $3 = 'verified' then $5::uuid end, case when $3 = 'verified' then now() end, $4, case when $4 <> 'pending' then 'popia-2026-01' end,
                  case when $4 <> 'pending' then now() end, $5, current_date - 5, $6::date) returning id`, [a.id, p.id, state, consent, OFFICE_ID, o.until ?? null]);
      guardians.push({ user: u.id, link: l.id });
    }
    return p.id;
  };
  const day = (n) => new Date(Date.now() + n * 864e5).toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" });
  /** @type {[string, any[], any, [number, number], [string, boolean] | null][]}  name, links, options, what the figure moves by, his row on the list */
  const cases = [
    ["Walk Termsnone", [], {}, [1, 0], ["link", false]],
    ["Walk Termswaiting", [["pending", "pending"]], {}, [1, 0], ["confirm", false]],
    ["Walk Termssilent", [["verified", "pending"]], {}, [1, 0], ["agree", false]],
    ["Walk Termswithdrew", [["verified", "withdrawn"]], {}, [1, 0], ["agree", true]],
    ["Walk Termstwo", [["verified", "pending"], ["verified", "granted"]], {}, [1, 1], null],
    ["Walk Termsoneleft", [["verified", "withdrawn"], ["verified", "granted"]], {}, [1, 1], null],
    ["Walk Termsover", [["verified", "granted", { until: day(-1) }]], {}, [1, 0], ["link", false]],
    ["Walk Termsroleended", [["verified", "granted", { active: false }]], {}, [1, 0], ["link", false]],
    ["Walk Termseighteen", [], { age: "18 years" }, [0, 0], null],
  ];
  let was = start;
  for (const [name, kin, opts, [boys, agreed], row] of cases) {
    const id = await boyWith(name, kin, opts);
    const now = await figure();
    ok(`${name}: the figure moves by ${boys} and ${agreed}`, now?.boys - was.boys === boys && now?.agreed - was.agreed === agreed, `${JSON.stringify(was)} to ${JSON.stringify(now)}`);
    const mineNow = (await missing(office)).find((x) => x.player_id === id);
    ok(`...and he is ${row ? `on the list, to ${row[0]}` : "not on the list"}`, row ? mineNow?.step === row[0] && mineNow?.withdrew === row[1] : !mineNow, JSON.stringify(mineNow));
    was = now;
  }
  const list = await missing(office);
  ok("the list is exactly the boys the figure leaves out", list.length === was.boys - was.agreed, `${list.length} of ${JSON.stringify(was)}`);
  ok("...by name and side, with no guardian and no date of birth", list.every((x) => Object.keys(x).sort().join() === "full_name,player_id,school_id,step,team_code,withdrew"), Object.keys(list[0] ?? {}).join());
  const silent = list.find((x) => x.full_name === "Walk Termssilent")?.player_id;

  const logOf = (res, person) => q(`select record_ids, school_id, support_access_id from access_log where resource = $1 and person_id = $2 order by occurred_at desc`, [res, person]);
  const seen = await logOf("guardian_terms_missing", OFFICE_ID);
  ok("the list is on the access log, at Hilton, naming the boys", seen.length > 0 && seen.every((x) => x.school_id === HILTON) && seen[0].record_ids.includes(silent) && seen[0].record_ids.length === list.length, JSON.stringify(seen[0]));
  ok("...and the figure, which names nobody, is not", (await logOf("guardian_terms_count", OFFICE_ID)).length === 0);

  ok("the principal, who manages guardian links too, reads both", (await count(principal)).rows?.[0]?.boys === was.boys && (await missing(principal)).length === list.length);
  const pupil = await tokenFor("pillay@example.invalid");
  // A registrar's appointment narrowed to one side is not the school's office.
  const [sideUser] = await q(`insert into app_user (school_id, email, name, role) values ($1, 'fl.side@example.invalid', 'FL Side Office', 'schooladmin') returning id`, [HILTON]);
  await q(`insert into role_assignment (person_id, role, school_id, team_code) values ($1, 'schooladmin', $2, 'U14A')`, [sideUser.id, HILTON]);
  const side = await tokenFor("fl.side@example.invalid");
  for (const [name, token] of [["the director of sport", sarah], ["a coach", coach], ["the DSO", dso], ["a parent", dad], ["a pupil", pupil], ["Westville's office", wesOffice],
                               ["an office role for one side only", side], ["the platform administrator, no support session", platform], ["the owner's key, no support session", await tokenFor("owner@example.invalid")]]) {
    const c = await count(token);
    ok(`${name} is signed in, and gets no figure (no row, not a 0) and no list`, !!token && c.status === 200 && c.rows?.length === 0 && (await missing(token))?.length === 0, JSON.stringify(c));
  }
  ok("signed out: refused", (await count(undefined)).status === 401);
  ok("Westville's office reads Westville's own, never Hilton's boys", (await count(wesOffice, "22222222-2222-2222-2222-222222222222")).rows?.length === 1
     && !(await missing(wesOffice, "22222222-2222-2222-2222-222222222222")).some((x) => x.school_id === HILTON));
  ok("no school named, or not one: 400", (await api("/api/read/guardian_terms_count", { token: office })).status === 400 && (await count(office, "nope")).status === 400);
  const help = await session(HILTON, "Hilton asked for help with the terms count");
  ok("inside a support session at Hilton, the platform administrator reads the office's figure and list, the boy who left still out",
     (await count(platform)).rows?.[0]?.boys === was.boys && (await count(platform)).rows?.[0]?.agreed === was.agreed && (await missing(platform)).length === list.length, JSON.stringify(help.body));
  const helped = await q(`select support_access_id from access_log where resource = 'guardian_terms_missing' and support_access_id is not null`);
  ok("...logged under the session", helped.length > 0 && helped.every((x) => x.support_access_id === help.body?.id));
  await endSession(help.body?.id);

  // The acts themselves move it: the office records a signed form; the parent takes a yes back.
  const g = guardians[1];                                      // Termssilent's own
  r = await api(`/api/players/${silent}/guardians/consent`, { method: "POST", token: office, body: { guardianId: g.user, consentVersion: "popia-2026-01" } });
  const agreedNow = await figure();
  ok("the office records his guardian's signed form: one more, and he leaves the list", r.status === 200 && agreedNow?.agreed === was.agreed + 1 && !(await missing(office)).some((x) => x.player_id === silent), JSON.stringify([r.body, agreedNow]));
} catch (e) {
  fail++;
  console.log("\n  ✗ the walk threw:", e.message);
} finally {
  server.kill("SIGTERM");
  await pool.end().catch(() => {});
}

if (fail && serverErr.length) {
  console.log("\nServer stderr:\n" + serverErr.join("").split("\n").slice(0, 12).join("\n"));
}
console.log(`\n${"─".repeat(52)}\nFAMILY LINKS SMOKE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
