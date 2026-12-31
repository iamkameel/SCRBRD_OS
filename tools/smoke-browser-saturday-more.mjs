#!/usr/bin/env node
/**
 * The rest of the thin roles' Saturday, done on a phone. smoke-browser-saturday gives the assistant coach, the
 * pupil, the scorer, the office, the director, the principal, the safeguarding officer and the physio one job each;
 * this gives each of them the others the day asks, in the same manner: from the first screen he lands on, tapping
 * only what is shown, each ending on its outcome (the record, or the next person's screen).
 *
 * Its own three threads run through it: the office moves the start and everybody reads the new time; a boy is hurt
 * in play and the scorer, the coach, his mother, the office and the physio each find or say it; the scorer gets the
 * toss and an innings wrong and puts both right. The side, the answers and the bus are already on record: how they
 * got there is the first walk's.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-saturday-more.mjs
 *   SATURDAY_SHOTS=<dir>   a picture at the end of every job
 */
import {
  HIL, BEKKER, PILLAY, PEOPLE, M, now, begin, finish, ok, group, q, tid, until, seen, text, tap, choose, type,
  shows, home, job, balls, legal, padReady, padTime,
} from "./saturday-kit.mjs";
import { afterReads } from "./walk-wait.mjs";

/** The match he is standing in, its last tab: what is on record about the day. */
const details = async () => { await tap("#mc-more"); await tap("#mc-tab-details"); };
/** The start of a match, in South Africa. */
const startOf = async (m) => (await q(`select to_char(starts_at at time zone 'Africa/Johannesburg', 'HH24:MI') t from match where id = $1`, [m]))[0].t;
/** One run key, and its ball with the server. */
async function ball(page, inn, r, n) {
  await padReady(page);
  await tap((r ? `#run-${r}` : "#key-dot"));
  if (!(await until(async () => legal(await balls(), inn) === n))) throw new Error(`ball ${n} of innings ${inn + 1} did not reach the server`);
}
/** A list on the DSO's screen, by its label's id. */
const pick = async (id, label) => { await now.page.locator(`select#${id}:visible`).selectOption({ label }, { timeout: 6000 }); now.taps++; };
/** A fixture's bus on Logistics, given another time to leave: in the card he was brought to. */
async function busTo(m, when) {
  const { page } = now, card = tid(page, `trip-card-${m}`), press = async (id) => { await card.locator(`[data-testid="${id}"]`).click({ timeout: 6000 }); now.taps++; await afterReads(page, 350); };
  ok(`${now.who}: it opens on that match's bus`, await until(async () => (await card.getAttribute("data-fix").catch(() => null)) === "here" || (await card.locator('[data-fix="here"]').count()) > 0), await text(page));
  await press("trip-change-open");
  await card.locator('[data-testid="trip-change-departs"]').fill(when); now.taps++;
  await press("trip-change-save"); await press("trip-change-yes");
  ok("the bus leaves at the new time", await until(async () => (await busOf(m)).box === when), await text(page));
}
/** When a fixture's bus leaves, in South Africa: as the screen says it, and as the form's box holds it. */
const busOf = async (m) => (await q(`select to_char(depart_at at time zone 'Africa/Johannesburg', 'HH24:MI') t, to_char(depart_at at time zone 'Africa/Johannesburg', 'YYYY-MM-DD"T"HH24:MI') box from trip where match_id = $1`, [m]))[0];
/** The unread count a person's Home says, and the server's own of the same notices. */
const cardCount = async (page) => Number((await tid(page, "notices-card").innerText().catch(() => "")).match(/(\d+) unread/i)?.[1] ?? -1);

