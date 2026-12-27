#!/usr/bin/env node
/**
 * The sides a school fields, on phones at 390 (db/242): the office adds three at once and names a coach for one; an empty
 * side is offered where one is picked; a side something stands on is not retired, and says what does and where; an empty one is,
 * and is brought back; the director is asked for a coach where a fixture is coming; a coach sees the codes and no buttons;
 * and a boy put on a code that is not on the list goes on it, and the code joins by itself. Then at 320, in both themes, and with no signal.
 *
 *   pnpm build && node tools/smoke-browser-sides.mjs      SATURDAY_SHOTS=<dir> for pictures
 */
import { join } from "node:path";
const { BASE, HIL, begin, choose, finish, group, job, ok, onPurpose, q, seen, shows, tap, text, tid, type, until } = await import("./saturday-kit.mjs");

const record = async () => { await tap(/^\s*School/); await tap(/^\s*Record/); };
const listed = async (/** @type {string} */ code) => (await q(`select added_by, retired_at from school_side where school_id = $1 and team_code = $2`, [HIL, code]))[0] ?? null;
let threw = null;
try {
  const S = await begin();
  // Nobody is on these at the start.
  for (const c of ["U14B", "U14C", "U14D"]) await q(`delete from school_side where school_id = $1 and team_code = $2 and not exists (select 1 from player where school_id = $1 and team_code = $2)`, [HIL, c]);

  onPurpose.push(/office: 409 POST \/api\/schools\/[^/]+\/sides\/retire \{"error":"side_in_use"/);

  group("The office");
  await job("office", "adds three sides at once", async (page) => {
    await record();
    ok("office: its sides, by age", await seen(page, "school-sides") && await until(async () => /Open sides.*1st XI.*Coach: Bongani Hadebe/s.test(await text(page))), await text(page));
    await tap("#sides-add"); await tap("#sides-add-go"); await shows("nothing ticked, said", /Tick a side first/);
    await choose("sides-group", "U14");
    for (const c of ["U14B", "U14C", "U14D"]) await tid(page, `sides-tick-${c}`).locator("input").check();
    ok("office: U17 to U19 are not offered", !/U1[789]/.test(await tid(page, "sides-group").innerText()));
    await tap(/^Add 3 sides/);
    await shows("they are on the list, with nobody yet", /U14B, U14C, U14D are on the list.*U14B\s*\|?\s*No boys yet\. No coach yet/);
    ok("office: kept, and by whom", (await listed("U14B"))?.added_by === S.who.office && (await listed("U14D"))?.added_by === S.who.office);
  });
  await job("office", "names a coach for one, from its own row", async (page) => {
    await record(); await tap("#side-coach-U14B");
    ok("office: the side is chosen already", await until(async () => (await tid(page, "enrol-team").inputValue().catch(() => "")) === "U14B"));
    const offered = await tid(page, "enrol-team").locator("option").allInnerTexts();
    ok("office: a side with no boys is offered among its own, and one not listed still is, as new", offered.includes("U14C") && offered.includes("U12A (not on your list yet)"), offered.join());
    await type("enrol-name", "Pieter Nel"); await type("enrol-email", "saturday.newcoach@example.invalid");
    await tap("#enrol-submit"); ok("office: a code to hand over", await seen(page, "issued-code"), await text(page));
    await page.keyboard.press("Escape");
    await shows("he coaches it", /U14B\s*\|?\s*No boys yet\. Coach: Pieter Nel/);
  });
  await job("office", "is told what stands on a side, and retires one nothing does", async (page) => {
    await record(); await tap("#side-more-1XI"); await tap("#side-retire-1XI");
    ok("office: the boys, the coach and the fixture, by name", await seen(page, "side-stands-1XI") && /can't be retired yet.*boys are in the 1st XI.*Bongani Hadebe is its .*coach.*It plays /s.test(await tid(page, "side-stands-1XI").innerText()), await text(page));
    ok("office: still on the list", (await listed("1XI"))?.retired_at === null);
    await tap("#side-more-U14D"); await tap("#side-retire-U14D"); await shows("retired", /U14D is retired\. Nothing it played has changed/);
    ok("office: off the list, and kept", (await listed("U14D"))?.retired_at !== null && (await tid(page, "side-U14D").count()) === 0);
    await tap(/^Retired: 1/); await tap("#side-back-U14D"); await shows("and back", /U14D is on the list/);
    await tap("#side-more-1XI"); await tap("#side-retire-1XI"); await tap(/^Open Team/); await shows("the way to the boys", /Squad|Sides/);
  });

  group("What worked before still does");
  const boy = (await q(`select id from player where school_id = $1 and team_code = '1XI' order by full_name desc limit 1`, [HIL]))[0].id;
  await q(`update player set team_code = 'U19B' where id = $1`, [boy]);
  ok("a boy put on a code nobody listed is on it, and it joins by itself", (await q(`select team_code from player where id = $1`, [boy]))[0].team_code === "U19B" && (await listed("U19B"))?.added_by === null);
  await q(`update player set team_code = '1XI' where id = $1`, [boy]);

  group("The director is asked, and a coach keeps no list");
  await q(`insert into match (school_id, team_code, opponent, starts_at, status, sport, format, overs, created_at) values ($1, 'U14C', 'Verify Visitors', now() + interval '3 days', 'scheduled', 'cricket', 'T20', 20, now() - interval '3 days')`, [HIL]);
  await q(`select asks_told_at((sa_today() + time '10:00') at time zone 'Africa/Johannesburg', false)`);
  await job("director", "is told a side that plays has no coach", async () => { await tap("#topbar-alerts"); await tap(/A side has no coach/); await shows("which school, when, and where to name one", /One side at .* plays on .*nobody coaches it on SCRBRD\. Open School, Record, Sides and name a coach/); });
  await job("director", "finds the list his to keep", async (page) => { await record(); ok("director: with the way to name one", await seen(page, "side-coach-U14C") && /Plays/.test(await tid(page, "side-U14C").innerText()), await text(page)); });
  await job("scorer", "has no list to change", async (page) => { ok("scorer: nothing to add or retire", (await tid(page, "sides-add").count()) === 0); });

  group("At 320, in both themes, and with no signal");
  await job("office", "reads it on a small phone", async (page) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await record(); await tap("#sides-add"); await choose("sides-group", "U14"); await tap("#side-more-1XI"); await tap("#side-retire-1XI"); await seen(page, "side-stands-1XI");
    for (const name of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme: /** @type {"light" | "dark"} */ (name), reducedMotion: "reduce" });
      const over = await tid(page, "school-sides").evaluate((e) => [document.documentElement.scrollWidth - innerWidth, e.scrollWidth - e.clientWidth, Math.min(...[...e.querySelectorAll("*")].filter((x) => x.childElementCount === 0 && x.textContent.trim()).map((x) => parseFloat(getComputedStyle(x).fontSize)))]);
      ok(`office: 320, ${name}: nothing runs off the side, nothing under 12px`, over[0] <= 0 && over[1] <= 0 && over[2] >= 12, over.join());
      if (process.env.SATURDAY_SHOTS) await tid(page, "school-sides").screenshot({ path: join(process.env.SATURDAY_SHOTS, `sides-${name}.png`) });
    }
    await page.context().setOffline(true);
    await tid(page, "sides-tick-U14E").locator("input").check(); await tap("#sides-add-go");
    await shows("no signal: said, and the list stays as it was last read", /SCRBRD can't be reached\. This is the list as it was last read.*Could not reach SCRBRD\. Nothing was changed.*1st XI/);
    await page.context().setOffline(false);
    ok("office: ...and nothing was added", (await listed("U14E")) === null);
  });
  ok("nobody signed in reads the list", (await fetch(`${BASE}/api/schools/${HIL}/sides`)).status === 401);
} catch (e) { threw = e; }
await finish(threw);
