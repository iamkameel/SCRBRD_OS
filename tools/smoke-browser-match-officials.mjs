#!/usr/bin/env node
/**
 * Umpires and a scorer on a match, on a phone (db/222).
 *
 * Three people at 390 wide, each from signing in. The sports administrator
 * adds two umpires to his school's list and puts them and a scorer on
 * Saturday's match. The umpire signs in, reads it on his Today, and after the
 * match confirms the result. The director of sport takes the other umpire off;
 * she is told, and no longer sees it. The visiting school's director and an
 * umpire of another match can do none of it.
 *
 * An umpire's first Google sign-in is made where the API makes it, in
 * auth_identity_sign_in(): there is no Google here. The match is scored through
 * the API, as smoke-official does; the pad has its own walks.
 *
 *   pnpm build && node tools/run-smoke-api.mjs browser-match-officials
 */
import pg from "pg";
import { inningsStart, batters, bowler, ball, sealInnings, deriveInnings, BALL_TYPE } from "@scrbrd/scoring";
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import { appUrl, ownerUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { destByWord } from "./walk-nav.mjs";
import { openDetails } from "./walk-tabs.mjs";
import { buildMatchCentreFixture } from "./fixture-matchcentre.mjs";
import { padOpensOn } from "./walk-fixture.mjs";

const WEB_PORT = port(5391);
const API_PORT = port(8891);
const API = `http://127.0.0.1:${API_PORT}`;
const DEBUG = !!process.env.BROWSER_OFFICIALS_DEBUG;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${d}` : ""); } };
const group = (t) => console.log("\n" + t);

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "walk-not-a-key",
         WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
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
const q = async (text, params) => (await pool.query(text, params)).rows;
const browser = await chromium.launch({ ...launchOptions() });

async function open() {
  // South African time, so a date and a time typed into the forms are the
  // ones the database reads (db/133's clash words are SAST).
  const ctx = await browser.newContext({ timezoneId: "Africa/Johannesburg", viewport: { width: 390, height: 844 }, hasTouch: true });
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    if (!/Failed to load resource/.test(t)) errors.push(`console.error: ${t}`);
  });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
  return { ctx, page, errors };
}

const click = async (page, re, ms = 4000) => {
  const l = page.locator("button:not([disabled])", { hasText: re }).first();
  if (!(await l.count())) return false;
  try { await l.click({ timeout: ms }); } catch { return false; }
  await page.waitForTimeout(300);
  return true;
};
async function signInAs(page, email) {
  await click(page, /Get Started|Log In/, 5000);
  await page.waitForTimeout(500);
  await page.locator("#login-email").fill(email);
  await click(page, /^Sign In$/, 5000);
  await afterReads(page, 2200);
  return (await page.locator('[data-testid="persona-bar"], [data-testid="os-main"]').count()) > 0;
}
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const inner = (page, id) => tid(page, id).first().innerText().catch(() => "");
async function nav(page, label) {
  const l = (await destByWord(page, label));
  if (!(await l.count())) return false;
  try { await l.click({ timeout: 6000 }); } catch { return false; }
  await afterReads(page, 1500);
  return true;
}

const HIL = "11111111-1111-1111-1111-111111111111", WES = "22222222-2222-2222-2222-222222222222";
const SHOTS = process.env.SHOTS;
/** Every screen in both themes, where SHOTS names a folder. */
async function shot(page, name) {
  if (!SHOTS) return;
  for (const scheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(SHOTS, `${name}-${scheme}.png`) });
  }
}
const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
/** Every button and field of a card is a thumb's size. */
const small = (page, id) => tid(page, id).first().locator("button, select, input:not([type=checkbox])").evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height < 43.5).map((e) => e.outerHTML.slice(0, 80)));

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`${API}/api/health`); if ((await r.json()).db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  const token = async (email, deviceId = "officials-walk") => (await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, deviceId }) })).json()).token;
  const call = async (path, tok, body) => { const r = await fetch(`${API}${path}`, { method: body ? "POST" : "GET",
    headers: { authorization: `Bearer ${tok}`, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, body: await r.json().catch(() => null) }; };
  const person = async (email, name, role, school) => {
    const [{ id }] = await q("insert into app_user (school_id, email, name, role) values ($1, $2, $3, $4) returning id", [school, email, name, role]);
    await q("insert into role_assignment (person_id, role, school_id) values ($1, $2, $3)", [id, role, school]);
  };
  await person("walk.sportsadmin@example.invalid", "Walk Administrator", "sportsadmin", HIL);
  await person("walk.visiting@example.invalid", "Walk Visiting", "directorofsport", WES);

  const at = new Date(Date.now() + 864e5);
  while (at.getUTCDay() !== 6) at.setUTCDate(at.getUTCDate() + 1);
  at.setUTCHours(7, 30, 0, 0);
  const dosTok = await token("sarah@example.invalid");
  const made = await call("/api/fixtures", dosTok, { schoolId: HIL, teamCode: "2XI", awaySchoolId: WES, awayTeamCode: "2XI", startsAt: at.toISOString(), format: "T20", overs: 20 });
  const M = made.body?.id;
  ok("Saturday's match is arranged", made.status === 200 && !!M, JSON.stringify(made));

  group("The sports administrator puts two umpires and a scorer on it");
  const sa = await open();
  ok("he signs in", await signInAs(sa.page, "walk.sportsadmin@example.invalid"));
  await nav(sa.page, "Match Centre");
  await openDetails(sa.page, M);
  await afterReads(sa.page, 500);
  await tid(sa.page, "match-officials-open").click({ timeout: 6000 });
  await tid(sa.page, "match-officials-down").waitFor({ timeout: 6000 });
  ok("nobody is down yet", /Nobody is down yet/.test(await inner(sa.page, "match-officials-down")));
  await shot(sa.page, "1-sheet-empty");
  const addUmpire = async (name, email, phone) => {
    await tid(sa.page, "school-umpire-new").click();
    await tid(sa.page, "school-umpire-name").fill(name);
    await tid(sa.page, "school-umpire-email").fill(email);
    await tid(sa.page, "school-umpire-phone").fill(phone);
    ok(`${name} isn't saved until he is said to be an adult`, await tid(sa.page, "school-umpire-save").isDisabled());
    await tid(sa.page, "school-umpire-adult").check();
    if (name === "Umar Stander") { await shot(sa.page, "2-new-umpire"); ok("the form's buttons are a thumb's size", (await small(sa.page, "school-umpire-form")).length === 0, (await small(sa.page, "school-umpire-form")).join(" ")); }
    await tid(sa.page, "school-umpire-save").click();
    await tid(sa.page, "match-officials-who").waitFor({ timeout: 6000 });
    ok(`${name} is on the list, and picked`, (await tid(sa.page, "match-officials-who").inputValue()).startsWith("school:"), await inner(sa.page, "match-officials"));
    await tid(sa.page, "match-officials-add").click();
    await sa.page.waitForFunction((n) => document.querySelector('[data-testid="match-officials-down"]')?.innerText.includes(n), name, { timeout: 6000 }).catch(() => {});
    ok(`${name} is down`, (await inner(sa.page, "match-officials-down")).includes(`Umpire · ${name}`), await inner(sa.page, "match-officials"));
  };
  await addUmpire("Umar Stander", "umar.stander@example.invalid", "082 555 0141");
  await addUmpire("Vera Middleton", "vera.middleton@example.invalid", "082 555 0142");
  ok("it says how they sign in", /sign in with Google as umar\.stander@example\.invalid/.test(await inner(sa.page, "match-officials-down")));
  await tid(sa.page, "match-officials-duty").selectOption("scorer");
  const scorer = await tid(sa.page, "match-officials-who").locator("option", { hasText: "school scorer" }).first().getAttribute("value");
  await tid(sa.page, "match-officials-who").selectOption(scorer);
  await tid(sa.page, "match-officials-add").click();
  await tid(sa.page, "match-officials-done").waitFor({ timeout: 6000 });
  await sa.page.waitForTimeout(500);
  ok("the scorer is down, and the umpires stand", /Umar Stander[\s\S]*Vera Middleton[\s\S]*Scorer · /.test(await inner(sa.page, "match-officials-down")), await inner(sa.page, "match-officials-down"));
  await tid(sa.page, "match-officials-duty").selectOption("scorer");
  const umar = await tid(sa.page, "match-officials-who").locator("option", { hasText: "Umar Stander" }).getAttribute("value");
  await tid(sa.page, "match-officials-who").selectOption(umar);
  await tid(sa.page, "match-officials-add").click();
  await sa.page.waitForFunction(() => /Umar Stander is down as scorer/.test(document.querySelector('[data-testid="match-officials-done"]')?.textContent ?? ""), null, { timeout: 6000 });
  await sa.page.waitForTimeout(500);
  ok("the umpire may be the scorer too", /Scorer · Umar Stander/.test(await inner(sa.page, "match-officials-down")), await inner(sa.page, "match-officials-down"));
  ok("the sheet does not run off the side, and its buttons are a thumb's size", (await fits(sa.page)) && (await small(sa.page, "match-officials")).length === 0, (await small(sa.page, "match-officials")).join(" "));
  await tid(sa.page, "match-officials").scrollIntoViewIfNeeded();
  await shot(sa.page, "3-sheet-full");
  await tid(sa.page, "school-umpires").scrollIntoViewIfNeeded();
  await shot(sa.page, "4-school-umpires");

  group("He corrects a phone number, and can't remove one who is still down");
  await tid(sa.page, "school-umpire-correct").first().click();
  await tid(sa.page, "school-umpire-phone").fill("082 555 0199");
  await tid(sa.page, "school-umpire-save").click();
  await tid(sa.page, "school-umpires").waitFor({ timeout: 6000 });
  await sa.page.waitForTimeout(500);
  ok("the number is corrected", (await inner(sa.page, "school-umpires")).includes("082 555 0199"), await inner(sa.page, "match-officials"));
  await tid(sa.page, "school-umpire-retire").first().click();
  await tid(sa.page, "match-officials-retire-yes").click();
  await tid(sa.page, "match-officials-refused").waitFor({ timeout: 6000 });
  ok("he is told to take them off first", /Take them off it first/.test(await inner(sa.page, "match-officials-refused")));

  group("The umpire signs in, and it is on his Today");
  for (const [uid, email, name] of [["walk-umar", "umar.stander@example.invalid", "Umar Stander"], ["walk-vera", "vera.middleton@example.invalid", "Vera Middleton"]]) {
    const [r] = await q("select outcome from auth_identity_sign_in('google.com', $1, $2, $3)", [uid, email, name]);
    ok(`${name}'s first sign-in opens an account`, r?.outcome === "new_account", JSON.stringify(r));
  }
  const STARTS = (await q("select starts_at from match where id = $1", [M]))[0].starts_at;
  const ump = await open();
  ok("he signs in", await signInAs(ump.page, "umar.stander@example.invalid"));
  await tid(ump.page, "down-for-match").first().waitFor({ timeout: 8000 }).catch(() => {});
  const today = await inner(ump.page, "down-for");
  ok("he reads the match, his duty, the day and the time", /2nd XI|2XI/.test(today) && /Umpire and scorer\./.test(today) && /09:30/.test(today), today || (await ump.page.locator("body").innerText()).slice(0, 500));
  ok("nothing to confirm before it is played", (await tid(ump.page, "down-for-confirm").count()) === 0);
  ok("his Today does not run off the side", await fits(ump.page));
  await shot(ump.page, "5-umpire-today");
  ok("one line for the match, not two", (await tid(ump.page, "down-for-match").count()) === 1, today);
  // Kameel, 30 Dec 2026: "A coach/umpire out in the middle may score a match and umpire simultaneously."
  await q("update match set starts_at = now() + interval '20 minutes' where id = $1", [M]);
  const mid = await open();
  await signInAs(mid.page, "umar.stander@example.invalid");
  await tid(mid.page, "down-for-pad").click({ timeout: 8000 });
  await mid.page.waitForTimeout(2500);
  ok("the pad opens in the umpire's hand", /toss|scoring|who is|bat/i.test(await mid.page.locator("body").innerText()), (await mid.page.locator("body").innerText()).slice(0, 400));
  ok("...and does not run off the side", await fits(mid.page));
  await shot(mid.page, "5b-umpire-pad");
  await mid.page.setViewportSize({ width: 320, height: 640 });
  await mid.page.waitForTimeout(400);
  ok("...nor at 320", await fits(mid.page));
  await shot(mid.page, "5b-umpire-pad-320");
  // He puts the phone away before a ball; the school's scorer keeps this one's book.
  await mid.page.close();
  await q("delete from scoring_session where match_id = $1", [M]);
  await q("update match set starts_at = $2 where id = $1", [M, STARTS]);
  const vera = await open();
  await signInAs(vera.page, "vera.middleton@example.invalid");
  await tid(vera.page, "down-for-match").first().waitFor({ timeout: 8000 }).catch(() => {});
  ok("so does she", (await tid(vera.page, "down-for-match").count()) === 1);

  group("The director of sport takes the other umpire off");
  const dos = await open();
  ok("he signs in", await signInAs(dos.page, "sarah@example.invalid"));
  await nav(dos.page, "Match Centre");
  await openDetails(dos.page, M);
  await afterReads(dos.page, 500);
  await tid(dos.page, "match-officials-open").click({ timeout: 6000 });
  await dos.page.getByRole("button", { name: "Take Vera Middleton off" }).click({ timeout: 6000 });
  ok("he is asked first", /Take Vera Middleton off as umpire\? They are told now/.test(await inner(dos.page, "match-officials-ask")), await inner(dos.page, "match-officials-ask"));
  await tid(dos.page, "match-officials-ask").scrollIntoViewIfNeeded();
  await shot(dos.page, "6-take-off");
  await tid(dos.page, "match-officials-off-yes").click();
  await tid(dos.page, "match-officials-done").waitFor({ timeout: 6000 });
  await dos.page.waitForTimeout(500);
  const left = await inner(dos.page, "match-officials-down");
  ok("she is off, and the others stand", !/Vera/.test(left) && /Umar Stander/.test(left) && /Scorer · /.test(left), left);
  const vera2 = await open();
  ok("she signs in, and is in the school still", await signInAs(vera2.page, "vera.middleton@example.invalid"));
  const [toldOff] = await q("select title from notification n join app_user u on u.id = n.recipient_id where u.email = 'vera.middleton@example.invalid' and n.title ~ 'not needed' limit 1");
  ok("she is told", /You are not needed as umpire/.test(toldOff?.title ?? ""), JSON.stringify(toldOff));
  await tid(vera2.page, "down-for-none").waitFor({ timeout: 8000 }).catch(() => {});
  const none = await inner(vera2.page, "down-for");
  ok("her Today says she is down for nothing, what she sees and what she may do", (await tid(vera2.page, "down-for-match").count()) === 0
    && /You see your school's matches and their scores\. You umpire or score only the ones it puts you on/.test(none), none);
  await shot(vera2.page, "7-told-off");
  const veraTok = await token("vera.middleton@example.invalid");
  const reads = await call("/api/read/matches", veraTok);
  ok("...and she sees the match still", (reads.body?.rows ?? []).some((m) => m.id === M), JSON.stringify(reads).slice(0, 200));

  // Kameel, 30 Dec 2026: umpires "should see all matches but only be able to score or umpire matches they're assigned to" (db/254).
  group("An umpire opens a match that isn't hers");
  // Hilton's first side against Westville's, in play, scored ball by ball: nobody has put her on it.
  const { live: LIVE, players } = await buildMatchCentreFixture(q);
  const other = await open();
  ok("she signs in", await signInAs(other.page, "vera.middleton@example.invalid"));
  await tid(other.page, "down-for-matches").click({ timeout: 8000 });
  await afterReads(other.page, 1500);
  await openDetails(other.page, LIVE);
  await afterReads(other.page, 1500);
  const seen = await tid(other.page, "os-main").first().innerText().catch(() => "");
  ok("she reads its score", /\d+\/\d+/.test(seen) && /Westville/i.test(seen), seen.slice(0, 700));
  const offers = await other.page.locator("button:visible, a:visible").allInnerTexts();
  ok("no pen, no report and no yes to its result is offered", !offers.some((w) => /^(score(?!card)|enter scoring|start scoring|take over|open the scorer|resume scoring|report an incident|confirm the result|umpires and scorer)/i.test(w.trim())), offers.join(" | ").slice(0, 600));
  ok("the match does not run off the side", await fits(other.page));
  await shot(other.page, "11-another-match");
  await other.page.getByRole("tab", { name: "Scorecard" }).or(other.page.getByRole("button", { name: "Scorecard", exact: true })).first().click({ timeout: 6000 });
  await afterReads(other.page, 900);
  const card = await tid(other.page, "mc-scorecard").first().innerText().catch(() => "");
  ok("she reads the scorecard, with the players' names on it", Object.keys(players).filter((n) => card.includes(n)).length >= 3, card.slice(0, 500));
  await shot(other.page, "12-another-scorecard");
  await other.page.setViewportSize({ width: 320, height: 640 });
  await other.page.waitForTimeout(500);
  ok("...nor at 320", await fits(other.page));
  await shot(other.page, "11-another-match-320");
  const BOY = (await q("select id from player where school_id = $1 and team_code = '1XI' limit 1", [HIL]))[0].id;
  const balls = (await q("select count(*)::int as n from ball_event where match_id = $1", [LIVE]))[0].n;
  const pen = await call(`/api/matches/${LIVE}/session/claim`, veraTok, {});
  ok("the server refuses her the pen", pen.status === 403 || pen.body?.ok === false, JSON.stringify(pen));
  const report = await call(`/api/players/${BOY}/discipline`, veraTok, { matchId: LIVE, body: "Not hers to say" });
  ok("...a report on a boy there", report.status === 403, JSON.stringify(report));
  const yes = await call(`/api/matches/${LIVE}/confirm`, veraTok, {});
  ok("...and a yes to its result", yes.status >= 400 || yes.body?.ok === false, JSON.stringify(yes));
  ok("nothing was written", (await q("select count(*)::int as n from ball_event where match_id = $1", [LIVE]))[0].n === balls
    && (await q("select count(*)::int as n from disciplinary_record where match_id = $1", [LIVE]))[0].n === 0);

  group("The visiting school, and an umpire of another match, can do none of it");
  const vis = await open();
  ok("the visiting school's director signs in", await signInAs(vis.page, "walk.visiting@example.invalid"));
  await nav(vis.page, "Match Centre");
  await openDetails(vis.page, M);
  await afterReads(vis.page, 800);
  ok("he has no such button on this match", (await tid(vis.page, "match-officials-open").count()) === 0);
  const [duty] = await q("select id from match_official where match_id = $1 and person_name = 'Umar Stander' and not withdrawn", [M]);
  const [rec] = await q("select id from school_official where full_name = 'Umar Stander'");
  for (const [who, email] of [["the visiting director", "walk.visiting@example.invalid"], ["another match's umpire", "e.ndlovu@example.invalid"], ["this match's umpire", "umar.stander@example.invalid"]]) {
    const t = await token(email);
    const got = [await call(`/api/matches/${M}/officials/sheet`, t), await call(`/api/matches/${M}/officials/add`, t, { duty: "umpire", from: "name", name: "Some Body" }),
      await call(`/api/duties/${duty.id}/take-off`, t, {}), await call(`/api/schools/${HIL}/umpires`, t, { name: "Some Body", phone: "082 555 0100", adult: true }),
      await call(`/api/school-umpires/${rec.id}`, t, { name: "Some Body", phone: "082 555 0100" }), await call(`/api/school-umpires/${rec.id}/retire`, t, {})].map((r) => r.status);
    ok(`${who} is refused every one`, got.every((s) => s === 403), `${got}`);
  }

  group("After the match he confirms the result, on his phone");
  const st = await token("scorer@example.invalid", "walk-pad");
  await padOpensOn(M);   // the day comes: a pad opens 30 minutes before its match (db/253)
  const claim = await call(`/api/matches/${M}/session/claim`, st, { device: "walk-pad" });
  const xi = (p, name) => ["01", "02", "03", "04", "05"].slice(0, p === "a" ? 5 : 2).map((n) => ({ id: `${p.repeat(8)}-0000-0000-0000-0000000000${n}`, name: `${name} ${n}` }));
  let n = 0, took = 0;
  for (const [i, inn] of [{ bat: "2XI", bowl: "Westville 2XI", squad: xi("a", "Hilton"), other: xi("b", "Westville"), runs: [1, 1, 1, 1, 1, 1] },
                          { bat: "Westville 2XI", bowl: "2XI", squad: xi("b", "Westville"), other: xi("a", "Hilton"), runs: [0, 0, 0, 0, 0, 0], target: 7 }].entries()) {
    const evs = [inningsStart({ battingTeam: inn.bat, bowlingTeam: inn.bowl, squad: inn.squad, bowlingSquad: inn.other, overs: 1, target: inn.target ?? null }),
      batters({ striker: inn.squad[0].id, nonStriker: inn.squad[1].id }), bowler({ bowler: inn.other[0].id }),
      ...inn.runs.map((value) => ball({ type: BALL_TYPE.RUN, value }))].map((e) => ({ ...e, innings: i }));
    evs.push({ ...sealInnings(deriveInnings(evs)), innings: i });
    const r = await call(`/api/matches/${M}/events`, st, { events: evs.map((e) => { const id = `${M}:walk-pad:${n}`, ts = Date.now() - 36e5 + n * 20000;
      return { epoch: claim.body?.epoch, deviceId: "walk-pad", idempotencyKey: id, clientSeq: ++n, clientTs: ts, innings: i, payload: { ...e, id, clientTs: ts } }; }) });
    took += r.body?.accepted?.length ?? 0;
  }
  await q("update match set starts_at = now() - interval '3 hours', status = 'complete' where id = $1", [M]);
  ok("the scorer who was put down scored it", took === n && n > 12, `${took} of ${n} ${JSON.stringify(claim)}`);
  const after = await open();
  ok("he signs in", await signInAs(after.page, "umar.stander@example.invalid"));
  await tid(after.page, "down-for-confirm").waitFor({ timeout: 8000 }).catch(() => {});
  ok("his Today asks him to confirm the result", (await tid(after.page, "down-for-confirm").count()) === 1, await inner(after.page, "down-for"));
  await shot(after.page, "8-umpire-after");
  await tid(after.page, "down-for-confirm").click({ timeout: 6000 });
  await tid(after.page, "mc-official-confirm").waitFor({ timeout: 10000 });
  await tid(after.page, "mc-official-confirm").click();
  await tid(after.page, "mc-official-confirm-sheet").scrollIntoViewIfNeeded();
  await shot(after.page, "9-umpire-confirms");
  await tid(after.page, "mc-official-confirm-go").click();
  await after.page.waitForTimeout(2500);
  const state = await call(`/api/matches/${M}/official`, dosTok);
  ok("the director reads it confirmed by the umpire, his to acknowledge", state.body?.confirmedAs === "umpire" && state.body?.may?.acknowledge === true, JSON.stringify(state).slice(0, 400));
  await shot(after.page, "10-umpire-confirmed");
  const phones = [sa, ump, vera, dos, vera2, vis, after];
  ok("no errors on any phone", phones.every((p) => !p.errors.length), phones.flatMap((p) => p.errors).join(" | "));
} catch (e) {
  ok(`the browser match-officials walk threw: ${e.message?.slice(0, 160)}`, false);
  if (DEBUG) console.log(e.stack?.split("\n").slice(0, 6).join("\n"));
} finally {
  await browser.close().catch(() => {});
  await pool.end().catch(() => {});
  web.close();
  apiProc.kill("SIGTERM");
}

if (fail && apiErr.length) {
  console.log("\nAPI stderr:");
  console.log(apiErr.join("").split("\n").slice(0, 12).join("\n"));
}
console.log(`\n${"─".repeat(52)}\nBROWSER MATCH-OFFICIALS SMOKE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
