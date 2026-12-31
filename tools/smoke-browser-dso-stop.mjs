#!/usr/bin/env node
/**
 * The safeguarding officer stops an adult's work, on the phones it happens on, at 390 (db/251;
 * docs/design/SAFEGUARDING_DSO.md §5). tools/smoke-dso-stop.mjs proves the routes; this is the people.
 *
 *   1. The officer, from signing in: the concern, who, what stops and what doesn't before she presses, and the state
 *      after. A press with no answer is never left open: she is told whether he was stopped, both ways.
 *   2. The scorer, mid-match: his next ball closes the pad to a plain page that says his scoring is safe, and the
 *      assistant coach takes the pad and scores on.
 *   3. The coach, with his side's names open: his next tap closes them, and a new sign-in says the same.
 *   4. The team manager who is also a mother: she is told, carries on, and has her son's page and nothing of the school's.
 *   5. The office and the principal read "Suspended by the DSO since"; the fixture asks for a scorer, the director of
 *      sport finds one, and nobody else's screen says a word.
 *   6. A driver who has left with the boys: the officer is told before she presses, whoever runs transport rings him and
 *      marks the bus in, and then it has nobody down to drive it.
 *   7. Lifted, with a note: the coach's page opens again. The province's officer has every stop on one list.
 *
 *   pnpm build && node tools/smoke-browser-dso-stop.mjs      SATURDAY_SHOTS=<dir> for pictures
 */
import { join } from "node:path";
import { BASE, BEKKER, HIL, balls, begin, choose, finish, group, job, legal, now, ok, onPurpose, padReady, padTime, q, seen, shows, tap, text, tid, type, until } from "./saturday-kit.mjs";
import { afterReads } from "./walk-wait.mjs";

const SHOTS = process.env.SATURDAY_SHOTS;
/** 390 in the dark and 320 in the light, of what is on the screen. */
const shot = async (page, name, at = null) => {
  if (!SHOTS) return;
  for (const [tag, w, h, theme] of [["390-dark", 390, 844, "dark"], ["320-light", 320, 640, "light"]]) {
    await page.setViewportSize({ width: w, height: h }); await page.emulateMedia({ colorScheme: theme }); await page.waitForTimeout(350);
    if (at) await tid(page, at).first().evaluate((e) => e.scrollIntoView({ block: "start" })).catch(() => {});
    await page.screenshot({ path: join(SHOTS, `${name}-${tag}.png`), fullPage: !at });
    if (at) await tid(page, at).first().screenshot({ path: join(SHOTS, `${name}-whole-${tag}.png`) }).catch(() => {});
  }
  await page.setViewportSize({ width: 390, height: 844 }); await page.emulateMedia({ colorScheme: null });
};
/** 12px or more, 44px where it is pressed, and no sideways scroll at 320, on one part. */
const floors = async (page, id) => {
  await page.setViewportSize({ width: 320, height: 640 }); await page.waitForTimeout(200);
  const bad = await tid(page, id).first().evaluate((el) => [
    ...[...el.querySelectorAll("*")].filter((x) => [...x.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(x).fontSize) < 12).map((x) => `small: ${x.textContent.slice(0, 30)}`),
    ...[...el.querySelectorAll("button, select, textarea, a[href]")].filter((x) => x.getBoundingClientRect().height && x.getBoundingClientRect().height < 43.9).map((x) => `short: ${x.textContent.slice(0, 30)}`),
    ...(document.documentElement.scrollWidth > window.innerWidth + 1 ? ["sideways"] : [])]);
  await page.setViewportSize({ width: 390, height: 844 });
  return bad;
};
/** What nobody outside the officer's own screen may read. */
const WHY = /concern|safeguarding record|bully|told me|allegat|ZEBRA/i;
const call = (path, token, body) => fetch(`${BASE}${path}`, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) }).then((r) => r.json());
const all = (page) => page.evaluate(() => document.body.innerText.replace(/\s*\n\s*/g, " | "));
/** A tap on the page itself, as a thumb makes: nothing is chosen by it. App asks again as he acts, twenty seconds apart. */
const touch = async (page) => { await page.waitForTimeout(20_500); await page.locator("h1:visible, main:visible").first().click({ position: { x: 4, y: 4 } }); };

