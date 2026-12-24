#!/usr/bin/env node
/**
 * How much has this boy bowled, and should somebody have taken him off?
 *
 * Junior directives limit a pace bowler's overs per spell and per day by
 * age. The log records what happened — nothing here refuses a ball — and
 * from it the platform derives overs, spells and days, writes a breach down
 * the moment it appears, and tells the coach. This walk proves:
 *
 *   1. OVERS AND SPELLS ARE DERIVED FROM THE LOG, correctly: a wide does not
 *      advance the over; alternate overs are one spell; a missed turn ends it.
 *   2. A SPELL OVER THE DIRECTIVE IS A BREACH, once, with a notice to the
 *      people responsible for him and nobody else.
 *   3. A DAY OVER THE DIRECTIVE IS A BREACH across matches and innings.
 *   4. A SPINNER AND AN ADULT ARE NOT UNDER THE DIRECTIVE.
 *   5. THE WORKLOAD READ says one word per boy, and only to those who may
 *      read his development record.
 *
 *   node tools/migrate.mjs --reset --seed
 *   node tools/smoke-workload.mjs
 */
import { spawn } from "node:child_process";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";

const PORT = port(8867);
const BASE = `http://127.0.0.1:${PORT}`;
const DB = ownerUrl();
const HIL = "11111111-1111-1111-1111-111111111111";
const SCORER = "88888888-0000-0000-0000-000000000006";
const PACE = "aaaaaaaa-0000-0000-0000-0000000000a1";   // U13 pace, seeded below
const SPIN = "aaaaaaaa-0000-0000-0000-0000000000a2";   // U13 leg spin
const BAT  = "aaaaaaaa-0000-0000-0000-0000000000a3";   // a batter to face them
const OPEN  = "aaaaaaaa-0000-0000-0000-000000000003";  // S Naidoo, 1XI, born 2008: Open
const U15   = "aaaaaaaa-0000-0000-0000-0000000000a4";  // fifteen on the cut-off, seeded below: U15
const U16   = "aaaaaaaa-0000-0000-0000-0000000000a5";  // sixteen on the cut-off, no style recorded: U16

let pass = 0, fail = 0;
const ok = (n, c) => { if (c) pass++; else { fail++; console.log("  ✗", n); } };
const group = (t) => console.log("\n" + t);

const server = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "smoke-workload-secret" },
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
  method: "POST", body: { email, deviceId: "device-workload" } })).body?.token;
const rows = async (path, tok) => (await api(path, { token: tok })).body?.rows ?? [];
const spells = (m, tok) => rows(`/api/read/bowling_spells?matchId=${m}`, tok);
const workload = (tok, team) => rows(`/api/read/workload${team ? `?teamCode=${team}` : ""}`, tok);
// A welfare notice is tiered (player.workload.read): the list carries its
// title and the body is read on open (NOTIFICATIONS.md D17). So the walk
// opens each tiered notice it reads, as the person would, to see its words.
const notices = async (tok) => Promise.all((await rows(`/api/read/notifications`, tok)).map(async (n) =>
  n.tiered ? { ...n, body: (await api(`/api/notifications/${n.id}/read`, { method: "POST", token: tok, body: {} })).body?.notice?.body ?? null } : n));

const pool = new pg.Pool({ connectionString: DB });
const q = async (t, p) => (await pool.query(t, p)).rows;

