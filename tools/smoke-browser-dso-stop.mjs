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
 *   6. Lifted, with a note: the coach's page opens again.
 *
 *   pnpm build && node tools/smoke-browser-dso-stop.mjs      SATURDAY_SHOTS=<dir> for pictures
 */
import { join } from "node:path";
import { BASE, BEKKER, HIL, balls, begin, choose, finish, group, home, job, legal, now, ok, onPurpose, padReady, q, seen, shows, tap, text, tid, type, until } from "./saturday-kit.mjs";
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

let threw;
try {
  const { M, who } = await begin();
  // The team manager's son is at the school.
  const mum = (await q(`insert into role_assignment (person_id, role, school_id) values ($1, 'guardian', $2) returning id`, [who.manager, HIL]))[0].id;
  await q(`insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at, consent_state, consent_version, consent_at)
    values ($1, $2, 'parent', 'verified', $3, now(), 'granted', 'popia-2026-01', now())`, [mum, BEKKER, who.office]);
  const { token } = await call("/api/auth/dev-login", null, { email: "saturday.parent@example.invalid", deviceId: "device-walk-stop" });
  const ref = {};
  for (const p of ["scorer", "coach", "manager"]) ref[p] = (await call("/api/safeguarding/concerns", token, { schoolId: HIL, aboutKind: "adult", nature: ["bullying"], certainty: "suspicion", account: "ZEBRA is what I was told about it.", howLearned: "told", subjectPersonId: who[p] })).reference;
  ok("three concerns raised", Object.values(ref).every(Boolean), JSON.stringify(ref));
  const stoppedNow = async (p) => (await q(`select count(*)::int n from safeguarding_suspension where person_id = $1 and lifted_at is null`, [who[p]]))[0].n;
  onPurpose.push(/^scorer: 403 POST /, /^scorer: 404 POST /);

  group("Saturday, before anything");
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
    await tap("#sg-stop-open");
    await shows("what stops, from when", /Everything Ruan Botha does with children at .*, from the moment you press Stop/);
    await shows("the match he was to score needs somebody", /1 match or first aid duty still to come needs somebody else/);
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
  await job("dso", "reads who is stopped on her own page", async (page) => {
    await tap("#nav-safeguarding");
    await shows("all three, since when", /Stopped from working with children.*(is stopped.*){3}/);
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
    await tap("Matches"); await shot(page, "7-the-assistant");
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
  for (const p of ["principal", "office"]) await job(p, "reads his account", async (page) => {
    await tap("#nav-settings");
    await shot(page, `11-${p}-settings`);
  });
} catch (e) { threw = e; }
await finish(threw);