const NEXT = "77777777-0000-0000-0000-000000000002";   // 1XI v Michaelhouse, on Saturday
let threw;
try {
  const { M, who } = await begin();
  // The team manager's son is at the school.
  const mum = (await q(`insert into role_assignment (person_id, role, school_id) values ($1, 'guardian', $2) returning id`, [who.manager, HIL]))[0].id;
  await q(`insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at, consent_state, consent_version, consent_at)
    values ($1, $2, 'parent', 'verified', $3, now(), 'granted', 'popia-2026-01', now())`, [mum, BEKKER, who.office]);
  // He is down to score Saturday's match too.
  await q(`insert into match_official (match_id, school_id, duty, person_name, person_id) values ($1, $2, 'scorer', 'Ruan Botha', $3)`, [NEXT, HIL, who.scorer]);
  // The province has an officer; and a second match today has a bus that has left, driven by Themba Ngcobo.
  const union = (await q(`insert into school (code, name, kind, province) select 'WALKU', 'Walk Union', 'union', province from school where id = $1 returning id`, [HIL]))[0].id;
  const above = (await q(`insert into app_user (school_id, email, name, role) values ($1, 'saturday.above@example.invalid', 'Winnie Abrahams', 'dso') returning id`, [union]))[0].id;
  await q(`insert into role_assignment (person_id, role, school_id, valid_from) values ($1, 'dso', $2, sa_today() - 30)`, [above, union]);
  await q(`insert into staff (school_id, name, duty, email, phone) values ($1, 'Themba Ngcobo', 'driver', 'saturday.driver@example.invalid', '+27 82 555 0199')`, [HIL]);
  const TRIP = (await q(`insert into trip (match_id, school_id, driver_id, depart_at, departed_at, return_at) values ($1, $2, $3, now() - interval '20 minutes', now() - interval '20 minutes', now() + interval '4 hours') returning id`, [M, HIL, who.driver]))[0].id;
  const { token } = await call("/api/auth/dev-login", null, { email: "saturday.parent@example.invalid", deviceId: "device-walk-stop" });
  const ref = {};
  for (const p of ["scorer", "coach", "manager", "driver"]) ref[p] = (await call("/api/safeguarding/concerns", token, { schoolId: HIL, aboutKind: "adult", nature: ["bullying"], certainty: "suspicion", account: "ZEBRA is what I was told about it.", howLearned: "told", subjectPersonId: who[p] })).reference;
  ok("a concern about each", Object.values(ref).every(Boolean), JSON.stringify(ref));
  const stoppedNow = async (p) => (await q(`select count(*)::int n from safeguarding_suspension where person_id = $1 and lifted_at is null`, [who[p]]))[0].n;
  onPurpose.push(/^scorer: 403 POST /, /^scorer: 404 POST /);

  group("Saturday, before anything");
  await padTime();   // the pad opens 30 minutes before the match (db/253)
  await job("scorer", "starts scoring", async (page) => {
    await tap("Start scoring"); await seen(page, "toss-sheet"); await padReady(page);
    for (const k of ["run-4", "run-1"]) { const n = legal(await balls(), 0); await padReady(page); await tid(page, k).first().click({ timeout: 5000 }); await until(async () => legal(await balls(), 0) > n); }
    ok("two balls are with the server", legal(await balls(), 0) === 2);
  });
  await job("coach", "has his side's names open", async (page) => { await tap("Team"); await shows("the boys' names", /T Bekker/); });
  await job("manager", "has the school open", async (page) => { ok("manager: her page is the staff's", (await tid(page, "os-main").count()) === 1); });

  group("The officer, from signing in");
  const card = async (page, p) => {
    if (await tid(page, "sg-concern").count()) await tap(/Raise a concern|Safeguarding/);
    else await tap("#nav-safeguarding");
    await until(() => page.locator(`[data-reference="${ref[p]}"]`).count());
    await page.locator(`[data-reference="${ref[p]}"]`).click(); now.taps++;
    if (!(await seen(page, "sg-stop-card"))) throw new Error(`no card: ${await text(page)}`);
  };
  const NAME = { scorer: "Ruan Botha", coach: "Bongani Hadebe", manager: "Lindiwe Zuma" };
  await job("dso", "stops the scorer", async (page) => {
    await card(page, "scorer");
    ok("dso: the person named is chosen already", /Ruan Botha/.test(await tid(page, "sg-stop-open").innerText()));
    ok("dso: nobody under eighteen, and not herself, is on the list", !/Pillay|Bekker|Shezi/.test(await tid(page, "sg-stop-card").innerText()), await tid(page, "sg-stop-card").innerText());
    await shot(page, "1-the-card", "sg-stop-card");
    // Somebody the concern doesn't name: she reads that the province's officer is told.
    await choose("sg-stop-who", who.assistant); await tap("#sg-stop-open");
    await shows("the officer above is told of anybody else", /Winnie Abrahams, the DSO above the school, is told that Craig Venter was stopped and by whom, not why/);
    await tap("#sg-stop-not"); await choose("sg-stop-who", who.scorer);
    await tap("#sg-stop-open");
    await shows("what stops, from when", /Everything Ruan Botha does with children at .*, from the moment you press Stop/);
    await shows("the match he was to score needs somebody", /2 match or first aid duties still to come need somebody else/);
    await shows("what doesn't, and that nobody is told why", /What doesn't.*Anything they do at another school.*Nobody is told why/);
    ok("dso: a man with no child here is not told he keeps one", !/own child/.test(await tid(page, "sg-stop-ask").innerText()));
    ok("dso: nothing has happened yet", (await stoppedNow("scorer")) === 0);
    ok("dso: right at 320", !(await floors(page, "sg-stop-card")).length, (await floors(page, "sg-stop-card")).join("; "));
    await shot(page, "2-before-the-press", "sg-stop-ask");
    await tap("#sg-stop-go");
    await shows("the state after, since when and by whom", /Ruan Botha is stopped at .*Ruan Botha is stopped.*Since .* · set by Thandi Shezi/);
    ok("dso: and it is so", (await stoppedNow("scorer")) === 1);
    ok("dso: it is on the concern's own record", await until(async () => /Work stopped · Thandi Shezi/.test(await tid(page, "sg-notes").innerText())), await tid(page, "sg-notes").innerText());
    await shot(page, "3-stopped", "sg-stop-card");
  });
  await job("dso", "stops the coach with no answer coming back", async (page) => {
    // Sent, made, and the answer lost on the way.
    await page.route(/\/concerns\/[^/]+\/stops$/, async (r) => { if (r.request().method() !== "POST") return r.fallback(); await r.fetch(); await r.abort(); });
    await card(page, "coach"); await tap("#sg-stop-open"); await tap("#sg-stop-go");
    ok("dso: while it isn't known, she is told it is being asked", await until(async () => /Checking whether Bongani Hadebe was stopped|is stopped at/.test(await tid(page, "sg-stop-card").innerText())));
    await shows("then that he was stopped", /Bongani Hadebe is stopped at/);
    ok("dso: and he was", (await stoppedNow("coach")) === 1);
    await page.unroute(/\/concerns\/[^/]+\/stops$/);
  });
  await job("dso", "stops the manager, whose first press never left the phone", async (page) => {
    await page.route(/\/concerns\/[^/]+\/stops$/, (r) => (r.request().method() === "POST" ? r.abort() : r.fallback()));
    await card(page, "manager"); await tap("#sg-stop-open");
    await shows("she keeps her own child's page", /What doesn't.*Their own child's page, as a parent/);
    await tap("#sg-stop-go");
    ok("dso: told plainly that she is not stopped", await until(async () => /Lindiwe Zuma is not stopped\. Press Stop again/.test(await tid(page, "sg-stop-card").innerText()), 20000), await tid(page, "sg-stop-card").innerText());
    ok("dso: and she isn't", (await stoppedNow("manager")) === 0);
    await shot(page, "4-not-stopped", "sg-stop-ask");
    await page.unroute(/\/concerns\/[^/]+\/stops$/);
    await tap("#sg-stop-go");
    await shows("pressed again, she is", /Lindiwe Zuma is stopped at/);
  });
  await job("dso", "stops a driver whose bus is on the road", async (page) => {
    await card(page, "driver"); await tap("#sg-stop-open");
    await shows("the bus he is driving, before the press", /Themba Ngcobo is driving a school bus now.*whoever runs transport can ring Themba Ngcobo and mark the bus in/);
    await shot(page, "16-a-bus-on-the-road", "sg-stop-ask");
    await tap("#sg-stop-go"); await shows("stopped", /Themba Ngcobo is stopped at/);
  });
  await job("transport", "rings the bus, and marks it in", async (page) => {
    await tap("Logistics");
    if (!(await seen(page, `trip-card-${M}`, 6000))) await tap("Transport");
    const ring = tid(page, `trip-ring-${TRIP}`);
    ok("transport: his number, to ring", await until(async () => (await ring.count()) && (await ring.getAttribute("href")) === "tel:+27825550199"), await text(page));
    ok("transport: never why", !WHY.test(await text(page)) && !/suspend|by the DSO/i.test(await text(page)));
    await shot(page, "17-transport-rings", `trip-card-${M}`);
    await tap("#trip-in-open"); await tap("#trip-in-yes");
    await shows("it is in, and nobody is down to drive it", /Nobody is down as its driver.*The bus is in/);
    ok("transport: his name is gone from it", await until(async () => !/Themba Ngcobo/.test(await tid(page, `trip-card-${M}`).innerText())), await tid(page, `trip-card-${M}`).innerText());
    await shot(page, "18-nobody-down", `trip-card-${M}`);
  });
  await job("dso", "reads who is stopped on her own page", async (page) => {
    await tap("#nav-safeguarding");
    await shows("all four, since when", /Stopped from working with children.*(is stopped.*){4}/);
    ok("dso: right at 320", !(await floors(page, "sg-stopped-now")).length, (await floors(page, "sg-stopped-now")).join("; "));
    await shot(page, "5-her-page", "sg-stopped-now");
  });

  group("The scorer, mid-match");
  const before = (await balls()).length;
  await job("scorer", "taps his next ball", async (page) => {
    await tid(page, "run-6").first().click({ timeout: 5000 }).catch(() => {});
    ok("scorer: the pad closes to a plain page", await seen(page, "work-stopped", 30000), await all(page));
    const t = await all(page);
    ok("scorer: his work here is suspended, by whom, and whom to speak to", /Your work at .* is suspended.*Designated Safeguarding Officer \(DSO\) suspended it on.*Speak to .*DSO/.test(t), t);
    ok("scorer: his scoring is safe, and said to be", /Your scoring is safe\. Every ball that reached the school is with the match/.test(t), t);
    ok("scorer: never why", !WHY.test(t), t.match(WHY)?.[0]);
    ok("scorer: right at 320", !(await floors(page, "work-stopped")).length, (await floors(page, "work-stopped")).join("; "));
    await shot(page, "6-the-scorer");
  }, { stay: true });
  ok("every ball he sent is kept, and nothing after", (await balls()).length === before, `${before} → ${(await balls()).length}`);
  await job("assistant", "takes the pad and scores on", async (page) => {
    await tap("Matches"); await tap("Resume scoring");
    await until(async () => (await tid(page, "sync-confirm-takeover").count()) || (await tid(page, "basic-pad").count()), 20000);
    await shot(page, "7-the-assistant");
    ok("assistant: nothing on the pad says who was stopped, or that anybody was", !/suspend|stopped by|DSO/i.test(await all(page)), await all(page));
    if (await tid(page, "sync-confirm-takeover").count()) await tap("#sync-confirm-takeover");
    await padReady(page); await tid(page, "run-2").first().click({ timeout: 5000 });
    ok("assistant: his ball is with the server", await until(async () => legal(await balls(), 0) === 3), await all(page));
    await shot(page, "7b-scoring-on");
  });

  group("The coach, with names on his screen");
  await job("coach", "taps his page", async (page) => {
    await touch(page);
    ok("coach: it closes", await seen(page, "work-stopped"), await all(page));
    const t = await all(page);
    ok("coach: no boy's name is left on it, and never why", !/Bekker|Pillay/.test(t) && !WHY.test(t), t);
    await shot(page, "8-the-coach");
    await tap("#work-stopped-again");
    ok("coach: checked, and told nothing has changed", await until(async () => /Nothing has changed yet/.test(await all(page))));
    // A new sign-in on the same phone: the page again, not "you have no school yet".
    await page.reload({ waitUntil: "networkidle" });
    if (!(await tid(page, "work-stopped").count())) {
      const start = page.locator("button:not([disabled])", { hasText: /Get Started|Log In/ }).first();
      if (await start.count()) await start.click().catch(() => {});
      await tid(page, "work-stopped").or(page.locator("#login-email")).first().waitFor({ timeout: 15000 });
      if (await page.locator("#login-email").count()) { await page.locator("#login-email").fill("saturday.coach@example.invalid"); await page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click(); }
    }
    ok("coach: signed in again, it says the same", await seen(page, "work-stopped", 20000) && !(await tid(page, "no-school-title").count()), await all(page));
  }, { stay: true });

  group("The team manager, who is a mother here");
  await job("manager", "is told, and carries on to her son", async (page) => {
    await touch(page);
    ok("manager: her work is suspended, and her child's page is hers", await seen(page, "work-stopped") && /What you still have \| Your own child's page, as before/.test(await all(page)), await all(page));
    await shot(page, "9-the-mother");
    await tap("#work-stopped-on");
    ok("manager: her son's page", await until(async () => /Bekker/.test(await all(page))), await all(page));
    ok("manager: and no other boy's", !/R Pillay|D Fourie/.test(await all(page)));
    await shot(page, "10-her-son");
  }, { stay: true });

  group("The school, which is told there is a gap and not why");
  const SINCE = /Suspended by the DSO since \d+ \w+ \d{4}/;
  const look = async (page) => {
    await tap("School"); await type("staff-find", "Hadebe"); await afterReads(page, 600);
    const card = await tid(page, "staff-card").first().innerText().catch(() => "no card");
    if (!(await tid(page, "people-search").count())) return { card, row: "" };
    await type("people-search", "Hadebe"); await afterReads(page, 600);
    return { card, row: await tid(page, "people-list").innerText() };
  };
  for (const p of ["principal", "office"]) await job(p, "reads his account", async (page) => {
    const { card, row } = await look(page);
    ok(`${p}: suspended by the DSO, and since when, in Staff and in Accounts`, SINCE.test(card) && SINCE.test(row), `${card} // ${row}`);
    ok(`${p}: never why, and no door to it`, !WHY.test(card + row), (card + row).match(WHY)?.[0]);
    if (p === "office") { await shot(page, "11-the-office-staff", "staff-card"); await shot(page, "12-the-office-accounts", "people-list"); }
  });
  await job("director", "finds somebody to score on Saturday", async (page) => {
    await shows("Saturday has no scorer", /Officials · No scorer on record/);
    await tap("Open the Coach tab");
    ok("director: no word of why, there or on Today", !/suspend|by the DSO/i.test(await all(page)) && !WHY.test(await text(page)));
    await shows("the coach's day says there is no scorer", /Scorers: none on record yet/);
    await tap("#mc-more"); await tap("#mc-tab-details");
    await tap("#match-officials-open");
    const listed = await tid(page, "match-officials-sheet").innerText().catch(() => text(page));
    ok("director: nobody is down to score", !/Ruan Botha/.test(listed.split("Who")[0]), listed);
    await choose("match-officials-duty", { label: "Scorer" }); await afterReads(page, 400);
    const options = await tid(page, "match-officials-who").evaluate((e) => [...e.options].map((o) => ({ label: o.label, value: o.value })));
    ok("director: he is not offered", !options.some((o) => /Ruan Botha/.test(o.label)), JSON.stringify(options));
    const other = options.find((o) => /Wessels/.test(o.label));
    await tid(page, "match-officials-who").selectOption(other?.value); await tap("#match-officials-add");
    ok("director: somebody else is down to score", await until(async () => (await q(`select count(*)::int n from match_official where match_id = $1 and duty = 'scorer' and person_name ~ 'Wessels'`, [NEXT]))[0].n === 1), await text(page));
    await shot(page, "13-somebody-else");
  });
  await job("assistant", "sees nothing of it", async (page) => {
    for (const where of ["Today", "Matches", "Team"]) { await tap(where); const t = await all(page); ok(`assistant: not a word on ${where}`, !/suspend|by the DSO/i.test(t) && !WHY.test(t.replace(/Raise a concern/g, "")), t.match(/.{60}(suspend|by the DSO|concern).{40}/i)?.[0]); }
  });

  group("Lifted");
  await job("dso", "lifts it for the coach, with a note", async (page) => {
    await card(page, "coach"); await tap("#sg-lift-open");
    await tap("#sg-lift");
    ok("dso: not without a note, and he is still stopped", /Bongani Hadebe is still stopped\. Write a note first/.test(await tid(page, "sg-stop-card").innerText()) && (await stoppedNow("coach")) === 1);
    await type("sg-lift-note", "Spoken to, and nothing was found.");
    await shot(page, "14-lifting", "sg-stop-card");
    await tap("#sg-lift");
    await shows("lifted, and he can work again", /The stop is lifted\. Bongani Hadebe can work at .* again\./);
    ok("dso: and it is so", (await stoppedNow("coach")) === 0);
    await shows("when it was, by whom, and her note", /was stopped from .* to .*Lifted by Thandi Shezi: Spoken to, and nothing was found/);
    await shot(page, "15-lifted", "sg-stop-card");
  });
  await job("above", "reads every stop at her schools", async (page) => {
    await tap("#nav-safeguarding");
    await shows("those that stand, and the one lifted with its note", /Stopped from working with children.*(is stopped.*){3}Lifted, at your schools.*Bongani Hadebe, .*Lifted by Thandi Shezi: Spoken to/);
    ok("above: never the concern", !/ZEBRA|bully/i.test(await tid(page, "sg-stopped-now").innerText()));
    ok("above: right at 320", !(await floors(page, "sg-stopped-now")).length, (await floors(page, "sg-stopped-now")).join("; "));
    await shot(page, "19-the-province", "sg-stopped-now");
  });
  await job("coach", "checks again, and has his side back", async (page) => {
    await tap("#work-stopped-again");
    ok("coach: his Today", await seen(page, "os-main"), await all(page));
    await tap("Team"); await shows("and his boys", /T Bekker/);
  }, { stay: true });
} catch (e) { threw = e; }
await finish(threw);
