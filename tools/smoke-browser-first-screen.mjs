#!/usr/bin/env node
/**
 * A first screen that leads somewhere, for the people whose work is not a side's: each signs in on a phone (390
 * wide), finds the door on Today, and goes through it to the thing done, in the manner of the Saturday walks
 * (tools/saturday-kit.mjs: tapping only what is shown, 44 px a tap, nothing offered that is refused).
 *
 *   the media officer      writes today's report on the match that has just finished
 *   the league's organiser reads what is still to come in, confirms a result, sees it counted, finds the next round
 *   the sponsorship lead   sees what is open and signs a sponsor
 *   the union's selector   finds a boy whose family named his union
 *   somebody shown one boy opens his page
 *   finance, the scout     are told there is no screen yet
 *   the physio             opens the reviews due and reviews a boy; Today says no number (GA-I19 D5)
 *   the umpire, the scout, the organiser and the coordinator have no Team, and an umpire who coaches keeps his
 *   Search offers only questions its reader's own rows answer
 *   the office, on School, People: the first thing to chase is near the top
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-first-screen.mjs
 *   SATURDAY_SHOTS=<dir>   a picture at the end of every job
 */
import { HIL, PILLAY, M, now, begin, emailOf, finish, group, innings, job, ok, padReady, padTime, q, seen, shows, tap, text, tid, type, until } from "./saturday-kit.mjs";

const WES = "22222222-2222-2222-2222-222222222222", LEAGUE = "99999999-0000-0000-0000-000000000001";
/** The dock's words. */
const dock = (page) => page.$$eval('[data-testid="mnav"] [data-testid^="mnav-"]', (els) => els.filter((e) => e.getBoundingClientRect().height > 0).map((e) => (e.innerText || "").trim()));
/** The whole height of the screen, and where the first of these stands on it. */
const reachOf = (page, sel) => page.evaluate((s) => {
  const box = document.getElementById("os-content") ?? document.scrollingElement;
  const el = document.querySelector(s);
  return { tall: box.scrollHeight, at: el ? Math.round(el.getBoundingClientRect().top + box.scrollTop) : null };
}, sel);

