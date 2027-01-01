#!/usr/bin/env node
/**
 * Pick the side, from a browser (the screen where a coach names the XI for a
 * fixture: views/cockpit/PickSide.jsx, from the Coach tab's side panel and from
 * the Match Centre's Match Details). tools/smoke-squad.mjs proves the route and
 * its two triggers; this drives the screen and holds it to them, with the
 * seed's invented people and boys made up for the walk:
 *
 *   1. THE COACH of the U14A names an XI with a batting order, a captain, a
 *      keeper and a twelfth man (Stitch slice 29). The Coach tab said "No sheet
 *      has been published"; the dialog shows the fixture and "0 of 11 picked",
 *      and the reserves grouped by their answer, yes first; he picks eleven
 *      (the twelfth boy is refused a place by the screen itself), drags number
 *      11 to the top and taps number 2 Down to the foot, names a captain and a
 *      keeper, sees the bowling as counts, names a twelfth, saves the team
 *      sheet. The database holds the side in that order with its marks, and the
 *      Coach tab shows it WITHOUT a reload (a marker on window survives). Each
 *      boy's answer for the day is beside him; the reason a family gave is
 *      nowhere on the screen.
 *   2. MATCH DETAILS offers the same screen, and shows the side that stands.
 *   3. A BOY TOO OLD for the age group is refused with the trigger's own words
 *      beside him; nothing is saved and the old side stands, row for row.
 *   4. THE ORDER IS THE LIST: Up and Down move a boy one place, no two boys
 *      ever share a number, and nothing reaches /squad until Save.
 *   5. A good change is saved from Match Details and is on the Coach tab.
 *   6. A COACH OF ANOTHER TEAM, and A PARENT, are offered nothing, and a forced
 *      post to the route is a 403 with the side untouched; signed out, a 401.
 *   7. Floors: nothing read under 12px, nothing tapped under 44px, at 1280
 *      (Floodlit) and 390 (Daylight), nothing wider than the screen.
 *   8. PLAYING UP: "Add a boy from other sides" finds the school's boys on other
 *      teams. A U13 boy added to the U14A side is saved (the database holds him,
 *      marked from U13A when reopened); a boy too old, added from another team,
 *      is refused in the trigger's words beside him and nothing is saved; another
 *      school's boy is never offered.
 *   9. THE AWAY SIDE: the visiting coach names his eleven; his Coach tab's side
 *      is that sheet, never "No sheet has been published", and his picker reads
 *      and draws his own boys' answers; neither coach reads the other's boys
 *      (the match-day walk, 16 Dec 2026).
 *  10. THE TOSS, once the scorer has recorded it, is one line under the count;
 *      the screen records none. With PICK_SHOTS=<dir>, the coach's dialog is
 *      photographed at 1366 and 390 in both themes.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-pick-side.mjs
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { appUrl, ownerUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { openDetails, pickTab } from "./walk-tabs.mjs";
import { destLocator } from "./walk-nav.mjs";

const WEB_PORT = port(4390);
const API_PORT = port(8990);
const API = `http://127.0.0.1:${API_PORT}`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };
const HIL = "11111111-1111-1111-1111-111111111111";
const U14_COACH = "88888888-0000-0000-0000-00000000000b";   // T Ndlovu, coach of U14A at Hilton
const WES = "22222222-2222-2222-2222-222222222222";
const GUARDIAN ="88888888-0000-0000-0000-0000000000f5";
const PRIVATE = "A private reason the family gave";
const SHOTS = process.env.PICK_SHOTS || null;

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${String(d).slice(0, 300)}`); } };
const group = (t) => console.log("\n" + t);

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-pick-side-secret", WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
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

const owner = new pg.Pool({ connectionString: ownerUrl() });
const q = async (text, params) => (await owner.query(text, params)).rows;
const browser = await chromium.launch({ ...launchOptions() });

const call = async (path, { method = "GET", token, body } = {}) => {
  const res = await fetch(API + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const login = async (email) => (await call("/api/auth/dev-login", { method: "POST", body: { email, deviceId: "device-pick-side" } })).body?.token;

async function open({ width = 1280, height = 900, theme = "floodlit", iphone = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: theme === "daylight" ? "light" : "dark",
    ...(width < 500 ? { isMobile: true, hasTouch: true } : {}) });
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  const errors = [], posts = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  page.on("request", (r) => { if (r.method() === "POST" && /\/squad$/.test(new URL(r.url()).pathname)) posts.push(r.postData()); });
  if (iphone) await page.addInitScript(() => {
    let down = false;
    addEventListener("pointerdown", () => { down = true; }, true);
    for (const e of ["pointerup", "pointercancel"]) addEventListener(e, () => { down = false; }, true);
    const add = EventTarget.prototype.addEventListener;
    EventTarget.prototype.addEventListener = function (t, f, o) { return add.call(this, t, f, t === "touchmove" && down ? { passive: true } : o); };
  });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};
    try { localStorage.setItem("scrbrd:theme", ${JSON.stringify(theme)}); } catch (e) {}`);
  await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
  return { ctx, page, errors, posts };
}
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const text = (page) => page.$eval("body", (el) => el.innerText);
const inner = (page, id) => tid(page, id).first().innerText({ timeout: 4000 }).catch(() => "");
const click = async (page, re, ms = 4000) => {
  const l = page.locator("button:not([disabled])", { hasText: re }).first();
  if (!(await l.count())) return false;
  try { await l.click({ timeout: ms }); } catch { return false; }
  await page.waitForTimeout(300);
  return true;
};
async function signIn(page, email) {
  await click(page, /Get Started|Log In/, 5000);
  await page.waitForTimeout(500);
  await page.locator("#login-email").fill(email);
  await click(page, /^Sign In$/, 5000);
  await afterReads(page, 2200);
  return (await tid(page, "os-main").count()) === 1;
}
async function go(page, key) {
  const l = (await destLocator(page, key));
  if (!(await l.count())) return false;
  try { await l.click({ timeout: 6000 }); } catch { return false; }
  await afterReads(page, 1600);
  return true;
}
async function openMatch(page, id) {
  if (!(await go(page, "matches"))) return false;
  const btn = tid(page, `mc-open-${id}`);
  // Match Centre draws a fixture's card only once its reads answer (matches,
  // staff, grounds, competitions, weather), and on the first opening those
  // queue behind the previous screen's: 1.4-2.3 s measured, against the fixed
  // wait before this look. Give the card up to 10 s to be drawn; one that is
  // never drawn is judged exactly as before.
  await btn.first().waitFor({ timeout: 10000 }).catch(() => {});
  if (!(await btn.count())) return false;
  await btn.click({ timeout: 5000 });
  // The fixture's view is drawn once its chunk and reads arrive, which a busy
  // runner can take past the fixed wait below: give it up to 10 s first.
  await tid(page, "match-view").waitFor({ timeout: 10000 }).catch(() => {});
  await afterReads(page, 1800);
  return (await tid(page, "match-view").count()) === 1;
}
async function coachTab(page) {
  await pickTab(page, "coach").catch(() => {});
  await page.waitForFunction(() => { const t = document.querySelector('[data-testid="mc-coach"]'); return t && !document.querySelector('[data-testid="mc-coach-loading"]'); }, null, { timeout: 12000 }).catch(() => {});
  await page.waitForTimeout(500);
}
/** The Pick the side dialog, its boys read. */
async function dialog(page) {
  await page.waitForSelector('[data-testid="pick-side"] [data-testid^="pick-xi-"]', { timeout: 8000 }).catch(() => {});
  return (await tid(page, "pick-side").count()) === 1;
}
/** The live side in the database: [name, battingNo, twelfth, and |C, |K where he captains or keeps], in order. */
const side = async (match) => (await q(
  `select p.full_name as n, s.batting_no as no, s.twelfth as t, s.captain as c, s.keeper as k from match_squad s join player p on p.id = s.player_id
    where s.match_id = $1 and not s.withdrawn order by s.twelfth, s.batting_no, p.full_name`, [match])).map((r) => `${r.n}|${r.no}|${r.t}${r.c ? "|C" : ""}${r.k ? "|K" : ""}`);
