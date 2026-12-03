#!/usr/bin/env node
/**
 * DRS, and the switch that keeps it off.
 *
 * The review panel is correct and is not yet trustworthy, which are different
 * things. "Pitching in line" and "would have hit leg stump" are ball-tracking
 * outputs; until there are cameras on a school ground, every value a person
 * could enter is a judgement. Shipping it switched on would put a
 * Hawk-Eye-shaped screen in front of a parent over a number an umpire guessed.
 *
 * So this walk holds two things, and the second is the one that matters:
 *
 *   1. THE FEATURE WORKS. Turn it on and a review records correctly, with the
 *      Law 36 components and — always — how they were known.
 *   2. THE SWITCH IS REAL. Off means hidden for everybody, including a caller
 *      who never loads the UI: the reviews are not served. Since db/154
 *      (Kameel, 13 Nov 2026: "Anything that's switched off for a user should
 *      be hidden for that user but still record data") a review written while
 *      it is off is STORED, and shown only once it is on.
 *
 * And the third, which is the reason the flag exists at all: a review can
 * never be recorded without saying whether a person judged it, a replay showed
 * it, or a tracking system measured it.
 *
 *   node tools/migrate.mjs --reset --seed
 *   node tools/smoke-drs.mjs
 */
import { spawn } from "node:child_process";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";

