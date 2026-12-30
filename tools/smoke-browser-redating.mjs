#!/usr/bin/env node
/**
 * Re-dating a boy, slice 3 (db/190; docs/design/REDATING.md §5), from a
 * browser, against a real server and database: the screens and the words
 * each person reads after the school office corrects a date of birth.
 *
 *   1. THE CORRECTION SHEET (Squad → pupil → Edit profile): the office types
 *      a date and, before saving, reads what it will do, worked out by the
 *      database itself (player_born_correct_preview()): "This will end Walk
 *      Mother's link, open his own sign-in and take him off 1 team sheet."
 *      The preview writes nothing; the save does what it said, item for item.
 *      "After a correction" then offers "His limits follow the corrected
 *      date" on the held bowling limits.
 *   1c. THE OFFICE'S LIST, IN FULL WORDS (db/206): a boy of eighteen with a
 *      seat on a lift, his own sign-in and a yes to his public name, corrected
 *      to sixteen: which seat and until when, where the form is ticked, which
 *      yes fell. "Seen" takes a row off.
 *   2. HIS OWN GUARDIAN AT THE OFFICE reads "Another person in the office
 *      corrects your own child's record." and no form.
 *   3. THE FAMILY: his mother's card says the office corrected the date on his
 *      record, on the day, and never the dates.
 *   4. THE BOY: his Me says the same about himself; a boy whose own sign-in
 *      the correction closed reads "Your sign-in waits for a parent's yes."
 *   5. The floors: no text under 12px, nothing tapped under 44px, no sideways
 *      scroll, at 1366 and at 390, in both themes; no console errors.
 *
 * Every name is invented, with a suffix for this run.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-redating.mjs
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { boyAction, destLocator, openSettingsPart, openAbout } from "./walk-nav.mjs";
import { CORRECT_OWN_CHILD, LIMITS_FOLLOW, SIGNIN_WAITS, correctedWords, previewWords } from "../packages/policy/src/date-of-birth.mjs";

const WEB_PORT = port(5671);
const API_PORT = port(5672);
const API = `http://127.0.0.1:${API_PORT}`;
const HIL = "11111111-1111-1111-1111-111111111111";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };
const RUN = String(Date.now()).slice(-6);

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 400)}` : ""); } };
const group = (t) => console.log("\n" + t);

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-redating-secret", WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
  stdio: ["ignore", "pipe", "pipe"],
});
const apiErr = [];
apiProc.stderr.on("data", (d) => apiErr.push(d.toString()));

const web = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x").pathname;
  let body, type;
  try {
    const f = join("apps/web/dist", url === "/" ? "index.html" : url);
    body = await readFile(f);
    type = TYPES[extname(f)] ?? "application/octet-stream";
  } catch {
    body = await readFile("apps/web/dist/index.html");
    type = "text/html";
  }
  res.writeHead(200, { "content-type": type });
  res.end(body);
});
await new Promise((r) => web.listen(WEB_PORT, r));

const pool = new pg.Pool({ connectionString: ownerUrl() });
const q = async (t, p) => (await pool.query(t, p)).rows;
const browser = await chromium.launch({ ...launchOptions() });

const call = async (path, { method = "GET", token, body } = {}) => {
  const res = await fetch(API + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const login = async (email) => (await call("/api/auth/dev-login", { method: "POST", body: { email, deviceId: "device-redating-api" } })).body?.token;

/** A page at a size, in a theme ("daylight" | "floodlit" | null: the browser's). */
async function open({ width = 1366, height = 900, theme = null } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, ...(width < 500 ? { isMobile: true, hasTouch: true } : {}) });
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(`console.error: ${m.text()}`); });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  if (theme) await page.addInitScript(`try { localStorage.setItem("scrbrd:theme", ${JSON.stringify(theme)}); } catch {}`);
  await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
  return { ctx, page, errors };
}
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const inner = (page, id) => tid(page, id).first().innerText({ timeout: 4000 }).catch(() => "");
const wait = (page, id, ms = 8000) => tid(page, id).first().waitFor({ state: "visible", timeout: ms }).then(() => true, () => false);
const click = async (page, re, ms = 4000) => {
  const l = page.locator("button:not([disabled])", { hasText: re }).first();
  if (!(await l.count())) return false;
  try { await l.click({ timeout: ms }); } catch { return false; }
  await page.waitForTimeout(300);
  return true;
};
async function signIn(page, email, root = "os-main") {
  await click(page, /Get Started|Log In/, 5000);
  await page.waitForTimeout(500);
  await page.locator("#login-email").fill(email);
  await click(page, /^Sign In$/, 5000);
  await afterReads(page, 2200);
  return wait(page, root, 8000);
}
async function go(page, key) {
  const l = (await destLocator(page, key));
  if (!(await l.count())) {
    await tid(page, "mnav-more").click({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(400);
  }
  const m = (await l.count()) ? l : page.locator(`[data-testid="drawer-${key}"]`).first();
  if (!(await m.count())) return false;
  try { await m.click({ timeout: 6000 }); } catch { return false; }
  await afterReads(page, 1600);
  return true;
}
/** Text under 12px, controls under 44px and a sideways scroll, inside one block, as drawn. */
async function floors(page, root) {
  return page.$eval(`[data-testid="${root}"]`, (el) => {
    const small = [], tiny = [];
    for (const n of [el, ...el.querySelectorAll("*")]) {
      const cs = getComputedStyle(n);
      const own = [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
      if (own && cs.display !== "none" && parseFloat(cs.fontSize) < 12) small.push(`${n.tagName} ${cs.fontSize} "${n.textContent.trim().slice(0, 30)}"`);
      if (/^(BUTTON|SELECT|TEXTAREA)$/.test(n.tagName) || (n.tagName === "INPUT" && !["checkbox", "radio"].includes(n.type))) {
        const r = n.getBoundingClientRect();
        if (r.height && r.height < 43.5) tiny.push(`${n.tagName} ${Math.round(r.height)}px "${(n.textContent || n.id).trim().slice(0, 30)}"`);
      }
    }
    return { small, tiny, wide: document.documentElement.scrollWidth > window.innerWidth + 1 };
  }).catch(() => ({ small: ["(not drawn)"], tiny: [], wide: false }));
}
const keepsFloors = async (name, page, root) => {
  const f = await floors(page, root);
  ok(`${name} keeps the floors (12px, 44px, no sideways scroll)`, f.small.length === 0 && f.tiny.length === 0 && !f.wide,
     [...f.small, ...f.tiny, f.wide ? "wide" : ""].join(" · "));
};
/** Squad → his side → his row → Edit profile. */
async function openSheet(page, team, boy) {
  if (!(await go(page, "squad"))) return false;
  const side = tid(page, `squad-team-${team}`);
  if ((await side.count()) && (await side.getAttribute("aria-pressed")) !== "true") { await side.click(); await page.waitForTimeout(500); }
  await tid(page, `squad-open-${boy}`).click({ timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(600);
  await boyAction(page, "edit-profile").click({ timeout: 6000 }).catch(() => {});
  return wait(page, "edit-dob-correct");
}

const dayBack = async (years, months) => (await q(`select to_char(sa_today() - make_interval(years => $1, months => $2), 'YYYY-MM-DD') d`, [years, months]))[0].d;
/** A Hilton boy on a side with a date of birth, written as the owner. */
/** @param {string} [born] a SQL date in place of `years` and a half: the boy a sheet takes must be of its age group for the season (db/240). */
const boyAt = async (tag, team, years, born = "(sa_today() - make_interval(years => $4::int, months => 6))::date") => (await q(
  `insert into player (school_id, team_code, full_name, squad_no, playing_role, born)
   values ($1, $2, $3, 190, 'batter', ${born}) returning id`,
  [HIL, team, `Walk Redate ${tag} ${RUN}`, years]))[0].id;
/** His own account (his roster link), holding a player's role on his side, as the seed's pupils do. */
const accountOf = async (boy, tag) => {
  const [{ id, email, team }] = await q(
    `insert into app_user (school_id, email, name, role, player_id, teams)
     select $1, $2, $3, 'player', p.id, array[p.team_code] from player p where p.id = $4 returning id, email, teams[1] as team`,
    [HIL, `walk.redate.${tag}.${RUN}@example.invalid`, `Walk Redate ${tag} Own`, boy]);
  await q(`insert into role_assignment (person_id, role, school_id, team_code) values ($1, 'player', $2, $3)`, [id, HIL, team]);
  // His own record, through selfaccess and its self link (the seed's R Pillay's shape): his Me.
  const [{ id: self }] = await q(`insert into role_assignment (person_id, role, school_id) values ($1, 'selfaccess', $2) returning id`, [id, HIL]);
  await q(`insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at, created_by, valid_from)
           select $1, $2, 'self', 'verified', r.id, now(), r.id, sa_today() - 900 from app_user r where r.email = 'registrar@example.invalid'`, [self, boy]);
  return email;
};
/** A mother: a verified, agreed link. Her email and link. */
const motherOf = async (boy, tag, role = "guardian") => {
  const email = `walk.redate.mum.${tag}.${RUN}@example.invalid`;
  const [{ id: u }] = await q(`insert into app_user (school_id, email, name, role) values ($1, $2, $3, $4) returning id`,
                              [HIL, email, `Walk Mother ${tag}`, role]);
  if (role !== "guardian") {
    await q(`insert into role_assignment (person_id, role, school_id, valid_from) values ($1, $2, $3, sa_today() - 30)`, [u, role, HIL]);
  }
  const [{ id: asg }] = await q(`insert into role_assignment (person_id, role, school_id, valid_from) values ($1, 'guardian', $2, sa_today() - 900) returning id`, [u, HIL]);
  const [{ id: link }] = await q(
    `insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at,
                                     consent_state, consent_version, consent_at, created_by, valid_from)
     select $1, $2, 'parent', 'verified', r.id, now(), 'granted', 'popia-2026-01', now(), r.id, sa_today() - 900
       from app_user r where r.email = 'registrar@example.invalid' returning id`, [asg, boy]);
  return { email, id: u, link };
};

const all = [];
try {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`${API}/api/health`).then((x) => x.json()); if (r?.db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  const today = (await q(`select to_char(sa_today(), 'YYYY-MM-DD') d`))[0].d;
  const registrar = await login("registrar@example.invalid");

  // ══ The stage ═══════════════════════════════════════════════════════
  group("Set the stage: four boys, their mothers, a coming sheet, an office mother");
  // PREV: sixteen and a half, left school ten days ago, his own account, his
  // mother's link (ends on his 18th birthday), on a coming U16A sheet.
  const PREV = await boyAt("Prev", "U16A", 16, "make_date(age_group_season() - $4::int, 1, 2)");
  await accountOf(PREV, "prev");
  await motherOf(PREV, "Prev");
  await q(`update team_membership set joined_on = least(joined_on, sa_today() - 40), left_on = sa_today() - 10 where player_id = $1 and left_on is null`, [PREV]);
  await q(`select guardian_links_close_on_leaving($1, sa_today() - 10)`, [PREV]);
  const [{ id: FIX }] = await q(`insert into match (school_id, team_code, opponent, starts_at, format, overs, status)
                                 values ($1, 'U16A', $2, now() + interval '6 days', 'T20', 20, 'scheduled') returning id`, [HIL, `Walk Redate XI ${RUN}`]);
  await q(`insert into match_squad (match_id, player_id, side) values ($1, $2, 'home')`, [FIX, PREV]);
  // FAM: fourteen and a half, his own sign-in open on his mother's yes.
  const FAM = await boyAt("Fam", "U14A", 14);
  const famEmail = await accountOf(FAM, "fam");
  const famMum = await motherOf(FAM, "Fam");
  await q(`insert into pupil_signin_consent (player_id, answer, how, given_by, given_by_name, link_id, terms_version, school_id)
           values ($1, 'yes', 'guardian', $2, 'Walk Mother Fam', $3, 'popia-2026-01', $4)`, [FAM, famMum.id, famMum.link, HIL]);
  // SHUT: eighteen and a half at school, his own account, no yes: open as an adult.
  const SHUT = await boyAt("Shut", "U16A", 18);
  const shutEmail = await accountOf(SHUT, "shut");
  // OWN: sixteen and a half; his mother is at the school office.
  const OWN = await boyAt("Own", "U16A", 16);
  const officeMum = await motherOf(OWN, "Office", "schooladmin");
  ok("the stage is set", !!PREV && !!FIX && !!FAM && !!SHUT && !!OWN);

  // ══ 1. The correction sheet, and its preview ══════════════════════════
  group("1. Squad → Edit profile → Correct the date of birth: the preview, then the save (1366)");
  const off = await open(); all.push(off);
  ok("the office signs in", await signIn(off.page, "registrar@example.invalid"));
  ok("the correction sheet opens on his record", await openSheet(off.page, "U16A", PREV));
  const twenty = await dayBack(20, 6);
  const trace = async () => (await q(`select (select count(*) from player_born_change where player_id = $1)::int c,
                                             (select count(*) from player_born_change_item where player_id = $1)::int i,
                                             (select count(*) from player_born_notice where player_id = $1)::int n,
                                             to_char((select born from player where id = $1), 'YYYY-MM-DD') b`, [PREV]))[0];
  const before = await trace();
  await tid(off.page, "edit-dob-correct-born").fill(twenty);
  await tid(off.page, "edit-dob-correct-reason").fill("Birth certificate seen");
  ok("before saving, the preview says what it will do",
     await wait(off.page, "edit-dob-preview-will")
       && await inner(off.page, "edit-dob-preview-will") === "This will end Walk Mother Prev's link, open his own sign-in and take him off 1 team sheet.",
     await inner(off.page, "edit-dob-preview"));
  ok("...what waits for the office", await inner(off.page, "edit-dob-preview-waits") === "His bowling limits stay as they are until you say.",
     await inner(off.page, "edit-dob-preview-waits"));
  ok("...and who is told, with no date and no reason",
     await inner(off.page, "edit-dob-preview-told") === "Told, with no date and no reason: 1 guardian, him and the coaches of 1 side.",
     await inner(off.page, "edit-dob-preview-told"));
  ok("...said as it changes (a live region)", await tid(off.page, "edit-dob-preview").getAttribute("aria-live") === "polite");
  ok("...it asks what was seen, as the door will", await wait(off.page, "edit-dob-correct-seen") && await tid(off.page, "edit-dob-correct-save").isDisabled());
  const mid = await trace();
  ok("the preview wrote nothing", JSON.stringify(mid) === JSON.stringify(before), JSON.stringify({ before, mid }));
  await keepsFloors("The correction sheet with its preview, at 1366", off.page, "edit-dob-correct");
  // The preview's own words, as the server answered them, against the save.
  const pv = (await call(`/api/players/${PREV}/date-of-birth/correction/preview`, { method: "POST", token: registrar, body: { born: twenty } })).body;
  await tid(off.page, "edit-dob-correct-seen-passport").check();
  await tid(off.page, "edit-dob-correct-save").click();
  ok("the save says so, once the server answered", await wait(off.page, "edit-dob-correct-said")
     && /Date of birth corrected\./.test(await inner(off.page, "edit-dob-correct-said")), await inner(off.page, "edit-dob-correct-said"));
  const did = (await q(`select what, count(*)::int n from player_born_change_item where player_id = $1 group by what order by what`, [PREV]))
    .map((r) => `${r.what}:${r.n}`).join(",");
  ok("...and did what the preview said: her link ended, the sheet, the limits held",
     did === "limits_held:1,link_moved:1,sheet_withdrawn:1" && pv?.sheetsOff === 1 && pv?.limitsHeld === true
       && JSON.stringify(pv?.linksEnd) === '["Walk Mother Prev"]', `${did} / ${JSON.stringify(pv)}`);
  ok("...and told who it said: one guardian, him, one side",
     (await q(`select string_agg(reader, ',' order by reader) r from player_born_notice where player_id = $1`, [PREV]))[0].r === "boy,guardian_ended,side");
  ok("What followed lists the held limits, with their one act", await wait(off.page, "after-correction-limits")
     && await off.page.locator('[data-testid="after-correction-limits"]').first().innerText() === LIMITS_FOLLOW);
  await keepsFloors("What followed, at 1366", off.page, "edit-dob-links");
  await off.page.locator('[data-testid="after-correction-limits"]').first().click();
  await tid(off.page, "after-correction-said").first().waitFor({ timeout: 8000 }).catch(() => {});
  ok("the tap: his limits follow the corrected date", /His bowling limits now follow the corrected date/.test(await inner(off.page, "after-correction-said"))
     && (await q(`select age_band from bowling_directive_for($1)`, [PREV]))[0].age_band === "open", await inner(off.page, "after-correction-said"));
  ok("no console errors for the office", off.errors.length === 0, off.errors.join(" | "));

  // ══ 1b. The same sheet at 390, in the other theme ═════════════════════
  group("1b. The correction sheet at 390, in the other theme");
  const themeNow = await off.page.evaluate(() => document.documentElement.getAttribute("data-theme"));
  const phone = await open({ width: 390, height: 844, theme: themeNow === "daylight" ? "floodlit" : "daylight" }); all.push(phone);
  ok("the office signs in on a phone", await signIn(phone.page, "registrar@example.invalid"));
  ok("...in the other theme", (await phone.page.evaluate(() => document.documentElement.getAttribute("data-theme"))) !== themeNow);
  ok("...and opens the sheet", await openSheet(phone.page, "U16A", SHUT));
  const sixteen = await dayBack(16, 6);
  await tid(phone.page, "edit-dob-correct-born").fill(sixteen);
  await tid(phone.page, "edit-dob-correct-reason").fill("ID document seen");
  ok("the preview: his sign-in closes, he is told",
     await wait(phone.page, "edit-dob-preview-will") && await inner(phone.page, "edit-dob-preview-will") === "This will close his own sign-in."
       && await inner(phone.page, "edit-dob-preview-told") === "Told, with no date and no reason: him.",
     await inner(phone.page, "edit-dob-preview"));
  await keepsFloors("The correction sheet with its preview, at 390 in the other theme", phone.page, "edit-dob-correct");
  const colours = await phone.page.evaluate(() => {
    const el = document.querySelector('[data-testid="edit-dob-preview"]');
    const t = document.querySelector('[data-testid="edit-dob-preview-will"]');
    return { bg: el ? getComputedStyle(el).backgroundColor : null, fg: t ? getComputedStyle(t).color : null };
  });
  ok("...its words drawn on their own colour", colours.bg && colours.fg && colours.bg !== colours.fg, JSON.stringify(colours));
  await tid(phone.page, "edit-dob-correct-save").click();
  ok("...and saved", await wait(phone.page, "edit-dob-correct-said") && /Date of birth corrected\./.test(await inner(phone.page, "edit-dob-correct-said")));
  ok("no console errors on the phone", phone.errors.length === 0, phone.errors.join(" | "));

  // ══ 1c. "After a correction", the three of slice 4 ════════════════════
  group("1c. After a correction: the seat he took, his own sign-in, and the yes that fell");
  const TRIO = await boyAt("Trio", "U16A", 18);
  await accountOf(TRIO, "trio");
  await motherOf(TRIO, "Trio");
  // All three his own, given while the record read 18: his stamp, his yes to his public name, his seat.
  await q(`update assignment_subject set consent_state = 'granted', consent_version = 'popia-2026-01', consent_at = now() where player_id = $1 and relationship = 'self'`, [TRIO]);
  await q(`insert into public_name_consent (player_id, given_by, giver_assignment_id, giver_link_id, version, given_on, recorded_by)
           select $1, 'pupil', s.assignment_id, s.id, 'public-names-2026-10', sa_today(), a.person_id
             from assignment_subject s join role_assignment a on a.id = s.assignment_id where s.player_id = $1 and s.relationship = 'self'`, [TRIO]);
  await q(`with d as (insert into lift_driver_declaration (person_id, school_id, vehicle_description, registration, seats, licence_held, insured, roadworthy,
                                                          belts, code_acknowledged, policy_version, expires_on)
                      values ($1, $2, 'silver walk car', 'ND 1', 3, true, true, true, true, true, 1, sa_today() + 300) returning id, person_id),
                o as (insert into lift_offer (school_id, match_id, team_code, leg, driver_id, declaration_id, seats, meet_kind, meet_at, fixture_starts_at)
                      select $2, m.id, 'U16A', 'out', d.person_id, d.id, 3, 'ground', m.starts_at - interval '90 minutes', m.starts_at from d, match m where m.id = $3 returning id)
           insert into lift_seat (offer_id, school_id, match_id, team_code, leg, player_id, consent_by, requested_by, guardian_ok_version, driver_ok_version, state)
           select o.id, $2, $3, 'U16A', 'out', $4, 'self', u.id, 1, 1, 'confirmed' from o, app_user u where u.player_id = $4`, [famMum.id, HIL, FIX, TRIO]);
  const trioFix = await call(`/api/players/${TRIO}/date-of-birth/correction`, { method: "POST", token: registrar, body: { born: sixteen, reason: "Birth certificate seen" } });
  ok("the office corrects his date to sixteen", trioFix.status === 200, JSON.stringify(trioFix.body));
  const [w] = await q(`select to_char((starts_at - interval '90 minutes') at time zone 'Africa/Johannesburg', 'HH24:MI "on" Dy FMDD Mon') as by from match where id = $1`, [FIX]);
  const HIS = `Walk Redate Trio ${RUN}`;
  const three = (page) => page.locator('[data-testid="after-correction-row"]', { hasText: HIS });
  const lineOf = async (page, what) => (await three(page).and(page.locator(`[data-what="${what}"]`)).locator("div").first().innerText({ timeout: 4000 }).catch(() => "")).replace(/\s+/g, " ").trim();
  for (const [size, s] of [["1366", off], ["390, in the other theme", phone]]) {
    ok(`the office opens After a correction at ${size}`, await openSettingsPart(s.page, "users") && await wait(s.page, "after-correction"));
    await three(s.page).first().waitFor({ timeout: 8000 }).catch(() => {});
    const seat = await lineOf(s.page, "seat_waits"), stamp = await lineOf(s.page, "own_stamp_pending"), fell = await lineOf(s.page, "consent_fell");
    ok("...which seat, until when, and who was asked", seat.startsWith(`${HIS} took his own seat on a lift to the fixture v Walk Redate XI ${RUN} on `)
       && seat.endsWith(`By the corrected date it needs a parent's yes by ${w.by}, or the seat ends. Asked: Walk Mother Trio.`), seat);
    ok("...his own sign-in, and where the form is ticked", stamp
       === `${HIS}'s own sign-in waits for a parent's yes, or for the signed consent form. If the school has the form, tick "The signed consent form is on file" under "His own sign-in", on Edit Profile in Squad.`, stamp);
    ok("...and which yes fell", fell.startsWith(`${HIS}: the yes for his name on public pages, given on `)
       && fell.endsWith("no longer counts by the corrected date. He or his parent will be asked again."), fell);
    await keepsFloors(`After a correction, at ${size}`, s.page, "after-correction");
  }
  await three(off.page).and(off.page.locator('[data-what="consent_fell"]')).locator('[data-testid="after-correction-seen"]').click({ timeout: 6000 }).catch(() => {});
  await tid(off.page, "after-correction-said").first().waitFor({ timeout: 8000 }).catch(() => {});
  ok("Seen takes a row off, as it does today", await three(off.page).count() === 2 && /Marked seen/.test(await inner(off.page, "after-correction-said")),
     `${await three(off.page).count()} ${await inner(off.page, "after-correction-said")}`);

  // ══ 2. His own guardian at the office ═════════════════════════════════
  group("2. An office person who is his mother reads that another person corrects it");
  const own = await open(); all.push(own);
  ok("the office mother signs in", await signIn(own.page, officeMum.email));
  await openSheet(own.page, "U16A", OWN);
  ok("she reads the sentence, and no form", await wait(own.page, "edit-dob-own-child")
     && await inner(own.page, "edit-dob-own-child") === CORRECT_OWN_CHILD && (await tid(own.page, "edit-dob-correct-born").count()) === 0,
     await inner(own.page, "edit-dob-correct"));

  // ══ 3. The family, and 4. the boy ════════════════════════════════════
  group("3. His mother's card, and 4. his Me, and a boy whose sign-in it closed");
  const famFix = await call(`/api/players/${FAM}/date-of-birth/correction`, { method: "POST", token: registrar,
                                                                               body: { born: await dayBack(15, 6), reason: "Birth certificate seen" } });
  ok("the office corrects his date", famFix.status === 200, JSON.stringify(famFix.body));
  const mum = await open({ width: 390, height: 844 }); all.push(mum);
  ok("his mother signs in", await signIn(mum.page, famMum.email));
  ok("...Family opens", await go(mum.page, "family"));
  ok("her card says the office corrected it, on the day, and not the dates",
     await wait(mum.page, `family-dob-corrected-${FAM}`)
       && await inner(mum.page, `family-dob-corrected-${FAM}`) === correctedWords(today, `Walk Redate Fam ${RUN}`),
     await inner(mum.page, `family-dob-corrected-${FAM}`));
  await keepsFloors("Her child's card at 390", mum.page, `family-child-${FAM}`);
  ok("no console errors for his mother", mum.errors.length === 0, mum.errors.join(" | "));
  const boy = await open({ width: 390, height: 844 }); all.push(boy);
  ok("he signs in", await signIn(boy.page, famEmail));
  const meOpened = await go(boy.page, "me"); await openAbout(boy.page);
  ok("...Me opens", meOpened);
  ok("his Me says the same about himself", await wait(boy.page, "me-dob-corrected")
     && await inner(boy.page, "me-dob-corrected") === correctedWords(today, null), await inner(boy.page, "me-dob-corrected"));
  ok("no console errors for him", boy.errors.length === 0, boy.errors.join(" | "));
  const shut = await open({ width: 390, height: 844 }); all.push(shut);
  ok("the boy whose sign-in it closed signs in to his basic view", await signIn(shut.page, shutEmail, "pupil-basic"));
  ok("...it says his sign-in waits for a parent's yes, and why",
     await inner(shut.page, "pupil-state-line") === SIGNIN_WAITS && await inner(shut.page, "pupil-dob-corrected") === correctedWords(today, null),
     `${await inner(shut.page, "pupil-state-line")} / ${await inner(shut.page, "pupil-dob-corrected")}`);
  await keepsFloors("His basic view at 390", shut.page, "pupil-state");
  ok("no console errors for him", shut.errors.length === 0, shut.errors.join(" | "));
  ok("the preview's words are the module's", previewWords({ unchanged: true }).will === "That is the date already on record.");
} catch (e) {
  fail++; console.log("\n  ✗ threw:", e?.stack ?? e);
  if (apiErr.length) console.log(apiErr.join("").slice(-1500));
} finally {
  for (const s of all) await s.ctx.close().catch(() => {});
  await browser.close().catch(() => {});
  await pool.end().catch(() => {});
  web.close();
  apiProc.kill();
  console.log("\n" + "─".repeat(52));
  console.log(`BROWSER REDATING: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