/** The batting order as drawn: each XI row's id and number. */
const drawn = (page) => page.$$eval('[data-testid="pick-order"] li[data-picked="xi"]', (els) => els.map((e) => `${e.getAttribute("data-testid").replace("pick-", "")}@${e.getAttribute("data-no")}`));
/** Drags one row of the order by its handle to the vertical middle of another's, with the mouse. */
/** A boy of the XI tapped, so his moves by buttons are open under his row; then one of them pressed `times` times. */
async function move(page, id, key, times = 1) {
  if ((await tid(page, `pick-open-${id}`).getAttribute("aria-expanded")) !== "true") await tid(page, `pick-open-${id}`).click({ timeout: 4000 });
  for (let i = 0; i < times; i++) await tid(page, key).click({ timeout: 4000 });
}
async function dragTo(page, id, ontoId, { at = 4, escape = false } = {}) {
  await tid(page, `pick-${ontoId}`).scrollIntoViewIfNeeded().catch(() => {});
  const h = await tid(page, `pick-drag-${id}`).boundingBox();
  const t = await tid(page, `pick-${ontoId}`).boundingBox();
  if (!h || !t) return false;
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
  await page.mouse.down();
  const y = at < 1 ? t.y + t.height * at : t.y + at;
  for (let i = 1; i <= 8; i++) await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2 + (y - (h.y + h.height / 2)) * i / 8);
  const mid = await page.$$eval('[data-testid^="pick-no-"]', (els) => els.map((e) => ({ y: e.getBoundingClientRect().top, no: Number(e.textContent) })).sort((a, b) => a.y - b.y).map((x) => x.no));
  dragTo.halfway = mid;
  if (escape) await page.keyboard.press("Escape");
  await page.mouse.up();
  await page.waitForTimeout(200);
  return true;
}
/** Text under 12px and controls under 44px inside one block, as drawn. */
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
    return { small, tiny, wide: el.scrollWidth > el.clientWidth + 1, bg: getComputedStyle(document.body).backgroundColor };
  }).catch(() => ({ small: ["(not drawn)"], tiny: [], wide: false, bg: "" }));
}

/**
 * On a phone, with a finger: last match's side and order in one tap, undone in one; then dragged by a held name and by
 * the dots. `iphone` is the rule older Safari has: a touchmove listener added once the finger is down cannot stop the
 * page from scrolling, so the scroll takes the drag. Same page, same finger.
 */
