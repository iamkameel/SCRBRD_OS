#!/usr/bin/env node
/**
 * A school somebody asked for becomes a school, on phones at 390 (db/241): the owner is offered it, is told to phone the
 * school first and on what number not, is shown one of much the same name, touches his own phone and gets the code; the
 * first office person signs in with it and lands on the first evening's list at a school with nothing in it, and nothing
 * public; a platform administrator may only decline.
 *
 *   pnpm build && node tools/smoke-browser-new-school.mjs      SATURDAY_SHOTS=<dir> for pictures
 */
import { randomUUID } from "node:crypto";
const { BASE, HIL, begin, choose, finish, group, job, ok, onPurpose, q, seen, shows, tap, text, tid, type, until, withCode } = await import("./saturday-kit.mjs");

let threw = null;
try {
  const S = await begin();
  const account = async (tag, name, role, school) => {
    const [u] = await q(`insert into app_user (school_id, email, name, role) values ($1, $2, $3, $4) returning id`, [school, `saturday.${tag}@example.invalid`, name, role ?? "coach"]);
    if (role) await q(`insert into role_assignment (person_id, role, school_id) values ($1, $2, null)`, [u.id, role]);
    return u.id;
  };
  const own = await account("owner", "Zanele Khumalo", "superadmin", null), asker = await account("asker", "Sizwe Mthembu", null, null);
  await account("platform", "Dana Fourie", "platformadmin", null);
  const [{ name: HERE }] = await q(`select name from school where id = $1`, [HIL]);
  const ask = async (name) => (await q(`insert into school_add_request (person_id, school_name, town, job) values ($1, $2, 'Howick', 'sport') returning id`, [asker, name]))[0].id;
  const one = await ask("Northfield Boys High"), two = await ask(`${HERE.split(" ")[0]} High School`), three = await ask("Verify Nowhere"), four = await ask("Verify Valley");
  const schools = async () => (await q(`select count(*)::int n from school`))[0].n, before = await schools();
  const EMAIL = "first.office@northfield.example.invalid";
  // Asked for on purpose, and refused in words on the sheet.
  onPurpose.push(/owner: (403|409) POST \/api\/school-requests\/[^/]+\/accept/);

  group("The platform administrator");
  await job("platform", "may decline one, and is told who adds", async (page) => {
    if (!(await seen(page, "school-requests-panel", 6000))) await tap(/Platform/);
    await shows("who adds a school", /Only the owner adds a school, once he has phoned it/);
    ok("platform: no way to add one", (await page.locator('[data-testid^="school-request-add-"]').count()) === 0 && (await tid(page, `school-request-decline-${three}`).count()) === 1);
    await tap(`#school-request-decline-${three}`); await shows("declined", /Declined\. The person will read/);
  });

  group("The owner");
  await job("owner", "phones the school, and adds it", async (page) => {
    if (!(await seen(page, "school-requests-panel", 6000))) await tap(/Platform/);
    await tap(`#school-request-add-${one}`);
    await shows("where the number must not come from", /Don't use one from the request or from the person who asked/);
    ok("owner: the number is his to type, and nothing is ticked", (await tid(page, "accept-number").inputValue()) === "" && !(await tid(page, "accept-phoned").isChecked()));
    await type("accept-name", "Northfield Boys' High");
    await tap("#accept-send"); await shows("what is missing", /Choose the school's province/);
    await choose("accept-province", "KwaZulu-Natal"); await type("accept-number", "033 555 0142"); await type("accept-office-name", "Lerato Molefe"); await type("accept-office-email", EMAIL);
    await tap("#accept-send"); await shows("not ticked", /Phone the school first, then tick that you have/);
    await tid(page, "accept-phoned").check();
    await tap("#accept-send"); await shows("no phone of his own confirmed", /Set up and confirm your own phone first/);
    const [k] = await q(`insert into second_step_key (person_id, credential_id, public_key, sign_counter, device_name) values ($1, $2, $3, 0, 'The walk''s phone') returning id`, [own, `school-${randomUUID()}`, Buffer.alloc(64, 7)]);
    await q(`insert into second_step_confirmation (key_id, role, school_id, confirmed_by) values ($1, 'superadmin', null, $2)`, [k.id, S.who.principal]);
    await tap("#accept-send"); await shows("touch it first", /Touch your own phone first/);
    ok("owner: nothing was made", (await schools()) === before);
    await q(`update auth_session set step_by = 'key', step_at = now() where user_id = $1`, [own]);
    await tap("#accept-send");
    ok("owner: the code, once", await seen(page, "issued-code"), await text(page));
    withCode.first = { email: EMAIL, code: (await tid(page, "issued-code").innerText()).trim() };
    await page.keyboard.press("Escape");
    ok("owner: it waits on his list until she signs in", await until(async () => /Northfield Boys' High.*Lerato Molefe.*Their code works until .*You rang 033 555 0142/s.test(await text(page))), await text(page));
  });
  await job("owner", "is shown a school of much the same name, and says it is the same", async (page) => {
    await tap(/^\s*Platform/);
    await tap(`#school-request-add-${two}`);
    await choose("accept-province", "KwaZulu-Natal"); await type("accept-number", "033 555 0143"); await tid(page, "accept-phoned").check(); await type("accept-office-name", "Some Body"); await type("accept-office-email", "some.body@example.invalid");
    await tap("#accept-send");
    ok("owner: the match, by name", await seen(page, "accept-here") && (await tid(page, "accept-here").innerText()).includes(HERE), await text(page));
    ok("owner: ...with both answers offered", (await tid(page, "accept-another").count()) === 1);
    await tap("#accept-same"); await shows("the person is told it is here", /Answered\. The person reads that/);
    ok("owner: no second school", (await schools()) === before + 1);
  });

  await job("owner", "is shown whose account an address is, before it runs a school", async (page) => {
    await tap(/^\s*Platform/); await tap(`#school-request-add-${four}`);
    await choose("accept-province", "KwaZulu-Natal"); await type("accept-number", "033 555 0144"); await tid(page, "accept-phoned").check(); await type("accept-office-name", "Lindiwe Cele"); await type("accept-office-email", "saturday.asker@example.invalid");
    await tap("#accept-send");
    await shows("the names differ, plainly", /The names differ\. You typed Lindiwe Cele\. The account is in the name Sizwe Mthembu/);
    ok("owner: nothing is made without his yes, and there is no other way on", (await schools()) === before + 1 && (await tid(page, "accept-send").count()) === 0);
    await type("accept-office-email", "lindiwe.cele@example.invalid"); ok("owner: another address, and the question goes", await until(async () => (await tid(page, "accept-whose").count()) === 0 && (await tid(page, "accept-send").count()) === 1));
    await type("accept-office-name", "Sizwe Mthembu"); await type("accept-office-email", "saturday.asker@example.invalid"); await tap("#accept-send"); await shows("the same name", /The account is in the name Sizwe Mthembu\. Is that the person/);
    await tap("#accept-yes-person"); ok("owner: his yes makes it", await seen(page, "issued-code") && (await schools()) === before + 2, await text(page));
    await page.keyboard.press("Escape");
    await shows("what is still owed, and what to do about a mistake", /No safeguarding officer is named yet.*Added by mistake\? End the person's role on People/);
  });
  await job("owner", "finds her on People, where a wrong address is put right", async (page) => {
    await tap(/^\s*School/); await tap(/^\s*People/);
    await type("people-search", "Lerato");
    ok("owner: her row, with the way to put her address right", await until(async () => /Lerato Molefe/.test(await tid(page, "people-list").innerText()) && (await page.locator('[data-testid="people-list"] [data-testid^="person-row-"]').count()) === 1), await tid(page, "people-list").innerText());
    ok("owner: ...correct it, or give a new code", /address|email/i.test(await tid(page, "people-list").innerText()) && (await page.locator('[data-testid^="issue-code-"]').count()) === 1, await tid(page, "people-list").innerText());
  });

  group("What was kept");
  const [made] = await q(`select s.id, s.kind, s.province, s.born_confirm_only, x.phone_number, x.phoned_by from school s join school_start x on x.school_id = s.id where s.name = $1`, ["Northfield Boys' High"]);
  ok("who phoned, and the number he typed", made?.phone_number === "033 555 0142" && made?.phoned_by === own && made?.kind === "school" && made?.born_confirm_only === true, JSON.stringify(made));
  ok("broadcast, scouting and the lift club off, nothing public", (await q(`select feature_enabled('broadcast', $1, null) or feature_enabled('scouting', $1, null) or feature_enabled('lift_club', $1, null) or public_school_listed($1) as on`, [made.id]))[0].on === false);

  // db/248: whoever asked hears back: one added, one declined, each once, and the one he was put in charge of says so.
  const told = await q(`select n.title, n.body, s.name as school from notification n left join school s on s.id = n.school_id where n.recipient_id = $1 order by n.published_at, n.title`, [asker]);
  const heard = (/** @type {RegExp} */ re) => told.filter((/** @type {any} */ n) => re.test(n.body)).length;
  ok("the person who asked is told of the one added, by its own name, once", told.some((/** @type {any} */ n) => n.title === "Your school is on SCRBRD" && n.school === "Northfield Boys' High" && /You asked for Northfield Boys' High, and it's here\. Find it under Join a school/.test(n.body)) && heard(/Northfield/) === 1, JSON.stringify(told));
  ok("...and of the one declined, never by whom", heard(/could not add Verify Nowhere this time/) === 1 && !told.some((/** @type {any} */ n) => /Dana|Fourie|Zanele/.test(n.body)));
  ok("...and that he is in the office of the one that named him", heard(/it's here, with you in its office/) === 1, JSON.stringify(told));
  await job("asker", "signs in, and reads it in Notices", async (page) => {
    await tid(page, "topbar-alerts").first().click({ timeout: 8000 });
    await shows("Notices", /Your school is on SCRBRD/);
  });

  group("Its first office person");
  await job("first", "signs in with the code, and is led through the first evening", async (page) => {
    ok("first: Today is hers, at an empty school", await until(async () => /List your staff.*Bring in your pupils.*Make your teams.*Add your first fixture/s.test(await text(page))), await text(page));
    ok("first: no other school's boy or fixture", !(await text(page)).includes(HERE));
    await tap(/Open the staff register/); await shows("the staff register", /staff list|staff register/i);
  });
  await job("first", "finds where pupils come in", async () => { await tap(/Open Import/); await shows("the import", /Import/); });
  await job("owner", "sees her gone from the list once she is in", async (page) => {
    await tap(/^\s*Platform/);
    ok("owner: nobody at that school is waited for", await until(async () => (await tid(page, "school-requests-none").count()) + (await tid(page, "school-requests-panel").count()) > 0) && (await tid(page, `school-start-${made.id}`).count()) === 0, await text(page));
    await tap("#platform-log-more");
    await shows("the control log keeps it", /A school's standing.*Northfield Boys' High.*Phoned the school on 033 555 0142/);
  });
  ok("signed out, the join list has it", (await fetch(`${BASE}/api/schools`).then((r) => r.json())).rows.some((s) => s.id === made.id));
} catch (e) { threw = e; }
await finish(threw);
