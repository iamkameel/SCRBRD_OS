#!/usr/bin/env node
/**
 * Every role's Saturday, done on a phone. The role tour (smoke-browser-role-tour)
 * proves every screen opens; this proves each person can do the job the day asks
 * of them, from the first screen he lands on, tapping only what is on it.
 *
 * One fixture, one school, from the evening before to the result, in the order
 * the day runs: what one person does is what the next one finds. Every job ends
 * on its outcome (the record, or the next person's screen), never on a page that
 * opened. The taps each job took are printed at the end.
 *
 * Boarding house staff have no sign-in of their own (BOARDING_HOUSE.md slice 1),
 * so their Saturday is the day sheet the office prints them.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-saturday.mjs
 *   SATURDAY_SHOTS=<dir>   a picture at the end of every job
 */
import {
  OVAL, BEKKER, PILLAY, PEOPLE, M, now, begin, finish, ok, group, q, tid, until, seen, text, tap, choose,
  type, home, shows, job, balls, legal, padReady, padTime, innings, local, answerOf,
} from "./saturday-kit.mjs";
import { afterReads } from "./walk-wait.mjs";

let threw = null;
try {
  const S = await begin();

  group("The evening before");
  await job("parent", "says her son can play", async () => {
    await shows("the fixture, its time and its ground are the first thing", /NEXT FIXTURE.*Kearsney College.*Gordon Sherwood Oval/);
    await tap("Available");
    await shows("it says where the answer went", /Sent to the coach/);
    ok("the answer is on record", await until(async () => (await answerOf(PILLAY)) === "available"));
  });
  await job("captain", "says he can play", async () => { await tap("Available"); ok("his answer is on record", await until(async () => (await answerOf(BEKKER)) === "available")); });
  await job("pupil", "sees his mother has answered for him", async () => { await shows("who said it", /YOUR ANSWER.*Said by Anita Pillay/); });
  await job("manager", "chases the boys who have not answered", async (page) => {
    await tap(/Chase ›/);
    await shows("the boys are named, each with his answer to tap", /v Kearsney College.*NOT ANSWERED.*Available \| Doubtful \| Unavailable/);
    for (const b of S.boys.slice(0, 8)) await tap(`#availability-set-${b}-available`);
    ok("every one is on record", await until(async () => (await q(`select count(*)::int n from match_availability where match_id = $1 and status = 'available'`, [M]))[0].n === 10));
    await home(page);
    await shows("Today asks for what is left, by name", /have not answered|has not answered/);
  });
  await job("coach", "picks the side", async (page) => {
    await tap(/Pick the side ›/);
    ok("coach: one tap from Today is the picker itself", await seen(page, "pick-side-save"));
    for (let i = 0; i < 11; i++) { await page.locator('[data-testid^="pick-xi-"]:not([disabled])', { hasText: /^Pick$/ }).first().click({ timeout: 5000 }); now.taps++; }
    await choose("pick-captain", { label: "T Bekker" });
    await choose("pick-keeper", { label: "D Fourie" });
    await tap("#pick-side-save");
    await shows("the side is there to read", /11 named/);
    ok("eleven are on the sheet", (await q(`select count(*)::int n from match_squad where match_id = $1 and side = 'home'`, [M]))[0].n === 11);
  });
  await job("transport", "books the bus and names its driver", async () => {
    await tap("Transport ·");
    await shows("today's fixture is the first with no bus", /FIXTURES WITH NO BUS YET \| Hilton College 1XI v Kearsney College/);
    await tap(`#trip-open-${M}`);
    await choose("trip-vehicle", { index: 2 });
    await choose("trip-driver", { label: PEOPLE.driver.name });
    const [{ at }] = await q(`select least(now() + interval '1 hour', (sa_today() + time '23:58') at time zone 'Africa/Johannesburg') at`);
    await type("trip-departs", local(at));
    await type("trip-returns", local(new Date(at.getTime() + 7 * 3600e3)));
    await type("trip-pickup", "Main gate");
    await type("trip-seats", "14");
    await tap("Book this trip"); await tap("Yes, book it");
    await shows("the trip is on the page with its driver", /Booked\..*Themba Ngcobo/);
  });
  await job("groundsman", "says the ground is ready and what was done", async () => {
    await tap("Ready");
    await shows("his word is on the ground", /The ground is ready, said at/);
    await tap("Water");
    await shows("the work is on the log", /Watered/);
    ok("the word is on record", (await q(`select count(*)::int n from ground_word where ground_id = $1`, [OVAL]))[0].n >= 1);
  });
  await job("groundsman", "files the pitch report and says which strip", async (page) => {
    await tap("#gk-open-pitch-form");
    await tap("#gk-pitch-surface-hard"); await tap("#gk-pitch-pace-quick"); await tap("#gk-pitch-favours-seam"); await tap("#gk-pitch-coversOn-false");
    await tap("File pitch report");
    ok("the report is on record", await until(async () => (await q(`select count(*)::int n from match_pitch_report where match_id = $1`, [M]))[0].n === 1), await text(page));
    await tap("#gk-open-square"); await tap("#gk-strip-add"); await tap("#gk-strip-save"); await tap("#gk-strip-cancel");
    await tap("#gk-strip-which"); await tap("#gk-strip-pick-1");
    ok("the strip is on record for the match", await until(async () => (await q(`select count(*)::int n from match_strip where match_id = $1`, [M]))[0].n === 1), await text(page));
  });
  await job("physio", "looks at the boy due a review", async (page) => {
    await tap("Open the reviews due");
    await tap(/^\s*H Joubert.*Review due/s);
    await tap("Review this injury");
    ok("physio: the form is on the screen, not under it", await tid(page, "review-phase").evaluate((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight; }));
    await tap("+7"); await tap("Save review");
    ok("the review is on record", await until(async () => (await q(`select count(*)::int n from injury_review r join injury i on i.id = r.injury_id where i.player_id = $1`, [S.boys[8]]))[0].n === 1));
  });

  await job("office", "prints the boarding house's day sheet", async (page) => {
    await tap("School"); await tap("#home-staff-section-management"); await tap("#mgmt-tab-boarding");
    await tap("#sheet-show");
    await shows("the boy who boards, and the match he is at", /Founders.*R Pillay.*Kearsney/s);
    ok("office: ...on paper for the house", (await tid(page, "sheet-paper").count()) === 1);
  });
  await job("parent", "tells the DSO something is wrong", async (page) => {
    await tap("#nav-safeguarding"); await tap(/^\s*Raise a concern\s*$/); await tap("#sg-about-child");
    await shows("the kinds", /bullying/i);
    await tap("#sg-nature-bullying"); await tap("#sg-certainty-suspicion"); await tap("#sg-how-told");
    await type("sg-account", "An invented worry for the Saturday walk, about nobody.");
    await tap(/^Send to the DSO/);
    ok("parent: it says it went, with its number", await seen(page, "sg-reference"), await text(page));
  });
  await job("dso", "reads what came in and answers it", async (page) => {
    await tap("#nav-safeguarding");
    await shows("the inbox holds it", /SG-/);
    await tap(/SG-/);
    await shows("her account, word for word", /An invented worry for the Saturday walk/);
    await type("sg-note-body", "Phoned her at eight. Seeing the boy on Monday.");
    await tap(/^Add to the record$/);
    ok("the note is on record", await until(async () => (await q(`select count(*)::int n from safeguarding_concern_note where body like 'Phoned her%'`))[0].n === 1), await text(page));
  });

  group("The morning");
  await job("driver", "drives the bus there", async () => {
    await shows("where, when, from where and for whom", /Departure.*Kearsney College.*To Gordon Sherwood Oval.*Main gate/);
    await tap("Who is on the bus");
    await shows("who is on it, and whom to ring", /11 boys are on the team sheet.*\+27/);
    await tap("We've left");
    ok("the bus is on its way", await until(async () => (await q(`select departed_at from trip where match_id = $1`, [M]))[0]?.departed_at));
    await tap("We've arrived");
    ok("...and there", await until(async () => (await q(`select arrived_at from trip where match_id = $1`, [M]))[0]?.arrived_at));
  });
  await job("parent", "sees he is picked, and where the bus is", async () => { await shows("the side and the bus", /The bus has arrived.*named, batting \d+.*R Pillay · your child/); });
  await job("captain", "reads his side", async () => { await shows("his card", /CAPTAIN · HILTON COLLEGE 1XI.*11 named in the side/); await tap("Match day"); await shows("the side", /T Bekker/); });
  await job("assistant", "reads the side", async () => { await tap("Open the Coach tab"); await shows("the side", /11 named.*T Bekker/); });
  await job("umpire", "finds his match", async () => { await shows("where and when", /YOU ARE DOWN FOR.*Kearsney College.*Umpire\. .*Gordon Sherwood Oval/); await tap("Open the match"); await shows("the match", /Kearsney College/); });

  group("The match");
  await padTime();
  await job("scorer", "scores the match to its end", async (page) => {
    await tap("Start scoring");
    ok("scorer: the pad asks the toss", await seen(page, "toss-sheet"));
    await padReady(page);
    await innings(page, 0, [4, 1, 0, 6, 1, 2]);
    await page.locator("button:not([disabled])", { hasText: /Start 2nd Innings/ }).first().click({ timeout: 6000 });
    await innings(page, 1, [1, 0, 1, 0, 1, 0]);
    await shows("the match is over", /Match Complete/i);
    ok("every ball is with the server", await until(async () => legal(await balls(), 0) === 6 && legal(await balls(), 1) === 6));
  });

  group("The result");
  await job("coach", "confirms the match is finished", async (page) => {
    await shows("the board has stopped asking for runs", /won by 11 runs · provisional/);
    ok("coach: nobody is on strike in a match that is over", !/on strike|Need \d+ off/.test(await text(page)), await text(page));
    await tap("Confirm the result");
    await tap("Confirm the result");
    ok("the match is finished", await until(async () => (await q(`select status from match where id = $1`, [M]))[0].status === "complete"), await text(page));
  });
  await job("umpire", "confirms the result", async (page) => {
    await tap("Confirm the result");
    await tap("#mc-official-confirm"); await tap("#mc-official-confirm-go");
    ok("it is confirmed", await until(async () => (await q(`select count(*)::int n from match_result_confirmation where match_id = $1`, [M]))[0].n === 1), await text(page));
  });
  await job("director", "makes the result official", async (page) => {
    await shows("the result waits for him on Today", /NEEDS YOU.*Kearsney College/);
    await page.locator(`[data-testid^="needs-you-open-"][data-testid*="${M}"]`).first().click({ timeout: 5000 }); now.taps++; await afterReads(page, 500);
    await tap("#mc-official-acknowledge"); await tap("#mc-official-acknowledge-go");
    await shows("it says so", /Official/);
  });
  await job("captain", "names the Player of the Match", async (page) => {
    await shows("his Home says he may, and until when", /You may name the Player of the Match v Kearsney College.*You have until/);
    await tap("Name him");
    ok("captain: his page is in the strip, not under More", (await tid(page, "mc-tab-captain").getAttribute("aria-selected")) === "true" && (await page.locator('[data-testid^="mc-tab-"]:visible').evaluateAll((e) => e.map((x) => x.dataset.testid.slice(7)))).join() === "summary,captain,scorecard");
    await shows("the choice is his, and who decides", /Nominate one team-mate\. .* decides\./);
    await page.locator('[data-testid="mc-captain-potm-suggestions"] label').first().click(); now.taps++;
    await tap("#mc-captain-potm-nominate"); await tap("#mc-captain-potm-confirm-go");
    ok("his choice is on record", await until(async () => (await q(`select count(*)::int n from recognition_nomination where match_id = $1`, [M]))[0].n === 1), await text(page));
    await tap("Home"); ok("captain: ...and Home no longer says it", await until(async () => !(await tid(page, "captain-names").count())), await text(page));
  });
  await job("coach", "awards the Player of the Match", async (page) => {
    await shows("the captain's choice waits for him on Today", /Player of the Match to decide/);
    await page.locator('[data-testid^="needs-you-open-"]').first().click({ timeout: 5000 }); now.taps++; await afterReads(page, 500);
    await tap("#mc-potm-nomination-confirm"); await tap("#mc-potm-nomination-go");
    ok("the award is made", await until(async () => (await q(`select count(*)::int n from honour where match_id = $1 and withdrawn_at is null`, [M]))[0].n === 1), await text(page));
  });
  await job("parent", "reads the result", async () => { await shows("won, and the score", /Hilton College 1XI won by 11 runs/); });
  await job("principal", "reads the result", async () => { await shows("the result", /Hilton College 1XI won by 11 runs/); });
  await job("driver", "says when they are back", async (page) => {
    const [{ was }] = await q(`select return_at was from trip where match_id = $1`, [M]);
    await tap("#trip-return-open");
    await type("trip-return-at", local(new Date(was.getTime() + 30 * 60e3)));
    await tap("#trip-return-save"); await tap("#trip-return-yes");
    await shows("the families are told", /Saved\. The side's families are told\./);
    ok("the new time is on the trip", await until(async () => (await q(`select return_at > $2 later from trip where match_id = $1`, [M, was]))[0].later), await text(page));
  });
  await job("parent", "sees when to fetch him", async () => { const [{ t }] = await q(`select to_char(return_at at time zone 'Africa/Johannesburg', 'HH24:MI') t from trip where match_id = $1`, [M]); await tap("Notices"); await shows("the new time back", new RegExp(t)); });

} catch (e) { threw = e; }
await finish(threw);
