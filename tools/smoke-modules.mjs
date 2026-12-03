#!/usr/bin/env node
/**
 * Module access: three levels, one direction each, and an AND at every step.
 *
 * The request this exists for was "enable and disable access to modules and
 * features across the app and for specific schools or users". The dangerous
 * reading of that request is a settings screen that hands a school
 * administrator a lever on authorization. This is the safe one:
 *
 *     visible  =  RBAC says yes  AND  the module is on for you
 *
 * So every assertion below is one of two kinds. Either the gate REFUSES
 * something the reader was otherwise entitled to — which is the feature — or
 * it FAILS TO GRANT something they were not, which is the property that makes
 * it safe to hand over.
 *
 *   1. A SUPPRESSION CANNOT GRANT. The table has no column that could mean on.
 *   2. A SCHOOL CANNOT UNDO THE PLATFORM. Locked is locked.
 *   3. OFF MEANS THE DATA STOPS, not the menu entry.
 *   4. A MODULE OFF FOR ONE PERSON IS ON FOR EVERYONE ELSE.
 *   5. TURNING A MODULE ON GRANTS NOBODY A ROW THEY COULD NOT ALREADY READ.
 *   6. EVERY CHANGE SAYS WHY, AND IS LOGGED (db/178, PLATFORM_CONTROLS D3, §6).
 *   7. A GRANT CAN END ON A DATE, and the office is told (db/178, D4, §4.1).
 *
 *   node tools/migrate.mjs --reset --seed
 *   node tools/smoke-modules.mjs
 */
import { spawn } from "node:child_process";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";

const PORT = port(8832);
const BASE = `http://127.0.0.1:${PORT}`;
const DB = ownerUrl();
const HIL = "11111111-1111-1111-1111-111111111111";
const WES = "22222222-2222-2222-2222-222222222222";

let pass = 0, fail = 0;
const ok = (n, c) => { if (c) pass++; else { fail++; console.log("  ✗", n); } };
const group = (t) => console.log("\n" + t);

const server = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "smoke-modules-secret" },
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
  method: "POST", body: { email, deviceId: "device-modules" } })).body?.token;

const read    = (what, token, qs = "") => api(`/api/read/${what}${qs}`, { token });
const grant   = (key, token, body) => api(`/api/admin/modules/${key}/grant`,    { method: "POST", token, body });
const suppress= (key, token, body) => api(`/api/admin/modules/${key}/suppress`, { method: "POST", token, body });
const flag    = (key, token, body) => api(`/api/admin/features/${key}`,         { method: "POST", token, body });

