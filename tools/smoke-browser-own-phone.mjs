#!/usr/bin/env node
/**
 * The owner's own phone, from the button that was refused to the thing being done, in one sitting, at 390
 * (views/phoneFirst.jsx). Chromium's virtual authenticator is his phone; nothing about it is written by SQL.
 *
 * He fills in a school and presses Add the school. His phone is not set up, so the way through opens there: what he needs
 * beside him is said first; he sets it up, types his secret (a wrong one, then one his phone was set up too early for,
 * then the right one), touches it, and is back on the button with everything he typed. Then the numbers on file: his
 * phone's fifteen minutes have run out, so it asks for the touch alone, and he is back on that button.
 *
 *   pnpm build && node tools/smoke-browser-own-phone.mjs      SATURDAY_SHOTS=<dir> for pictures
 */
import { createHash } from "node:crypto";
import { join } from "node:path";
import { walkKeys } from "./walk-keys.mjs";
import { port } from "./db-url.mjs";
const PAPER = "walk-not-a-key", AT = `http://localhost:${port(8877)}`;
Object.assign(process.env, walkKeys(), { WALK_HOST: "localhost", SECOND_STEP_RP_ID: "localhost", SECOND_STEP_ORIGINS: AT, OWNER_KEY_SECRET_HASH: createHash("sha256").update(PAPER).digest("hex") });
const { HIL, begin, choose, finish, group, job, ok, onPurpose, q, seen, shows, tap, text, tid, type, until } = await import("./saturday-kit.mjs");

const SHOTS = process.env.SATURDAY_SHOTS;
/** 390 in the dark and 320 in the light, of what is on the screen. */
const shot = async (page, name) => {
  if (!SHOTS) return;
  for (const [tag, w, h, scheme] of [["390-dark", 390, 844, "dark"], ["320-light", 320, 640, "light"]]) {
    await page.setViewportSize({ width: w, height: h }); await page.emulateMedia({ colorScheme: scheme }); await page.waitForTimeout(350);
    await page.locator('[data-testid="accept-first"], [data-testid="seal-numbers-first"], [data-testid="phone-ready"]').first().evaluate((e) => e.scrollIntoView({ block: "center" })).catch(() => {});
    await page.screenshot({ path: join(SHOTS, `${name}-${tag}.png`) });
  }
  await page.setViewportSize({ width: 390, height: 844 }); await page.emulateMedia({ colorScheme: null });
};
const focused = (page) => page.evaluate(() => document.activeElement?.getAttribute("data-testid"));
const at = (page, id, n) => until(async () => (await tid(page, id).getAttribute("data-at").catch(() => "")) === String(n));
/** Text at 12px or more and no sideways scroll, on the path. */
const floors = (page, id) => tid(page, id).evaluate((el) => [
  ...[...el.querySelectorAll("*")].filter((x) => !x.closest(".sr-only") && [...x.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(x).fontSize) < 12).map((x) => x.textContent.slice(0, 20)),
  ...(document.documentElement.scrollWidth > window.innerWidth + 1 ? ["sideways"] : []), ...(/passkey|credential|webauthn|2fa/i.test(el.textContent) ? ["a technical word"] : [])]);

