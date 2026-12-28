#!/usr/bin/env node
/**
 * Squad: answers first, on a phone (redesign slice 20,
 * docs/redesign/DESIGN_DIRECTION_SLICES.md §5).
 *
 * The coach of the 1XI opens Squad at 390 × 844 the Thursday before a
 * fixture (an invented one, made here, about twenty hours off):
 *
 *   1. The lead is in the first screen: the fixture, "n in · n out ·
 *      n not answered", and "Chase n", whose n is the number the queue
 *      counts from the side's readiness for the same fixture.
 *   2. The boys are rows, grouped not answered, asked again, out, doubtful,
 *      in; each role in words; an injured boy's row says when he is back,
 *      never the injury, and offers no keys.
 *   3. Nothing read under 12px, every control 44 × 44 with 16px type, no
 *      sideways scroll.
 *   4. "Chase" takes the focus to the boys who have not answered; one tap
 *      answers for a boy, his row stays where it was and says "Saved", and
 *      the lead counts one fewer.
 *   5. Offline: the keys are off and the list says "Answers can't be sent
 *      without signal".
 *   6. Everyone answered: "Pick the side", which opens the fixture's Coach
 *      tab.
 *   7. At 1366, in Floodlit and in Daylight: the floors again, and a
 *      screenshot of each (SHOTS=<dir>).
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-squad-lead.mjs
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
import { destLocator } from "./walk-nav.mjs";

const WEB_PORT = port(4391);
const API_PORT = port(8891);
const API = `http://127.0.0.1:${API_PORT}`;
const HIL = "11111111-1111-1111-1111-111111111111";
const GROUND = "ffffffff-0000-0000-0000-000000000001";
const OPPONENT = "Riverside Walk XI";
const SHOTS = process.env.SHOTS || null;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".map": "application/json" };
const ORDER = ["none", "again", "out", "doubtful", "in", "unlisted"];

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${typeof d === "string" ? d : JSON.stringify(d)}` : ""); } };
const group = (t) => console.log("\n" + t);

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-squad-lead-secret", WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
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
for (let i = 0; i < 40; i++) { try { if ((await fetch(`${API}/api/health`)).ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 250)); }

const tokenFor = async (email) => (await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ email, deviceId: "browser-squad-lead" }) })).json())?.token;
const declare = async (tok, matchId, playerId, status) => (await fetch(`${API}/api/matches/${matchId}/availability`, {
  method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${tok}` }, body: JSON.stringify({ playerId, status }) })).status;

const browser = await chromium.launch({ ...launchOptions() });
const all = [];
async function open({ width = 390, height = 844, theme = null } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, ...(width < 600 ? { isMobile: true, hasTouch: true } : {}) });
  all.push(ctx);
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
  await afterReads(page, 2000);
  return (await page.locator('[data-testid="os-main"]').count()) > 0;
}
async function go(page, key) {
  const l = await destLocator(page, key);
  if (!(await l.count())) return false;
  try { await l.click({ timeout: 6000 }); } catch { return false; }
  await afterReads(page, 1500);
  return true;
}
/** Squad on the 1XI, on our fixture. */
async function squad(page, matchId) {
  if (!(await go(page, "squad"))) return false;
  if (await tid(page, "squad-team-1XI").count()) await tid(page, "squad-team-1XI").click({ timeout: 4000 }).catch(() => {});
  await tid(page, "squad-lead").first().waitFor({ timeout: 8000 }).catch(() => {});
  if (await page.locator('select[aria-label="Which fixture"]').count()) {
    await page.selectOption('select[aria-label="Which fixture"]', matchId).catch(() => {});
    await afterReads(page, 1200);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  return (await tid(page, "squad-lead").count()) === 1;
}
/** The floors inside a root: type under 12px; a control under 44 × 44; a control's type under 16px (only within `ctl`). */
const floors = (page, root, ctl = []) => page.evaluate(({ root, ctl }) => {
  const el = document.querySelector(root);
  if (!el) return { small: ["(not drawn)"], tiny: [], type: [] };
  const small = [], tiny = [], type = [];
  const isCtl = (n) => /^(BUTTON|SELECT|TEXTAREA|SUMMARY)$/.test(n.tagName) || (n.tagName === "INPUT" && !["checkbox", "radio", "hidden"].includes(n.type));
  for (const n of [el, ...el.querySelectorAll("*")]) {
    const cs = getComputedStyle(n);
    if (cs.display === "none" || cs.visibility === "hidden") continue;
    const own = [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
    if (own && parseFloat(cs.fontSize) < 12) small.push(`${n.tagName} ${cs.fontSize} "${n.textContent.trim().slice(0, 30)}"`);
    if (isCtl(n)) {
      const r = n.getBoundingClientRect();
      if (r.height && (r.height < 43.99 || r.width < 43.99)) tiny.push(`${n.tagName} ${Math.round(r.width)}×${Math.round(r.height)} "${(n.textContent || n.id).trim().slice(0, 30)}"`);
      if (ctl.some((s) => n.closest(s)) && !n.closest('[data-testid="squad-panel"]') && parseFloat(cs.fontSize) < 16) type.push(`${n.tagName} ${cs.fontSize} "${n.textContent.trim().slice(0, 30)}"`);
    }
  }
  return { small, tiny, type };
}, { root, ctl });
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const OURS = ['[data-testid="squad-lead"]', '[data-testid="squad-rows"]', '[data-testid="squad-teams"]'];

try {
  // ── The fixture, invented, and some answers ──────────────────────
  // A walk run before this one leaves its fixture behind: postponed, it is nobody's next fixture and holds no ground.
  await q(`update match set status = 'postponed' where school_id = $1 and opponent = $2 and status = 'scheduled'`, [HIL, OPPONENT]);
  const [m] = await q(`insert into match (school_id, team_code, opponent, starts_at, format, overs, status, ground_id)
    values ($1, '1XI', $2, now() + interval '20 hours', 'T20', 20, 'scheduled', $3) returning id`, [HIL, OPPONENT, GROUND]);
  const MATCH = m.id;
  // The seed's 1XI is five boys, two of them injured: five more, invented, so the groups have something to hold.
  const made = await q(`insert into player (school_id, team_code, full_name, squad_no, playing_role, batting_style, bowling_arm, bowling_style, born)
    select $1, '1XI', n.name, n.no, n.role, 'R', n.arm, n.style, current_date - interval '16 years'
      from (values ('A Walkmore', 91, 'bowler', 'R', 'F'), ('B Walkley', 92, 'batter', null, null), ('C Walkden', 93, 'allrounder', 'L', 'M'),
                   ('D Walkers', 94, 'keeper', null, null), ('E Walkton', 95, 'bowler', 'R', 'S')) as n(name, no, role, arm, style)
     where not exists (select 1 from player x where x.school_id = $1 and x.full_name = n.name)
    returning id`, [HIL]);
  const boys = await q(`select p.id, p.full_name from player p where p.school_id = $1 and p.team_code = '1XI'
    and not exists (select 1 from injury i where i.player_id = p.id and coalesce(i.phase <> 'cleared', i.restricted, false))
    order by p.full_name`, [HIL]);
  const coachTok = await tokenFor("coach@example.invalid");
  ok("the 1XI has boys to walk with (the seed's and five invented here)", boys.length >= 6 && !!coachTok, { boys: boys.length, made: made.length });
  const said = [[0, "available"], [1, "available"], [2, "unavailable"], [3, "doubtful"]];
  const codes = [];
  for (const [i, st] of said) codes.push(await declare(coachTok, MATCH, boys[i].id, st));
  ok("four answers recorded through the availability route, as the coach", codes.every((c) => c >= 200 && c < 300), codes);
  const readiness = async () => ((await (await fetch(`${API}/api/read/readiness?matchId=${MATCH}`, { headers: { authorization: `Bearer ${coachTok}` } })).json())?.rows ?? []);
  const queueCount = async () => (await readiness()).filter((r) => (r.team_code == null || r.team_code === "1XI") && r.declared_status == null).length;
  const N = await queueCount();

  group("1 · At 390: the lead is in the first screen, and its count is the queue's");
  const c = await open();
  ok("the coach signs in", await signIn(c.page, "coach@example.invalid"));
  ok("Squad opens on our fixture's lead", await squad(c.page, MATCH));
  const box = await tid(c.page, "squad-lead").first().boundingBox();
  ok("the whole lead block is in the first screen (390 × 844)", !!box && box.y >= 0 && box.y + box.height <= 844, box);
  ok("...naming the fixture: the day, then 'v' and the other side", new RegExp(`^\\w{3} \\d{1,2} \\w{3}.* v .*${OPPONENT}`).test((await inner(c.page, "squad-lead-fixture")).trim()), await inner(c.page, "squad-lead-fixture"));
  const counts = (await inner(c.page, "squad-lead-counts")).replace(/\s+/g, " ").trim();
  ok(`...'2 in · 1 out · 1 doubtful · ${N} not answered'`, counts === `2 in · 1 out · 1 doubtful · ${N} not answered`, counts);
  ok(`...and one filled button, 'Chase ${N}': the number the queue counts from the side's readiness`, N > 0 && (await inner(c.page, "squad-lead-action")).trim() === `Chase ${N}`, await inner(c.page, "squad-lead-action"));
  ok("the title is the side's name, '1st XI', once", /^1st XI$/m.test(await c.page.locator('[data-testid="os-main"] h2').first().innerText().catch(() => "")));

  group("2 · The boys as rows, grouped, roles in words, an injured boy's status line");
  const rows = await c.page.$$eval('[data-testid="squad-rows"] [data-testid^="squad-row-"]', (els) => els.map((e) => ({ id: e.getAttribute("data-testid").slice(10), group: e.getAttribute("data-group"),
    keys: e.querySelectorAll('[data-testid^="availability-set-"]').length })));
  const seq = rows.map((r) => ORDER.indexOf(r.group));
  ok(`the rows come not answered, asked again, out, doubtful, in (${rows.length} boys)`, rows.length >= 6 && seq.every((v, i) => v >= 0 && (i === 0 || v >= seq[i - 1])), rows.map((r) => r.group).join());
  ok("...the four answered where their answers put them", rows.find((r) => r.id === boys[0].id)?.group === "in" && rows.find((r) => r.id === boys[2].id)?.group === "out" && rows.find((r) => r.id === boys[3].id)?.group === "doubtful");
  const roles = await c.page.$$eval('[data-testid^="squad-role-"]', (els) => els.map((e) => e.innerText));
  ok("roles in words, never RHB · RAF", roles.length > 0 && roles.every((t) => !/\b(RHB|LHB|RA[FMS]|LA[FMS])\b/.test(t)), roles.slice(0, 4));
  const figs = await c.page.$$eval('[data-testid^="squad-figure-"]', (els) => els.map((e) => e.innerText));
  ok("one figure on each row, in words, never a bare tile", figs.length === rows.length && figs.every((t) => /^(Average|\d+ wickets?|No innings yet this season|—)/.test(t)), figs.slice(0, 4));
  const injured = await c.page.$$eval('[data-testid^="squad-injured-"]', (els) => els.map((e) => {
    const row = e.closest('[data-testid^="squad-row-"]');
    return { text: e.innerText.trim(), keys: row ? row.querySelectorAll('[data-testid^="availability-set-"]').length : -1 };
  }));
  const open1 = await q(`select count(distinct p.id)::int as n from player p join injury i on i.player_id = p.id
    where p.school_id = $1 and p.team_code = '1XI' and coalesce(i.phase <> 'cleared', i.restricted, false)`, [HIL]);
  ok(`an injured boy's row: "Injured · back …", no keys (${injured.length} of ${open1[0].n} open on the record)`, injured.length === open1[0].n
    && injured.every((x) => /^Injured( · back \w{3} \d{1,2} \w{3}( \d{4})?)?$/.test(x.text) && x.keys === 0), injured);
  const words = await c.page.locator('[data-testid="squad-rows"]').innerText();
  ok("...and nothing of the injury on the list", !/hamstring|strain|fracture|concussion|sprain|severity|rehab/i.test(words));

  group("3 · The floors at 390");
  const f = await floors(c.page, '[data-testid="os-main"]', OURS);
  ok(`nothing read under 12px (${f.small.length})`, f.small.length === 0, f.small.slice(0, 4).join(" · "));
  ok(`every control at least 44 × 44 (${f.tiny.length})`, f.tiny.length === 0, f.tiny.slice(0, 4).join(" · "));
  ok(`every control on the lead, the switch and the rows at 16px type (${f.type.length})`, f.type.length === 0, f.type.slice(0, 4).join(" · "));
  ok("no sideways scroll", (await sideways(c.page)) <= 1, await sideways(c.page));
  if (SHOTS) await c.page.screenshot({ path: `${SHOTS}/squad-lead-390.png` });

  group("4 · Chase, then one tap answers for a boy without moving his row");
  await tid(c.page, "squad-lead-action").click({ timeout: 4000 });
  await c.page.waitForTimeout(600);
  ok("'Chase' puts the focus on the boys who have not answered", await c.page.evaluate(() => document.activeElement?.id) === "squad-group-none");
  const first = rows.find((r) => r.group === "none" && r.keys === 3);
  const before = rows.map((r) => r.id).join();
  await tid(c.page, `availability-set-${first.id}-available`).click({ timeout: 4000 });
  await afterReads(c.page, 1800);
  const after = await c.page.$$eval('[data-testid="squad-rows"] [data-testid^="squad-row-"]', (els) => els.map((e) => e.getAttribute("data-testid").slice(10)));
  ok("his row stays where it was, and says 'Saved'", before === after.join() && (await inner(c.page, `availability-saved-${first.id}`)).trim() === "Saved",
    (await inner(c.page, `availability-saved-${first.id}`)));
  ok("...his key is pressed, his answer reads Available", await tid(c.page, `availability-set-${first.id}-available`).getAttribute("aria-pressed") === "true"
    && (await inner(c.page, `availability-state-${first.id}`)).trim() === "Available");
  const [row] = await q(`select status, declared_at::text as at from match_availability where match_id = $1 and player_id = $2`, [MATCH, first.id]);
  ok("...the database holds it", row?.status === "available", row);
  await tid(c.page, `availability-set-${first.id}-available`).click({ timeout: 4000 }).catch(() => {});
  await afterReads(c.page, 1200);
  const [again] = await q(`select declared_at::text as at from match_availability where match_id = $1 and player_id = $2`, [MATCH, first.id]);
  ok("...the pressed key, tapped again, sends nothing: the answer on record is the same one", await tid(c.page, `availability-set-${first.id}-available`).getAttribute("aria-disabled") === "true" && again?.at === row?.at, [row?.at, again?.at]);
  ok(`...and the lead counts one fewer: 'Chase ${N - 1}', the queue's number again`, (await queueCount()) === N - 1
    && (N - 1 === 0 ? (await inner(c.page, "squad-lead-action")).trim() !== `Chase ${N}` : (await inner(c.page, "squad-lead-action")).trim() === `Chase ${N - 1}`), await inner(c.page, "squad-lead-action"));

  group("5 · Offline: the keys are off, and the list says why");
  await c.ctx.setOffline(true);
  await c.page.waitForTimeout(600);
  ok("'Answers can't be sent without signal'", (await inner(c.page, "squad-no-signal")).trim() === "Answers can't be sent without signal");
  ok("...and every key is off", await c.page.$$eval('[data-testid^="availability-set-"]', (els) => els.length > 0 && els.every((e) => e.disabled)));
  ok("...with the last read and its time", /^The last read, at \d\d:\d\d\.$/.test((await inner(c.page, "squad-asat")).trim()), await inner(c.page, "squad-asat"));
  await c.ctx.setOffline(false);
  await c.page.waitForTimeout(600);
  ok("back online, the keys are on, and no last-read line", await c.page.$$eval('[data-testid^="availability-set-"]', (els) => els.length > 0 && els.every((e) => !e.disabled))
    && await tid(c.page, "squad-asat").count() === 0);
  ok("no page errors on the phone", c.errors.length === 0, c.errors.slice(0, 3).join(" | "));

  group("6 · Everyone answered: Pick the side, to the fixture's Coach tab");
  for (const r of await readiness()) if (r.declared_status == null || r.declared_status === "needs_reconfirming") await declare(coachTok, MATCH, r.player_id, "available");
  ok("the queue now counts none", (await queueCount()) === 0);
  await go(c.page, "dashboard");
  ok("Squad opens again", await squad(c.page, MATCH));
  ok("'Pick the side' is the lead's button", (await inner(c.page, "squad-lead-action")).trim() === "Pick the side", await inner(c.page, "squad-lead-action"));
  ok("...the counts say nobody is left to answer", / 0 not answered/.test(await inner(c.page, "squad-lead-counts")), await inner(c.page, "squad-lead-counts"));
  await tid(c.page, "squad-lead-action").click({ timeout: 4000 });
  await afterReads(c.page, 2500);
  ok("...and it opens the fixture's Coach tab, where the side is picked", (await tid(c.page, "pick-side-open").count()) > 0 || (await tid(c.page, "coach-week").count()) > 0
    || /The side/.test(await c.page.locator('[data-testid="os-main"]').innerText().catch(() => "")));

  group("7 · At 1366, in both themes");
  for (const theme of ["floodlit", "daylight"]) {
    const d = await open({ width: 1366, height: 900, theme });
    ok(`${theme}: the coach signs in and opens Squad`, await signIn(d.page, "coach@example.invalid") && await squad(d.page, MATCH));
    const fd = await floors(d.page, '[data-testid="os-main"]', OURS);
    ok(`${theme}: nothing under 12px, nothing under 44, 16px controls (${fd.small.length}/${fd.tiny.length}/${fd.type.length})`, !fd.small.length && !fd.tiny.length && !fd.type.length,
      [...fd.small, ...fd.tiny, ...fd.type].slice(0, 4).join(" · "));
    ok(`${theme}: no sideways scroll`, (await sideways(d.page)) <= 1);
    const shown = await d.page.evaluate(() => document.documentElement.getAttribute("data-theme"));
    ok(`${theme}: the theme is the one asked for`, shown === theme, shown);
    if (SHOTS) await d.page.screenshot({ path: `${SHOTS}/squad-lead-1366-${theme}.png`, fullPage: false });
    ok(`${theme}: no page errors`, d.errors.length === 0, d.errors.slice(0, 3).join(" | "));
  }
  await q(`update match set status = 'postponed' where id = $1`, [MATCH]).catch(() => {});
} catch (e) {
  fail++;
  console.log("  ✗ the walk stopped:", e?.stack || e);
} finally {
  for (const x of all) await x.close().catch(() => {});
  await browser.close().catch(() => {});
  await pool.end().catch(() => {});
  web.close();
  apiProc.kill();
}
if (apiErr.length && fail) console.log(apiErr.join("").slice(-1500));
console.log(`\n${"─".repeat(52)}\nBROWSER SQUAD LEAD: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