const PORT = port(8829);
const BASE = `http://127.0.0.1:${PORT}`;
const DB = ownerUrl();
const HIL = "11111111-1111-1111-1111-111111111111";
const WES = "22222222-2222-2222-2222-222222222222";

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 240)}` : ""); } };
const group = (t) => console.log("\n" + t);

const server = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "smoke-drs-secret" },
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
  method: "POST", body: { email, deviceId: "device-drs" } })).body?.token;

const setFlag = (key, token, body) =>
  api(`/api/admin/features/${key}`, { method: "POST", token, body });
const review = (matchId, token, body) =>
  api(`/api/matches/${matchId}/drs`, { method: "POST", token, body });
// The raw response as well as the rows: asserting that a read is REFUSED
// needs the status, and a helper that returns [] for both "no reviews" and
// "the feature is off" cannot tell those apart.
const reviewsRaw = (matchId, token) =>
  api(`/api/read/drs_reviews?matchId=${matchId}`, { token });
const reviews = async (matchId, token) =>
  (await reviewsRaw(matchId, token)).body?.rows || [];
const flags = async (token) =>
  (await api("/api/read/feature_flags", { token })).body?.rows || [];
// A school's administrator hiding a switch, for the school or for one
// person (personId), and lifting it.
const suppress = (key, token, body) =>
  api(`/api/admin/modules/${key}/suppress`, { method: "POST", token, body });

const pool = new pg.Pool({ connectionString: DB });
const q = async (t, p) => (await pool.query(t, p)).rows;

const A_REVIEW = {
  ballSeq: 1, calledBy: "fielding", onField: "not_out", outcome: "overturned",
  pitching: "in_line", impact: "in_line", wickets: "hitting", shotOffered: false,
  evidenceSource: "umpire_eye", notes: "Struck on the back leg, playing back.",
};

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await api("/api/health"); if (r.body?.db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }

  const platform = await login("platform@example.invalid");   // platform.feature.manage
  const head     = await login("sarah@example.invalid");      // directorofsport: scoring.correct
  const scorer   = await login("scorer@example.invalid");     // scoring.correct
  const parent   = await login("parent@example.invalid");     // fixture.read only
  const su = (await q(`select id from app_user where email = 'scorer@example.invalid'`))[0].id;

  // A completed match with one delivery to review — the lbw the review below
  // overturns. It names its method: a wicket ball with none is refused at the
  // table (db/43, ball_event_wicket_has_method).
  const m = (await q(
    `insert into match (school_id, team_code, opponent, starts_at, format, overs, status)
     values ($1,'1XI','Michaelhouse', now() - interval '1 day','T20',20,'complete') returning id`,
    [HIL]))[0].id;
  await q(
    `insert into ball_event (match_id, school_id, seq, epoch, innings, scorer_user_id, device_id,
                             idempotency_key, client_seq, client_ts, kind, ball_type, value, dismissal, payload)
     values ($1,$2,1,1,0,$3,'device-drs',$4,1,now(),'ball','W',0,'lbw','{}'::jsonb)`,
    [m, HIL, su, `drs-${Date.now()}-${Math.random()}`]);

  group("It ships switched off, and says why");
  const declared = (await flags(head)).find((f) => f.key === "drs_review");
  ok("the flag exists without anybody creating it", !!declared);
  ok("...and it is off", declared?.enabled === false);
  ok("...with a reason a person can read in a year's time",
     /ball-tracking|cameras/i.test(declared?.reason || ""));

  group("Off: hidden for everybody, and still recorded (db/154)");
  // This request never touched a UI. The review is stored; nobody is shown it.
  const blocked = await review(m, head, A_REVIEW);
  ok("a director of sport holding scoring.correct records a review while it is off", blocked.status === 200);
  ok("a scorer likewise (the same ball: it corrects the first)", (await review(m, scorer, A_REVIEW)).status === 200);
  ok("...and it is stored, one row for the ball",
     (await q(`select count(*)::int c from drs_review where match_id = $1`, [m]))[0].c === 1);
  ok("...but it is not served while the feature is off", (await reviewsRaw(m, head)).status === 403);

  group("Only a platform capability can move the switch");
  ok("a director of sport cannot enable it",
     [403, 401].includes((await setFlag("drs_review", head,
       { enabled: true, reason: "we would like it on" })).status));
  ok("nor a scorer",
     [403, 401].includes((await setFlag("drs_review", scorer,
       { enabled: true, reason: "we would like it on" })).status));
  ok("nor an unauthenticated caller",
     [401, 403].includes((await setFlag("drs_review", undefined,
       { enabled: true, reason: "we would like it on" })).status));
  ok("...and it is still off", (await flags(head)).find((f) => f.key === "drs_review")?.enabled === false);

  group("Turning something on requires saying what changed");
  // Off needs no explanation. On overrides somebody's decision that the
  // feature was not yet trustworthy, and should have to justify itself.
  ok("enabling with no reason is refused",
     (await setFlag("drs_review", platform, { enabled: true })).status === 400);
  ok("enabling with a blank one likewise",
     (await setFlag("drs_review", platform, { enabled: true, reason: "   " })).status === 400);

  const on = await setFlag("drs_review", platform,
    { enabled: true, reason: "Ball-tracking installed at the No.1 ground for the pilot." });
  ok("the platform administrator can, with a reason", on.status === 200);
  ok("...and the switch records who moved it",
     !!(await q(`select changed_by from feature_flag where key = 'drs_review'`))[0]?.changed_by);

  group("With it on, a review records — and always says how it was known");
  const rec = await review(m, head, A_REVIEW);
  ok("the review is accepted", rec.status === 200);
  ok("...and carries its evidence source back", rec.body?.evidence_source === "umpire_eye");
  const [row] = await reviews(m, head);
  ok("the Law 36 components are recorded",
     row?.pitching === "in_line" && row?.impact === "in_line" && row?.wickets === "hitting");
  ok("...along with what the umpire had given and what the review did to it",
     row?.on_field === "not_out" && row?.outcome === "overturned");
  ok("a guardian who may read the fixture sees it — the decision was announced",
     (await reviews(m, parent)).length === 1);

  group("A review that will not say how it was known is not recorded");
  // The single rule this feature exists to keep. Without it a screen can render
  // an umpire's opinion in the visual language of a measurement.
  const { evidenceSource, ...blind } = A_REVIEW;
  ok("no evidence source, no review",
     (await review(m, head, { ...blind, ballSeq: 1 })).status === 400);
  ok("...and an invented one is refused too",
     (await review(m, head, { ...A_REVIEW, evidenceSource: "hawkeye" })).status === 400);
  ok("the honest row is untouched",
     (await reviews(m, head))[0]?.evidence_source === "umpire_eye");

  group("The rest of the vocabulary is closed, and the delivery must exist");
  ok("an unknown outcome", (await review(m, head, { ...A_REVIEW, outcome: "maybe" })).status === 400);
  ok("an unknown pitching", (await review(m, head, { ...A_REVIEW, pitching: "somewhere" })).status === 400);
  ok("a review of a ball nobody bowled",
     [404, 400].includes((await review(m, head, { ...A_REVIEW, ballSeq: 999 })).status));
  ok("a review by somebody who may not correct a scorecard",
     [403, 401].includes((await review(m, parent, { ...A_REVIEW })).status));

  group("One review per delivery; a second corrects the first");
  const again = await review(m, head, { ...A_REVIEW, outcome: "upheld", evidenceSource: "video_replay" });
  ok("the correction is accepted", again.status === 200);
  const all = await reviews(m, head);
  ok("there is still one review of that ball", all.length === 1);
  ok("...and it is the corrected one", all[0]?.outcome === "upheld");
  ok("...whose evidence source moved with it", all[0]?.evidence_source === "video_replay");

  group("Switching it back off hides the reviews without erasing them, and still records");
  // A flag governs what may be recorded, never what was. Deleting history
  // because a feature was withdrawn would be a worse fabrication than the one
  // the flag exists to prevent.
  //
  // WHAT "WITHOUT ERASING" MEANS CHANGED, and this assertion changed with it.
  // Reviews used to stay READABLE with the feature off, because a flag then
  // gated only writes. Modules and features now gate their reads too — that is
  // what "switch off Injuries" has to mean if the setting is to be worth
  // anything — so a school that turns DRS off stops seeing DRS panels on old
  // scorecards as well as new ones. That is not erasure and the difference is
  // the whole point: the rows are untouched, and switching it back on brings
  // them back exactly as they were. Asserted both ways below, which is a
  // stronger statement of the original principle than "still readable" was.
  ok("the platform administrator switches it off",
     (await setFlag("drs_review", platform, { enabled: false, reason: "Cameras removed for winter." })).status === 200);
  ok("a review made while it is off is stored, not refused (db/154)",
     (await review(m, head, { ...A_REVIEW, ballSeq: 1, outcome: "upheld", evidenceSource: "video_replay" })).status === 200);
  ok("...and the reviews stop being served", (await reviewsRaw(m, head)).status === 403);
  ok("...but NOTHING WAS DELETED",
     (await q(`select count(*)::int c from drs_review where match_id = $1`, [m]))[0].c === 1);
  ok("...and switching it on again brings the record back untouched",
     (await setFlag("drs_review", platform, { enabled: true, reason: "Cameras back." })).status === 200
       && (await reviews(m, head)).length === 1
       && (await reviews(m, head))[0]?.outcome === "upheld");
  await setFlag("drs_review", platform, { enabled: false, reason: "Cameras removed for winter." });

  // db/156. DRS on for the platform, so for both schools, and then hidden by
  // Hilton for itself. A review Hilton's scorer records meanwhile is stored
  // (db/154) and served to nobody: not to Hilton, for whom it is off, and
  // not to Westville's reader, for whom it is on, because it is off for the
  // review's own school. Once Hilton switches it on, Westville reads it. A
  // scorer from whom DRS is hidden alone still has his review read by others.
  group("A review stored while its own school has DRS off is not served to the other school (db/156)");
  const registrar = await login("registrar@example.invalid");     // schooladmin at Hilton
  const wesAdmin  = await login("registrar.wes@example.invalid"); // schooladmin at Westville
  const m2 = (await q(
    `insert into match (school_id, team_code, away_school_id, away_team_code, opponent, starts_at, format, overs, status)
     values ($1,'1XI',$2,'1XI','Westville Boys'' High', now() - interval '1 day','T20',20,'complete') returning id`,
    [HIL, WES]))[0].id;
  await q(
    `insert into ball_event (match_id, school_id, seq, epoch, innings, scorer_user_id, device_id,
                             idempotency_key, client_seq, client_ts, kind, ball_type, value, dismissal, payload)
     values ($1,$2,1,1,0,$3,'device-drs',$4,1,now(),'ball','W',0,'lbw','{}'::jsonb)`,
    [m2, HIL, su, `drs156-${Date.now()}-${Math.random()}`]);
  ok("the platform administrator switches DRS on",
     (await setFlag("drs_review", platform, { enabled: true, reason: "Ball-tracking at both grounds for the derby." })).status === 200);
  ok("Hilton's administrator hides it for Hilton",
     (await suppress("drs_review", registrar, { schoolId: HIL, hidden: true, reason: "Not this term." })).status === 200);
  ok("Hilton's scorer still records a review of the away fixture (db/154)", (await review(m2, scorer, A_REVIEW)).status === 200);
  ok("...and it is stored",
     (await q(`select count(*)::int c from drs_review where match_id = $1`, [m2]))[0].c === 1);
  // The API's own statement on an existing row (INSERT … ON CONFLICT DO
  // UPDATE … RETURNING) while DRS is off: the writer still reads it back.
  ok("a second record of the same ball while it is off is accepted",
     (await review(m2, scorer, { ...A_REVIEW, outcome: "upheld", evidenceSource: "video_replay" })).status === 200);
  ok("...and corrects the one row",
     (await q(`select count(*)::int c from drs_review where match_id = $1 and outcome = 'upheld' and evidence_source = 'video_replay'`, [m2]))[0].c === 1
       && (await q(`select count(*)::int c from drs_review where match_id = $1`, [m2]))[0].c === 1);
  {
    const wes = await reviewsRaw(m2, wesAdmin);
    ok("Westville's reader, DRS on for him, is served none of it",
       wes.status === 200 && (wes.body?.rows ?? []).length === 0, JSON.stringify(wes.body));
  }
  ok("...and Hilton's own director of sport is refused (it is off for him)", (await reviewsRaw(m2, head)).status === 403);
  ok("once Hilton switches DRS on, Westville's reader is served the review, as corrected",
     (await suppress("drs_review", registrar, { schoolId: HIL, hidden: false })).status === 200
       && (await reviews(m2, wesAdmin))[0]?.outcome === "upheld");
  // The reader's side: DRS on at Hilton, hidden by Westville for itself.
  ok("Westville hiding DRS for itself: its reader is refused (403)",
     (await suppress("drs_review", wesAdmin, { schoolId: WES, hidden: true, reason: "Not for us this season." })).status === 200
       && (await reviewsRaw(m2, wesAdmin)).status === 403);
  // (Not Hilton's director: she is also a guardian at Westville, and off at
  // any school a reader belongs to is off for her, by design.)
  ok("...while Hilton's scorer is still served it",
     (await reviews(m2, scorer)).length === 1);
  await suppress("drs_review", wesAdmin, { schoolId: WES, hidden: false });
  ok("DRS hidden from the scorer alone: he is refused his own panel",
     (await suppress("drs_review", registrar, { schoolId: HIL, personId: su, hidden: true, reason: "Not for him." })).status === 200
       && (await reviewsRaw(m2, scorer)).status === 403);
  ok("...while his review is still served to Westville and to Hilton's director",
     (await reviews(m2, wesAdmin)).length === 1 && (await reviews(m2, head)).length === 1);
  await suppress("drs_review", registrar, { schoolId: HIL, personId: su, hidden: false });
  // Stored while on, then switched off: hidden from the other school too.
  await q(
    `insert into ball_event (match_id, school_id, seq, epoch, innings, scorer_user_id, device_id,
                             idempotency_key, client_seq, client_ts, kind, ball_type, value, dismissal, payload)
     values ($1,$2,2,1,0,$3,'device-drs',$4,2,now(),'ball','W',0,'lbw','{}'::jsonb)`,
    [m2, HIL, su, `drs156b-${Date.now()}-${Math.random()}`]);
  ok("a review recorded while DRS is on at Hilton is served to Westville",
     (await review(m2, scorer, { ...A_REVIEW, ballSeq: 2 })).status === 200
       && (await reviews(m2, wesAdmin)).length === 2);
  ok("...and not once Hilton switches it off",
     (await suppress("drs_review", registrar, { schoolId: HIL, hidden: true, reason: "Not this term." })).status === 200
       && (await reviewsRaw(m2, wesAdmin)).status === 200 && (await reviews(m2, wesAdmin)).length === 0);
  await suppress("drs_review", registrar, { schoolId: HIL, hidden: false });
  await setFlag("drs_review", platform, { enabled: false, reason: "Cameras removed for winter." });

  group("An unknown feature is off, not on");
  // A typo in a flag name must never switch something on for the platform.
  ok("feature_enabled() of a name nobody declared is false",
     (await q(`select feature_enabled('no_such_feature') as on`))[0].on === false);

} catch (e) {
  fail++; console.log("\n  ✗ threw:", e.message);
  if (serverErr.length) console.log(serverErr.join("").slice(-1500));
} finally {
  await pool.end().catch(() => {});
  server.kill();
  console.log("\n" + "─".repeat(52));
  console.log(`DRS SMOKE: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
