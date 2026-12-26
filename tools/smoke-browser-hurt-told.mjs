#!/usr/bin/env node
/**
 * Kameel's answers of 26 Dec 2026 (db/235), on phones 390 wide, each from signing in and tapping only what is shown.
 *
 *   1. The assistant coach reads the groundsman's strips, as the coach does, and is offered nothing to change.
 *   2. He says that a boy of his side is hurt, and takes back his own mistake.
 *   3. The scorer retires a batter hurt: the coach's, the assistant's and the manager's phones each have one notice, and
 *      nobody else's; nothing is recorded; one tap opens "Hurt, off the field" with the boy already chosen.
 *   4. The scorer undoes it, and the notice is gone. He retires him after all; the assistant says he is hurt from the
 *      notice, and nobody is asked any longer.
 *
 * The captain's page, out from under More, and his Home's word that he may name the Player of the Match are in
 * smoke-browser-saturday, at the end of a whole match.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-hurt-told.mjs
 *   SATURDAY_SHOTS=<dir>   a picture at the end of every job
 */
import { HIL, OVAL, BEKKER, PILLAY, M, begin, finish, ok, group, q, tid, until, seen, text, tap, choose, shows, job, balls, legal, padReady } from "./saturday-kit.mjs";
import { afterReads } from "./walk-wait.mjs";

async function ball(page, r, n) {
  await padReady(page);
  await tap(`#run-${r}`);
  if (!(await until(async () => legal(await balls(), 0) === n))) throw new Error(`ball ${n} did not reach the server`);
}
/** Who has the notice standing, by role. */
const told = async () => (await q(`select distinct u.role from notification n join app_user u on u.id = n.recipient_id where n.subject_id = $1 and n.title = 'A batter came off hurt' and n.retracted_at is null order by 1`, [M])).map((r) => r.role).join();
const said = async () => (await q(`select count(*)::int n from hurt_off where match_id = $1 and ended_at is null`, [M]))[0].n;
const STAFF = "assistantcoach,coach,teammanager";
const retire = async (page) => {
  await padReady(page);
  await tap("#pad-menu"); await tap("#pad-retire-hurt"); await tap("#retire-pick-striker"); await tap("#retire-confirm");
  ok("scorer: the next batter comes in, and the pad is ready", await padReady(page));
};
/** To his notices from the first screen, as each finds them. */
const notices = async (page) => { await tap("#topbar-alerts"); await afterReads(page, 400); };

