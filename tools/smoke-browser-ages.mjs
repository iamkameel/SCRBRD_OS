#!/usr/bin/env node
/**
 * The age rule on a phone at 390 (AGE_GROUPS_AND_TEAMS §7, slice 1; db/240): the office is asked about the boys over their
 * side's age group, sees the side suggested, and moves one; adding a boy she reads which sides he is too old for, and why;
 * the U14A's coach is told who moves up, is refused a boy a year too old in words, and takes him off; the scorer's pad says
 * nothing about any boy's age.
 *
 *   pnpm build && node tools/smoke-browser-ages.mjs      SATURDAY_SHOTS=<dir> for pictures
 */
import { seasonInHand } from "@scrbrd/policy/teams";
import { walkKeys } from "./walk-keys.mjs";
Object.assign(process.env, walkKeys());
const { HIL, begin, finish, ok, group, q, tid, until, seen, text, tap, shows, job, padReady, padTime, onPurpose } = await import("./saturday-kit.mjs");

const { season: Y, ahead } = seasonInHand();
const when = ahead ? "next year" : "this year", BORN = `${Y - 15}-06-14`;
const team = async (/** @type {string} */ id) => (await q(`select team_code from player where id = $1`, [id]))[0].team_code;
let threw = null;
try {
  const S = await begin();
  // A U14A: four boys of the year, and two a year older; each has a family that agreed.
  const [fam] = await q(`select a.id from role_assignment a join app_user u on u.id = a.person_id where u.email = 'saturday.families@example.invalid'`);
  const boy = async (/** @type {string} */ name, /** @type {string} */ born, /** @type {number} */ no) => {
    const [{ id }] = await q(`insert into player (school_id, team_code, full_name, squad_no, playing_role, born, created_at) values ($1, 'U14A', $2, $3, 'batter', $4, now() - interval '2 years') returning id`, [HIL, name, no, born]);
    await q(`insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at, consent_state, consent_version, consent_at) values ($1, $2, 'parent', 'verified', $3, now(), 'granted', 'popia-2026-01', now())`, [fam.id, id, S.who.office]);
    return id;
  };
  const fits = []; for (const [i, n] of ["K Adams", "R Bhengu", "T Cloete", "V Daya"].entries()) fits.push(await boy(n, `${Y - 14}-0${i + 2}-11`, 60 + i));
  const over = await boy("O Ellis", BORN, 70), moved = await boy("M Farouk", `${Y - 15}-09-02`, 71);
  const [c] = await q(`insert into app_user (school_id, email, name, role, teams) values ($1, 'saturday.u14@example.invalid', 'Pieter Nel', 'coach', '{U14A}') returning id`, [HIL]);
  await q(`insert into role_assignment (person_id, role, school_id, team_code) values ($1, 'coach', $2, 'U14A')`, [c.id, HIL]);
  const [m] = await q(`insert into match (school_id, team_code, opponent, starts_at, sport, format, overs, status) values ($1, 'U14A', 'Verify Ages XI', greatest(now() + interval '2 days', make_timestamptz($2, 1, 5, 9, 0, 0, 'Africa/Johannesburg')), 'cricket', 'T20', 20, 'scheduled') returning id`, [HIL, Y]);
  ok("the sweep asks", (await q(`select asks_told_at((sa_today() + time '08:00') at time zone 'Africa/Johannesburg', false) as n`))[0].n > 0);

  group("The office");
  await job("office", "is asked, sees who and the side suggested, and moves one", async (page) => {
    await tap("#ask-open-over_age");
    ok("office: one tap from Today is the Season list", await seen(page, "season-moves"), await text(page));
    await shows("which side, how many, and what they are", new RegExp(`2 boys in the U14A are U15 ${when} \\(${Y}\\)`));
    if (ahead) await shows("that it is about next year, and he may still play this December", /This is about next year\. This December each boy may still play as he does now\./);
    ok("office: nobody has been moved", await team(moved) === "U14A" && await team(over) === "U14A");
    await tap(/2 boys in the U14A/);
    ok("office: the side of his own group, the same letter, is suggested", await tid(page, `season-to-${moved}`).inputValue() === "U15A");
    await tap(`#season-move-${moved}`);
    await shows("he is moved", /M Farouk is in the U15A now/);
    ok("office: ...and only he", await team(moved) === "U15A" && await team(over) === "U14A");
    await shows("one is left", new RegExp(`1 boy in the U14A is U15 ${when}`));
  });
  await job("office", "adds a boy, and reads which sides he is too old for", async (page) => {
    await tap("#mnav-squad"); await tap("#squad-add");
    const form = page.locator('[role="dialog"]');
    await form.getByLabel("Full Name").fill("N Gcaba"); await form.getByLabel("Date of birth").fill(BORN);
    const side = form.getByLabel("Team");
    const options = await side.locator("option").allInnerTexts();
    ok("office: U14A, and why not", options.includes(ahead ? "U14A · too old next year: U15 from 1 January, though he may still play for it this December" : "U14A · too old: U15 this year"), options.join(" | "));
    // A side nobody is on yet says so (db/242), and says nothing of his age.
    const plain = (/** @type {string} */ c) => options.some((o) => o === c || o === `${c} (not on your list yet)`);
    ok("office: U15A, plain", plain("U15A") && plain("U16A"), options.join(" | "));
    await side.selectOption("U14A");
    ok("office: the same words under it when she picks it", await until(async () => (ahead ? /too old next year: U15 from 1 January, though he may still play for it this December\. You may still add him here, but no sheet of this side will take him from 1 January\./ : /too old: U15 this year/).test(await tid(page, "age-eligibility-note").innerText().catch(() => ""))));
    await side.selectOption("U15A");
    ok("office: ...and none under the U15A", await until(async () => !(await tid(page, "age-eligibility-note").count())));
    await form.locator("button", { hasText: /^Add a player$/ }).click();
    ok("office: he is in the U15A", await until(async () => (await q(`select team_code from player where full_name = 'N Gcaba'`))[0]?.team_code === "U15A"), await text(page));
  });

  group("The U14A's coach");
  await job("u14", "is told who moves up, and that the office moves him", async (page) => {
    await tap("#ask-open-moving_up");
    await shows("whom, and who does it", /The school office moves him/);
    ok("u14: O Ellis, by name", (await tid(page, `ask-boy-${over}`).count()) === 1 && (await tid(page, `ask-boy-${moved}`).count()) === 0, await text(page));
  });
  await job("u14", "is refused him on the sheet, in words, and takes him off", async (page) => {
    // As where the check has not come back: the server still decides at the save.
    onPurpose.push(/\/squad \{"error":"not_eligible","detail":"O Ellis is U15 for/);
    await page.route("**/squad/check", (r) => r.abort());
    await tap("Matches");
    await tap(`#mc-open-${m.id}`);
    if (!(await seen(page, "pick-side-open", 4000))) await tap(/^\s*Coach/);
    await tap("#pick-side-open");
    for (const b of [...fits, over]) await tap(`#pick-xi-${b}`);
    await tap("#pick-side-save");
    const note = async () => (await tid(page, `pick-note-${over}`).innerText().catch(() => ""));
    ok("u14: why, and the way to the office", await until(async () => (await note()).includes(`O Ellis is U15 for ${Y} and cannot play U14A. The school office can move him, or correct his date of birth.`) && /Nothing was saved/.test(await text(page))), `${await note()} ${await text(page)}`);
    await tap(`#pick-open-${over}`); await tap(`#pick-xi-${over}`);
    await tap("#pick-side-save");
    ok("u14: without him the side is saved", await until(async () => (await q(`select count(*)::int n from match_squad where match_id = $1 and not withdrawn`, [m.id]))[0].n === 4), await text(page));
  });

  group("The scorer");
  await q(`insert into match_squad (match_id, player_id, side, batting_no) select $1, p.id, 'home', row_number() over (order by p.squad_no)::int from player p where p.id = any($2)`, [S.M, S.boys.slice(0, 8)]);
  await padTime();   // the pad opens 30 minutes before the match (db/253)
  await job("scorer", "opens the pad: nothing on it is about a boy's age", async (page) => {
    await tap("Start scoring");
    ok("scorer: the pad is ready", await padReady(page), await text(page));
    ok("scorer: no age group and no birthday", !/\bU1[3-7]\b|too old|birth/i.test(await text(page)), await text(page));
  });
} catch (e) { threw = e; }
await finish(threw);