let threw = null;
try {
  await begin();
  // One owner, so nobody else can confirm him; a school asked for; and a number written before there were keys.
  await q(`update role_assignment set active = false where role = 'superadmin'`);
  const [own] = await q(`insert into app_user (school_id, email, name, role) values ($1, 'saturday.owner@example.invalid', 'Zanele Khumalo', 'superadmin') returning id`, [HIL]);
  await q(`insert into role_assignment (person_id, role, school_id) values ($1, 'superadmin', null)`, [own.id]);
  const [ask] = await q(`insert into school_add_request (person_id, school_name, town, job) values ((select id from app_user where email = 'saturday.families@example.invalid'), 'Northfield Boys High', 'Howick', 'sport') returning id`);
  const plain = async () => (await q(`select count(*)::int n from player p where p.id_number is not null and not exists (select 1 from player_identity_number n where n.player_id = p.id)`))[0].n;
  if (!(await plain())) await q(`update player set id_number = '1003025000085' where id = (select id from player where school_id = $1 and id_number is null order by id limit 1)`, [HIL]);
  const keys = async () => (await q(`select k.waiting, k.made_session is not null as mine from second_step_key k where k.person_id = $1 and k.ended_at is null`, [own.id]));
  onPurpose.push(/owner: 403 POST \/api\/(school-requests\/[^/]+\/accept|platform\/identity-numbers\/seal)/, /owner: (403|409) POST \/api\/second-step\/owner-confirm/);

  group("From Add the school, to the school added");
  await job("owner", "sets up his phone where he was stopped, and goes on", async (page) => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("WebAuthn.enable", { enableUI: false });
    await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
    if (!(await seen(page, "school-requests-panel", 6000))) await tap(/Platform/);
    await tap(`#school-request-add-${ask.id}`);
    await type("accept-name", "Northfield Boys' High"); await choose("accept-province", "KwaZulu-Natal"); await type("accept-number", "033 555 0142");
    await tid(page, "accept-phoned").check(); await type("accept-office-name", "Lerato Molefe"); await type("accept-office-email", "first.office@northfield.example.invalid");
    await tap("#accept-send");
    await shows("he is told why, and that the way is here", /Set up and confirm your own phone first, here\. Nothing was added/);
    ok("owner: the way through opens under the button", await at(page, "accept-first", 0), await text(page));
    await shows("what he needs beside him is said before he starts, and that it is one sitting", /Have the paper with your phone's secret beside you before you start.*Do it in one sitting.*You come back to Add the school, and what you typed stays/);
    ok("owner: 12px, plain words, no sideways scroll", !(await floors(page, "accept-first")).length, (await floors(page, "accept-first")).join("; "));
    await shot(page, "1-set-up");
    await tap("#accept-first-set-up");
    ok("owner: set up, and the next step is to confirm it", await at(page, "accept-first", 1) && (await keys())[0]?.waiting === true, await text(page));
    await shot(page, "2-confirm");
    await type("owner-secret-box", "walk-wrong"); await tap("#owner-secret-go"); await shows("a wrong secret, in words", /That is not the secret/);
    // As if he had set it up, and signed in again since: the server refuses the secret for it, and it is said why.
    await q(`update second_step_key set made_session = null where person_id = $1`, [own.id]);
    await type("owner-secret-box", PAPER); await tap("#owner-secret-go");
    ok("owner: a phone set up in an earlier sign-in is set up again here, and he is told why", await at(page, "accept-first", 0) && /same sign-in.*The secret was not used/s.test(await tid(page, "accept-first-again").innerText()), await text(page));
    await shot(page, "3-set-up-again");
    await tap("#accept-first-set-up"); await at(page, "accept-first", 1);
    await type("owner-secret-box", PAPER); await tap("#owner-secret-go");
    ok("owner: confirmed, and the last step is to touch it", await at(page, "accept-first", 2) && (await keys()).some((k) => !k.waiting), await text(page));
    await shot(page, "4-touch");
    await tap("#accept-first-ask");
    ok("owner: the way closes, and he is told to press it again", await until(async () => /Your phone is ready\. Now press Add the school again\./.test(await text(page))) && !(await tid(page, "accept-first").count()), await text(page));
    ok("owner: his finger is on the button he pressed", await until(async () => (await focused(page)) === "accept-send"), await focused(page));
    const kept = [await tid(page, "accept-name").inputValue(), await tid(page, "accept-province").inputValue(), await tid(page, "accept-number").inputValue(), String(await tid(page, "accept-phoned").isChecked()), await tid(page, "accept-office-name").inputValue(), await tid(page, "accept-office-email").inputValue()].join("|");
    ok("owner: everything he typed is still there", kept === "Northfield Boys' High|KwaZulu-Natal|033 555 0142|true|Lerato Molefe|first.office@northfield.example.invalid", kept);
    await shot(page, "5-back");
    await tap("#accept-send");
    ok("owner: the school is added, and its code shown", await seen(page, "issued-code"), await text(page));
    await page.keyboard.press("Escape");
  });

  group("Fifteen minutes later, the numbers on file");
  await job("owner", "touches his phone alone, and locks them", async (page) => {
    await q(`update auth_session set step_at = null, step_by = null where user_id = $1`, [own.id]);
    if (!(await seen(page, "platform-part-seal-numbers", 6000))) await tap(/^\s*Platform/);
    await tap("#seal-numbers-go");
    ok("owner: only the touch is asked for, not the paper", await at(page, "seal-numbers-first", 2) && !(await tid(page, "owner-secret").count()), await text(page));
    await shot(page, "6-numbers");
    await tap("#seal-numbers-first-ask");
    ok("owner: back on the button", await until(async () => (await focused(page)) === "seal-numbers-go") && (await tid(page, "phone-ready").count()) === 1, await focused(page));
    await tap("#seal-numbers-go");
    ok("owner: they are locked", await seen(page, "seal-numbers-done") && (await plain()) === 0, await text(page));
  });
} catch (e) { threw = e; }
await finish(threw);
