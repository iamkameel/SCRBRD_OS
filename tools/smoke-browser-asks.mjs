#!/usr/bin/env node
/**
 * SCRBRD asks by itself, on a phone at 390 (db/238): a mother is asked for her son's number and told how to give it; the
 * office sees whom it is asked about, puts it right where the tap lands and the ask is gone; the physio's notice opens
 * Injuries and Today counts nothing medical; the director is told his own clearance has run out; the owner locks the
 * numbers on file once he has touched his phone.
 *
 *   pnpm build && node tools/smoke-browser-asks.mjs      SATURDAY_SHOTS=<dir> for pictures
 */
import { randomUUID } from "node:crypto";
import { walkKeys } from "./walk-keys.mjs";
Object.assign(process.env, walkKeys());
const { HIL, PILLAY, begin, finish, ok, group, q, tid, until, seen, text, tap, shows, job } = await import("./saturday-kit.mjs");

const sweep = async (/** @type {string} */ hour) => (await q(`select asks_told_at((sa_today() + $1::time) at time zone 'Africa/Johannesburg', true) as n`, [hour]))[0].n;
const card = (page, kind) => page.locator(`[data-testid="ask-row"][data-kind="${kind}"]`);
let threw = null;
try {
  const S = await begin();
  const lone = S.boys[8], [{ full_name: LONE }] = await q(`select full_name from player where id = $1`, [S.boys[8]]);
  await q(`insert into ask_clock (key, since, is_on) values ('identity_numbers', now() - interval '40 days', true) on conflict (key) do update set since = excluded.since, is_on = true`);
  await q(`update player set created_at = now() - interval '60 days' where id = any($1)`, [[lone, PILLAY]]);
  await q(`delete from player_identity_number where player_id = any($1)`, [[lone, PILLAY]]);
  // (as if there had never been one: a number taken off would start his thirty days again)
  await q(`with quiet as (select set_config('app.id_number_moving', 'on', true) as s) update player set id_number = null from quiet where id = any($1) and s = 'on'`, [[lone, PILLAY]]);
  await q(`delete from adult_clearance where person_id = $1`, [S.who.director]);
  await q(`insert into adult_clearance (person_id, school_id, kind, issued_on, expires_on, verified_by) values ($1, $2, 'child_protection', sa_today() - 300, sa_today() - 2, $3)`, [S.who.director, HIL, S.who.principal]);
  // A father of the lone boy's, whose link the office has ended; his number is still on the list.
  const [dad] = await q(`insert into app_user (school_id, email, name, role) values ($1, 'saturday.dad@example.invalid', 'G Joubert', 'guardian') returning id`, [HIL]);
  const [da] = await q(`insert into role_assignment (person_id, role, school_id) values ($1, 'guardian', $2) returning id`, [dad.id, HIL]);
  const [dl] = await q(`insert into assignment_subject (assignment_id, player_id, relationship, verification_state, valid_from, valid_until, verified_by, verified_at) values ($1, $2, 'parent', 'revoked', sa_today() - 90, sa_today() - 2, $3, now()) returning id`, [da.id, lone, S.who.office]);
  await q(`insert into guardian_link_ending (link_id, assignment_id, player_id, school_id, guardian_id, kind, reason, ended_by, ends_on, ended_at) values ($1, $2, $3, $4, $5, 'office', 'No longer at this home', $6, sa_today() - 2, now() - interval '2 days')
    on conflict (link_id) do update set ended_at = excluded.ended_at, ends_on = excluded.ends_on`, [dl.id, da.id, lone, HIL, dad.id, S.who.office]);
  await q(`insert into emergency_contact (player_id, school_id, priority, name, relationship, phone) values ($1, $2, 1, 'G Joubert', 'father', '0825550101')`, [lone, HIL]);
  // The owner, and a number written before there were keys.
  const [own] = await q(`insert into app_user (school_id, email, name, role) values ($1, 'saturday.owner@example.invalid', 'Zanele Khumalo', 'superadmin') returning id`, [HIL]);
  await q(`insert into role_assignment (person_id, role, school_id) values ($1, 'superadmin', null)`, [own.id]);
  const plain = async () => (await q(`select count(*)::int n from player p where p.id_number is not null and not exists (select 1 from player_identity_number n where n.player_id = p.id)`))[0].n;
  if (!(await plain())) await q(`update player set id_number = '1003025000085' where id = $1`, [S.boys[0]]);
  ok("the sweep has something to ask", (await sweep("08:00")) > 0);

  group("His mother");
  await job("parent", "is asked for his number, and told how to give it", async (page) => {
    ok("parent: it is on her to-do list", await seen(page, `todo-row-R11-${PILLAY}`) || (await tap(/more$/), await seen(page, `todo-row-R11-${PILLAY}`)), await text(page));
    await tap(`#todo-row-R11-${PILLAY}`);
    await shows("whose, by when, and what to do", /no ID or passport number for .*overdue since .*Give it to the school's office.*He plays either way/);
  });
  await job("parent", "reads the notice", async (page) => { await tap("Notices"); await shows("it names no child", /An identity number is overdue/); ok("parent: ...nor him", !/no identity number for R Pillay/.test(await text(page))); });

  group("The office");
  await job("office", "sees whom it is asked about, and puts it right", async (page) => {
    ok("office: SCRBRD is asking", await seen(page, "asks-mine"), await text(page));
    await tap("#ask-open-identity");
    if (await tid(page, "ask-all").count()) await tap("#ask-all");
    ok("office: the boy with nobody linked is there, and not the one whose mother is asked", (await tid(page, `ask-boy-${lone}`).count()) === 1 && (await tid(page, `ask-boy-${PILLAY}`).count()) === 0);
    await tap(`#ask-boy-${lone}`);
    ok("office: his profile opens", await until(async () => (await text(page)).includes(LONE)), await text(page));
  });
  await job("office", "records that the family has no number", async (page) => {
    await tap("#ask-open-identity");
    if (await tid(page, "ask-all").count()) await tap("#ask-all");
    await tap(`#ask-boy-${lone}`);
    if (!(await seen(page, "edit-number-none", 4000))) await tap(/Edit/);
    await tap("#edit-number-none");
    ok("office: it is recorded", await until(async () => (await q(`select 1 from player_identity_number where player_id = $1 and kind = 'none' and given_by = $2`, [lone, S.who.office])).length === 1), await text(page));
  });
  await job("office", "finds him gone from the list", async (page) => {
    if (await card(page, "identity").count()) { await tap("#ask-open-identity"); if (await tid(page, "ask-all").count()) await tap("#ask-all"); }
    ok("office: nobody asks for his number any longer", (await tid(page, `ask-boy-${lone}`).count()) === 0, await text(page));
  });
  await job("office", "checks whom to ring for him", async (page) => {
    await tap("#ask-open-contacts"); await tap(`#ask-boy-${lone}`);
    if (!(await seen(page, "contacts-asked", 4000))) await tap(/Edit/);
    ok("office: his list asks", await seen(page, "contacts-asked"), await text(page));
    await tap("#contacts-asked-right");
    ok("office: it is recorded, by whom", await until(async () => (await q(`select 1 from contact_check where player_id = $1 and by_id = $2`, [lone, S.who.office])).length === 1), await text(page));
  });

  group("The physio, and the director");
  await job("physio", "opens Injuries from the notice", async (page) => {
    ok("physio: nothing medical is counted on Today's list", !(await card(page, "review").count()) && !(await card(page, "hurt").count()));
    await tap("#topbar-alerts"); await tap(/An injury is due to be looked at|Injuries are due to be looked at/);
    ok("physio: it says how many, and names nobody", !/Joubert|Hamstring/.test(await text(page)));
    await tap(/^\s*Open Injuries/); await shows("the injuries", /Injur/);
  });
  await job("director", "is told his own clearance has run out", async (page) => {
    await tap("#ask-open-clearance_own");
    await shows("when, and that he can't record it himself", /Your clearance has run out.*Nobody records their own/);
    ok("director: ...and is not asked to record it", !(await q(`select 1 from ask_item i join ask_notice a on a.id = i.ask_id join adult_clearance c on c.id = i.item_id where a.kind = 'clearance_keep' and a.person_id = c.person_id`)).length);
  });

  group("The owner");
  await job("owner", "locks the numbers on file", async (page) => {
    if (!(await seen(page, "platform-part-seal-numbers", 6000))) await tap(/Platform/);
    ok("owner: how many are not locked", await seen(page, "platform-part-seal-numbers") && Number(await tid(page, "platform-part-seal-numbers").getAttribute("data-left")) === (await plain()), await text(page));
    const [k] = await q(`insert into second_step_key (person_id, credential_id, public_key, sign_counter, device_name) values ($1, $2, $3, 0, 'The walk''s phone') returning id`, [own.id, `asks-${randomUUID()}`, Buffer.alloc(64, 7)]);
    await q(`insert into second_step_confirmation (key_id, role, school_id, confirmed_by) values ($1, 'superadmin', null, $2)`, [k.id, S.who.principal]);
    await q(`update auth_session set step_by = 'key', step_at = now() where user_id = $1`, [own.id]);
    await tap("#seal-numbers-go");
    ok("owner: they are locked, and he sees a count", await seen(page, "seal-numbers-done") && /number(s are| is) locked/.test(await tid(page, "seal-numbers-done").innerText()) && !/\d{6}/.test(await tid(page, "seal-numbers-done").innerText()), await text(page));
    ok("none is left as typed", (await plain()) === 0);
  });

  group("Done, it stops");
  await sweep("09:00");
  ok("the notices of what is done are taken back", (await q(`select 1 from ask_notice a join notification n on n.id = a.notice_id where a.kind = 'contacts' and a.person_id = $1 and n.retracted_at is null`, [S.who.office])).length === 0);
} catch (e) { threw = e; }
await finish(threw);