let threw = null;
try {
  const S = await begin();
  const james = (await q(`select id from player where full_name = 'James Whitfield' and school_id = $1`, [HIL]))[0].id;
  const side = [BEKKER, PILLAY, james, ...S.boys.slice(0, 8)];
  await q(`insert into match_squad (match_id, player_id, side, batting_no) select $1, p, 'home', n from unnest($2::uuid[]) with ordinality as t(p, n)`, [M, side]);
  await q(`insert into match_availability (match_id, player_id, school_id, status, declared_by, fixture_starts_at) select $1, p, $2, 'available', $3, starts_at from unnest($4::uuid[]) p, match where match.id = $1`, [M, HIL, S.who.coach, side]);
  await q(`insert into ground_strip (id, ground_id, kind, number, surface, state, state_since, rest_until, said_by, said_at) values
    (gen_random_uuid(), $1, 'strip', 1, 'turf', 'in_use', sa_today() - 5, null, $2, now()), (gen_random_uuid(), $1, 'strip', 2, 'turf', 'resting', sa_today() - 5, sa_today() + 9, $2, now())`, [OVAL, S.who.groundsman]);

  group("The strips");
  await job("assistant", "reads the groundsman's strips", async (page) => {
    await tap("#mnav-operate"); await tap(/^\s*Fields/); await tap(/Gordon Sherwood Oval/);
    ok("assistant: the square is drawn", await seen(page, "ground-strips"), await text(page));
    await shows("each strip and how it is", /THE STRIPS|The strips/);
    const card = await tid(page, "ground-strips").innerText();
    ok("assistant: ...not who said it, and nothing to change", !/Sipho|Add a strip|Which strip/i.test(card) && /resting/i.test(card), card);
  });

  group("His word");
  await job("assistant", "says a boy is hurt, and that it was a mistake", async (page) => {
    await tap(/^\s*Open the Coach tab/); await tap("#hurt-open"); await choose("hurt-who", { label: "James Whitfield" }); await tap("#hurt-save");
    await shows("it is recorded, and what happens next", /James Whitfield.*Off the field since.*medical staff have him on their list/);
    ok("it is his word", (await q(`select u.name from hurt_off h join app_user u on u.id = h.recorded_by where h.match_id = $1`, [M]))[0]?.name === "Craig Venter");
    await tap("#hurt-mistake"); await tap("#hurt-mistake-yes");
    ok("...and it is taken back", await until(async () => (await said()) === 0), await text(page));
  });

  group("Retired hurt");
  await job("scorer", "sends a batter off hurt", async (page) => {
    await tap("Start scoring"); await padReady(page);
    await ball(page, 4, 1); await ball(page, 1, 2); await ball(page, 0, 3);
    await retire(page);
    ok("the side's coach, assistant and manager are told, and nobody else", await until(async () => (await told()) === STAFF), await told());
    ok("nothing is recorded about him", (await said()) === 0);
  });
  await job("coach", "finds the notice, and one tap has the boy chosen", async (page) => {
    await notices(page);
    await shows("it says so", /A batter came off hurt/);
    await tap("#notice-say-hurt");
    ok("coach: the form is open on him", await until(async () => (await tid(page, "hurt-who").count()) && (await tid(page, "hurt-who").inputValue()) === PILLAY), await text(page));
    ok("coach: ...at the time he came off", /^\d\d:\d\d$/.test(await tid(page, "hurt-time").inputValue()));
    ok("coach: ...and on the screen, not under it", await tid(page, "hurt-save").evaluate((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }));
    ok("opening it recorded nothing", (await said()) === 0);
  });
  await job("coach", "reads whom it is about", async (page) => {
    await notices(page); await tap("A batter came off hurt");
    await shows("his name, when, the match, and that nobody has been told", /R Pillay retired hurt at \d\d:\d\d\. 1XI v Kearsney College, .*Nothing has been recorded, and his parents haven't been told/);
  });
  await job("parent", "is not told by the pad", async (page) => { await tap("Notices"); ok("parent: no such notice", !/came off hurt/.test(await text(page)), await text(page)); });
  await job("scorer", "takes it back", async (page) => {
    await tap("Resume scoring");
    for (let i = 0; i < 4 && (await told()) !== ""; i++) {
      if (await tid(page, "key-undo").count() && !(await page.locator('[role="dialog"]').count())) await tap("#key-undo"); else await page.keyboard.press("Escape");
      await until(async () => (await told()) === "", 2500);
    }
    ok("nobody is asked any longer", (await told()) === "", await told());
  });
  for (const w of ["coach", "assistant", "manager"]) {
    await job(w, "finds the notice gone", async (page) => { await notices(page); ok(`${w}: it is not there`, !/came off hurt|was withdrawn/.test(await text(page)), await text(page)); });
  }
  await job("scorer", "sends him off after all, from a phone two hours slow", async (page) => {
    const SLOW = 2 * 3600e3;
    await page.route(/\/api\/matches\/[^/]+\/events$/, async (route) => {
      const b = route.request().method() === "POST" ? route.request().postDataJSON() : null;
      if (!b?.events) return route.continue();
      return route.continue({ postData: JSON.stringify({ ...b, sentAt: b.sentAt - SLOW, events: b.events.map((e) => ({ ...e, clientTs: e.clientTs - SLOW })) }) });
    });
    await tap("Resume scoring"); await retire(page);
    ok("the three are told again", await until(async () => (await told()) === STAFF), await told());
    ok("...of when it was by the server's clock", (await q(`select bool_and(body like '%hurt at ' || to_char(published_at at time zone 'Africa/Johannesburg', 'HH24:MI') || '.%' or body like '%hurt at ' || to_char(published_at at time zone 'Africa/Johannesburg' - interval '1 minute', 'HH24:MI') || '.%') y from notification where subject_id = $1 and title = 'A batter came off hurt' and retracted_at is null`, [M]))[0].y === true);
    await page.unroute(/\/api\/matches\/[^/]+\/events$/);
  });
  await job("assistant", "says he is hurt from the notice", async (page) => {
    await notices(page); await tap("#notice-say-hurt");
    ok("assistant: the form is open on him", await until(async () => (await tid(page, "hurt-who").count()) && (await tid(page, "hurt-who").inputValue()) === PILLAY), await text(page));
    await tap("#hurt-save");
    await shows("his parents and the medical staff are told", /His parents have a message.*medical staff have him on their list/);
    ok("one record, and nobody is asked any longer", (await said()) === 1 && (await told()) === "", await told());
  });
  await job("coach", "finds it said", async (page) => {
    await notices(page);
    ok("coach: the notice is gone", !/A batter came off hurt/.test(await text(page)), await text(page));
  });
  await job("physio", "finds the boy", async () => { await shows("he is on Today", /WHO IS OUT.*R Pillay \| can't be picked yet/); });
} catch (e) { threw = e; }
await finish(threw);