let threw = null;
try {
  const S = await begin();
  const NEXT = "77777777-0000-0000-0000-000000000002";
  // The stage: eleven named, each said to be available, and the bus booked for an hour and a half before.
  const james = (await q(`select id from player where full_name = 'James Whitfield' and school_id = $1`, [HIL]))[0].id;
  const side = [BEKKER, PILLAY, james, ...S.boys.slice(0, 8)];
  await q(`insert into match_squad (match_id, player_id, side, batting_no) select $1, p, 'home', n from unnest($2::uuid[]) with ordinality as t(p, n)`, [M, side]);
  await q(`insert into match_availability (match_id, player_id, school_id, status, declared_by, fixture_starts_at) select $1, p, $2, 'available', $3, starts_at from unnest($4::uuid[]) p, match where match.id = $1`, [M, HIL, S.who.coach, side]);
  await q(`insert into trip (match_id, school_id, vehicle_id, driver_id, depart_at, return_at, pickup, arranged_by)
    select $1, $2, '4e111111-0000-0000-0000-000000000001', $3, starts_at - interval '90 minutes', starts_at + interval '4 hours', 'Main gate', $4 from match where id = $1`, [M, HIL, S.who.driver, S.who.transport]);
  // Tuesday's match at ten, so that two hours earlier is still Tuesday, and its bus an hour and a half before.
  await q(`update match set starts_at = (sa_today() + 3 + time '10:00') at time zone 'Africa/Johannesburg' where id = $1`, [NEXT]);
  await q(`delete from trip where match_id = $1`, [NEXT]);
  await q(`insert into trip (match_id, school_id, vehicle_id, depart_at, return_at, arranged_by) select $1, $2, '4e111111-0000-0000-0000-000000000001', starts_at - interval '90 minutes', starts_at + interval '4 hours', $3 from match where id = $1`, [NEXT, HIL, S.who.transport]);

  const cele = (await q(`select id from player where full_name = 'M Cele' and school_id = $1`, [HIL]))[0].id;
  await q(`insert into emergency_contact (school_id, player_id, priority, name, relationship, phone) values ($1, $2, 1, 'N Cele', 'mother', '000 000 0000')`, [HIL, cele]);

  group("The morning: what to bring, and when");
  await job("coach", "sends the side the plan", async (page) => {
    await tap("Open the Coach tab"); await tap("#plan-write");
    const boxes = page.locator("textarea:visible");
    await boxes.first().fill("Whites and a cap. Be at the main gate fifteen minutes before the bus."); now.taps++;
    await tap(/^\s*(Send|Review|Send to the side|Check and send)/);
    if (await page.locator('button:visible', { hasText: /^\s*(Yes, send|Send it|Send to the side)/ }).count()) await tap(/^\s*(Yes, send|Send it|Send to the side)/);
    ok("the plan is out", await until(async () => (await q(`select count(*)::int n from news_post where kind = 'plan' and body like 'Whites and a cap%'`))[0].n === 1), await text(page));
  });
  await job("pupil", "finds his kit, his bus and when to be there", async () => {
    await shows("the bus, its time and where it goes from", /Bus leaves \d\d:\d\d · Main gate/);
    await tap("Open the fixture");
    await shows("what to bring, and when to be there", /Whites and a cap\. Be at the main gate fifteen minutes before the bus\./);
  });
  await job("pupil", "sees his count of notices is today's", async (page) => {
    const before = await cardCount(page);
    ok("pupil: Home says how many are unread", before > 0, await text(page));
    // Two arrive while he is looking at another screen.
    for (const t of ["Hats, please", "Team photo at ten"]) await q(`insert into notification (school_id, scope_level, kind, urgency, title, body, required_capability, recipient_id) values ($1, 'school', 'system', 'low', $2, 'For the Saturday walk.', 'news.read', $3)`, [HIL, t, S.who.pupil]);
    await tap("Matches"); await tap("Home");
    ok("...and says the new ones when he comes back to it", await until(async () => (await cardCount(page)) === before + 2, 6000), `${before} before, ${await cardCount(page)} after two more`);
    await tap("All notices");
    await shows("they are there to read", /Hats, please/);
  });

  group("The start is moved");
  let at = "";
  await job("office", "moves the start by three quarters of an hour", async (page) => {
    // Late at night there is no room for that before midnight: a quarter of an hour sooner, then, so that it does move.
    [{ at }] = await q(`select to_char(case when sa_date(starts_at + interval '45 minutes') = sa_date(starts_at) then starts_at + interval '45 minutes' else starts_at - interval '15 minutes' end at time zone 'Africa/Johannesburg', 'HH24:MI') at from match where id = $1`, [M]);
    await tap("Matches"); await tap(`#mc-open-${M}`); await details();
    await tap("#fixture-reschedule-open");
    ok("office: the form opens on the match's own time, so only the time is changed", (await page.getByLabel("New time").inputValue()) === await startOf(M) && !!(await page.getByLabel("New date").inputValue()));
    ok("...and nothing changed is nothing to save", await tid(page, "fixture-reschedule-save").isDisabled());
    ok("...nor a word about the bus yet", !(await tid(page, "bus-before-move").count()));
    await page.getByLabel("New time").fill(at); now.taps++;
    const { t: bus } = await busOf(M);
    await shows("before he saves, that the bus keeps its old time", new RegExp(`The bus is still booked to leave at ${bus}\\. Change it too\\.`));
    await tap("#fixture-reschedule-save");
    ok("the match starts at the new time", await until(async () => (await startOf(M)) === at), await text(page));
    await shows("and the bus is still as it was", new RegExp(`Saved\\. The bus is still booked to leave at ${bus}\\.`));
    await tap("#bus-after-move-open");
    const [{ box }] = await q(`select to_char((depart_at + interval '45 minutes') at time zone 'Africa/Johannesburg', 'YYYY-MM-DD"T"HH24:MI') box from trip where match_id = $1`, [M]);
    await busTo(M, box);
  });
  for (const w of ["parent", "pupil", "assistant", "scorer", "umpire", "driver", "groundsman", "principal"]) {
    await job(w, "reads the new start", async () => { await shows("it is on the first screen", new RegExp(`${at}`)); });
  }
  await job("pupil", "says he can still play at the new time", async () => {
    await shows("he is asked again, and why", /The fixture has changed: was available for/);
    await tap("Still available");
    await shows("it says whose word it is", /Said by R Pillay/);
    ok("his answer is for the new time", await until(async () => (await q(`select a.fixture_starts_at = m.starts_at same from match_availability a join match m on m.id = a.match_id where match_id = $1 and player_id = $2`, [M, PILLAY]))[0].same));
  });
  await job("umpire", "sees his match and nothing of the school's week", async (page) => {
    await shows("his match", /YOU ARE DOWN FOR.*Kearsney College/);
    const t = await text(page);
    ok("umpire: no training session and no squad's news on his Today", !/Pre-Match Prep|U16B Batting|training moved|Nets moved|tour squad/i.test(t), t.slice(0, 900));
    ok("umpire: ...and what was sent about his match is", /Changed · /.test(t), t.slice(0, 900));
  });
  await job("assistant", "says for a boy who told him at the gate", async (page) => {
    await tap(/Moved: \d+ answers? to ask again|Chase ›/);
    if (!(await tid(page, `availability-again-${BEKKER}`).count())) await tap("Team");
    await tap(`#availability-again-${BEKKER}`);
    ok("the boy's answer stands for the new time", await until(async () => (await q(`select a.fixture_starts_at = m.starts_at same from match_availability a join match m on m.id = a.match_id where match_id = $1 and player_id = $2`, [M, BEKKER]))[0].same), await text(page));
  });
  await job("assistant", "finds whom to ring about a boy who has not answered", async () => {
    await tap("#needs-you-contact"); await tap("M Cele");
    await shows("a parent, a number and a message to send", /M Cele hasn't answered.*N Cele.*Call/);
    await tap(/^\s*✕/);
  });
  await job("assistant", "reads his bowlers' week and the day", async () => {
    await tap("Open the Coach tab");
    await shows("each bowler's limit in words", /OUR BOWLERS THIS WEEK.*6 a spell, 12 a day · U15/);
    ok("assistant: no rule's code beside it", !/PACE-/.test(await text(now.page)), await text(now.page));
  });
  await job("director", "puts somebody down to score on Tuesday", async (page) => {
    await tap(new RegExp("Open the Coach tab"), 1); await details();
    await tap("#match-officials-open");
    await choose("match-officials-duty", { label: "Scorer" }); await afterReads(page, 400);
    await tid(page, "match-officials-who").selectOption(await tid(page, "match-officials-who").evaluate((e) => [...e.options].find((o) => /Ruan Botha/.test(o.label))?.value)); now.taps++;
    await tap("#match-officials-add");
    ok("he is on record for Tuesday", await until(async () => (await q(`select count(*)::int n from match_official where match_id = $1 and duty = 'scorer' and person_id = $2`, [NEXT, S.who.scorer]))[0].n === 1), await text(page));
  });
  let tuesday = "";
  await job("director", "moves Tuesday's match earlier, and reads who changes its bus", async (page) => {
    [{ t: tuesday }] = await q(`select to_char((starts_at - interval '2 hours') at time zone 'Africa/Johannesburg', 'HH24:MI') t from match where id = $1`, [NEXT]);
    await tap(new RegExp("Open the Coach tab"), 1); await details();
    await tap("#fixture-reschedule-open"); await page.getByLabel("New time").fill(tuesday); now.taps++;
    await shows("the bus keeps its old time, and whom to ask", /The bus is still booked to leave at \d\d:\d\d\. Ask the transport coordinator or the school office to change it too\./);
    await tap("#fixture-reschedule-save");
    await shows("whom to tell, once it is saved", /Saved\. The bus is still booked to leave at \d\d:\d\d\. Tell the transport coordinator or the school office: they change it\./);
    ok("director: ...and no button he could not use", !(await tid(page, "bus-after-move-open").count()) && (await startOf(NEXT)) === tuesday);
  });
  const wrongBus = async () => new RegExp(`The bus leaves at ${(await busOf(NEXT)).t}, after the match starts at ${tuesday}`);
  await job("manager", "is told Tuesday's bus leaves after the start", async () => { await shows("both times, and who can change it", new RegExp(`${(await wrongBus()).source}.*the transport coordinator or the office can change it`)); });
  await job("transport", "finds Tuesday's bus and changes it", async (page) => {
    const row = await wrongBus();
    await shows("both times on the first screen", row);
    await tap(row);
    const [{ box }] = await q(`select to_char((starts_at - interval '90 minutes') at time zone 'Africa/Johannesburg', 'YYYY-MM-DD"T"HH24:MI') box from match where id = $1`, [NEXT]);
    await busTo(NEXT, box);
    await home(page);
    ok("transport: and it no longer asks", await until(async () => !/after the match starts/.test(await text(page)), 6000), await text(page));
  });

  group("The match");
  await padTime();
  await job("scorer", "says the toss wrong, and puts it right", async (page) => {
    await tap("Start scoring");
    await tap("#toss-won-away"); await tap("#toss-decision-bat"); await tap("#toss-confirm");
    await shows("the wrong side is asked for its openers", /Nobody is listed for this side|names/i);
    await tap("#opening-back"); await tap("#opening-back-confirm");
    await tap("#toss-won-home"); await tap("#toss-decision-bat"); await tap("#toss-confirm");
    ok("scorer: the pad is ready", await padReady(page));
    ok("scorer: ...with Hilton batting", /HILTON COLLEGE 1XI · Innings 1 \| 0\.0.*T Bekker/i.test(await text(page)), await text(page));
  });
  await job("scorer", "sends a hurt batter off, not out", async (page) => {
    await tap("Resume scoring");
    await ball(page, 0, 4, 1); await ball(page, 0, 1, 2); await ball(page, 0, 0, 3);
    await tap("#pad-menu"); await tap("#pad-retire-hurt");
    await tap("#retire-pick-striker"); await tap("#retire-confirm");
    ok("scorer: the next batter comes in, and the pad is ready", await padReady(page));
    ok("he is retired hurt on the record, and it is no wicket", await until(async () => (await q(`select count(*)::int n from ball_event where match_id = $1 and kind like 'retire%'`, [M]))[0].n === 1), JSON.stringify(await balls()));
  });
  await job("coach", "says a boy is hurt", async () => {
    await tap(/^\s*Coach tab/); await tap("#hurt-open"); await choose("hurt-who", { label: "R Pillay" }); await tap("#hurt-save");
    await shows("his parents and the medical staff are told", /His parents have a message.*medical staff have him on their list/);
  });
  await job("parent", "finds that her son is hurt", async () => {
    await shows("it is at the top of Home, over the score", /R Pillay.*Can't be picked yet.*LIVE.*retired hurt/);
    await tap("Notices");
    await shows("the message says so", /Hurt, off the field/);
  });
  await job("office", "finds the boy who is hurt", async () => { await shows("he is on Today", /WHO IS OUT.*R Pillay \| can't be picked yet/); });
  await job("principal", "finds the boy who is hurt", async () => { await shows("he is on Today", /WHO IS OUT.*R Pillay \| can't be picked yet/); });
  await job("physio", "looks at him and records it", async () => {
    await shows("he is on Today", /WHO IS OUT.*R Pillay \| can't be picked yet/);
    await tap("Look at who came off hurt"); await tap("#hurt-look-record");
    await type("record-type", "Bruised hand"); await choose("record-severity", { label: "Minor" }); await tap("#next-review-plus-7"); await tap("#record-save");
    await shows("it is recorded", /Injury recorded\./);
    ok("the injury is on record, and came from his going off", (await q(`select ended_how from hurt_off where player_id = $1`, [PILLAY]))[0]?.ended_how === "injury");
  });
  await job("director", "reads who is out, and until when", async () => { await tap("#mnav-squad"); await tap("#home-squad-section-injuries"); await shows("the boy the physio looked at", /R Pillay.*RESTRICTED/); });
  await job("scorer", "takes back a wrong last ball after closing the innings", async (page) => {
    await tap("Resume scoring");
    await ball(page, 0, 6, 4); await ball(page, 0, 1, 5); await ball(page, 0, 6, 6);
    ok("scorer: the check sheet asks", await seen(page, "innings-review"));
    await tap("#review-confirm");
    await shows("the innings is closed, on two too many", /Kearsney College need \| 19/);
    // The umpire's four was keyed as a six.
    await tap(/^Undo: closing the innings/);
    await until(async () => (await tid(page, "innings-review").count()) || (await tid(page, "key-undo").count()));
    if (await tid(page, "innings-review").count()) await tap("#review-fix"); else await tap("#key-undo");
    ok("the six is taken back on the record", await until(async () => (await q(`select count(*)::int n from ball_event v join ball_event b on b.match_id = v.match_id and b.payload->>'id' = v.payload->>'target' where v.match_id = $1 and v.kind = 'void' and b.kind = 'ball' and b.value = 6`, [M]))[0].n === 1), await text(page));
    await padReady(page); await tap("#run-4");
    ok("scorer: the check sheet asks again", await seen(page, "innings-review"));
    ok("scorer: ...on 16", /\b16\b/.test(await tid(page, "review-score").innerText()), await text(page));
    await tap("#review-confirm");
    ok("the innings stands closed on 16", await until(async () => (await q(`select payload->'confirmed'->>'runs' r from ball_event where match_id = $1 and kind = 'innings_end' order by seq desc limit 1`, [M]))[0]?.r === "16"), await text(page));
  });
  await job("office", "reads the score put right", async () => { await shows("16, and nothing of 18", /Hilton College 1XI \|( batting \|)? 16\/0/); });

  group("The rest of the day");
  await job("director", "puts Tuesday's match on the public page", async () => {
    await tap(new RegExp("Open the Coach tab")); await details(); await tap("#publish-home-toggle");
    ok("it is published", await until(async () => (await q(`select count(*)::int n from fixture_publication where match_id = $1 and side = 'home' and published`, [NEXT]))[0].n === 1), await text(now.page));
    await shows("it says so, and how to take it down", /Withdraw/);
  });
  await job("parent", "raises a worry", async (page) => {
    await tap("#nav-safeguarding"); await tap(/^\s*Raise a concern\s*$/); await tap("#sg-about-child"); await tap("#sg-nature-bullying"); await tap("#sg-certainty-suspicion"); await tap("#sg-how-told");
    await type("sg-account", "An invented worry for the Saturday walk, about nobody."); await tap(/^Send to the DSO/);
    ok("parent: it went", await seen(page, "sg-reference"));
  });
  await job("dso", "takes it on herself", async (page) => {
    await tap("#nav-safeguarding"); await tap(/SG-/);
    await pick("sg-assign", PEOPLE.dso.name); await tap("Assign");
    ok("it is hers", await until(async () => (await q(`select assigned_to from safeguarding_concern order by raised_at desc limit 1`).catch(() => [{}]))[0]?.assigned_to === S.who.dso), await text(page));
  });
  await job("dso", "tells the principal what he needs to know", async (page) => {
    await tap("#nav-safeguarding"); await tap(/SG-/);
    const listed = () => page.locator("select#sg-share-with option").allInnerTexts();
    await until(async () => (await listed()).length > 5);
    const list = await listed();
    const pupils = (await q(`select u.name from app_user u where u.player_id is not null or u.role = 'player' or exists (select 1 from role_assignment a where a.person_id = u.id and a.role in ('player', 'selfaccess') and a.active)`)).map((r) => r.name);
    ok("dso: no pupil is on the list", pupils.length > 2 && !list.some((o) => pupils.some((n) => o.startsWith(`${n} ·`))), list.join(" | "));
    ok("...everybody on it is said to be something, the principal first and a coach with his side", list.slice(1).every((o) => / · [A-Z]/.test(o)) && / · Principal$/.test(list[1]) && list.includes("Bongani Hadebe · Coach, 1st XI"), list.join(" | "));
    ok("...and no parent, of a worry that names no child; how to tell one is said", !list.some((o) => / · (Parent|Guardian)/.test(o)) && /To tell a parent, phone or meet them, then add a "Parent contacted" note\./.test(await text(page)), await text(page));
    await pick("sg-share-with", `${PEOPLE.principal.name} · Principal`);
    await page.getByLabel("What kind of concern, and when").check(); now.taps++;
    const [{ d }] = await q(`select to_char(sa_today() + 7, 'YYYY-MM-DD') d`);
    await page.locator("input#sg-share-until").fill(d); await page.locator("input#sg-share-why").fill("He speaks to the family on Monday."); now.taps += 2;
    await shows("what will happen, before Share", /Helen Marais \(Principal\) is told now that you have shared something, and can read what kind of concern it is and when it happened, until the end of \w+day \d+ \w+\./);
    await tap(/^\s*Share\s*$/);
    await shows("who else knows", /Who else knows.*Helen Marais/);
  });
  await job("principal", "reads what the DSO shared with him", async (page) => {
    await tap("#nav-safeguarding");
    await shows("it is there, and until when", /Shared with you.*Keep it to yourself.*until/); await tap(/^\s*Shared \d/); await shows("of what kind", /Bullying/);
    const t = await text(page);
    ok("principal: the kind, and not the account nor who raised it", /Bullying/.test(t) && !/An invented worry/.test(t) && !/Anita Pillay/.test(t), t);
  });
  await job("dso", "closes it, and the principal's view ends", async (page) => {
    await tap("#nav-safeguarding"); await tap(/SG-/);
    await pick("sg-outcome", "The child is being supported"); await page.getByLabel("No", { exact: true }).check(); now.taps++;
    await page.getByLabel("Closing note").fill("Spoken to at home and at school. Nothing further."); now.taps++;
    await tap(/^\s*Close the concern/);
    if (await page.locator("button:visible", { hasText: /^\s*Yes, close/ }).count()) await tap(/^\s*Yes, close/);
    await shows("it is closed", /Closed/);
  });
  await job("principal", "finds the share over once it is closed", async () => { await tap("#nav-safeguarding"); await shows("his own page, and nothing shared", /What you have raised/); ok("principal: nothing is shared with him now", !/Shared with you/.test(await text(now.page)), await text(now.page)); });
  await job("principal", "checks an adult's clearance is chased", async () => {
    await tap("Check the clearance register");
    await shows("who is missing what, by name", /Clearance register.*TO CHASE.*missing/);
  });
  await job("physio", "clears a boy who is fit again", async (page) => {
    await tap("Open the reviews due"); await tap(/^\s*K Dlamini/); await tap("Review this injury");
    await tid(page, "review-phase").selectOption({ label: "Cleared" }); now.taps++;
    await tap("#review-save"); if (await tid(page, "review-clear-yes").count()) await tap("#review-clear-yes");
    ok("he can be picked", await until(async () => (await q(`select bool_or(i.restricted) r from injury i join player p on p.id = i.player_id where p.full_name = 'K Dlamini'`))[0].r === false), await text(page));
  });
} catch (e) { threw = e; }
await finish(threw);