const tipOf = async (page) => { await tap("#topbar-search"); await until(async () => (await tid(page, "search-tip").count()) > 0, 3000); return (await tid(page, "search-tip").innerText({ timeout: 500 }).catch(() => "")).replace(/\s+/g, " "); };
let threw = null;
try {
  const S = await begin();
  const add = async (key, name, roles, { school = HIL, team = null, boy = null, fixture = null } = {}) => {
    const id = (await q(`insert into app_user (school_id, email, name, role, teams) values ($1, $2, $3, $4, $5) returning id`, [school, emailOf(key), name, roles[0], team ? [team] : []]))[0].id;
    for (const r of roles) {
      const a = (await q(`insert into role_assignment (person_id, role, school_id, team_code, fixture_id) values ($1, $2, $3, $4, $5) returning id`, [id, r, school, r === "coach" ? team : null, r === "official" ? fixture : null]))[0].id;
      if (boy) await q(`insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at, consent_state, consent_version, consent_at)
        values ($1, $2, 'enquiry', 'verified', (select id from app_user where email = 'registrar@example.invalid'), now(), 'granted', 'popia-2026-01', now())`, [a, boy]);
    }
    return id;
  };
  const union = (await q(`select id from school where kind = 'union' and lower(btrim(province)) = 'kwazulu-natal' and archived_at is null order by id limit 1`))[0]?.id
    ?? (await q(`insert into school (code, name, kind, province) values ('WALKKZN', 'Walk KZN Union', 'union', 'KwaZulu-Natal') returning id`))[0].id;
  await add("media", "Zanele Mthembu", ["media"]);
  await add("league", "Peter Naidoo", ["competitionadmin"], { school: null });
  await add("sponsors", "Karen Louw", ["sponsorship"]);
  await add("selector", "Vusi Radebe", ["unionselector"], { school: union });
  await add("enquirer", "Grace Meyer", ["enquiry"], { boy: PILLAY });
  await add("finance", "Johan Kruger", ["finance"]);
  await add("scout", "Lwazi Ntuli", ["scout"]);
  await add("umpirecoach", "Dean Fortuin", ["official", "coach"], { team: "1XI", fixture: M });
  // His mother named the union: who gave it is the signed-in person's, whatever the row says.
  const { default: pg } = await import("pg");
  const { ownerUrl } = await import("./db-url.mjs");
  const c = new pg.Client({ connectionString: ownerUrl() });
  await c.connect();
  await c.query("begin");
  await c.query(`select set_config('app.user_id', (select id::text from app_user where email = 'parent@example.invalid'), true)`);
  await c.query(`insert into passport_consent (player_id, to_school_id) values ($1, $2)`, [PILLAY, union]);
  await c.query("commit");
  // The day's match is the league's, against a side in it; one from last Saturday was never scored; two are to come.
  await c.query("begin");
  await c.query("set local session_replication_role = replica");
  await c.query(`update match set competition_id = $2, opponent = 'Westville 1XI', away_school_id = $3, away_team_code = '1XI' where id = $1`, [M, LEAGUE, WES]);
  for (const [days, h] of [[-7, 9], [7, 9], [7, 13]]) await c.query(`insert into match (school_id, team_code, opponent, away_school_id, away_team_code, competition_id, starts_at, format, overs, status)
    values ($1, '1XI', 'Westville 1XI', $2, '1XI', $3, ((sa_today() + $4::int) + make_time($5, 0, 0)) at time zone 'Africa/Johannesburg', 'T20', 20, 'scheduled')`, [HIL, WES, LEAGUE, days, h]);
  await c.query("commit");
  await c.end();
  const named = (await q(`select id from player where full_name in ('T Bekker', 'R Pillay', 'James Whitfield') and school_id = $1 and team_code = '1XI'`, [HIL])).map((r) => r.id);
  await q(`insert into match_squad (match_id, player_id, side, batting_no) select $1, p, 'home', n from unnest($2::uuid[]) with ordinality as t(p, n)`, [M, [...named, ...S.boys.slice(0, 8)].slice(0, 11)]);

  group("Who has no Team, and who keeps it");
  for (const [who, words] of [["umpire", "Today · Matches"], ["league", "Today · Matches"], ["scout", "Today · Matches"], ["transport", "Today · Matches · Logistics"], ["umpirecoach", "Today · Matches · Team · Logistics"]]) {
    await job(who, "looks at his menu", async (page) => { const d = (await dock(page)).join(" · "); ok(`${who}: ${words}`, d === words, d); });
  }

  group("Before the match");
  await job("media", "has nothing to report yet", async (page) => { ok("media: no report is asked for before a match is over", !(await tid(page, "door-report").count()), await text(page)); });
  await job("league", "reads where the league stands", async (page) => {
    await shows("one result is still to come in, from last Saturday", /1 result still to come in.*Hilton College 1XI v Westville.*no score yet/i);
    const t = await text(page);
    ok("league: no training session, no friendly and no side's ready chips", !/Pre-Match Prep|U16B Batting|Michaelhouse|Team sheet|Nets moved/i.test(t), t.slice(0, 900));
    await tap("#league-table");
    ok("the table is opened, on the league", await seen(page, "standings"), await text(page));
  });
  await job("league", "finds the next round", async (page) => {
    await tap("#league-round");
    ok("the league's fixtures are listed", await until(async () => (await tid(page, "competition-fixtures").innerText().catch(() => "")).match(/Westville/g)?.length === 4), await tid(page, "competition-fixtures").innerText().catch(() => "none"));
  });
  await job("league", "reads To resolve", async (page) => {
    await tap("#home-dashboard-section-readiness");
    ok("league: nothing is said of sides he does not have", !/for your sides/.test(await text(page)), await text(page));
  });

  await job("umpire", "opens Search", async (page) => {
    const tip = await tipOf(page);
    ok("umpire: the one question his fixtures answer", /Try "Who do we play next\?"$/.test(tip.trim()), tip);
    await page.keyboard.press("Escape");
  });
  group("The match, and what follows it");
  await padTime();   // the pad opens 30 minutes before the match (db/253)
  await job("scorer", "scores it", async (page) => {
    await tap("Start scoring");
    ok("scorer: the pad is ready", await padReady(page));
    await innings(page, 0, [4, 1, 4, 1, 2, 4]);
    await innings(page, 1, [1, 0, 0, 1, 0, 0]);
  });
  await job("media", "writes today's report", async (page) => {
    await tap(`#write-report-${M}`);
    ok("media: the notice form is open on that match", /Hilton College 1XI v Westville/i.test(await page.getByLabel("Headline").inputValue().catch(() => "")), await text(page));
    await page.locator("#news-compose-body").fill("Hilton won at the Oval this afternoon. Well played, both sides."); now.taps++;
    await tap(/^\s*Post\s*$/);
    ok("the report is on record, for the whole school", await until(async () => (await q(`select count(*)::int n from news_post where scope = 'school' and title ilike 'Hilton College 1XI v Westville%' and published_at is not null`))[0].n === 1), await text(page));
    await tap("#mnav-dashboard");
    await shows("Today says it is posted", /You posted today: Hilton College 1XI v Westville/i);
  });
  await job("league", "sees that it is not confirmed yet", async () => { await shows("both are still to come in", /2 results still to come in.*scored, not yet confirmed/i); });
  await job("coach", "says the match is finished", async (page) => {
    await tap("Confirm the result"); await tap("Confirm the result");
    ok("the match is over on the record", await until(async () => (await q(`select status from match where id = $1`, [M]))[0].status === "complete"), await text(page));
  });
  await job("umpire", "confirms the result", async (page) => {
    await tap("Confirm the result"); await tap("#mc-official-confirm"); await tap("#mc-official-confirm-go");
    ok("his word is on it", await until(async () => (await q(`select count(*)::int n from match_result_confirmation where match_id = $1`, [M]))[0].n === 1), await text(page));
  });
  await job("league", "makes the result official", async () => {
    await shows("it waits for him on Today", /Result to acknowledge · .*Hilton College 1XI v Westville/i);
    await tap(/.*Result to acknowledge/);
    await tap("#mc-official-acknowledge"); await tap("#mc-official-acknowledge-go");
    await shows("it says so", /Official/);
  });
  await job("league", "sees that only last Saturday is owed", async () => { await shows("one result is still to come in, and the table says who leads", /1 result still to come in.*Hilton 1st XI leads on \d+ point/i); });

  group("The others' one door");
  await job("sponsors", "signs a sponsor", async (page) => {
    await shows("what is sold and what is open", /\d of 4 boards sold, \d open to sell/);
    await tap("#boards-open"); await tap("Sign a sponsor");
    await page.getByLabel("Sponsor name").fill("Walk Outfitters"); now.taps++;
    await tap("retail");
    await tap("Sign sponsor");
    ok("he is on record", await until(async () => (await q(`select count(*)::int n from sponsor where name = 'Walk Outfitters'`))[0].n === 1), await text(page));
  });
  await job("selector", "finds a boy whose family named the union", async (page) => {
    await shows("whose boys they are", /Find the players whose families named .*Union/i);
    await tap("#selection-open");
    await tid(page, "selection-school").selectOption({ label: "Hilton College" }); now.taps++;
    await tap("#selection-list"); await tap(/R Pillay/);
    ok("his family can see that he looked", await until(async () => (await q(`select count(*)::int n from passport_union_read where player_id = $1 and what <> 'list'`, [PILLAY]))[0].n > 0), await text(page));
  });
  await job("enquirer", "opens the boy he asked about", async (page) => {
    await tap(`#enquiry-open-${PILLAY}`);
    ok("his page is open", await until(async () => /R Pillay/.test(await text(page)) && !/Select a Profile/.test(await text(page)) && page.url().endsWith(`/players/${PILLAY}`)), await text(page));
  });
  await job("finance", "is told there is no screen yet", async () => { await shows("in one line", /There is no screen for invoices yet/); });
  await job("scout", "is told there is no screen yet", async () => { await shows("in one line", /There is no screen for scouting yet/); });
  await job("physio", "reviews a boy who is due", async (page) => {
    const t = await text(page);
    ok("physio: Today says no number of reviews", !/\d+ (injur\w+ |reviews? )(due|to review)/i.test(t), t.slice(0, 900));
    await tap("Open the reviews due");
    ok("the list is on the screen, not below it", await until(async () => page.evaluate(() => { const r = document.querySelector('[data-testid="reviews-due"]')?.getBoundingClientRect(); return !!r && r.top < innerHeight && r.bottom > 0; })), await text(page));
    await tap(/H Joubert.*Review due/s);
    await tap("#review-open"); await tid(page, "review-phase").selectOption("rehab"); now.taps++;
    await tap("#next-review-plus-7"); await tap("#review-save");
    ok("the review is on record", await until(async () => (await q(`select phase from injury where player_id = $1`, [S.boys[8]]))[0].phase === "rehab"), await text(page));
  });

  group("What Search offers");
  for (const [who, want] of [["selector", null], ["finance", null], ["coach", /strike rate\?/]]) {
    await job(who, "opens Search", async (page) => {
      const tip = await tipOf(page);
      ok(`${who}: ${want ? "a question his own rows answer" : "no question"}`, want ? want.test(tip) : tip === "", tip);
      const boy = /What is (.+)'s strike rate/.exec(tip)?.[1];
      if (boy) ok(`${who}: ${boy} has batted`, (await q(`select count(*)::int n from ball_event b join player p on p.id = b.striker_id where p.full_name = $1`, [boy]))[0].n > 0);
      await page.keyboard.press("Escape");
    });
  }

  group("School, People, on a phone");
  await job("office", "finds the first thing to chase", async (page) => {
    await tap("School");
    await until(async () => (await tid(page, "clearance-register").count()) > 0);
    const r = await reachOf(page, '[data-testid^="clearance-check-"]');
    console.log(`  · the page is ${r.tall} px long; the first thing to chase is at ${r.at}`);
    ok("office: the first missing check is on the first screen", r.at != null && r.at < 844, JSON.stringify(r));
  });
} catch (e) { threw = e; }
await finish(threw);