async function fingerAndFill() {
  const N2 = (await q(`insert into match (school_id, team_code, opponent, starts_at, sport, format, overs, status) values ($1, 'U14A', 'Verify Fill XI', now() + interval '9 days', 'cricket', 'T20', 20, 'scheduled') returning id`, [HIL]))[0].id;
  const P2 = (await q(`insert into match (school_id, team_code, opponent, starts_at, sport, format, overs, status) values ($1, 'U14A', 'Verify Played XI', now() - interval '2 days', 'cricket', 'T20', 20, 'scheduled') returning id`, [HIL]))[0].id;
  const N3 = (await q(`insert into match (school_id, team_code, opponent, starts_at, sport, format, overs, status) values ($1, 'U14A', 'Verify Undo XI', now() + interval '16 days', 'cricket', 'T20', 20, 'scheduled') returning id`, [HIL]))[0].id;
  const ids = (await q(`select id, full_name as n from player where school_id = $1 and full_name ~ '^Verify Pick [0-9]+$' order by full_name`, [HIL]));
  const before = [...ids.slice(0, 11)].reverse();
  for (const [i, b] of before.entries()) await q(`insert into match_squad (match_id, player_id, side, batting_no, captain, keeper) values ($1, $2, 'home', $3, $4, $5)`, [P2, b.id, i + 1, i === 3, i === 4]);
  await q(`insert into match_availability (match_id, player_id, school_id, status, declared_by) values ($1, $2, $3, 'unavailable', $4)`, [N2, before[2].id, HIL, U14_COACH]);
  const c = await open({ width: 390, height: 664, iphone: true });
  ok("the coach signs in on a phone", await signIn(c.page, "u14coach@example.invalid"));
  ok("he opens the fixture", await openMatch(c.page, N2));
  await coachTab(c.page);
  await tid(c.page, "pick-side-open").click();
  await dialog(c.page);
  if (SHOTS) await c.page.screenshot({ path: join(SHOTS, "fill-390-1-empty.png") });
  c.posts.length = 0;
  const fill = await tid(c.page, "pick-fill").boundingBox();
  ok("Pick the side for me is on the first screen of the phone", !!fill && fill.y + fill.height < 516 && fill.height >= 43.99, JSON.stringify(fill));
  ok("...and the first boys can be seen under it, without a scroll", ((await c.page.locator('[data-testid^="pick-xi-"]').first().boundingBox())?.y ?? 999) < 516);
  await tid(c.page, "pick-fill").click();
  await tid(c.page, "pick-fill-undo").waitFor({ timeout: 6000 }).catch(() => {});
  const want = before.map((b) => b.id), got = (await drawn(c.page)).map((x) => x.split("@")[0]);
  ok("one tap: last match's side in last match's order, the boy who said no replaced where he batted", got.length === 11 && got.every((id, i) => (i === 2 ? !want.includes(id) : id === want[i])), got.map((id) => ids.find((b) => b.id === id)?.n.slice(-2)).join(" "));
  const words = await inner(c.page, "pick-filled");
  ok("...it says who is out and who is in, and never why", words.includes(`Out: ${before[2].n}.`) && /In: Verify Pick 1[23]\./.test(words) && !/unavailable|said no|injur/i.test(words), words);
  ok("...last match's captain and keeper are named", await tid(c.page, `pick-is-captain-${before[3].id}`).count() === 1 && await tid(c.page, `pick-is-keeper-${before[4].id}`).count() === 1);
  ok("...and nothing is sent: saving is his", c.posts.length === 0 && (await side(N2)).length === 0);
  const rows = await c.page.$$eval('[data-testid="pick-order"] li', (els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
  ok(`a boy to a short row (${Math.max(...rows)}px)`, Math.max(...rows) <= 62, rows.join(" "));
  const f = await floors(c.page, "pick-side");
  ok("390: nothing under 12px, nothing tapped under 44px, nothing wider than the dialog", !f.small.length && !f.tiny.length && !f.wide, [...f.small, ...f.tiny].slice(0, 4).join(" · "));
  if (SHOTS) await c.page.screenshot({ path: join(SHOTS, "fill-390-2-filled.png") });

  const cdp = await c.page.context().newCDPSession(c.page);
  const touch = (/** @type {string} */ type, x = 0, y = 0) => cdp.send("Input.dispatchTouchEvent", { type: /** @type {any} */ (type), touchPoints: /End|Cancel/.test(type) ? [] : [{ x, y }] });
  const finger = async (/** @type {string} */ id, /** @type {string} */ onto, /** @type {boolean} */ dots) => {
    await c.page.$eval('[data-testid="pick-order"]', (e) => e.scrollIntoView({ block: "start" }));
    await c.page.waitForTimeout(200);
    const a = await tid(c.page, `pick-${id}`).boundingBox(), b = await tid(c.page, `pick-${onto}`).boundingBox();
    if (!a || !b) return;
    const x = dots ? a.x + a.width - 24 : a.x + 110, y = a.y + a.height / 2, y2 = b.y + b.height / 2 + (b.y > a.y ? 5 : -5);
    await touch("touchStart", x, y); await c.page.waitForTimeout(dots ? 20 : 450);
    for (let i = 1; i <= 10; i++) { await touch("touchMove", x, y + ((y2 - y) * i) / 10); await c.page.waitForTimeout(20); }
    if (SHOTS && !dots) await c.page.screenshot({ path: join(SHOTS, "fill-390-3-dragging.png") });
    await touch("touchEnd"); await c.page.waitForTimeout(250);
  };
  const order = async () => (await drawn(c.page)).map((x) => x.split("@")[0]);
  let o = await order();
  await finger(o[1], o[4], false);
  ok("held by his name and dragged with a finger, number 2 bats at 5", is([o[0], o[2], o[3], o[4], o[1], ...o.slice(5)], await order()), (await order()).map((id) => o.indexOf(id) + 1).join(" "));
  o = await order();
  await finger(o[3], o[0], true);
  ok("taken by his dots, number 4 opens", is([o[3], o[0], o[1], o[2], ...o.slice(4)], await order()), (await order()).map((id) => o.indexOf(id) + 1).join(" "));
  await tid(c.page, `pick-xi-${ids[0].id}`).count();
  ok("once he changes it, the Undo of the filling is gone", await tid(c.page, "pick-fill-undo").count() === 0);
  await tid(c.page, "pick-side-save").click();
  await c.page.waitForTimeout(1500);
  ok("saved in the order he dragged it to", is((await order().catch(() => [])).length, 0) && (await q(`select player_id from match_squad where match_id = $1 and not withdrawn order by batting_no`, [N2])).map((r) => r.player_id).join() === [o[3], o[0], o[1], o[2], ...o.slice(4)].join());
  ok("no page errors", c.errors.length === 0, c.errors.join(" | "));
  await c.ctx.close();

  // Undo puts back what he had.
  const u = await open({ width: 390, height: 844 });
  await signIn(u.page, "u14coach@example.invalid"); await openMatch(u.page, N3); await coachTab(u.page); await tid(u.page, "pick-side-open").click(); await dialog(u.page);
  await tid(u.page, `pick-xi-${ids[5].id}`).click();
  await tid(u.page, "pick-fill").click(); await tid(u.page, "pick-fill-undo").waitFor({ timeout: 6000 }).catch(() => {});
  const all = await drawn(u.page);
  ok("with one boy picked it fills the other places round him", all.length === 11 && all[0] === `${ids[5].id}@1`);
  await tid(u.page, "pick-fill-undo").click();
  ok("Undo leaves the one he had picked", is(await drawn(u.page), [`${ids[5].id}@1`]));
  await u.ctx.close();
}
const is = (/** @type {any} */ a, /** @type {any} */ b) => JSON.stringify(a) === JSON.stringify(b);

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`${API}/api/health`); if ((await r.json()).db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }

  // ══ The stage ══════════════════════════════════════════════════════════
  group("Set the stage: a U14A fixture three days off, thirteen registered boys and one far too old");
  await q(`insert into app_user (id, school_id, email, name, role) values ($1, $2, 'pick.parent@example.invalid', 'A Pick Parent', 'parent')`, [GUARDIAN, HIL]);
  const registrar = await login("registrar@example.invalid");
  const principal = await login("principal@example.invalid"); // makes each link by hand; the office checks it (db/216)
  const num = (i) => String(i).padStart(2, "0");
  /** @type {Record<string, string>} */
  const boy = {};
  for (let i = 1; i <= 13; i++) {
    // Born a little under thirteen: well inside U14, a minor, so each needs a verified guardian and consent.
    const id = (await q(`insert into player (school_id, team_code, full_name, squad_no, playing_role, born) values ($1, 'U14A', $2, $3, 'batter', current_date - interval '12 years 6 months') returning id`,
      [HIL, `Verify Pick ${num(i)}`, 80 + i]))[0].id;
    boy[num(i)] = id;
    await call(`/api/players/${id}/guardians`, { method: "POST", token: principal, body: { guardianId: GUARDIAN, relationship: "parent" } });
    await call(`/api/players/${id}/guardians/verify`, { method: "POST", token: registrar, body: { guardianId: GUARDIAN, consentVersion: "popia-2026-01" } });
  }
  // Twenty and on the U14A's list: an adult, so registered, and nowhere near U14.
  boy.old = (await q(`insert into player (school_id, team_code, full_name, squad_no, playing_role, born) values ($1, 'U14A', 'Verify Pick Old', 99, 'batter', current_date - interval '20 years') returning id`, [HIL]))[0].id;
  const M = (await q(
    `insert into match (school_id, team_code, opponent, starts_at, sport, format, overs, status)
     values ($1, 'U14A', 'Verify Pick XI', now() + interval '3 days', 'cricket', 'T20', 20, 'scheduled') returning id`, [HIL]))[0].id;
  // Two answers for the day, one with a reason that must never be drawn.
  await q(`insert into match_availability (match_id, player_id, school_id, status, reason_kind, note, declared_by) values ($1, $2, $4, 'unavailable', 'family', $5, $6), ($1, $3, $4, 'available', null, null, $6)`,
    [M, boy["01"], boy["02"], HIL, PRIVATE, U14_COACH]);
  ok("the stage is set", !!M && Object.keys(boy).length === 14);
  ok("no side has been named", (await side(M)).length === 0);

  // ══ 1. The coach names the side from the Coach tab ═════════════════════
  group("1. The U14A coach names an XI, a batting order and a twelfth from the Coach tab");
  const c = await open();
  ok("the coach signs in", await signIn(c.page, "u14coach@example.invalid"));
  ok("he opens the fixture", await openMatch(c.page, M));
  await coachTab(c.page);
  ok("the Coach tab says no sheet has been published", /No sheet has been published for this fixture\./.test(await inner(c.page, "coach-side")));
  ok("...and offers Pick the side", (await inner(c.page, "pick-side-open")).trim() === "Pick the side");
  await c.page.evaluate(() => { window.__marker = "same page"; });
  await tid(c.page, "pick-side-open").click();
  ok("the dialog opens with the team", await dialog(c.page));
  ok("...fourteen boys, by name", await c.page.locator('[data-testid="pick-side"] li').count() === 14);
  ok("...titled Pick the side", (await c.page.locator("#pick-side-title").innerText()).trim() === "Pick the side");
  ok("...with the fixture and 0 of 11 picked", /Verify Pick XI/.test(await inner(c.page, "pick-fixture")) && (await inner(c.page, "pick-count")).trim() === "0 of 11 picked");
  ok("...no toss yet, and none to record here", await tid(c.page, "pick-toss").count() === 0 && !/toss/i.test(await inner(c.page, "pick-side")));
  const groups = await c.page.$$eval('[data-testid^="pick-group-"]', (els) => els.map((e) => e.getAttribute("data-testid").replace("pick-group-", "")));
  ok("the reserves are grouped by their answer, yes first", groups.join(",") === "available,unanswered,unavailable", groups.join(","));
  ok("...the boy who said yes under Said yes, the boy who said no under Said no", await tid(c.page, "pick-group-available").locator(`[data-testid="pick-${boy["02"]}"]`).count() === 1
    && await tid(c.page, "pick-group-unavailable").locator(`[data-testid="pick-${boy["01"]}"]`).count() === 1 && /^Said yes · 1/.test(await inner(c.page, "pick-group-available")));
  ok("no rating, no win chance, no injury on the screen", !/OVR|win|%|injur|hamstring|strain/i.test(await inner(c.page, "pick-side")));
  const dlg0 = await text(c.page);
  ok("each boy's answer for the day is beside him", /unavailable/.test(await inner(c.page, `pick-state-${boy["01"]}`)) && /^available/.test(await inner(c.page, `pick-state-${boy["02"]}`)) && /no answer/.test(await inner(c.page, `pick-state-${boy["03"]}`)));
  ok("the reason a family gave is nowhere on the screen", !dlg0.includes(PRIVATE) && !/funeral|family/i.test(await inner(c.page, "pick-side")));
  const f1 = await floors(c.page, "pick-side");
  ok(`1280 Floodlit: nothing under 12px (${f1.small.length}), nothing tapped under 44px (${f1.tiny.length}), nothing wider than the dialog (${f1.wide})`, !f1.small.length && !f1.tiny.length && !f1.wide, [...f1.small, ...f1.tiny].slice(0, 4).join(" · "));

  for (let i = 1; i <= 11; i++) await tid(c.page, `pick-xi-${boy[num(i)]}`).click();
  ok("eleven are in the XI, numbered 1 to 11 as picked", await c.page.locator('[data-testid="pick-side"] li[data-picked="xi"]').count() === 11
    && (await tid(c.page, `pick-${boy["11"]}`).getAttribute("data-no")) === "11" && (await tid(c.page, `pick-${boy["01"]}`).getAttribute("data-no")) === "1");
  ok("...and the count says 11 of 11 picked", (await inner(c.page, "pick-count")).trim() === "11 of 11 picked");
  ok("the twelfth boy cannot be added to a full XI", await tid(c.page, `pick-xi-${boy["12"]}`).isDisabled());
  ok("...and the foot says the XI is full", /^The XI is full\./.test(await inner(c.page, "pick-side-foot")));
  // A drag: number 2 by his handle onto number 1, and back. Then the long moves by taps:
  // number 11 Up to the top, and Pick 01 (pushed to 2) Down to the foot.
  c.posts.length = 0;
  ok("the drag handle is there for each boy in the order, 44px square", await c.page.$$eval('[data-testid="pick-order"] [data-testid^="pick-drag-"]', (els) => els.length === 11 && els.every((e) => { const r = e.getBoundingClientRect(); return r.width >= 43.99 && r.height >= 43.99; })));
  await dragTo(c.page, boy["02"], boy["01"]);
  const afterDrag = await drawn(c.page);
  ok("dragged by his handle, number 2 bats at 1 and number 1 at 2", afterDrag[0] === `${boy["02"]}@1` && afterDrag[1] === `${boy["01"]}@2` && afterDrag[10] === `${boy["11"]}@11`, afterDrag.join(" "));
  ok("half way, the numbers read as the order will be", [...dragTo.halfway].sort((a, b) => a - b).join() === "1,2,3,4,5,6,7,8,9,10,11" && dragTo.halfway.slice(2).join() === "3,4,5,6,7,8,9,10,11", dragTo.halfway.join());
  await dragTo(c.page, boy["01"], boy["02"]);
  ok("...and dragged back", (await drawn(c.page))[0] === `${boy["01"]}@1` && (await drawn(c.page))[1] === `${boy["02"]}@2`, (await drawn(c.page)).join(" "));
  // A long drag: the row is moved in the list several times on the way, which
  // takes its handle's pointer capture away; the drag must carry on regardless.
  // A taller window for it, so both rows are on screen at once without scrolling.
  await c.page.setViewportSize({ width: 1280, height: 1400 });
  await tid(c.page, `pick-${boy["01"]}`).scrollIntoViewIfNeeded().catch(() => {});
  await dragTo(c.page, boy["01"], boy["05"], { at: 0.75 });
  const long = await drawn(c.page);
  ok("dragged four places, number 1 lands at 5 and the four close up above him", long.slice(0, 6).join(" ") === [boy["02"], boy["03"], boy["04"], boy["05"], boy["01"], boy["06"]].map((x, i) => `${x}@${i + 1}`).join(" "),
    `${long.map((x) => { const [id, n] = x.split("@"); return `${Object.keys(boy).find((k) => boy[k] === id)}@${n}`; }).join(" ")} · save ${await tid(c.page, "pick-side-save").isDisabled() ? "disabled" : "enabled"}`);
  await tid(c.page, `pick-open-${boy["01"]}`).click();
  ok("...and the drag is over: Save, Up and Down can be used", !(await tid(c.page, "pick-side-save").isDisabled()) && !(await tid(c.page, "move-up").isDisabled())
    && !(await tid(c.page, "move-down").isDisabled()));
  await tid(c.page, `pick-open-${boy["01"]}`).click();
  await dragTo(c.page, boy["01"], boy["02"], { escape: true });
  ok("Escape during a drag puts the row back, and the dialog stays open", JSON.stringify(await drawn(c.page)) === JSON.stringify(long) && await tid(c.page, "pick-side").count() === 1
    && !(await tid(c.page, "pick-side-save").isDisabled()), (await drawn(c.page)).join(" "));
  await c.page.setViewportSize({ width: 1280, height: 900 });
  await move(c.page, boy["01"], "move-up", 4);
  ok("tapped Up to the top, he is number 1 again, and focus moves to his Down (his Up is spent)", (await drawn(c.page))[0] === `${boy["01"]}@1`
    && await c.page.evaluate(() => document.activeElement?.getAttribute("data-testid")) === "move-down", await c.page.evaluate(() => document.activeElement?.getAttribute("data-testid")));
  ok("...and the order is the one he started with", (await drawn(c.page)).map((x) => x.split("@")[0]).join() === Array.from({ length: 11 }, (_, i) => boy[num(i + 1)]).join());
  await move(c.page, boy["11"], "move-up", 10);
  const spent = await tid(c.page, "move-up").isDisabled();
  await tid(c.page, `pick-open-${boy["10"]}`).click();
  ok("Up is disabled at the top, Down at the foot", spent && await tid(c.page, "move-down").isDisabled());
  await move(c.page, boy["01"], "move-down", 9);
  await tid(c.page, `pick-open-${boy["01"]}`).click();
  const afterTaps = await drawn(c.page);
  ok("tapped Up ten times and Down nine, number 11 bats at 1 and Pick 01 at 11: the single-pointer way does what a drag does", afterTaps[0] === `${boy["11"]}@1` && afterTaps[10] === `${boy["01"]}@11` && afterTaps[1] === `${boy["02"]}@2`, afterTaps.join(" "));
  ok("no two boys share a number", new Set(afterTaps.map((x) => x.split("@")[1])).size === 11);
  ok("...and nothing was sent while he moved", c.posts.length === 0);
  await tid(c.page, "pick-captain").selectOption(boy["05"]);
  await tid(c.page, "pick-keeper").selectOption(boy["07"]);
  ok("a captain and a keeper are named from the XI, and marked beside them", await tid(c.page, `pick-is-captain-${boy["05"]}`).count() === 1 && await tid(c.page, `pick-is-keeper-${boy["07"]}`).count() === 1
    && await c.page.locator('[data-testid^="pick-is-captain-"]').count() === 1 && await c.page.locator('[data-testid^="pick-is-keeper-"]').count() === 1);
  ok("...the choices are the XI alone", (await tid(c.page, "pick-captain").locator("option").count()) === 12 && (await tid(c.page, "pick-keeper").locator("option").count()) === 12);
  ok("the bowling is said as counts", /^Bowling: \d+ pace · \d+ spin/.test((await inner(c.page, "pick-balance")).trim()), await inner(c.page, "pick-balance"));
  await tid(c.page, `pick-twelfth-${boy["12"]}`).click();
  ok("a twelfth man is named, after the order", (await tid(c.page, `pick-twelfth-${boy["12"]}`).getAttribute("aria-pressed")) === "true"
    && (await tid(c.page, `pick-${boy["12"]}`).getAttribute("data-picked")) === "twelfth" && /Twelfth man: Verify Pick 12/.test(await inner(c.page, "pick-twelfth-name")));
  ok("one filled button: Save the team sheet, and it says saving publishes", (await inner(c.page, "pick-side-save")).trim() === "Save the team sheet"
    && /Saving publishes the sheet/.test(await inner(c.page, "pick-side-foot")));
  // After a save the Coach tab asks its reads again (useCockpit's reload) and
  // keeps showing the old side until the last of them answers: the sheet's
  // readiness, then a matchups and a matchup_coverage read for each of the
  // eleven boys now on it. That took 2 s here, and the check below judged at
  // 0.8 s, so it read "No sheet has been published". Wait for the reload's
  // own reads (sent after the click), whatever they answer.
  const t0 = Date.now();
  const reloadReads = [];
  const onAnswer = (r) => { if (/\/api\/read\/(readiness\?matchId=|matchup_coverage\?)/.test(r.url())) reloadReads.push(`${r.url().split("/api/read/")[1].split("?")[0]} ${r.status()} @${Date.now() - t0}ms`); };
  c.page.on("response", onAnswer);
  await tid(c.page, "pick-side-save").click();
  await c.page.waitForFunction(() => !document.querySelector('[data-testid="pick-side"]'), null, { timeout: 8000 }).catch(() => {});
  for (let i = 0; i < 150 && !(reloadReads.some((x) => x.startsWith("readiness")) && reloadReads.filter((x) => x.startsWith("matchup_coverage")).length >= 11); i++) await c.page.waitForTimeout(100);
  c.page.off("response", onAnswer);
  ok("saved: the dialog closes", await tid(c.page, "pick-side").count() === 0);
  const want1 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => `Verify Pick ${num(i)}|${i === 1 ? 11 : i === 11 ? 1 : i}|false${i === 5 ? "|C" : ""}${i === 7 ? "|K" : ""}`);
  const have1 = await side(M);
  ok("the database holds the side in that order, its captain and keeper, the twelfth with no number",
    have1.length === 12 && have1[0] === "Verify Pick 11|1|false" && have1[10] === "Verify Pick 01|11|false" && have1[11] === "Verify Pick 12|null|true"
    && want1.every((w) => have1.includes(w)), have1.join(" ; "));
  await afterReads(c.page, 800);
  const sideText = await inner(c.page, "coach-side");
  ok("the Coach tab shows the sheet, with no reload", (await c.page.evaluate(() => window.__marker)) === "same page"
    && await tid(c.page, `coach-side-${boy["11"]}`).count() === 1 && await tid(c.page, `coach-side-${boy["12"]}`).count() === 1 && !/No sheet has been published/.test(sideText), `${sideText.slice(0, 160)} · reload: ${reloadReads.length ? `${reloadReads[0]} … ${reloadReads.at(-1)} (${reloadReads.length})` : "none answered"}`);
  ok("...in batting order: number 1 first, the twelfth last", await c.page.$$eval('[data-testid^="coach-side-"][data-state]', (els) => els.map((e) => e.getAttribute("data-testid"))).then((ids) => ids[0] === `coach-side-${boy["11"]}` && ids.at(-1) === `coach-side-${boy["12"]}`));
  ok("...its foot counts twelve named", /^12 named/.test(await inner(c.page, "coach-side-foot")));
  ok("...and the button now says Change the side", (await inner(c.page, "pick-side-open")).trim() === "Change the side");
  ok("no page errors", c.errors.length === 0, c.errors.join(" | "));
  await c.ctx.close();

  // ══ 2 to 5. Match Details ══════════════════════════════════════════════
  group("2. Match Details offers the screen and shows the side that stands");
  const d = await open();
  await signIn(d.page, "u14coach@example.invalid");
  await go(d.page, "matches");
  await openDetails(d.page, M);
  await afterReads(d.page, 800);
  ok("the fixture's Match details tab has Pick the side", await tid(d.page, "pick-side-entry").count() === 1);
  await tid(d.page, "pick-side-entry").click();
  ok("it opens", await dialog(d.page));
  ok("the title says Change the side, and the side that stands is shown", /^Change the side$/.test((await d.page.locator("#pick-side-title").innerText()).trim())
    && await d.page.locator('[data-testid="pick-side"] li[data-picked="xi"]').count() === 11 && (await tid(d.page, `pick-twelfth-${boy["12"]}`).getAttribute("aria-pressed")) === "true");
  ok("...each boy at the number the database holds", (await tid(d.page, `pick-${boy["11"]}`).getAttribute("data-no")) === "1" && (await tid(d.page, `pick-${boy["01"]}`).getAttribute("data-no")) === "11" && (await tid(d.page, `pick-${boy["07"]}`).getAttribute("data-no")) === "7");
  ok("...with its captain and keeper", (await tid(d.page, "pick-captain").inputValue()) === boy["05"] && (await tid(d.page, "pick-keeper").inputValue()) === boy["07"]);

  group("3. A boy too old for the age group is refused in the trigger's words, beside him");
  const before = await side(M);
  await move(d.page, boy["03"], `pick-xi-${boy["03"]}`);                 // a place is freed
  await tid(d.page, `pick-cannot-${boy.old}`).waitFor({ timeout: 8000 }).catch(() => {});
  ok("before he is picked the list says he can't be, and why, with no age", (await inner(d.page, `pick-cannot-${boy.old}`)) === "Can't be picked: too old for this side. The school office moves him");
  ok("...with a place free, neither button takes him", await tid(d.page, `pick-xi-${boy.old}`).isDisabled() && await tid(d.page, `pick-twelfth-${boy.old}`).isDisabled());
  ok("...and nobody else is marked", await d.page.locator('[data-testid^="pick-cannot-"]').count() === 1 && await tid(d.page, `pick-xi-${boy["03"]}`).isEnabled());
  const kept = await q(`select player_id, batting_no, twelfth, withdrawn from match_squad where match_id = $1 order by player_id`, [M]);
  ok("asking wrote nothing: the sheet's rows are the thirteen saved", !kept.some((r) => r.player_id === boy.old) && JSON.stringify(await side(M)) === JSON.stringify(before));
  // The server still decides: with the question unanswered, nobody is marked and the save refuses him.
  await d.page.route("**/squad/check", (r) => r.abort());
  await tid(d.page, "pick-side-close").click();
  await tid(d.page, "pick-side-entry").click();
  ok("with no answer to the question the screen opens and marks nobody", await dialog(d.page) && await d.page.locator('[data-testid^="pick-cannot-"]').count() === 0);
  await move(d.page, boy["03"], `pick-xi-${boy["03"]}`);
  await tid(d.page, `pick-xi-${boy.old}`).click();                   // the twenty-year-old takes it, at the foot
  ok("he is in the draft at number 11", (await tid(d.page, `pick-${boy.old}`).getAttribute("data-no")) === "11");
  d.posts.length = 0;
  await tid(d.page, "pick-side-save").click();
  await afterReads(d.page, 1200);
  const refused = await inner(d.page, `pick-note-${boy.old}`);
  ok("the screen is still open", await tid(d.page, "pick-side").count() === 1);
  ok("the trigger's own words are beside him", /Verify Pick Old is (too old to play U14A in 2026|(U\d+|over U19) for \d{4} and cannot play U14A)/.test(refused), refused);
  ok("...and no other boy carries it", await d.page.locator('[data-testid^="pick-note-"]').count() === 1);
  ok("...and the foot says nothing was saved", /Nothing was saved/.test(await inner(d.page, "pick-side-said")));
  ok("one request was made, and it was refused", d.posts.length === 1);
  const after = await side(M);
  ok("the old side stands, row for row", JSON.stringify(after) === JSON.stringify(before), after.join(" ; "));
  ok("...and nothing was withdrawn along the way", (await q(`select count(*)::int n from match_squad where match_id = $1 and withdrawn`, [M]))[0].n === 0);
  await move(d.page, boy.old, `pick-xi-${boy.old}`);
  ok("taking him out clears the words", await d.page.locator('[data-testid^="pick-note-"]').count() === 0 && await tid(d.page, "pick-side-said").count() === 0);

  group("4. The order is the list: Up and Down move a boy one place, and nothing is sent until Save");
  d.posts.length = 0;
  const was4 = await drawn(d.page);
  await move(d.page, boy["05"], "move-up");
  const up4 = await drawn(d.page);
  ok("Up: Pick 05 takes the place above, the boy there takes his", up4.indexOf(`${boy["05"]}@3`) >= 0 && up4.indexOf(`${boy["04"]}@4`) >= 0, up4.join(" "));
  await move(d.page, boy["05"], "move-down");
  await tid(d.page, `pick-open-${boy["05"]}`).click();
  ok("Down puts him back", JSON.stringify(await drawn(d.page)) === JSON.stringify(was4));
  ok("...he keeps the captaincy as he moves", await tid(d.page, `pick-is-captain-${boy["05"]}`).count() === 1);
  ok("no two boys ever share a number", new Set((await drawn(d.page)).map((x) => x.split("@")[1])).size === (await drawn(d.page)).length);
  ok("no request reached the squad route", d.posts.length === 0, d.posts.join(" | "));
  ok("the database is unchanged", JSON.stringify(await side(M)) === JSON.stringify(before));
  const f2 = await floors(d.page, "pick-side");
  ok(`with the order drawn: nothing under 12px (${f2.small.length}), nothing under 44px (${f2.tiny.length})`, !f2.small.length && !f2.tiny.length, [...f2.small, ...f2.tiny].slice(0, 4).join(" · "));

  group("5. A good change, saved from Match Details, is on the Coach tab");
  await tid(d.page, `pick-xi-${boy["13"]}`).click();                  // to the foot of the order
  ok("the new boy goes to the foot of the order", (await tid(d.page, `pick-${boy["13"]}`).getAttribute("data-no")) === "11");
  d.posts.length = 0;
  await tid(d.page, "pick-side-save").click();
  await d.page.waitForFunction(() => !document.querySelector('[data-testid="pick-side"]'), null, { timeout: 8000 }).catch(() => {});
  ok("saved: it closes, and Match details says so", await tid(d.page, "pick-side").count() === 0 && /The side was saved/.test(await inner(d.page, "pick-side-entry-saved")));
  ok("focus came back to the button that opened it", await d.page.evaluate(() => document.activeElement?.getAttribute("data-testid")) === "pick-side-entry");
  const now = await side(M);
  ok("the database: Pick 03 is out and Pick 13 is in at number 11, the rest closed up", now.length === 12 && !now.some((s) => s.startsWith("Verify Pick 03|")) && now.includes("Verify Pick 13|11|false")
    && now.includes("Verify Pick 01|10|false") && now.includes("Verify Pick 04|3|false") && now.includes("Verify Pick 12|null|true"), now.join(" ; "));
  ok("...the captain and the keeper kept, at their new places", now.includes("Verify Pick 05|4|false|C") && now.includes("Verify Pick 07|6|false|K"), now.join(" ; "));
  ok("...the dropped boy is withdrawn, not deleted", (await q(`select count(*)::int n from match_squad where match_id = $1 and player_id = $2 and withdrawn`, [M, boy["03"]]))[0].n === 1);
  await d.page.keyboard.press("Escape").catch(() => {});
  await openMatch(d.page, M);
  await coachTab(d.page);
  ok("the Coach tab shows the change", await tid(d.page, `coach-side-${boy["13"]}`).count() === 1 && await tid(d.page, `coach-side-${boy["03"]}`).count() === 0);
  ok("no page errors", d.errors.length === 0, d.errors.join(" | "));
  await d.ctx.close();

  // ══ 6. Who is not offered it ═══════════════════════════════════════════
  group("6. A coach of another team and a parent are offered nothing, and a forced post is refused");
  const keep = await side(M);
  const lineup = [1, 2, 4].map((i, k) => ({ playerId: boy[num(i)], battingNo: k + 1 }));
  const o = await open();
  ok("the 1XI coach signs in", await signIn(o.page, "coach@example.invalid"));
  await go(o.page, "matches");
  const there = await tid(o.page, `match-card-${M}`).count();
  if (there) { await openDetails(o.page, M); await afterReads(o.page, 700); }
  ok("he is offered no Pick the side in Match details", await tid(o.page, "pick-side-entry").count() === 0, `card on his list: ${there}`);
  if (there && await openMatch(o.page, M)) {
    ok("...and the fixture has no Coach tab for him", await tid(o.page, "mc-tab-coach").count() === 0 && await tid(o.page, "pick-side-open").count() === 0);
  } else ok("...and the fixture is not his to open", true);
  ok("...Pick the side is nowhere on his screen", !/Pick the side|Change the side/.test(await text(o.page)));
  await o.ctx.close();
  const other = await login("coach@example.invalid");
  const forcedCoach = await call(`/api/matches/${M}/squad`, { method: "POST", token: other, body: { side: "home", players: lineup } });
  ok("his forced post to the route is a 403", forcedCoach.status === 403, JSON.stringify(forcedCoach));
  ok("...and the side is untouched", JSON.stringify(await side(M)) === JSON.stringify(keep));

  const p = await open();
  ok("a parent signs in", await signIn(p.page, "parent@example.invalid"));
  await go(p.page, "matches").catch(() => {});
  ok("she is offered no Pick the side anywhere", !/Pick the side|Change the side/.test(await text(p.page)) && await tid(p.page, "pick-side-entry").count() === 0 && await tid(p.page, "pick-side-open").count() === 0);
  await p.ctx.close();
  const mum = await login("parent@example.invalid");
  const forcedParent = await call(`/api/matches/${M}/squad`, { method: "POST", token: mum, body: { side: "home", players: lineup } });
  ok("her forced post to the route is a 403", forcedParent.status === 403, JSON.stringify(forcedParent));
  // The age check fires before the insert policy, so the route asks for
  // team.select first: a boy too old for the side, posted by someone who may
  // not name it, is a bare 403 and never the trigger's sentence with his name.
  for (const [who, tok] of [["the other coach", other], ["the parent", mum]]) {
    const probe = await call(`/api/matches/${M}/squad`, { method: "POST", token: tok, body: { side: "home", players: [{ playerId: boy.old, battingNo: 1 }] } });
    ok(`${who}'s post of the too-old boy is a 403 that names nobody`, probe.status === 403 && !/Verify Pick Old|on 1 January|on 31 December|too old|is U\d+/.test(JSON.stringify(probe)), JSON.stringify(probe));
  }
  const signedOut = await call(`/api/matches/${M}/squad`, { method: "POST", body: { side: "home", players: lineup } });
  ok("signed out, it is a 401", signedOut.status === 401, JSON.stringify(signedOut));
  ok("...and the side is untouched", JSON.stringify(await side(M)) === JSON.stringify(keep));

  // The umpire is sent no team sheet, so an empty line is said as that, never as a sheet nobody has made.
  const [ump] = await q(`insert into app_user (school_id, email, name, role) values ($1, 'pick.umpire@example.invalid', 'P Umpire', 'official') returning id`, [HIL]);
  await q(`insert into role_assignment (person_id, role, school_id, fixture_id) values ($1, 'official', $2, $3)`, [ump.id, HIL, M]);
  await q(`insert into match_official (match_id, school_id, duty, person_name, person_id) values ($1, $2, 'umpire', 'P Umpire', $3)`, [M, HIL, ump.id]);
  const um = await open({ width: 390, height: 844, theme: "daylight" });
  ok("the umpire signs in", await signIn(um.page, "pick.umpire@example.invalid"));
  await go(um.page, "matches");
  await openDetails(um.page, M);
  await tid(um.page, "duty-roster").waitFor({ timeout: 12000 }).catch(() => {});
  ok("with the side saved, his duties say the team sheet is not shown to him", (await inner(um.page, "duty-squad-none")).trim() === "not shown to you", await inner(um.page, "duty-squad"));
  ok("...and so does the chip", (await inner(um.page, "mi-ready-squad")).trim() === "Team sheet · not shown to you", await inner(um.page, "mi-ready-squad"));
  ok("no page errors for the umpire", um.errors.length === 0, um.errors.join(" | "));
  if (process.env.SHOTS) await tid(um.page, "duty-roster").scrollIntoViewIfNeeded().then(() => um.page.screenshot({ path: `${process.env.SHOTS}/umpire-390.png` }));
  await um.ctx.close();

  // ══ 7. A phone, in Daylight ════════════════════════════════════════════
  group("7. At 390 wide, in Daylight");
  const ph = await open({ width: 390, height: 844, theme: "daylight" });
  ok("the coach signs in on a phone", await signIn(ph.page, "u14coach@example.invalid"));
  ok("he opens the fixture", await openMatch(ph.page, M));
  await coachTab(ph.page);
  const fp0 = await floors(ph.page, "mc-coach");
  ok(`the Coach tab, with the new button: nothing under 12px (${fp0.small.length}), nothing under 44px (${fp0.tiny.length}), nothing wider (${fp0.wide})`, !fp0.small.length && !fp0.tiny.length && !fp0.wide, [...fp0.small, ...fp0.tiny].slice(0, 4).join(" · "));
  await tid(ph.page, "pick-side-open").click();
  ok("the dialog opens on a phone, and shows the side that stands", await dialog(ph.page) && await ph.page.locator('[data-testid="pick-side"] li[data-picked="xi"]').count() === 11);
  ok("...with its captain and keeper", (await tid(ph.page, "pick-captain").inputValue()) === boy["05"] && (await tid(ph.page, "pick-keeper").inputValue()) === boy["07"]);
  const fp = await floors(ph.page, "pick-side");
  ok(`the dialog: nothing under 12px (${fp.small.length}), nothing tapped under 44px (${fp.tiny.length}), nothing wider than the screen (${fp.wide})`, !fp.small.length && !fp.tiny.length && !fp.wide, [...fp.small, ...fp.tiny].slice(0, 4).join(" · "));
  ok("Daylight draws it on a light page", /rgb\((2[0-9]{2}|1[89][0-9]), /.test(fp.bg), fp.bg);
  await tid(ph.page, `pick-cannot-${boy.old}`).waitFor({ timeout: 8000 }).catch(() => {});
  ok("...the boy who can't be picked is marked on the phone too", await tid(ph.page, `pick-cannot-${boy.old}`).count() === 1);
  if (process.env.SHOTS) for (const scheme of ["dark", "light"]) {
    await ph.page.emulateMedia({ colorScheme: scheme });
    await tid(ph.page, `pick-cannot-${boy.old}`).scrollIntoViewIfNeeded();
    await ph.page.waitForTimeout(300);
    await ph.page.screenshot({ path: `${process.env.SHOTS}/pick-cannot-390-${scheme}.png` });
  }
  ok("the save button and the list are both reachable without leaving the dialog", await ph.page.evaluate(() => {
    const dlg = document.querySelector('[data-testid="pick-side"]'), save = document.querySelector('[data-testid="pick-side-save"]');
    const r = dlg.getBoundingClientRect(), s = save.getBoundingClientRect();
    return s.bottom <= r.bottom + 1 && s.top >= r.top && r.width <= window.innerWidth;
  }));
  await ph.page.keyboard.press("Escape");
  await ph.page.waitForTimeout(300);
  ok("Escape closes it, and focus comes back to its button", await tid(ph.page, "pick-side").count() === 0 && await ph.page.evaluate(() => document.activeElement?.getAttribute("data-testid")) === "pick-side-open");
  ok("closing saved nothing", JSON.stringify(await side(M)) === JSON.stringify(keep));
  ok("no page errors on the phone", ph.errors.length === 0, ph.errors.join(" | "));
  await ph.ctx.close();

  // ══ 8. Playing a boy up ════════════════════════════════════════════════
  group("8. Playing up: a U13 boy added to the U14A side and saved; a boy too old is refused beside him; another school's boy is never offered");
  const mkBoy = async (schoolId, team, name, born, no) => {
    const id = (await q(`insert into player (school_id, team_code, full_name, squad_no, playing_role, born) values ($1, $2, $3, $4, 'batter', current_date - interval '${born}') returning id`, [schoolId, team, name, no]))[0].id;
    if (born.startsWith("12")) {
      await call(`/api/players/${id}/guardians`, { method: "POST", token: principal, body: { guardianId: GUARDIAN, relationship: "parent" } });
      await call(`/api/players/${id}/guardians/verify`, { method: "POST", token: registrar, body: { guardianId: GUARDIAN, consentVersion: "popia-2026-01" } });
    }
    return id;
  };
  const UP = await mkBoy(HIL, "U13A", "Verify Up Young", "12 years 6 months", 71);
  const ELDER = await mkBoy(HIL, "1XI", "Verify Up Elder", "20 years", 72);
  const STRANGER = await mkBoy(WES, "U13A", "Verify Up Stranger", "12 years 6 months", 73);
  const M2 = (await q(
    `insert into match (school_id, team_code, opponent, starts_at, sport, format, overs, status)
     values ($1, 'U14A', 'Verify Up XI', now() + interval '4 days', 'cricket', 'T20', 20, 'scheduled') returning id`, [HIL]))[0].id;
  ok("the stage is set: three boys on other teams, one at another school, and an empty U14A fixture", !!UP && !!ELDER && !!STRANGER && !!M2 && (await side(M2)).length === 0);
  const coachTok = await login("u14coach@example.invalid");
  const roster = (await call("/api/read/players", { token: coachTok })).body?.rows ?? [];
  console.log(`  (info) the U14A coach's own players read ${roster.some((r) => r.id === STRANGER) ? "DOES" : "does not"} return the other school's boy`);

  const u = await open();
  ok("the U14A coach signs in", await signIn(u.page, "u14coach@example.invalid"));
  await go(u.page, "matches");
  await openDetails(u.page, M2);
  await u.page.waitForTimeout(800);
  await tid(u.page, "pick-side-entry").click();
  ok("the dialog opens", await dialog(u.page));
  ok("the other team's boys are not in the list until the coach asks", await tid(u.page, `pick-${UP}`).count() === 0 && await tid(u.page, `pick-${ELDER}`).count() === 0);
  const openBtn = (await inner(u.page, "pick-other-open")).trim();
  ok("a secondary control says what it does", openBtn === "Add a boy from other sides", openBtn);
  await tid(u.page, "pick-other-open").click();
  await tid(u.page, "pick-other-search").fill("verify up");
  await u.page.waitForTimeout(300);
  const offered = await u.page.$$eval('[data-testid^="pick-other-add-"]', (els) => els.map((e) => e.getAttribute("data-testid").replace("pick-other-add-", "")));
  ok("the finder offers the school's boys on other teams, with their team", offered.length === 2 && offered.includes(UP) && offered.includes(ELDER)
    && /from U13A/.test(await inner(u.page, `pick-other-add-${UP}`)) && /from 1XI/.test(await inner(u.page, `pick-other-add-${ELDER}`)), offered.join(","));
  ok("another school's boy is never offered", !offered.includes(STRANGER) && !/Stranger/.test(await inner(u.page, "pick-side")));
  await tid(u.page, "pick-other-search").fill("stranger");
  await u.page.waitForTimeout(300);
  ok("...not even when searched for by name", await tid(u.page, `pick-other-add-${STRANGER}`).count() === 0 && await tid(u.page, "pick-other-none").count() === 1);
  await tid(u.page, "pick-other-search").fill("verify up");
  await u.page.waitForTimeout(300);
  const f8 = await floors(u.page, "pick-side");
  ok(`1280, finder open: nothing under 12px (${f8.small.length}), nothing under 44px (${f8.tiny.length}), nothing wider (${f8.wide})`, !f8.small.length && !f8.tiny.length && !f8.wide, [...f8.small, ...f8.tiny].slice(0, 4).join(" · "));
  await tid(u.page, `pick-other-add-${UP}`).click();
  await u.page.waitForTimeout(300);
  ok("the U13 boy is in the list, in the XI, marked with his own side", await tid(u.page, `pick-${UP}`).getAttribute("data-picked") === "xi"
    && (await inner(u.page, `pick-from-${UP}`)).trim() === "from U13A");
  ok("...no availability is claimed for him", await tid(u.page, `pick-state-${UP}`).count() === 0 && /availability not shown/.test(await inner(u.page, `pick-nostate-${UP}`)));
  ok("...the finder has closed, and focus is on him in the order", await tid(u.page, "pick-other-search").count() === 0
    && await u.page.evaluate(() => document.activeElement?.getAttribute("data-testid")) === `pick-open-${UP}`);
  ok("the team's own boys carry no mark", await tid(u.page, `pick-from-${boy["01"]}`).count() === 0);
  await tid(u.page, `pick-xi-${boy["01"]}`).click();
  await tid(u.page, "pick-side-save").click();
  await u.page.waitForFunction(() => !document.querySelector('[data-testid="pick-side"]'), null, { timeout: 8000 }).catch(() => {});
  const up1 = await side(M2);
  ok("saved: the database holds the U13 boy in the U14A side", up1.length === 2 && up1.includes("Verify Up Young|1|false") && up1.includes("Verify Pick 01|2|false"), up1.join(" ; "));
  ok("...registered to U13A still", (await q(`select team_code t from player where id = $1`, [UP]))[0].t === "U13A");

  await tid(u.page, "pick-side-entry").click();
  ok("reopened: he stands in the side, still marked from U13A", await dialog(u.page) && await tid(u.page, `pick-${UP}`).getAttribute("data-picked") === "xi"
    && (await inner(u.page, `pick-from-${UP}`)).trim() === "from U13A");
  const before8 = await side(M2);
  await tid(u.page, "pick-other-open").click();
  await tid(u.page, "pick-other-search").fill("elder");
  await u.page.waitForTimeout(300);
  ok("the boy already in the list is not offered again, the elder is", await tid(u.page, `pick-other-add-${UP}`).count() === 0 && await tid(u.page, `pick-other-add-${ELDER}`).count() === 1);
  await tid(u.page, `pick-other-add-${ELDER}`).click();
  await tid(u.page, `pick-cannot-${ELDER}`).waitFor({ timeout: 8000 }).catch(() => {});
  ok("the elder is on the list, not in the side, and the reason is beside him", await tid(u.page, `pick-${ELDER}`).getAttribute("data-picked") === "no"
    && (await inner(u.page, `pick-cannot-${ELDER}`)) === "Can't be picked: too old for this side. The school office moves him" && await tid(u.page, `pick-xi-${ELDER}`).isDisabled());
  // A boy on the side's own list whose family has not agreed, and one whose parent is not linked at all: the same words.
  const WAITING = (await q(`insert into player (school_id, team_code, full_name, squad_no, playing_role, born) values ($1, 'U14A', 'Verify Up Waiting', 74, 'batter', current_date - interval '12 years 6 months') returning id`, [HIL]))[0].id;
  await tid(u.page, "pick-side-close").click();
  await tid(u.page, "pick-side-entry").click();
  await dialog(u.page);
  await tid(u.page, `pick-cannot-${WAITING}`).waitFor({ timeout: 8000 }).catch(() => {});
  ok("a boy whose family has not agreed is marked before he is picked, and can't be", (await inner(u.page, `pick-cannot-${WAITING}`)) === "Can't be picked yet: his family hasn't agreed"
    && await tid(u.page, `pick-xi-${WAITING}`).isDisabled());
  if (process.env.SHOTS) await tid(u.page, `pick-${WAITING}`).scrollIntoViewIfNeeded().then(() => u.page.screenshot({ path: `${process.env.SHOTS}/pick-cannot.png` }));
  const f8w = await floors(u.page, "pick-side");
  ok(`with a boy marked: nothing under 12px (${f8w.small.length}), nothing wider (${f8w.wide})`, !f8w.small.length && !f8w.wide, f8w.small.slice(0, 4).join(" · "));
  // The server still decides: the question unanswered, the elder goes in the draft and the save refuses him.
  await u.page.route("**/squad/check", (r) => r.abort());
  await tid(u.page, "pick-side-close").click();
  await q(`delete from player where id = $1`, [WAITING]);
  await tid(u.page, "pick-side-entry").click();
  await dialog(u.page);
  await tid(u.page, "pick-other-open").click();
  await tid(u.page, "pick-other-search").fill("elder");
  await tid(u.page, `pick-other-add-${ELDER}`).click();
  await u.page.waitForTimeout(500);
  ok("the elder is in the draft, marked from 1XI", await tid(u.page, `pick-${ELDER}`).getAttribute("data-picked") === "xi" && (await inner(u.page, `pick-from-${ELDER}`)).trim() === "from 1XI");
  u.posts.length = 0;
  await tid(u.page, "pick-side-save").click();
  await afterReads(u.page, 1200);
  const refused8 = await inner(u.page, `pick-note-${ELDER}`);
  ok("the trigger's own words are beside him", /Verify Up Elder is (too old to play U14A in 2026|(U\d+|over U19) for \d{4} and cannot play U14A)/.test(refused8), refused8);
  ok("...nobody else carries a note, the screen stays open, one request was made", await u.page.locator('[data-testid^="pick-note-"]').count() === 1 && await tid(u.page, "pick-side").count() === 1 && u.posts.length === 1);
  ok("...and the foot says nothing was saved", /Nothing was saved/.test(await inner(u.page, "pick-side-said")));
  ok("nothing was saved or withdrawn: the side stands row for row", JSON.stringify(await side(M2)) === JSON.stringify(before8)
    && (await q(`select count(*)::int n from match_squad where match_id = $1 and withdrawn`, [M2]))[0].n === 0);
  ok("the elder never reached the database", (await q(`select count(*)::int n from match_squad where player_id = $1`, [ELDER]))[0].n === 0);
  const f8b = await floors(u.page, "pick-side");
  ok(`with the refusal beside him: nothing under 12px (${f8b.small.length}), nothing under 44px (${f8b.tiny.length})`, !f8b.small.length && !f8b.tiny.length, [...f8b.small, ...f8b.tiny].slice(0, 4).join(" · "));
  ok("no page errors", u.errors.length === 0, u.errors.join(" | "));
  await u.ctx.close();

  group("8b. At 390 wide, in Daylight, with the finder open");
  const uph = await open({ width: 390, height: 844, theme: "daylight" });
  await signIn(uph.page, "u14coach@example.invalid");
  await go(uph.page, "matches");
  await openDetails(uph.page, M2);
  await uph.page.waitForTimeout(800);
  await tid(uph.page, "pick-side-entry").click();
  await dialog(uph.page);
  await tid(uph.page, "pick-other-open").click();
  await tid(uph.page, "pick-other-search").fill("verify up");
  await uph.page.waitForTimeout(300);
  const f8c = await floors(uph.page, "pick-side");
  ok(`the finder: nothing under 12px (${f8c.small.length}), nothing under 44px (${f8c.tiny.length}), nothing wider than the screen (${f8c.wide})`, !f8c.small.length && !f8c.tiny.length && !f8c.wide, [...f8c.small, ...f8c.tiny].slice(0, 4).join(" · "));
  ok("Daylight draws it on a light page", /rgb\((2[0-9]{2}|1[89][0-9]), /.test(f8c.bg), f8c.bg);
  await uph.ctx.close();

  group("9. The away side: his own sheet on his Coach tab, his own boys' answers in the picker, never the host's");
  // The match-day walk (16 Dec 2026): the readiness read joined the host's boys alone, so the visiting coach's Coach
  // tab said "No sheet has been published" over the eleven he had named, and his picker read nothing and said
  // availability showed for the home side only. It answers for each side's own boys now, as availability does.
  const MA = (await q(
    `insert into match (school_id, team_code, away_school_id, away_team_code, opponent, starts_at, sport, format, overs, status)
     values ($1, '1XI', $2, '1XI', 'Westville Boys'' High 1XI', now() + interval '5 days', 'cricket', 'T20', 20, 'scheduled') returning id`, [HIL, WES]))[0].id;
  // The seed's Westville 1XI (two boys): the whole side, named.
  const wesXI = await q(`select id, full_name from player where school_id = $1 and team_code = '1XI' order by full_name limit 11`, [WES]);
  const N = wesXI.length;
  const hilBoys = (await q(`select full_name from player where school_id = $1`, [HIL])).map((r) => r.full_name);
  const awayTok = await login("coach.wes@example.invalid");
  const named = await call(`/api/matches/${MA}/squad`, { method: "POST", token: awayTok,
    body: { side: "away", players: wesXI.map((b, i) => ({ playerId: b.id, battingNo: i + 1 })) } });
  ok(`the away school's coach names his side through the route, all ${N} (${named.status})`, named.status === 200 && N >= 2 && named.body?.selected === N, JSON.stringify(named.body));
  const readinessAs = async (tok) => (await call(`/api/read/readiness?matchId=${MA}`, { token: tok })).body?.rows ?? null;
  const awayRows = await readinessAs(awayTok);
  ok("the readiness read answers him for his own side: his boys, selected away, and no Hilton boy",
     Array.isArray(awayRows) && awayRows.filter((r) => r.selected && r.selected_side === "away").length === N
     && !awayRows.some((r) => hilBoys.includes(r.full_name)), JSON.stringify(awayRows?.map((r) => [r.full_name, r.selected_side])));
  // A visiting parent (an invented Westville mother, her link verified and agreed): her own son, and nobody else.
  const [son, brother] = wesXI;
  const VISIT_PARENT = "visiting.parent.pick@example.invalid";
  const vp = (await q(`insert into app_user (school_id, email, name, role) values ($1, $2, 'V Parent', 'guardian')
                         on conflict (email) do update set name = excluded.name returning id`, [WES, VISIT_PARENT]))[0].id;
  const vpAsg = (await q(`insert into role_assignment (person_id, role, school_id) values ($1, 'guardian', $2) returning id`, [vp, WES]))[0].id;
  await q(`insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at,
                                           consent_state, consent_version, consent_at, created_by, valid_from)
           values ($1, $2, 'parent', 'verified', $3, now() - interval '30 days', 'granted', 'popia-2026-01', now() - interval '30 days', $3, current_date - 30)`,
    [vpAsg, son.id, "88888888-0000-0000-0000-00000000000d"]);
  const parentRows = await readinessAs(await login(VISIT_PARENT));
  ok(`a visiting parent reads the readiness of her own son alone (${parentRows?.length} row)`,
     Array.isArray(parentRows) && parentRows.length === 1 && parentRows[0].player_id === son.id
     && !parentRows.some((r) => r.player_id === brother?.id || hilBoys.includes(r.full_name)), JSON.stringify(parentRows?.map((r) => r.full_name)));
  const homeRows = await readinessAs(await login("coach@example.invalid"));
  ok("...and the host's coach none of Westville's boys", Array.isArray(homeRows) && !homeRows.some((r) => wesXI.some((b) => b.id === r.player_id)),
     JSON.stringify(homeRows?.map((r) => r.full_name)));
  const aw = await open();
  const reads = [];
  aw.page.on("request", (r) => { const p = new URL(r.url()).pathname; if (/\/api\/read\/readiness$/.test(p)) reads.push(p); });
  ok("the away school's coach signs in", await signIn(aw.page, "coach.wes@example.invalid"));
  const opened = await openMatch(aw.page, MA);
  ok("he opens the shared fixture", opened);
  if (opened) {
    await coachTab(aw.page);
    await aw.page.waitForSelector('[data-testid="coach-side-foot"]', { timeout: 8000 }).catch(() => {});
    const sideText = await inner(aw.page, "coach-side");
    const listed = await aw.page.$$eval('[data-testid^="coach-side-"][data-state]', (els) => els.map((e) => e.getAttribute("data-testid").replace("coach-side-", "")));
    ok(`his Coach tab's side is his sheet, not "No sheet has been published" ("${await inner(aw.page, "coach-side-foot")}")`,
       !/No sheet has been published/.test(sideText) && new RegExp(`^${N} named\\b`).test(await inner(aw.page, "coach-side-foot")), sideText.slice(0, 300));
    ok("...each of his side, and nobody else", listed.length === N && wesXI.every((b) => listed.includes(b.id)), JSON.stringify(listed));
    const tabText = await inner(aw.page, "mc-coach");
    ok("...and no Hilton boy anywhere on his Coach tab", tabText.length > 0 && !hilBoys.some((n) => tabText.includes(n)), hilBoys.filter((n) => tabText.includes(n)).join(", "));
    const opener = (await tid(aw.page, "pick-side-open").count()) ? "pick-side-open" : null;
    ok("the Coach tab offers him Change the side", opener !== null && /Change the side/.test(await inner(aw.page, "pick-side-open")));
    if (opener) {
      reads.length = 0;   // the Coach tab's own panels read what they read; only the picker's reads count
      await tid(aw.page, opener).click();
      ok("the dialog opens", await dialog(aw.page));
      await aw.page.waitForSelector('[data-testid^="pick-state-"]', { timeout: 8000 }).catch(() => {});
      ok("the readiness read is made for the away end", reads.length >= 1, reads.join(","));
      ok("...his boys' answers are drawn beside them", await aw.page.locator('[data-testid^="pick-state-"]').count() >= N);
      ok("...and no line says availability is the home side's alone", await tid(aw.page, "pick-side-away-note").count() === 0
         && !/home side only/i.test(await inner(aw.page, "pick-side")));
      const dialogText = await inner(aw.page, "pick-side");
      ok("...and no Hilton boy is offered", dialogText.length > 0 && !hilBoys.some((n) => dialogText.includes(n)), hilBoys.filter((n) => dialogText.includes(n)).join(", "));
      await aw.page.keyboard.press("Escape");
    }
    ok("no console errors (the away coach)", aw.errors.length === 0, aw.errors.join(" | "));
  }
  await aw.ctx.close();
  const homeCoach = await open();
  await signIn(homeCoach.page, "u14coach@example.invalid");
  await go(homeCoach.page, "matches");
  await openDetails(homeCoach.page, M2);
  await homeCoach.page.waitForTimeout(800);
  await tid(homeCoach.page, "pick-side-entry").click();
  await dialog(homeCoach.page);
  ok("the home coach is not told availability is missing", await tid(homeCoach.page, "pick-side-away-note").count() === 0);
  await homeCoach.ctx.close();

  group("10. The toss, once the scorer has recorded it; and the coach's shots");
  await q(`insert into match_toss (match_id, school_id, won_by, decision) values ($1, $2, 'home', 'bat')`, [M, HIL]);
  for (const [w, h, theme] of [[1366, 900, "floodlit"], [1366, 900, "daylight"], [390, 844, "floodlit"], [390, 844, "daylight"]]) {
    const v = await open({ width: w, height: h, theme });
    await signIn(v.page, "u14coach@example.invalid");
    await go(v.page, "matches");
    await openDetails(v.page, M);
    await afterReads(v.page, 800);
    await tid(v.page, "pick-side-entry").click();
    await dialog(v.page);
    const toss = (await inner(v.page, "pick-toss")).trim();
    ok(`${w} ${theme}: the toss is one line, in words`, /^.+ won the toss and chose to bat\.$/.test(toss), toss);
    const fv = await floors(v.page, "pick-side");
    ok(`${w} ${theme}: nothing under 12px (${fv.small.length}), nothing tapped under 44px (${fv.tiny.length}), nothing wider (${fv.wide})`, !fv.small.length && !fv.tiny.length && !fv.wide, [...fv.small, ...fv.tiny].slice(0, 4).join(" · "));
    if (w > 1000) ok(`${w}: the order and the reserves stand side by side`, await v.page.evaluate(() => {
      const a = document.querySelector('[data-testid="pick-order"]')?.getBoundingClientRect(), b = document.querySelector('[data-testid="pick-reserves"]')?.getBoundingClientRect();
      return !!a && !!b && b.left >= a.right;
    }));
    if (SHOTS) {
      await v.page.screenshot({ path: `${SHOTS}/pick-side-${w}-${theme}.png` });
      if (w < 500) {
        await tid(v.page, "pick-reserves").scrollIntoViewIfNeeded().catch(() => {});
        await v.page.screenshot({ path: `${SHOTS}/pick-side-${w}-${theme}-reserves.png` });
      }
    }
    ok(`${w} ${theme}: no page errors`, v.errors.length === 0, v.errors.join(" | "));
    await v.ctx.close();
  }

  ok("the API raised nothing unexpected",!apiErr.join("").match(/Unhandled|TypeError|ReferenceError/), apiErr.join("").slice(0, 300));
  // ══ 11. The side picked for him, and dragged with a finger ═════════════
  group("11. Pick the side for me, and a finger on a phone, as an iPhone reads it (Kameel, 31 Dec 2026)");
  await fingerAndFill();
} catch (e) {
  fail++;
  console.log("  ✗ the walk itself threw", e?.stack ?? e);
} finally {
  await browser.close().catch(() => {});
  web.close();
  apiProc.kill();
  await owner.end().catch(() => {});
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
