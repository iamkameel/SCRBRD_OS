#!/usr/bin/env node
/**
 * The boarding house, slice 1 (docs/design/BOARDING_HOUSE.md, db/233), by the
 * people it is for, on a phone at 390, from signing in.
 *
 *   1. OFF, as every school is: the office, a parent, the coach and the
 *      principal open every page they have, and none says a word of it.
 *   2. THE OFFICE adds a house, a boy to it, a list; is told what is wrong with a
 *      bad line; moves a boy, ends one, puts a wrong one right, takes a wrong boy
 *      off; and prints the day sheet of a match day.
 *   3. HIS PARENT reads "He boards at"; another boy's reads nothing.
 *   4. HIS COACH, on the same pages, reads no word of it, and every route
 *      refuses him.
 *   5. OFF again: gone from the office's page and from his parent's.
 *
 * Leaves the database as it found it.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-boarding.mjs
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
import { afterReads } from "./walk-wait.mjs";
import { destLocator } from "./walk-nav.mjs";

const WEB_PORT = port(4493);
const API_PORT = port(9293);
const API = `http://127.0.0.1:${API_PORT}`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };
const SCHOOL = "11111111-1111-1111-1111-111111111111";
const BOY = "aaaaaaaa-0000-0000-0000-000000000005";

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 240)}` : ""); } };
const group = (t) => console.log("\n" + t);

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "walk-not-a-key", WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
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

/** A sitting: its page, its errors, and every answer the API sent it. */
async function open({ phone = false, theme = "floodlit", reduced = false } = {}) {
  const ctx = await browser.newContext({
    viewport: phone ? { width: 390, height: 844 } : { width: 1366, height: 900 },
    ...(phone ? { isMobile: true, hasTouch: true } : {}),
    ...(reduced ? { reducedMotion: "reduce" } : {}),
  });
  await offline(ctx);
  const page = await ctx.newPage();
  const errors = [], refusals = [], reads = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    const t = m.text();
    if (/\[scrbrd\] getData\(/.test(t)) refusals.push(t);
    if (m.type() === "error" && !/Failed to load resource/.test(t)) errors.push(`console.error: ${t}`);
  });
  page.on("response", (r) => { if (r.url().startsWith(API)) reads.push(r.text().then((t) => ({ url: r.url(), t }), () => ({ url: r.url(), t: "" }))); });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};
    try { localStorage.setItem("scrbrd:theme", ${JSON.stringify(theme)}); } catch (e) {}`);
  await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
  return { ctx, page, errors, refusals, reads };
}
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const inner = (page, id) => tid(page, id).innerText({ timeout: 4000 }).catch(() => "");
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
  const re = new RegExp(email.replace(/[.]/g, "\\."));
  if (!(await click(page, re, 3000))) await page.fill("#login-email", email);
  await click(page, /^Sign In$/, 5000);
  await afterReads(page, 2200);
  return /Match Centre|Dashboard|Today|Matches/i.test(await page.$eval("body", (el) => el.innerText)) || (await tid(page, "persona-bar").count()) === 1;
}
async function go(page, key) {
  const l = await destLocator(page, key);
  if (!(await l.count())) return false;
  try { await l.click({ timeout: 6000 }); } catch { return false; }
  await afterReads(page, 1800);
  // On a phone the accounts and the clearance register open on who there is to chase.
  if (key === "staff") for (const all of ["people-everyone", "clearance-everybody"]) if (await tid(page, all).count()) await tid(page, all).click({ timeout: 5000 });
  return true;
}
/** Text under 12px, and controls under 44px, inside each root, as drawn. */
async function floors(page, roots) {
  return page.evaluate((sel) => {
    const small = [], tiny = [];
    for (const root of document.querySelectorAll(sel)) {
      for (const n of [root, ...root.querySelectorAll("*")]) {
        if (n.closest(".sr-only")) continue;
        const cs = getComputedStyle(n);
        const own = [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
        if (own && parseFloat(cs.fontSize) < 12) small.push(`${n.tagName} ${cs.fontSize} "${n.textContent.trim().slice(0, 30)}"`);
        if (/^(BUTTON|SELECT|TEXTAREA)$/.test(n.tagName) || (n.tagName === "INPUT" && !["checkbox", "radio"].includes(n.type))) {
          const r = n.getBoundingClientRect();
          if (r.height && r.height < 43.99) tiny.push(`${n.tagName} ${Math.round(r.height)}px "${(n.textContent || n.id).trim().slice(0, 30)}"`);
        }
      }
    }
    return { small, tiny };
  }, roots);
}
const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const fits = async (page, what, roots) => {
  const f = await floors(page, roots);
  ok(`${what}: nothing past the edge, under 12px or tapped under 44px`, (await wide(page)) <= 0 && !f.small.length && !f.tiny.length, JSON.stringify([await wide(page), f]));
};

const NAIDOO = "aaaaaaaa-0000-0000-0000-000000000003", CELE = "aaaaaaaa-0000-0000-0000-000000000004";
const WORD = /\bboard(er|ers|ing|s at)\b|\bhis house\b|Walk (North|South) House/i;
// Every destination there is: a person is taken to the ones he has.
const DESTS = ["home", "dashboard", "matches", "fixtures", "squad", "players", "team", "training", "skills", "injuries", "logistics", "fields", "officials",
  "management", "staff", "record", "modules", "settings", "notifications", "analytics", "competitions", "leagues", "family", "children", "file", "me", "passport", "audit", "access", "school", "queue"];
/** What this person reads on every page he has, and on every Management tab: the pages with a word of boarding on them. */
async function sweep(page) {
  const found = [], seen = [];
  const read = async (where) => { const t = await page.$eval("body", (el) => el.innerText); seen.push(where); const m = WORD.exec(t); if (m) found.push(`${where}: "${t.slice(Math.max(0, m.index - 30), m.index + 40).replace(/\n/g, " ")}"`); };
  await read("first");
  for (const k of DESTS) {
    if (!(await go(page, k))) continue;
    await read(k);
    if (k === "management") for (const t of await page.locator('[data-testid^="mgmt-tab-"]').all()) { await t.click({ timeout: 4000 }).catch(() => {}); await afterReads(page, 600); await read(`management ${await t.innerText()}`); }
    if (k === "squad") { const b = page.getByText("R Pillay").first(); if (await b.count()) { await b.click({ timeout: 3000 }).catch(() => {}); await afterReads(page, 800); await read("his page"); await page.keyboard.press("Escape"); } }
    for (const o of await page.locator(`[data-testid="family-open-record-${BOY}"], [data-testid="me-record-show"]`).all()) { await o.click({ timeout: 3000 }).catch(() => {}); await afterReads(page, 500); await read(`${k} record`); }
  }
  return { found, seen };
}
const token = async (email) => (await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, deviceId: "walk-boarding" }) })).json()).token;
const call = async (t, path, body) => { const r = await fetch(API + path, { method: body ? "POST" : "GET", headers: { authorization: `Bearer ${t}`, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, body: await r.json().catch(() => null) }; };
const grant = (on) => q(`insert into feature_grant (key, school_id, granted, note) values ('boarding', $1, $2, 'the boarding walk ' || clock_timestamp()::text)
                         on conflict (key, school_id) do update set granted = excluded.granted, note = excluded.note`, [SCHOOL, on]);
const day = (n) => new Date(Date.now() + n * 864e5).toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" });
const SWEPT = [["the office", "registrar@example.invalid"], ["his parent", "parent@example.invalid"], ["his coach", "coach@example.invalid"], ["the principal", "principal@example.invalid"]];
let M = null;
async function cleanup() {
  await q(`delete from boarding_house where school_id = $1 and name like 'Walk %'`, [SCHOOL]);
  await q(`delete from feature_grant where key = 'boarding' and school_id = $1`, [SCHOOL]);
  if (M) await q(`delete from match where id = $1`, [M]);
}

try {
  for (let i = 0; i < 80; i++) { try { if ((await (await fetch(`${API}/api/health`)).json()).db === "ok") break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 250)); }
  await cleanup();

  group("1. Off, as every school is: no word of it anywhere");
  for (const [who, email] of SWEPT) {
    const d = await open({ phone: true });
    ok(`${who} signs in at 390`, await signIn(d.page, email));
    const s = await sweep(d.page);
    ok(`${who} opens ${s.seen.length} pages and none says it`, s.seen.length >= 4 && !s.found.length, s.found.join(" | "));
    const named = d.reads.filter((r) => WORD.test(r.t) && !/my_features/.test(r.url));
    ok(`...nor does any answer the server sent ${who}`, !named.length, named.map((r) => r.url).join(" "));
    ok("...and no errors on the page", !d.errors.length, d.errors.join(" | "));
    await d.ctx.close();
  }
  const offT = await token("registrar@example.invalid");
  ok("off, the server refuses the office itself", (await call(offT, `/api/boarding/schools/${SCHOOL}`)).status === 403
     && (await call(offT, "/api/boarding/houses", { schoolId: SCHOOL, name: "Walk Early House" })).status === 403);

  group("2. The office writes down its houses and its boys");
  await grant(true);
  M = (await q(`insert into match (school_id, team_code, opponent, starts_at, format, overs, status)
                values ($1, '1XI', 'Walk Visitors', ($2 || ' 10:00 Africa/Johannesburg')::timestamptz, '50', 50, 'scheduled') returning id`, [SCHOOL, day(0)]))[0].id;
  await q(`insert into match_squad (match_id, player_id, side, batting_no) values ($1, $2, 'home', 1), ($1, $3, 'home', 2)`, [M, BOY, NAIDOO]);
  await q(`insert into trip (match_id, school_id, depart_at, return_at) values ($1, $2, ($3 || ' 06:15 Africa/Johannesburg')::timestamptz, ($3 || ' 18:30 Africa/Johannesburg')::timestamptz)`, [M, SCHOOL, day(0)]);
  const o = await open({ phone: true }), O = o.page;
  ok("the office signs in at 390", await signIn(O, "registrar@example.invalid") && await go(O, "management"));
  await tid(O, "mgmt-tab-boarding").click();
  await tid(O, "house-add").waitFor({ timeout: 8000 });
  await fits(O, "the empty page", '[data-testid="boarding-office"]');
  const house = async (name, b, s) => {
    await tid(O, "house-add").click();
    await tid(O, "house-name").fill(name); if (b) { await tid(O, "house-breakfast").fill(b); await tid(O, "house-supper").fill(s); }
    await tid(O, "house-save").click(); await afterReads(O, 700);
  };
  await house("Walk North House", "06:45", "18:00");
  ok("a house is added, and the page says so", /Walk North House is added/.test(await inner(O, "boarding-said")), await inner(O, "boarding-office"));
  await house("Walk North House");
  ok("the same name again is refused in words", /already a house with that name/.test(await O.locator('[role="dialog"]').innerText()));
  await tid(O, "house-name").fill("Walk South House"); await tid(O, "house-save").click(); await afterReads(O, 700);

  await tid(O, "boarder-add").click();
  await tid(O, "boarder-find").fill("Pillay"); await tid(O, "boarder-player").selectOption(BOY); await tid(O, "boarder-from").fill(day(-30));
  await fits(O, "adding a boy", '[role="dialog"]');
  await tid(O, "boarder-save").click(); await afterReads(O, 700);
  ok("a boy is down for it", /R Pillay boards at Walk North House from/.test(await inner(O, "boarding-said")) && /Full · since/.test(await inner(O, `boarder-${BOY}`)), await inner(O, "boarding-said"));

  await tid(O, "list-open").click();
  await tid(O, "list-text").fill("Name\tHouse\tBoards\nR Pillay\tWalk North House\tfull\nS Naidoo\tWalk South House\tweekly\nNobody Known\tWalk South House\tfull\nM Cele\tWalk Nowhere\tfull");
  await tid(O, "list-check").click(); await afterReads(O, 700);
  const lines = await inner(O, "list-checked");
  ok("his own list is checked line by line, in words", /Already there/.test(lines) && /Walk South House, weekly/.test(lines) && /No boy of that name/.test(lines) && /Choose one of your houses/.test(lines), lines);
  ok("...and nothing is saved, nor offered, while a line is wrong", await tid(O, "list-save").count() === 0 && (await q(`select count(*)::int n from boarder where player_id = $1`, [NAIDOO]))[0].n === 0);
  await fits(O, "the list", '[role="dialog"]');
  await tid(O, "list-text").fill("S Naidoo, Walk South House, weekly\nM Cele, Walk South House, full");
  await tid(O, "list-check").click(); await afterReads(O, 700);
  await tid(O, "list-save").click(); await afterReads(O, 700);
  ok("put right, the list goes in", /2 boys are on the list/.test(await inner(O, "boarding-said")) && /Weekly/.test(await inner(O, `boarder-${NAIDOO}`)), await inner(O, "boarding-said"));

  const change = async (id, what, fill = async () => {}) => {
    await tid(O, `boarder-change-${id}`).first().click(); await tid(O, "change-what").selectOption(what); await fill();
    await tid(O, "change-save").click(); await afterReads(O, 700);
  };
  await change(CELE, "never");
  ok("the wrong boy is taken off", await tid(O, `boarder-${CELE}`).count() === 0 && (await q(`select withdrawn_why from boarder where player_id = $1`, [CELE]))[0]?.withdrawn_why === "never_there");
  await change(NAIDOO, "right", async () => { await tid(O, "change-from").fill(day(-20)); await fits(O, "putting one right", '[role="dialog"]'); });
  ok("a wrong date is put right, and the wrong row is kept beside it", (await q(`select count(*)::int n from boarder where player_id = $1`, [NAIDOO]))[0].n === 2
     && (await q(`select valid_from::text f from boarder where player_id = $1 and withdrawn_at is null`, [NAIDOO]))[0].f === day(-20));
  await change(BOY, "end", async () => { await tid(O, "change-from").fill(day(-30)); });
  ok("an end on the day he starts is refused, and says what to do", /He never boarded there/.test(await O.locator('[role="dialog"]').innerText()));
  await tid(O, "change-from").fill(day(-1)); await tid(O, "change-save").click(); await afterReads(O, 700);
  ok("one is ended", /stops boarding on/.test(await inner(O, "boarding-said")) && /Stopped in the last year · 1/.test(await inner(O, "boarding-ended")));
  await tid(O, "boarding-ended").locator("summary").click();
  await change(BOY, "right", async () => { await tid(O, "change-until").fill(""); });
  ok("...and an end that was wrong is put right", (await q(`select count(*)::int n from boarder where player_id = $1 and withdrawn_at is null and valid_until is null`, [BOY]))[0].n === 1, await inner(O, "boarding-said"));

  await tid(O, "sheet-show").click(); await afterReads(O, 900);
  const sheet = (await Promise.all((await tid(O, "sheet-house").all()).map((x) => x.innerText()))).join("\n");
  ok("the day sheet names each house's boys, their match, their bus and their meals",
     /Walk North House[\s\S]*R Pillay[\s\S]*1XI v Walk Visitors[\s\S]*Leaves 06:15 · due back 18:30 · bus · early breakfast, late supper/.test(sheet) && /Walk South House[\s\S]*S Naidoo/.test(sheet), sheet);
  await fits(O, "the whole page", '[data-testid="boarding-office"]');
  await O.emulateMedia({ media: "print" });
  const paper = await tid(O, "sheet-paper").innerText();
  ok("on paper: one page a house, and a box for back", await tid(O, "paper-house").count() === 2 && await tid(O, "sheet-paper").isVisible()
     && (paper.match(/Back: time and initials/g) ?? []).length === 2 && /missing boy/.test(paper), paper);
  await O.pdf?.({ path: process.env.SHOTS ? `${process.env.SHOTS}/paper.pdf` : undefined, preferCSSPageSize: true }).catch(() => {});
  await O.emulateMedia({ media: null });
  if (process.env.SHOTS) await O.screenshot({ path: `${process.env.SHOTS}/office.png`, fullPage: true });
  await tid(O, "sheet-day").fill(day(200)); await tid(O, "sheet-show").click(); await afterReads(O, 700);
  ok("a day nobody plays says so", /No boarder is on a team sheet/.test(await inner(O, "sheet-none")));
  await tid(O, "house-edit").first().click(); await tid(O, "house-close").click(); await afterReads(O, 700);
  ok("a house with boys in it is not closed, and says why", /Boys still board there/.test(await O.locator('[role="dialog"]').innerText()));
  ok("no errors on the page", !o.errors.length, o.errors.join(" | "));
  await o.ctx.close();

  group("3. His parent reads his house; another boy's parent reads nothing of him");
  const m = await open({ phone: true, theme: "daylight" }), P = m.page;
  ok("his parent signs in at 390", await signIn(P, "parent@example.invalid"));
  for (const k of ["family", "file"]) if (await go(P, k)) break;
  const said = await inner(P, `boards-at-${BOY}`);
  ok("she reads \"He boards at Walk North House.\", who sees it, and who puts it right", /He boards at Walk North House\./.test(said) && /Only his family and the school office/.test(said) && /tell the office/.test(said), said);
  await fits(P, "her page", '[data-testid="family-file"]');
  if (process.env.SHOTS) await P.screenshot({ path: `${process.env.SHOTS}/parent.png` });
  ok("no errors on the page", !m.errors.length, m.errors.join(" | "));
  await m.ctx.close();
  const mine = async (email) => (await call(await token(email), "/api/boarding/mine")).body?.rows ?? [];
  ok("another boy's parent reads nothing", (await mine("parent.whitfield@example.invalid")).length === 0);
  ok("and hers is her own boy's alone", (await mine("parent.naidoo@example.invalid")).every((r) => r.playerId === NAIDOO));
  ok("he reads his own", (await mine("pillay@example.invalid")).every((r) => r.playerId === BOY && r.self));

  group("4. His coach reads no word of it");
  const c = await open({ phone: true });
  ok("the coach signs in at 390", await signIn(c.page, "coach@example.invalid"));
  const cs = await sweep(c.page);
  ok(`on ${cs.seen.length} pages, his boy's own among them, nothing says it`, cs.seen.includes("his page") && !cs.found.length, `${cs.seen.join(" ")} | ${cs.found.join(" | ")}`);
  const leaked = c.reads.filter((r) => WORD.test(r.t) && !/my_features/.test(r.url));
  ok("...nor any answer the server sent him", !leaked.length, leaked.map((r) => r.url).join(" "));
  await c.ctx.close();
  const row = (await q(`select id, house_id from boarder where player_id = $1 and withdrawn_at is null`, [BOY]))[0];
  for (const email of ["coach@example.invalid", "principal@example.invalid", "parent@example.invalid", "registrar.wes@example.invalid"]) {
    const t = await token(email), body = { playerId: BOY, houseId: row.house_id, kind: "full", from: day(0), on: day(0), schoolId: SCHOOL, name: "Walk Third House", rows: [{ playerId: BOY }], commit: true };
    const got = [await call(t, `/api/boarding/schools/${SCHOOL}`), await call(t, `/api/boarding/schools/${SCHOOL}/sheet?day=${day(0)}`)];
    for (const p of [`schools/${SCHOOL}/upload`, "houses", `houses/${row.house_id}`, `houses/${row.house_id}/close`, "boarders", `boarders/${row.id}/end`, `boarders/${row.id}/put-right`, `boarders/${row.id}/never`]) got.push(await call(t, `/api/boarding/${p}`, body));
    ok(`${email}: every one of the ten doors is refused`, got.every((r) => r.status === 403) && !/Walk (North|South)/.test(JSON.stringify(got)), got.map((r) => r.status).join(" "));
  }

  group("5. Switched off again, it is gone");
  await grant(false);
  for (const [who, email] of SWEPT.slice(0, 2)) {
    const d = await open({ phone: true });
    ok(`${who} signs in`, await signIn(d.page, email));
    const s = await sweep(d.page);
    ok(`${who} reads no word of it on ${s.seen.length} pages`, !s.found.length, s.found.join(" | "));
    await d.ctx.close();
  }
  ok("...and the places it kept are still there for the day it is on again", (await q(`select count(*)::int n from boarder where player_id = $1 and withdrawn_at is null`, [BOY]))[0].n === 1);
} catch (e) {
  fail++; console.log("  ✗ the walk stopped:", e.message.slice(0, 600));
} finally {
  await cleanup().catch((e) => { fail++; console.log("  ✗ cleanup:", e.message); });
  await browser.close(); web.close(); apiProc.kill(); await pool.end();
}
if (fail && apiErr.length) console.log(apiErr.join("").slice(-800));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