// Feed the log directly, as the owner: the scoring walks prove the route;
// this one is about what the log MEANS. `overs` is a list of [bowlerId,
// balls] per over in order; a ball is "run" (legal) or "Wd" (not).
let seq = 0, key = 0;
async function feed(matchId, innings, overs) {
  for (const [bowler, balls] of overs) {
    for (const t of balls) {
      await q(`insert into ball_event (match_id, school_id, seq, epoch, innings, scorer_user_id, device_id,
                                       idempotency_key, client_seq, client_ts, kind, ball_type, value, bowler_id, striker_id)
               values ($1, $2, $3, 0, $4, $5, 'walk', $6, $3, now(), 'ball', $7, 0, $8, $9)`,
              [matchId, HIL, ++seq, innings, SCORER, `wl-${++key}`, t, bowler, BAT]);
    }
  }
}
const six = (b) => [b, ["run", "run", "run", "run", "run", "run"]];
const fixture = async (team, daysAgo, opponent = "Kearsney") => (await q(
  `insert into match (school_id, team_code, opponent, starts_at, sport, format, overs, status)
   values ($1, $2, $3, now() - ($4 || ' days')::interval, 'cricket', 'T20', 20, 'complete') returning id`,
  [HIL, team, opponent, String(daysAgo)]))[0].id;

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await api("/api/health"); if (r.body?.db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }

  // Every date of birth here is counted back from this season's cut-off, so
  // each boy is the age his line says in any month of any year.
  const [{ y: Y }] = await q(`select extract(year from season_cutoff())::int y`);
  const bornIn = (yearsBack, monthDay) => `${Y - yearsBack}-${monthDay}`;

  // Two boys who turn twelve this year and a batter, on the U14A side its coach holds.
  await q(`insert into player (id, school_id, team_code, full_name, squad_no, playing_role, born, bowling_style) values
            ($1, $4, 'U14A', 'L Zondi', 21, 'bowler', $6, 'F'),
            ($2, $4, 'U14A', 'A Govender', 22, 'bowler', $7, 'S'),
            ($3, $4, 'U14A', 'N Mthembu', 23, 'batter', $8, null),
            ($5, $4, 'U16B', 'J Steyn', 24, 'bowler', $9, 'F'),
            ($10, $4, 'U16A', 'P Ntuli', 25, 'batter', $11, null)`,
          [PACE, SPIN, BAT, HIL, U15, bornIn(12, "01-15"), bornIn(12, "03-02"), bornIn(13, "11-30"), bornIn(16, "10-01"), U16, bornIn(17, "06-20")]);

  // OPEN is S Naidoo, shared with the pilot seed — which now names him a
  // left-arm spinner for the wagon-wheel demo. This walk's own ceiling group
  // below needs a PACE open bowler (a school's ceiling on the pace directive
  // has no reason to touch a spinner), so it says so explicitly here rather
  // than depending on what NULL used to default to.
  await q(`update player set bowling_style = 'F' where id = $1`, [OPEN]);

  const u14   = await login("u14coach@example.invalid");   // coach, U14A
  const coach = await login("coach@example.invalid");      // coach, 1XI
  const head  = await login("sarah@example.invalid");      // director of sport
  const parent = await login("parent@example.invalid");
  const watcher = await login("watcher@example.invalid");
  const medic = await login("medical@example.invalid");

  group("Overs and spells are derived from the log");
  {
    const band = async (/** @type {string} */ born) => (await q(`select age_band($1::date) b`, [born]))[0].b;
    ok("a boy twelve on the cut-off, thirteen a fortnight later, is U13 this season", await band(bornIn(13, "01-15")) === "U13");
    // A boy of seventeen or over on the cut-off plays Open at a high school —
    // there is no U17 or U18 — and Open carries no directive.
    ok("...one seventeen on the cut-off is Open", await band(bornIn(18, "11-21")) === "open");
    ok("...one fifteen on the cut-off, sixteen that October, is U15", await band(bornIn(16, "10-01")) === "U15");
    ok("...and thirteen on the cut-off itself is still U13, as the eligibility rule has it", await band(bornIn(13, "01-01")) === "U13");
    ok("...and fourteen on it is U14", await band(bornIn(14, "01-01")) === "U14");
    ok("...and the bands run U13, U14, U15, U16, then Open",
       (await rows("/api/read/bowling_directives", watcher)).map((d) => d.age_band).join() === "U13,U14,U15,U16,open,unknown");
    // Born 15 August 2013: thirteen on 1 January 2027, fourteen on 1 January
    // 2028. U13 through 2027, U14 from the day 2028 begins — the same date
    // the eligibility trigger measures on.
    ok("the band is fixed for the school year and turns over on 1 January",
       (await q(`select age_band('2013-08-15', '2027-12-31') a, age_band('2013-08-15', '2028-01-01') b`)).map((r) => `${r.a}/${r.b}`)[0] === "U13/U14");
    ok("a boy with no date of birth is unknown, not open", (await q(`select age_band(null) b`))[0].b === "unknown");
    const dir = await rows("/api/read/bowling_directives", watcher);
    ok("anyone signed in reads the directive", dir.find((d) => d.age_band === "U13")?.max_overs_per_spell === 5
       && dir.find((d) => d.age_band === "open")?.max_overs_per_spell === null);
    ok("...and each band names the clause it enforces",
       dir.map((d) => `${d.age_band}:${d.clause_code}`).join() ===
       "U13:PACE-U13,U14:PACE-U14-U15,U15:PACE-U14-U15,U16:PACE-U16,open:PACE-OPEN,unknown:PACE-DOB");

    // SCRBRD-041: the rulebook's clauses, readable by the narrowest signed-in
    // principal, with the directive's figures joined in rather than restated.
    const clauses = await rows("/api/read/rulebook_clauses", watcher);
    const c13 = clauses.find((c) => c.code === "PACE-U13");
    ok("a spectator reads the rulebook's clauses", clauses.length === 7);
    ok("...each Medical & Safety, with a severity from the three",
       clauses.every((c) => c.category === "Medical & Safety" && ["Mandatory", "Guideline", "Penalty Enforced"].includes(c.severity)));
    ok("...the U13 clause applies to U13 and carries the directive's 5 and 10",
       JSON.stringify(c13?.applicable_ages) === '["U13"]'
       && JSON.stringify(c13?.limits) === '[{"age_band":"U13","max_overs_per_spell":5,"max_overs_per_day":10}]');
    ok("...one clause covers U14 and U15 together",
       JSON.stringify(clauses.find((c) => c.code === "PACE-U14-U15")?.applicable_ages) === '["U14","U15"]');
    ok("...and no clause restates a limit in its own text", clauses.every((c) => !/\b(5|6|7|10|12|18)\s+overs\b/.test(c.body)));
    ok("the rulebook is not read signed out", (await api("/api/read/rulebook_clauses")).status === 401);

    // Forty days back: out of every window the workload read counts, so the
    // shape of these spells is all this match contributes.
    const m = await fixture("U14A", 40);
    // Pace bowls overs 0,2,4 (a three-over spell with a wide in it), spin bowls
    // the odd overs, then pace misses two turns and comes back for 8: a new spell.
    await feed(m, 0, [
      [PACE, ["run", "Wd", "run", "run", "run", "run", "run"]], six(SPIN),
      six(PACE), six(SPIN), six(PACE), six(SPIN), six(SPIN), six(SPIN), six(PACE),
    ]);
    const s = await spells(m, u14);
    const pace = s.filter((r) => r.bowler_id === PACE);
    ok("the coach reads the match's spells", s.length > 0);
    ok("a wide does not advance the over", (await q(`select count(*)::int c from bowler_over where match_id = $1`, [m]))[0].c === 9);
    ok("alternate overs are one spell", pace[0]?.overs === 3 && pace[0]?.first_over === 0 && pace[0]?.last_over === 4);
    ok("...a missed turn ends it", pace.length === 2 && pace[1]?.first_over === 8 && pace[1]?.overs === 1);
    ok("...and the directive rides beside each", pace.every((r) => r.age_band === "U13" && r.max_overs_per_spell === 5 && r.pace === true));
    ok("the spinner is not under it", s.find((r) => r.bowler_id === SPIN)?.max_overs_per_spell === null && s.find((r) => r.bowler_id === SPIN)?.pace === false);
    ok("nothing here breached", !s.some((r) => r.over_spell_limit) && (await q(`select count(*)::int c from bowling_breach`))[0].c === 0);
    ok("a coach of another side reads no spells of this match", (await spells(m, coach)).length === 0);
  }

  group("A spell over the directive is a breach, once, and the coach is told");
  {
    const before = (await notices(u14)).length;
    const m = await fixture("U14A", 0, "Michaelhouse");
    // Six overs on the trot from one end: the sixth is the breach.
    await feed(m, 0, [six(PACE), six(SPIN), six(PACE), six(SPIN), six(PACE), six(SPIN), six(PACE), six(SPIN), six(PACE), six(SPIN)]);
    ok("five overs is within the directive", (await q(`select count(*)::int c from bowling_breach where match_id = $1`, [m]))[0].c === 0);
    await feed(m, 0, [six(PACE)]);
    const br = await q(`select kind, key, overs, allowed, age_band from bowling_breach where match_id = $1`, [m]);
    ok("the sixth over of the spell is written down as a breach", br.length === 1 && br[0].kind === "spell" && br[0].overs === 6 && br[0].allowed === 5 && br[0].age_band === "U13");
    const sp = (await spells(m, u14)).find((r) => r.bowler_id === PACE);
    ok("...and the spell read says so", sp?.over_spell_limit === true && sp?.breach_recorded === true);
    const n = (await notices(u14)).filter((x) => /Bowling directive/.test(x.title));
    ok("the U14A coach is told", n.length === 1 && /L Zondi \(U13\) is 6 overs into a spell/.test(n[0].body) && n[0].urgency === "high");
    ok("...the director of sport too", (await notices(head)).some((x) => /L Zondi/.test(x.body)));
    ok("...the 1XI coach is not", !(await notices(coach)).some((x) => /L Zondi/.test(x.body)));
    ok("...nor a spectator", !(await notices(watcher)).some((x) => /L Zondi/.test(x.body)));
    ok("...and the physio is, because this is injury prevention", (await notices(medic)).some((x) => /L Zondi/.test(x.body)));
    ok("...but a pupil on the side is not", !(await notices(await login("pillay@example.invalid"))).some((x) => /L Zondi/.test(x.body)));
    ok("...and the notice is not public", (await q(`select is_public from notification where title = 'Bowling directive exceeded'`)).every((x) => x.is_public === false));
    await feed(m, 0, [six(SPIN), six(PACE)]);
    ok("a seventh over is the same breach, not a second", (await q(`select count(*)::int c from bowling_breach where match_id = $1`, [m]))[0].c === 1
       && (await notices(u14)).filter((x) => /Bowling directive/.test(x.title)).length === 1);
    ok("...with the count kept at the first crossing", (await q(`select overs from bowling_breach where match_id = $1`, [m]))[0].overs === 6);
    ok("the coach reads the breach", (await rows("/api/read/bowling_breaches?teamCode=U14A", u14)).length === 1);
    ok("...and the 1XI coach does not", (await rows("/api/read/bowling_breaches", coach)).length === 0);
    ok("the breach is a fact nobody deletes",
       !(await q(`set local role scrbrd_app; delete from bowling_breach`).then(() => true).catch(() => false)));
    ok("the notice count moved by exactly one", (await notices(u14)).length === before + 1);
  }

  group("A day over the directive is a breach across matches");
  {
    // Two matches on the same day two weeks ago: 5 + 6 overs in short spells.
    const a = await fixture("U14A", 14, "DHS");
    const b = await fixture("U14A", 14, "Glenwood");
    await feed(a, 0, [six(PACE), six(SPIN), six(PACE), six(SPIN), six(PACE), six(SPIN), six(SPIN), six(SPIN), six(PACE), six(SPIN), six(PACE)]);
    await feed(b, 0, [six(PACE), six(SPIN), six(PACE), six(SPIN), six(PACE), six(SPIN), six(SPIN), six(SPIN), six(PACE), six(SPIN), six(PACE)]);
    ok("ten overs across two matches is within the day", (await q(`select count(*)::int c from bowling_breach where kind = 'day'`))[0].c === 0);
    await feed(b, 1, [six(PACE)]);
    const d = await q(`select overs, allowed, bowled_on::text from bowling_breach where kind = 'day' and bowler_id = $1`, [PACE]);
    ok("the eleventh is a day breach", d.length === 1 && d[0].overs === 11 && d[0].allowed === 10);
    ok("...dated by the fixture, not by when the row arrived", String(d[0].bowled_on).slice(0, 10) === (await q(`select ((now() - interval '14 days') at time zone 'Africa/Johannesburg')::date::text d`))[0].d);
    ok("...and the coach is told, in different words", (await notices(u14)).some((x) => /has bowled 11 overs today/.test(x.body)));
    await feed(b, 1, [six(SPIN), six(PACE)]);
    ok("a twelfth is the same day, not a second breach", (await q(`select count(*)::int c from bowling_breach where kind = 'day'`))[0].c === 1);
    // The spinner bowled more than anyone and is under no directive.
    ok("the spinner bowled twelve overs in a day and breached nothing", (await q(`select count(*)::int c from bowling_breach where bowler_id = $1`, [SPIN]))[0].c === 0);
  }

  group("An Open player is not under the directive; a U15 still is");
  {
    const m = await fixture("1XI", 1);
    await feed(m, 0, Array.from({ length: 16 }, (_, i) => six(i % 2 ? U15 : OPEN)));
    ok("eight overs on the trot from a seventeen-year-old is just bowling", (await q(`select count(*)::int c from bowling_breach where bowler_id = $1`, [OPEN]))[0].c === 0);
    ok("...and his spell reads Open, no limit", (await spells(m, coach)).find((r) => r.bowler_id === OPEN)?.age_band === "open" && (await spells(m, coach)).find((r) => r.bowler_id === OPEN)?.max_overs_per_spell === null);
    ok("the same eight from a U15 is two overs too many", (await q(`select overs, allowed from bowling_breach where bowler_id = $1 and kind = 'spell'`, [U15]))
       .some((b) => b.overs === 7 && b.allowed === 6));

    // SCRBRD-136/137 D15: the spells are the match's log; the directive beside
    // them is the boy's — an age band read off his date of birth, and his
    // limits. Only player.workload.read for that boy gets them.
    const scorer = await login("scorer@example.invalid");
    const pupil = await login("pillay@example.invalid");   // 1XI, and neither of these bowlers
    for (const [who, tok] of [["a scorer", scorer], ["a pupil on the side", pupil]]) {
      const s = await spells(m, tok);
      // A pupil reads only the team-mates he may read at all, so the 1XI's own
      // Open bowler is the one both are sure to see.
      ok(`${who} reads the match's spells`, s.some((r) => r.bowler_id === OPEN));
      ok(`...but not the age band, the directive or the limit flag`, s.every((r) => r.age_band === null && r.pace === null
         && r.max_overs_per_spell === null && r.max_overs_per_day === null && r.over_spell_limit === null));
    }
    const hs = (await spells(m, head)).find((r) => r.bowler_id === U15);
    ok("the director of sport reads the U15's band, his limit and that he went over it",
       hs?.age_band === "U15" && hs?.max_overs_per_spell === 6 && hs?.over_spell_limit === true);
    const cs = (await spells(m, coach)).find((r) => r.bowler_id === U15);
    ok("...and the 1XI coach, who holds no load read for a U16B boy, does not", cs && cs.age_band === null && cs.over_spell_limit === null);
  }

  group("A high school may put its own ceiling on the Open band; a club may not");
  {
    const ceiling = (tok, body) => api("/api/bowling-ceiling", { method: "POST", token: tok, body: { schoolId: HIL, ...body } });
    ok("a coach, who does not set the school's policy, cannot", [403, 401].includes((await ceiling(coach, { maxOversPerSpell: 6 })).status));
    ok("a ceiling names at least one limit", (await ceiling(head, {})).status === 400);
    ok("a spell limit below a day limit is refused", (await ceiling(head, { maxOversPerSpell: 12, maxOversPerDay: 6 })).status === 422);
    // The rule itself, not the API layer: a club may not have one at all,
    // whoever asks and however they ask — the trigger is the authority.
    const club = (await q(`insert into school (code, name, kind) values ('CLB', 'A Cricket Club', 'club') returning id`))[0].id;
    let clubRefused = false;
    try { await q(`insert into bowling_ceiling_open (school_id, max_overs_per_spell) values ($1, 6)`, [club]); }
    catch (e) { clubRefused = /high school/.test(e.message); }
    ok("...a club is refused outright, at the table itself", clubRefused);
    const set = await ceiling(head, { maxOversPerSpell: 6, maxOversPerDay: 12 });
    ok("the director of sport sets Hilton's own ceiling", set.status === 200 && set.body.maxOversPerSpell === 6);
    const m2 = await fixture("1XI", 0, "Michaelhouse");
    await feed(m2, 0, [six(OPEN), six(OPEN), six(OPEN), six(OPEN), six(OPEN), six(OPEN), six(OPEN)]);
    const b = await q(`select overs, allowed, age_band from bowling_breach where bowler_id = $1 and kind = 'spell'`, [OPEN]);
    ok("a seventeen-year-old now breaches at seven, under Hilton's own line", b.some((x) => x.overs === 7 && x.allowed === 6 && x.age_band === "open"));
    ok("...and his spell now reads the school's number, not the platform's null", (await spells(m2, coach)).find((r) => r.bowler_id === OPEN)?.max_overs_per_spell === 6);
    ok("raising it again updates the same row, not a second one", (await ceiling(head, { maxOversPerSpell: 8, maxOversPerDay: 16 })).status === 200
       && (await q(`select count(*)::int c from bowling_ceiling_open where school_id = $1`, [HIL]))[0].c === 1);
  }

  group("The workload read says one word per boy, to those who may read him");
  {
    // Training in the window: two sessions this week, one last month, one he skipped.
    const sess = async (daysAgo, mins, status) => {
      const id = (await q(`insert into training_session (school_id, team_code, title, starts_at, duration_min, session_type)
                            values ($1, 'U14A', 'Nets', now() - ($2 || ' days')::interval, $3, 'bowling') returning id`, [HIL, String(daysAgo), mins]))[0].id;
      await q(`insert into training_attendance (session_id, player_id, status) values ($1, $2, $3)`, [id, PACE, status]);
    };
    await sess(2, 90, "present"); await sess(5, 60, "late"); await sess(20, 75, "present"); await sess(3, 45, "absent");
    // And three more overs two days ago, so the week stands out against the month.
    await feed(await fixture("U14A", 2, "Clifton"), 0, [six(PACE), six(SPIN), six(PACE), six(SPIN), six(PACE)]);
    const w = await workload(u14, "U14A");
    const z = w.find((r) => r.player_id === PACE);
    ok("the U14A coach reads his side's workload", w.length === 3 && z);
    // This week: 7 (the spell breach today) + 3 (Clifton). This month adds the
    // 12 of the day breach a fortnight ago. The forty-day-old match is outside.
    ok("...overs this week and this month", z.overs_7d === 10 && z.overs_28d === 22);
    ok("...his longest spell this week", z.longest_spell_7d === 7);
    ok("...the breaches on his name", z.breaches_28d === 2);
    ok("...training he was at, not training he skipped", z.sessions_7d === 2 && z.minutes_7d === 150 && z.sessions_28d === 3 && z.minutes_28d === 225);
    ok("...the ratio", Number(z.acwr) === Number((10 / (22 / 4)).toFixed(2)));
    ok("...and the word", z.load_state === "spike");
    ok("the spinner is steady work with no directive", w.find((r) => r.player_id === SPIN)?.max_overs_per_spell === null && w.find((r) => r.player_id === SPIN)?.breaches_28d === 0);
    // SCRBRD-041: the limit cites the clause it enforces.
    ok("...his limit cites the U13 clause", z.clause_code === "PACE-U13" && z.clause_title === "Pace bowling limits: U13"
       && z.clause_severity === "Mandatory" && /U13 band/.test(z.clause_body));
    ok("...and the spinner's row cites none, because no limit applies to him",
       w.find((r) => r.player_id === SPIN)?.clause_code === null);
    ok("a boy who has not bowled says so", w.find((r) => r.player_id === BAT)?.load_state === "no bowling");
    ok("the breaches come first", w[0].player_id === PACE);
    ok("the director of sport reads the whole school", (await workload(head)).length >= 9);
    {
      // Every pace row cites the clause for its own band, and every other row
      // none. The map is written out here, not read back from the database —
      // a read that joined on the wrong column would agree with itself.
      const CLAUSE = { U13: "PACE-U13", U14: "PACE-U14-U15", U15: "PACE-U14-U15", U16: "PACE-U16", open: "PACE-OPEN", unknown: "PACE-DOB" };
      const all = await workload(head);
      const wrong = all.filter((r) => r.clause_code !== (r.pace ? CLAUSE[r.age_band] : null));
      ok("every boy's limit cites his own band's clause, and a spinner's none", wrong.length === 0,
         wrong.map((r) => `${r.full_name} ${r.age_band} ${r.pace} → ${r.clause_code}`).join("; "));
      // The seeded boy, not this walk's: B Khumalo is a U13A medium-pacer in
      // db/98, his birthday always three months off.
      const khumalo = all.find((r) => r.full_name === "B Khumalo");
      ok("the seeded U13 medium-pacer cites PACE-U13 beside 5/10",
         khumalo?.age_band === "U13" && khumalo?.pace === true && khumalo?.clause_code === "PACE-U13"
         && khumalo?.max_overs_per_spell === 5 && khumalo?.max_overs_per_day === 10);
      // Sixteen on the cut-off, with no style recorded (so pace).
      const ntuli = all.find((r) => r.player_id === U16);
      ok("a U16 boy with no style recorded cites PACE-U16 beside 7/18", ntuli?.age_band === "U16" && ntuli?.clause_code === "PACE-U16"
         && ntuli?.pace === true && ntuli?.max_overs_per_spell === 7 && ntuli?.max_overs_per_day === 18);
      // The Open bowler under Hilton's own ceiling: the clause that says a
      // school's ceiling is the limit, not a band clause claiming 6/12 as the
      // platform's.
      const naidoo = all.find((r) => r.player_id === OPEN);
      ok("an Open bowler under the school's own ceiling cites PACE-OPEN",
         naidoo?.max_overs_per_spell === 8 && naidoo?.clause_code === "PACE-OPEN" && naidoo?.clause_severity === "Guideline");
    }
    ok("the 1XI coach reads his own side and not the U14s", (await workload(coach)).every((r) => r.team_code === "1XI") && (await workload(coach, "U14A")).length === 0);
    ok("a spectator reads nothing", (await workload(watcher)).length === 0);
    ok("the physio reads the school — load is injury prevention", (await workload(medic)).length >= 9);
    const boy = await login("pillay@example.invalid");
    // Changed 24 Dec 2026 (db/207): she read nothing. Kameel: "Parents must be
    // able to see what a child can see." His row, value for value, and one row.
    const [hers, his] = [await workload(parent), await workload(boy)];
    ok("a parent reads her son's row as he does, and nobody else's",
       hers.length === 1 && hers[0].full_name === "R Pillay" && JSON.stringify(hers) === JSON.stringify(his));
    // Through self-access, which names him. The pupil ROLE holds
    // player.development.read across the side; it does not hold this.
    ok("a boy reads his own and nobody else's", (await workload(boy)).every((r) => r.player_id === "aaaaaaaa-0000-0000-0000-000000000005") && (await workload(boy)).length === 1);
    ok("...and not his team-mates' breaches", (await rows("/api/read/bowling_breaches", boy)).every((b) => b.bowler_id === "aaaaaaaa-0000-0000-0000-000000000005"));
    ok("a voided ball drops out of the overs", await (async () => {
      const m = await fixture("U14A", 3, "Maritzburg College");
      await feed(m, 0, [six(SPIN)]);
      const k = (await q(`select idempotency_key from ball_event where match_id = $1 order by seq desc limit 1`, [m]))[0].idempotency_key;
      await q(`insert into ball_event (match_id, school_id, seq, epoch, innings, scorer_user_id, device_id, idempotency_key, client_seq, client_ts, kind, payload)
               values ($1, $2, $3, 0, 0, $4, 'walk', $5, $3, now(), 'void', jsonb_build_object('target', $6::text))`, [m, HIL, ++seq, SCORER, `wl-${++key}`, k]);
      return (await q(`select coalesce(sum(legal_balls), 0)::int b from bowler_over where match_id = $1`, [m]))[0].b === 5;
    })());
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
console.log(`\n${"─".repeat(52)}\nWORKLOAD SMOKE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