const pool = new pg.Pool({ connectionString: DB });
const q = async (t, p) => (await pool.query(t, p)).rows;

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await api("/api/health"); if (r.body?.db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }

  const platform  = await login("platform@example.invalid");   // platform.feature.manage
  const registrar = await login("registrar@example.invalid");  // schooladmin: school.feature.manage at HIL
  const wesAdmin  = await login("registrar.wes@example.invalid");
  const head      = await login("sarah@example.invalid");      // directorofsport
  const coach     = await login("coach@example.invalid");
  const medic     = await login("medical@example.invalid");    // medical.details.read

  group("Out of the box, a module is on and its data flows");
  ok("the injuries read answers", (await read("injuries", medic)).status === 200);
  ok("...with rows the medic is entitled to",
     ((await read("injuries", medic)).body?.rows ?? []).length > 0);
  const mine = await read("my_features", coach);
  ok("a client can ask what is on for it", mine.status === 200);
  ok("...and injuries is among them",
     mine.body?.rows?.some((r) => r.key === "injuries" && r.enabled === true));

  group("A school switches a module off — and the DATA stops, not just the menu");
  const hid = await suppress("injuries", registrar, {
    schoolId: HIL, hidden: true, reason: "Handled in the school's own health system this term." });
  ok("a school administrator can hide a module", hid.status === 200);
  // THE ASSERTION THAT MATTERS. Not "the nav entry is gone" — the API refuses.
  // A gate that only hid a menu would leave the data to anybody with a fetch
  // call, and the setting would be a lie.
  const after = await read("injuries", medic);
  ok("the read is refused for everyone at that school", after.status === 403);
  ok("...naming the module rather than a generic failure", after.body?.module === "injuries");
  // GA-I19 (db/111): the physio's worklist and an injury's reviews are the
  // module's reads too.
  const list = await read("injury_worklist", medic);
  ok("...and the physio's worklist is refused with it", list.status === 403 && list.body?.module === "injuries");
  const hist = await read("injury_reviews?injuryId=cccccccc-0000-0000-0000-000000000001", medic);
  ok("...and an injury's review history", hist.status === 403 && hist.body?.module === "injuries");
  ok("...and the medic still holds the capability — nothing was revoked",
     (await q(`select count(*)::int c from role_capability
                where role = 'medical' and capability = 'medical.details.read'`))[0].c === 1);
  // Shared reads must survive. This is the blast-radius assertion: if it
  // fails, one switch took down Match Centre.
  ok("fixtures still read", (await read("matches", medic)).status === 200);
  ok("the squad still reads", (await read("players", coach)).status === 200);
  ok("the dashboard still reads", (await read("summary", head)).status === 200);

  group("A figure on a shared read belongs to its module too");
  {
    // The summary read is claimed by no module — a dozen screens depend on it,
    // and refusing the whole thing to switch off one card would take the
    // dashboard down. So the card has to go dark from the inside, and a school
    // that turned Injuries off must not read "3 active restrictions" on its own
    // dashboard.
    const s = (await read("summary", head)).body?.rows?.[0];
    ok("the dashboard still answers with Injuries off", !!s);
    // NULL, not 0. "No injuries" and "we do not run that module" are different
    // facts, and 0 cannot tell them apart — the same rule this query already
    // applies to a win rate with nothing to divide by.
    ok("...but the injuries figure is absent, not zero", s?.injuries_active === null);
    ok("...while the figures that are nobody's module are intact",
       typeof s?.active_players === "number" && typeof s?.upcoming_matches === "number");
    ok("...including one from a module that is still on",
       typeof s?.sessions_this_week === "number");
  }

  group("A module hidden at one school is untouched at another");
  ok("Westville is unaffected",
     (await read("injuries", await login("parent.whitfield@example.invalid"))).status !== 500);
  ok("the suppression names exactly one school",
     (await q(`select count(*)::int c from feature_suppression where key='injuries'`))[0].c === 1);
  ok("a Westville administrator cannot hide a module at Hilton",
     [403, 200].includes((await suppress("training", wesAdmin, { schoolId: HIL, hidden: true })).status)
       && (await q(`select count(*)::int c from feature_suppression
                     where key='training' and school_id=$1`, [HIL]))[0].c === 0);

  group("Un-hiding is a delete, because there is nothing to set");
  ok("the school can turn it back on",
     (await suppress("injuries", registrar, { schoolId: HIL, hidden: false })).status === 200);
  // The row stays and is LIFTED. This database grants no DELETE anywhere, so
  // un-hiding is an append-only act, and the school keeps a record of having
  // turned the module back on — which is the question somebody eventually
  // asks.
  ok("...the row is lifted rather than removed",
     (await q(`select count(*)::int c from feature_suppression
                where key='injuries' and lifted_at is not null`))[0].c === 1);
  ok("...and no suppression is in force",
     (await q(`select count(*)::int c from feature_suppression
                where key='injuries' and lifted_at is null`))[0].c === 0);
  ok("...with the person who lifted it on the row",
     !!(await q(`select lifted_by from feature_suppression where key='injuries'`))[0]?.lifted_by);
  ok("...and the data flows again", (await read("injuries", medic)).status === 200);

  group("One person, not the whole school");
  const uCoach = (await q(`select id from app_user where email='coach@example.invalid'`))[0].id;
  ok("a module can be hidden from one person",
     (await suppress("training", registrar, {
       schoolId: HIL, personId: uCoach, hidden: true, reason: "On leave." })).status === 200);
  ok("that person is refused", (await read("training", coach)).status === 403);
  ok("...and everybody else is not", (await read("training", head)).status === 200);
  ok("...including another coach at the same school",
     (await read("training", await login("coach2@example.invalid"))).status === 200);

  // WHO it was hidden from, and why, is the school's managers' to read
  // (db/102). The named person reads that it is hidden from him, not why;
  // nobody else reads the row at all, at this school or another.
  {
    const named = async (token) => ((await read("module_suppressions", token, `?schoolId=${HIL}&key=training`)).body?.rows ?? [])
      .filter((r) => r.person_id);
    const managerSees = await named(registrar);
    ok("the school administrator reads who Training was hidden from, and why",
       managerSees.length === 1 && managerSees[0].person_id === uCoach && managerSees[0].reason === "On leave.");
    const selfSees = await named(coach);
    ok("...the coach reads that it is hidden from him",
       selfSees.length === 1 && selfSees[0].person_id === uCoach);
    ok("...but not the reason written about him", selfSees.length === 1 && selfSees[0].reason === null);
    for (const [who, email] of [["another Hilton coach", "coach2@example.invalid"], ["a parent", "parent@example.invalid"],
                                ["a pupil", "pillay@example.invalid"], ["a spectator", "watcher@example.invalid"],
                                ["Westville's administrator", "registrar.wes@example.invalid"]])
      ok(`...and ${who} reads nobody's name`, (await named(await login(email))).length === 0);
    const count = async (token) => ((await read("module_settings", token, `?schoolId=${HIL}`)).body?.rows ?? [])
      .find((r) => r.key === "training")?.people_hidden;
    ok("the settings count the people for the administrator", (await count(registrar)) === 1);
    ok("...and are null, not 0, to somebody who may not read them", (await count(await login("parent@example.invalid"))) === null);
  }

  group("A SUPPRESSION CANNOT GRANT — there is no column for it");
  {
    // The design, asserted against the catalogue rather than against a
    // behaviour. Behaviour can be changed by an edit; a missing column has to
    // be added on purpose, in a migration somebody reviews.
    const cols = await q(
      `select column_name from information_schema.columns
        where table_schema='public' and table_name='feature_suppression'`);
    const names = cols.map((c) => c.column_name);
    ok("feature_suppression has no enabled column", !names.includes("enabled"));
    ok("...no granted column", !names.includes("granted"));
    ok("...and nothing else that could mean on",
       !names.some((n) => /^(on|active|visible|allowed|permitted)$/.test(n)));
    // There IS an update policy, because un-hiding is a lift rather than a
    // delete — this database grants no DELETE anywhere. So the assertion is
    // about what that update may touch: a lift and nothing else, enforced by a
    // trigger because a policy cannot say which columns changed.
    ok("the only update it accepts is a lift",
       (await q(`select count(*)::int c from pg_trigger
                  where tgname = 'feature_suppression_lift_guard'`))[0].c === 1);
    const live = (await q(
      `select id, school_id from feature_suppression where lifted_at is null limit 1`))[0];
    let moved = null;
    try {
      await q(`update feature_suppression set school_id = $2 where id = $1`, [live.id, WES]);
    } catch (e) { moved = e.code; }
    ok("...so a suppression cannot be moved to another school", moved === "23514");
  }

  group("A school cannot undo the platform");
  ok("a school administrator cannot move the platform switch",
     [403, 401].includes((await flag("analytics", registrar, { enabled: false, reason: "Not wanted at this school." })).status));
  ok("nor grant their own school a module",
     [403, 401].includes((await grant("analytics", registrar, { schoolId: HIL, granted: true, reason: "We would like it here." })).status));
  ok("nor a director of sport",
     [403, 401].includes((await grant("analytics", head, { schoolId: HIL, granted: true, reason: "We would like it here." })).status));
  ok("...and nothing was written",
     (await q(`select count(*)::int c from feature_grant`))[0].c === 0);

  group("The commercial lever: off by default, on for one school");
  await flag("scouting", platform, { enabled: false, reason: "Moved to the paid tier." });
  ok("the platform can switch a module off for everybody",
     (await read("scouting_candidates", head)).status === 403);
  // Read as somebody assigned ONLY at Hilton. Sarah is a director of sport at
  // Hilton and a parent at Westville, and the resolver's rule is OFF AT ANY
  // SCHOOL YOU BELONG TO IS OFF — so a grant to Hilton alone does not reach
  // her, which is correct and is asserted two lines down rather than worked
  // around. The first version of this walk used her here and read the refusal
  // as a bug in the grant.
  ok("granting one school turns it back on there",
     (await grant("scouting", platform, { schoolId: HIL, granted: true, note: "Included in their plan." })).status === 200
       && (await read("scouting_candidates", registrar)).status === 200);
  ok("...but not for somebody who also belongs to a school without it",
     (await read("scouting_candidates", head)).status === 403);
  ok("...and a school with no grant stays off",
     (await read("scouting_candidates", wesAdmin)).status === 403);
  // A grant is the platform's own decision, so it goes both ways — unlike a
  // suppression, which has one position.
  ok("revoking it takes it away again",
     (await grant("scouting", platform, { schoolId: HIL, granted: false, note: "Plan lapsed." })).status === 200
       && (await read("scouting_candidates", registrar)).status === 403);
  await flag("scouting", platform, { enabled: true, reason: "Back in the base tier." });

  // db/107 (the grant note, Kameel 14 Oct 2026): the platform's note about a
  // school's plan is that school's and the platform's. It used to come back,
  // as grant_note, for whatever schoolId anybody enrolled asked about.
  group("A school's plan is its own: another school reads no grant and no note");
  {
    const row = async (token, school) => ((await read("module_settings", token, `?schoolId=${school}`)).body?.rows ?? [])
      .find((r) => r.key === "scouting");
    const own = await row(registrar, HIL);
    // db/181 (Kameel, 2 Dec 2026, K3): the note is the platform's on the
    // switch; the school's auditor reads it in the control log.
    ok("Hilton's office reads Hilton's grant, and not the platform's note on it",
       own?.school_granted === false && own?.grant_note == null, JSON.stringify(own));
    ok("...nor a flag's reason (the platform's alone)",
       ((await read("module_settings", registrar, `?schoolId=${HIL}`)).body?.rows ?? []).every((r) => r.reason == null));
    const theirs = await row(wesAdmin, HIL);
    ok("Westville's office asking about Hilton gets the row with no grant and no note",
       !!theirs && theirs.school_granted == null && theirs.grant_note == null, JSON.stringify(theirs));
    ok("...though the module still resolves for Hilton as it is (the definer reads the grant)",
       theirs?.resolved === own?.resolved);
    const plat = await row(platform, HIL);
    ok("the platform reads every school's note", plat?.grant_note === "Plan lapsed.");
  }
  await q(`delete from feature_grant where key = 'scouting'`);

  group("A locked feature is nobody's to sell");
  // DRS, and the reason the lock exists: the objection is not commercial. No
  // amount of money produces ball-tracking on a school field.
  ok("DRS ships off", (await read("drs_reviews", head, "?matchId=" + HIL)).status === 403);
  const sold = await grant("drs_review", platform, { schoolId: HIL, granted: true, note: "Sold it to the school." });
  ok("even the platform cannot grant a locked feature", sold.status === 409);
  ok("...and says why rather than failing quietly", sold.body?.error === "feature_locked");
  ok("...and stored nothing that would read as a grant",
     (await q(`select count(*)::int c from feature_grant where key='drs_review'`))[0].c === 0);
  // Locking is a ceiling, not a floor: a school may still hide a locked-ON
  // feature from itself. Broadcast is on and unlocked, so lock it to prove it.
  await q(`update feature_flag set locked = true, reason = 'Locked for the modules walk.' where key = 'broadcast'`);
  ok("a school can still hide a locked feature from itself",
     (await suppress("broadcast", registrar, { schoolId: HIL, hidden: true })).status === 200);
  await q(`delete from feature_suppression where key='broadcast'`);
  await q(`update feature_flag set locked = false, reason = 'Unlocked after the modules walk.' where key = 'broadcast'`);

  group("TURNING A MODULE ON GRANTS NOBODY ANYTHING");
  {
    // The whole safety argument in one group. If this fails, the settings
    // screen is an authorization lever and must not ship.
    //
    // A spectator holds fixture.read, news.read and competition.read. Every
    // module below is switched fully on for them, and they must still read
    // nothing they could not read before.
    const watcher = await login("watcher@example.invalid");
    for (const key of ["injuries", "skills", "training", "analytics", "sponsors", "staff"]) {
      await q(`delete from feature_suppression where key = $1`, [key]);
      await q(`insert into feature_grant (key, school_id, granted, note) values ($1, $2, true, 'smoke-modules: every module on at ' || clock_timestamp()::text)
               on conflict (key, school_id) do update set granted = true, note = excluded.note`, [key, HIL]);
    }
    const rowsFor = async (r) => {
      const res = await read(r, watcher);
      // 403 is fine and so is an empty list. What must never happen is rows.
      return res.status === 200 ? (res.body?.rows ?? []).length : 0;
    };
    ok("a spectator with every module on reads no injuries", (await rowsFor("injuries")) === 0);
    ok("...no skills",   (await rowsFor("skills")) === 0);
    ok("...no training", (await rowsFor("training")) === 0);
    ok("...no sponsors", (await rowsFor("sponsors")) === 0);
    ok("...and no staff", (await rowsFor("staff")) === 0);
    ok("...while still reading the fixtures they were always entitled to",
       ((await read("matches", watcher)).body?.rows ?? []).length > 0);
    await q(`delete from feature_grant`);
  }

  group("The write side: refused for a child's data, recorded for the rest (13 Nov 2026)");
  {
    // KAMEEL'S RULE, 13 Nov 2026: "Anything that's switched off for a user
    // should be hidden for that user but still record data." A module that
    // holds no child's own data (sponsors' signing, logistics)
    // STORES while it is off: `records: true` below, the write lands with the
    // module off and nothing is shown. A module that holds a child's data
    // (skills, injuries) keeps refusing, as it always has. Training is the
    // lead's call and keeps refusing until it is made. Fields keeps its gate:
    // it was not among the seven. Officials records too (SCRBRD-144): its
    // gate went once every read that names an appointment asked the switch
    // (db/156 the overlay, db/166 the table, read-api.mjs OFFICIALS_ON).
    // A module that refused reads while still accepting writes would be the
    // worst kind of half-working setting: the half that works is the half
    // nobody checks.
    //
    // This group tried ONE module, and that was the hole. A write route is
    // gated by a tag on its row in server.mjs, and a route added later for a
    // module whose read was already gated arrived without one — POST
    // /api/training and POST /api/players/:id/assessment — so a school that
    // switched Training off was refused the read of a session it could still
    // schedule, and this walk stayed green because it never asked. So every
    // module that owns a write is in the table below, and the table is the
    // assertion: a module-owned write that is missing here, or here and
    // untagged, turns this red. Each write is made three times — on, off, on
    // again — so the refusal in the middle is the gate and not a bad payload.
    const m = (await q(
      `insert into match (school_id, team_code, opponent, starts_at, format, overs, status)
       values ($1,'1XI','Michaelhouse', now(),'T20',20,'scheduled') returning id`, [HIL]))[0].id;
    const g = (await q(`select id from ground where school_id = $1 limit 1`, [HIL]))[0].id;
    const P = "aaaaaaaa-0000-0000-0000-000000000005";   // R Pillay, 1XI — the coach's own
    const post = (path, token, body) => api(path, { method: "POST", token, body });
    const count = async (sql, params) => (await q(sql, params))[0].c;
    const day = (k) => `2025-01-${String(10 + k).padStart(2, "0")}`;
    // write(k) sends a payload distinguishable by k; landed(k) says whether
    // that payload is in the table. Both shapes matter: an appointment sheet
    // replaces the panel and a ground report corrects the last one, so a
    // row count would not tell a refused write from an upsert.
    const WRITES = [
      { module: "officials", token: head, records: true,
        write: (k) => post(`/api/matches/${m}/officials`, head, { officials: [{ duty: "umpire", name: `Umpire ${k}` }] }),
        landed: (k) => count(`select count(*)::int c from match_official where match_id = $1 and person_name = $2 and not withdrawn`, [m, `Umpire ${k}`]) },
      { module: "training", token: coach,
        write: (k) => post("/api/training", coach, { schoolId: HIL, teamCode: "1XI", title: `Gate probe ${k}`,
          sessionType: "fitness", startsAt: "2026-11-02T15:30:00.000Z", durationMin: 60 }),
        landed: (k) => count(`select count(*)::int c from training_session where title = $1`, [`Gate probe ${k}`]) },
      { module: "skills", token: coach,
        write: (k) => post(`/api/players/${P}/assessment`, coach, { assessedOn: day(k),
          scores: { technical: { footwork: 10 + k, timing: 15, power: 14, catching: 15 }, mental: { concentration: 17, composure: 15 } } }),
        landed: (k) => count(`select count(*)::int c from player_skill where player_id = $1 and metric = 'footwork' and assessed_on = $2 and score = $3`, [P, day(k), 10 + k]) },
      { module: "sponsors", token: registrar, records: true,
        write: (k) => post("/api/sponsors", registrar, { schoolId: HIL, name: `Gate Probe ${k}`, category: "banking" }),
        landed: (k) => count(`select count(*)::int c from sponsor where name = $1`, [`Gate Probe ${k}`]) },
      { module: "fields", token: head,
        write: (k) => post(`/api/grounds/${g}/condition`, head, { drainageMin: 100 + k }),
        landed: (k) => count(`select count(*)::int c from ground_condition where ground_id = $1 and drainage_min = $2`, [g, 100 + k]) },
      // GA-I19 (db/111): the physio records an injury. Gated here and in
      // injury_record() itself (module_off), which db/99 §88 proves.
      { module: "injuries", token: medic,
        write: (k) => post("/api/injuries", medic, { playerId: P, injuryType: `Gate probe ${k}`, severity: "minor",
          dateInjured: new Date().toISOString().slice(0, 10),
          nextReviewOn: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10) }),
        landed: (k) => count(`select count(*)::int c from injury where injury_type = $1`, [`Gate probe ${k}`]) },
      { module: "logistics", token: registrar, records: true,
        write: (k) => post(`/api/matches/${m}/trip`, registrar, { pickup: `Gate probe ${k}` }),
        landed: (k) => count(`select count(*)::int c from trip where match_id = $1 and pickup = $2`, [m, `Gate probe ${k}`]) },
      { module: "logistics", token: registrar, records: true,
        write: (k) => post("/api/vehicles", registrar, { schoolId: HIL, registration: `KZN 7${String(k).padStart(2, "0")} AA`, description: "probe", kind: "minibus", capacity: 8 }),
        landed: (k) => count(`select count(*)::int c from vehicle where registration = $1`, [`KZN 7${String(k).padStart(2, "0")} AA`]) },
    ];
    let k = 0;
    for (const w of WRITES) {
      const on = await w.write(++k);
      ok(`${w.module}: the write lands while the module is on`, on.status === 200 && (await w.landed(k)) === 1, `${on.status} ${JSON.stringify(on.body)}`);
      await suppress(w.module, registrar, { schoolId: HIL, hidden: true });
      const off = await w.write(++k);
      if (w.records) {
        ok(`${w.module}: ...and still lands once it is off (switched off records)`,
           off.status === 200 && (await w.landed(k)) === 1, `${off.status} ${JSON.stringify(off.body)}`);
        ok(`${w.module}: ...while its reads stay hidden`, (await read("my_features", w.token)).body?.rows?.some((r) => r.key === w.module && r.enabled === false));
      } else {
        ok(`${w.module}: ...and is refused once it is off`, off.status === 403, `${off.status} ${JSON.stringify(off.body)}`);
        ok(`${w.module}: ...naming the module`, off.body?.module === w.module);
        ok(`${w.module}: ...with nothing written`, (await w.landed(k)) === 0);
      }
      await suppress(w.module, registrar, { schoolId: HIL, hidden: false });
      const again = await w.write(++k);
      ok(`${w.module}: ...and lands again once it is back on`, again.status === 200 && (await w.landed(k)) === 1, `${again.status} ${JSON.stringify(again.body)}`);
    }
    // The table above is only complete if it names every module that owns a
    // write route. Modules whose data is seeded or imported and never written
    // by a route — staff, analytics, leagues, competitions — have nothing to
    // gate on the way in, and are absent on purpose.
    const covered = new Set(WRITES.map((w) => w.module));
    for (const key of ["officials", "training", "skills", "sponsors", "fields", "logistics", "injuries"]) {
      ok(`the table covers ${key}`, covered.has(key));
    }
    // A sponsor PLACED is on a scoreboard, an overlay or a fixture list: an
    // outward act, so it stays refused while Sponsors is off.
    const brand = (await q(`select id from sponsor where school_id = $1 and active order by name limit 1`, [HIL]))[0]?.id;
    await suppress("sponsors", registrar, { schoolId: HIL, hidden: true });
    const placed = await post("/api/sponsorships", registrar, { sponsorId: brand, placement: "fixture_list", startsOn: "2027-01-10", endsOn: "2027-01-20" });
    ok("sponsors: a placement is still refused while off (it would put the brand on a public surface)",
       placed.status === 403 && placed.body?.module === "sponsors", `${placed.status} ${JSON.stringify(placed.body)}`);
    await suppress("sponsors", registrar, { schoolId: HIL, hidden: false });

    // Broadcast: the overlay's settings are stored while it is off; putting
    // the fixture ON a public screen is publishing, and stays refused.
    const bc = (body) => post(`/api/matches/${m}/broadcast`, head, body);
    await suppress("broadcast", registrar, { schoolId: HIL, hidden: true });
    const kept = await bc({ published: false, strapline: "Gate probe kept" });
    ok("broadcast: off, the overlay's settings are stored", kept.status === 200
       && (await count(`select count(*)::int c from match_broadcast where match_id = $1 and strapline = 'Gate probe kept' and not published`, [m])) === 1,
       `${kept.status} ${JSON.stringify(kept.body)}`);
    const pub = await bc({ published: true, strapline: "Gate probe published" });
    ok("broadcast: ...but publishing is refused while off, naming the feature", pub.status === 403 && pub.body?.module === "broadcast",
       `${pub.status} ${JSON.stringify(pub.body)}`);
    ok("broadcast: ...and nothing was published", (await count(`select count(*)::int c from match_broadcast where match_id = $1 and published`, [m])) === 0);
    await suppress("broadcast", registrar, { schoolId: HIL, hidden: false });
    const pubOn = await bc({ published: true, strapline: "Gate probe published" });
    ok("broadcast: ...and publishes once it is back on", pubOn.status === 200 && pubOn.body?.published === true, `${pubOn.status} ${JSON.stringify(pubOn.body)}`);
  }

  group("What a family may say no to is never a module");
  {
    // Scouting consent is the parent's, not the product's. A school switching
    // off the Scouting module must not thereby remove a guardian's ability to
    // WITHDRAW consent for their own child — a withdrawal somebody else can
    // disable is not a withdrawal.
    await suppress("scouting", registrar, { schoolId: HIL, hidden: true });
    const parent = await login("parent@example.invalid");
    const child = "aaaaaaaa-0000-0000-0000-000000000005";
    const withdrawn = await api(`/api/players/${child}/scouting-consent`, {
      method: "POST", token: parent, body: { granted: false } });
    ok("a guardian can still withdraw consent with the module off", withdrawn.status === 200);
    ok("...and the scouting READS are off, as intended",
       (await read("scouting_candidates", head)).status === 403);
    await suppress("scouting", registrar, { schoolId: HIL, hidden: false });
  }

  // ── db/178 (PLATFORM_CONTROLS slice 1) ─────────────────────────────
  group("Every change says why, and is logged (db/178)");
  {
    const uPlat = (await q(`select id from app_user where email = 'platform@example.invalid'`))[0].id;
    const before = (await q(`select count(*)::int c from control_change`))[0].c;
    const noWhy = await flag("analytics", platform, { enabled: false });
    ok("switching a module off with no reason is refused", noWhy.status === 400 && noWhy.body?.error === "reason_required");
    ok("...in words", /ten characters or more/.test(noWhy.body?.detail ?? ""), JSON.stringify(noWhy.body));
    ok("...and a reason under ten characters too",
       (await flag("analytics", platform, { enabled: false, reason: " too short " })).body?.error === "reason_required");
    const gNoWhy = await grant("analytics", platform, { schoolId: HIL, granted: true });
    ok("a grant with no reason is refused", gNoWhy.status === 400 && gNoWhy.body?.error === "reason_required");
    ok("...and nothing was written or logged",
       (await q(`select count(*)::int c from feature_grant`))[0].c === 0
       && (await q(`select count(*)::int c from control_change`))[0].c === before);
    // The database says no as well: a write as the owner, with no reason.
    let dbSaid = null;
    try { await q(`insert into feature_grant (key, school_id, granted) values ('analytics', $1, true)`, [HIL]); }
    catch (e) { dbSaid = e.code; }
    ok("the database refuses a grant with no reason, whoever writes it", dbSaid === "23514");

    const flagRows = async () => (await q(`select count(*)::int c from control_change
                                             where kind = 'feature_flag' and key = 'analytics'`))[0].c;
    const flagsBefore = await flagRows();
    const off = await flag("analytics", platform, { enabled: false, reason: "Off for the platform walk." });
    ok("with a reason, the platform switches it off", off.status === 200 && off.body?.enabled === false);
    const [row] = await q(`select kind, key, school_id, changed_by, before->>'enabled' b, after->>'enabled' a, reason
                             from control_change where kind = 'feature_flag' and key = 'analytics'
                            order by changed_at desc limit 1`);
    ok("...and the change is logged: who, before and after, why",
       row?.changed_by === uPlat && row?.b === "true" && row?.a === "false" && row?.reason === "Off for the platform walk."
       && row?.school_id === null, JSON.stringify(row));
    await flag("analytics", platform, { enabled: true, reason: "Back on after the platform walk." });
    ok("each change is its own row", (await flagRows()) === flagsBefore + 2);
    // db/181 (Kameel, 2 Dec 2026, K5): a change never rides on the last one's words.
    const again = await flag("analytics", platform, { enabled: false, reason: "Back on after the platform walk." });
    ok("a change with the last change's reason is refused, in words",
       again.status === 409 && again.body?.error === "reason_same_as_last" && /Say why again/.test(again.body?.detail ?? ""),
       JSON.stringify(again.body));
    ok("...and nothing moved or was logged", (await flagRows()) === flagsBefore + 2
       && (await q(`select enabled from feature_flag where key = 'analytics'`))[0].enabled === true);
    const blank = await flag("analytics", platform, { enabled: false, reason: "\u200B".repeat(12) });
    ok("ten zero-width spaces are no reason", blank.status === 400 && blank.body?.error === "reason_required");
  }

  group("A grant can end on a date, and the office is told (db/178)");
  {
    const today = (await q(`select sa_today()::text d`))[0].d;
    const plus = async (n) => (await q(`select (sa_today() + $1::int)::text d`, [n]))[0].d;
    const notices = async (token) => ((await read("notifications", token)).body?.rows ?? [])
      .filter((n) => /^Scouting (switches off|is off) for Hilton College/.test(n.title ?? ""));
    await flag("scouting", platform, { enabled: false, reason: "Moved to the paid tier for this walk." });

    const past = await grant("scouting", platform, { schoolId: HIL, granted: true, reason: "Included in their plan.", until: today });
    ok("an end date of today or before is refused", past.status === 400 && past.body?.error === "until_in_the_past");
    ok("...and a day that does not exist",
       (await grant("scouting", platform, { schoolId: HIL, granted: true, reason: "Included in their plan.", until: "2027-02-30" }))
         .body?.error === "until_not_a_date");
    ok("...and an end date on a revoke",
       (await grant("scouting", platform, { schoolId: HIL, granted: false, reason: "Plan has ended now.", until: await plus(5) }))
         .body?.error === "until_needs_a_grant");

    const ends = await plus(10);
    const g = await grant("scouting", platform, { schoolId: HIL, granted: true, reason: "Included in their plan for the term.", until: ends });
    ok("the platform grants a module until a date", g.status === 200 && g.body?.until === ends, JSON.stringify(g.body));
    const setting = ((await read("module_settings", registrar, `?schoolId=${HIL}`)).body?.rows ?? []).find((r) => r.key === "scouting");
    ok("...the school reads the date, and the module on",
       setting?.grant_until === ends && setting?.grant_lapsed === false && setting?.resolved === true, JSON.stringify(setting));
    ok("...and its data flows", (await read("scouting_candidates", registrar)).status === 200);
    const [logged] = await q(`select after->>'until' u, reason from control_change
                               where kind = 'feature_grant' and key = 'scouting' order by changed_at desc limit 1`);
    ok("...and the grant is logged with its date", logged?.u === ends && /plan for the term/.test(logged?.reason ?? ""));

    const ahead = await notices(registrar);
    ok("ten days out, the office is told it switches off, and when",
       ahead.length === 1 && ahead[0].title.includes("switches off for Hilton College on"), JSON.stringify(ahead));
    ok("...a coach is not", (await notices(coach)).length === 0);
    ok("...nor the other school's office", (await notices(wesAdmin)).length === 0);
    ok("...and the hourly sweep writes it no second time",
       (await q(`select feature_grant_lapse_notices() n`))[0].n === 0 && (await notices(registrar)).length === 1);

    // The day comes: the end date moved to today, as the owner (the route
    // refuses a date that is not after today; the database does not).
    await q(`update feature_grant set until = sa_today(), note = 'Plan ends today for this walk.'
              where key = 'scouting' and school_id = $1`, [HIL]);
    const lapsed = ((await read("module_settings", registrar, `?schoolId=${HIL}`)).body?.rows ?? []).find((r) => r.key === "scouting");
    ok("on the day, the grant has lapsed and the module is off",
       lapsed?.grant_lapsed === true && lapsed?.resolved === false && lapsed?.school_granted === true, JSON.stringify(lapsed));
    ok("...and its data stops", (await read("scouting_candidates", registrar)).status === 403);
    ok("...and the office is told it is off from today",
       (await notices(registrar)).some((n) => n.title === "Scouting is off for Hilton College from today"));
    ok("...once", (await q(`select feature_grant_lapse_notices() n`))[0].n === 0);

    await q(`delete from feature_grant where key = 'scouting'`);
    await flag("scouting", platform, { enabled: true, reason: "Back in the base tier after this walk." });
  }

  group("The platform picks any school (db/178)");
  {
    const mine = (await read("platform_schools", platform)).body?.rows ?? [];
    ok("the platform reads every school for its picker",
       mine.some((s) => s.id === HIL) && mine.some((s) => s.id === WES));
    ok("...a school's office reads none", ((await read("platform_schools", registrar)).body?.rows ?? []).length === 0);
  }

  group("An administrator can see WHY, not just THAT");
  {
    await suppress("skills", registrar, { schoolId: HIL, hidden: true, reason: "Reviewing the rubric." });
    const s = (await read("module_settings", registrar, `?schoolId=${HIL}`)).body?.rows ?? [];
    const skills = s.find((r) => r.key === "skills");
    // Three levels reported separately. "Skills is off" is not something an
    // administrator can act on; which level turned it off is.
    ok("the platform default is shown", skills?.platform_default === true);
    ok("...the school's own suppression is shown", skills?.school_hidden === true);
    ok("...and the resolved answer beside them", skills?.resolved === false);
    ok("the reason is readable", /rubric/i.test(
      ((await read("module_suppressions", registrar, `?schoolId=${HIL}&key=skills`)).body?.rows ?? [])[0]?.reason ?? ""));
    ok("a locked feature says it is locked",
       s.find((r) => r.key === "drs_review")?.locked === true);
    await suppress("skills", registrar, { schoolId: HIL, hidden: false });
  }

} catch (e) {
  fail++; console.log("\n  ✗ threw:", e.message);
  if (serverErr.length) console.log(serverErr.join("").slice(-2000));
} finally {
  await pool.end().catch(() => {});
  server.kill();
  console.log("\n" + "─".repeat(52));
  console.log(`MODULES SMOKE: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
