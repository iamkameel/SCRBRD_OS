/**
 * Hurt, off the field (db/226), on phones 390 wide, from signing in.
 *
 *   1. The coach's phone has no signal. He records it on the Coach tab; it is kept and says his parents haven't been
 *      told. It goes when the signal is back, from another screen, at the time it happened.
 *   2. The team manager sees it, and says he is back on. The side says he can't be picked yet.
 *   3. His mother has the notice, and his Health says it; a team-mate's father has neither.
 *   4. The physio finds him at the top of Who's out, and records the injury from there. The coach takes back a mistake.
 *   5. Nobody medical at the school: the coach is told whom to ring and who closes it, and the director closes it.
 *
 *   pnpm build && node tools/run-smoke-api.mjs browser-hurt
 * Screenshots go to $HURT_SHOTS (default: ./hurt-shots).
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { HURT, playToday } from "./fixture-hurt.mjs";
import { destLocator } from "./walk-nav.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";

const WEB_PORT = port(5386);
const API_PORT = port(8886);
const API = `http://127.0.0.1:${API_PORT}`;
const SHOTS = process.env.HURT_SHOTS || "hurt-shots";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${d}` : ""); } };
const group = (t) => console.log("\n" + t);

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "walk-not-a-key", SERVE_CLIENT: "apps/web/dist", WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
  stdio: ["ignore", "pipe", "pipe"],
});
const apiErr = [];
apiProc.stderr.on("data", (d) => apiErr.push(d.toString()));
const web = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x").pathname;
  let body, type;
  try { const f = join("apps/web/dist", url === "/" ? "index.html" : url); body = await readFile(f); type = TYPES[extname(f)] ?? "application/octet-stream"; }
  catch { body = await readFile("apps/web/dist/index.html"); type = "text/html"; }
  res.writeHead(200, { "content-type": type });
  res.end(body);
});
await new Promise((r) => web.listen(WEB_PORT, r));

const pool = new pg.Pool({ connectionString: ownerUrl() });
const dbq = async (text, params) => (await pool.query(text, params)).rows;
const browser = await chromium.launch({ ...launchOptions() });
async function open(path) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await offline(ctx);
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  watchReads(page);
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(`console.error: ${m.text()}`); });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await page.goto(`http://localhost:${WEB_PORT}${path}`, { waitUntil: "networkidle" });
  return { ctx, page, errors };
}
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const text = (l) => l.first().innerText().catch(() => "");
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
  if (!(await click(page, new RegExp(email.replace(/[.]/g, "\\.")), 3000))) await page.fill("#login-email", email);
  await click(page, /^Sign In$/, 5000);
  await afterReads(page, 2000);
  return (await page.locator('[data-testid="os-main"]').count()) > 0;
}
const until = async (f, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f().catch(() => false)) return true; await new Promise((r) => setTimeout(r, 200)); } return false; };
/** Every tappable control in `id` is at least 44px, no text is under 12px, and the page doesn't scroll sideways. */
async function floors(page, id, what) {
  const bad = await page.evaluate((sel) => {
    const out = [], box = document.querySelector(`[data-testid="${sel}"]`);
    if (!box) return ["not drawn"];
    for (const el of box.querySelectorAll("button, select, input")) { const r = el.getBoundingClientRect(); if (r.height && r.height < 43.99) out.push(`${el.innerText || el.tagName} ${Math.round(r.height)}px`); }
    for (const el of box.querySelectorAll("*")) if (!el.children.length && el.textContent.trim() && parseFloat(getComputedStyle(el).fontSize) < 12) out.push(`small: ${el.textContent.trim().slice(0, 24)}`);
    if (document.documentElement.scrollWidth > innerWidth) out.push(`page ${document.documentElement.scrollWidth}px wide`);
    return out;
  }, id);
  ok(`${what}: 44px to tap, 12px to read, 390 wide`, bad.length === 0, bad.slice(0, 4).join("; "));
}
const shot = async (page, name, id) => {
  for (const scheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme: scheme }); await page.waitForTimeout(250);
    if (id) await tid(page, id).first().scrollIntoViewIfNeeded().catch(() => {});
    await page.screenshot({ path: join(SHOTS, `${name}-${scheme}.png`) });
  }
};
const { match: M, whitfield: JAMES, pillay: PILLAY, bekker: BEKKER } = HURT;
const NAME = "James Whitfield";
/** On the Coach tab of today's match. */
async function coachTab(email) {
  const p = await open(`/app/matches/${M}`);
  ok(`${email} signs in`, await signIn(p.page, email));
  if (!(await until(async () => (await tid(p.page, "hurt-off").count()) === 1, 5000))) { await click(p.page, /^Coach$/); await until(async () => (await tid(p.page, "hurt-off").count()) === 1); }
  return p;
}
const record = async (page, id) => {
  await tid(page, "hurt-open").click(); await tid(page, "hurt-who").selectOption(id); await tid(page, "hurt-save").click();
};

try {
  await mkdir(SHOTS, { recursive: true });
  await until(async () => (await (await fetch(`${API}/api/health`)).json()).db === "ok", 15000);
  await playToday(dbq);

  group("1. The coach, with no signal");
  const c = await coachTab("coach@example.invalid");
  ok("he is offered it, on the day", await until(async () => (await tid(c.page, "hurt-open").count()) === 1), (await text(tid(c.page, "hurt-off"))));
  await afterReads(c.page, 1500);
  await c.ctx.setOffline(true);
  await tid(c.page, "hurt-open").click();
  await tid(c.page, "hurt-save").click();
  ok("he must say who", /Choose who/.test(await text(tid(c.page, "hurt-bad"))));
  await floors(c.page, "hurt-form", "the form");
  await tid(c.page, "hurt-who").selectOption(JAMES);
  await shot(c.page, "1-coach-form", "hurt-form");
  await tid(c.page, "hurt-save").click();
  const mine = (id) => tid(c.page, `hurt-${id}`);
  ok("kept on the phone, and he reads that nobody has been told", await until(async () => /Off the field since \d\d:\d\d[\s\S]*Kept on this phone[\s\S]*haven't been told yet/.test(await text(mine(JAMES)))), await text(mine(JAMES)));
  await floors(c.page, "hurt-off", "the kept record");
  await shot(c.page, "1-coach-kept", "hurt-off");
  await record(c.page, PILLAY);
  await mine(PILLAY).locator('[data-testid="hurt-mistake"]').click(); await mine(PILLAY).locator('[data-testid="hurt-mistake-yes"]').click();
  ok("the wrong boy is taken back before anybody is told", await until(async () => (await mine(PILLAY).count()) === 0));
  ok("nothing has reached the server", (await dbq(`select 1 from hurt_off`)).length === 0);
  // Two minutes ago by the phone's own record: what is sent is when it happened, not when it went.
  await c.page.evaluate(() => { const k = Object.keys(localStorage).find((x) => x.startsWith("scrbrd:hurt-unsent:")); return k && localStorage.getItem(k); }).then((v) => ok("what is kept has no name in it", !!v && !/James|Whitfield/.test(v), v ?? "nothing kept"));
  const said = Date.now();
  await c.page.waitForTimeout(6000);
  await c.ctx.setOffline(false);
  ok("it goes when there is signal", await until(async () => (await dbq(`select 1 from hurt_off where player_id = $1`, [JAMES])).length === 1, 15000));
  const [held] = await dbq(`select off_at, received_at from hurt_off`);
  ok("at the time he came off", held && Date.parse(held.off_at) <= said && Date.parse(held.received_at) - Date.parse(held.off_at) > 5000, JSON.stringify(held));
  ok("and he reads that his parents have a message, and who looks next", await until(async () => /parents have a message[\s\S]*medical staff have him on their list/.test(await text(mine(JAMES)))), await text(mine(JAMES)));
  ok("one record, one notice", (await dbq(`select count(*)::int n from notification where title = 'Hurt, off the field'`))[0].n === 1);
  await shot(c.page, "1-coach-sent", "hurt-off");
  ok("the side says he can't be picked yet", await until(async () => /can't be picked yet/.test(await text(tid(c.page, `coach-side-${JAMES}`)))), await text(tid(c.page, "coach-side")));

  group("2. The team manager");
  const m = await coachTab(HURT.manager);
  ok("he sees it, and it isn't his to take back", await until(async () => (await tid(m.page, `hurt-${JAMES}`).count()) === 1) && (await tid(m.page, "hurt-mistake").count()) === 0);
  await tid(m.page, "hurt-back-on").click();
  ok("he says he is back on", await until(async () => /went back on at \d\d:\d\d[\s\S]*parents have a message/.test(await text(tid(m.page, `hurt-${JAMES}`)))), await text(tid(m.page, `hurt-${JAMES}`)));
  ok("...and he still can't be picked", await until(async () => /can't be picked yet/.test(await text(tid(m.page, `coach-side-${JAMES}`)))));
  await shot(m.page, "2-manager", "hurt-off");
  ok("no errors on his phone", m.errors.length === 0, m.errors.join("; ")); await m.ctx.close();

  group("3. His mother, and another boy's father");
  const h = await open("/"); ok("she signs in", await signIn(h.page, "parent.whitfield@example.invalid"));
  ok("her Home says it", await until(async () => /Can't be picked yet/.test(await text(tid(h.page, "home-injury")))));
  await shot(h.page, "3-parent-home", "home-injury");
  await tid(h.page, "home-injury").click();
  if (!(await until(async () => (await tid(h.page, "health").count()) === 1, 3000))) await click(h.page, /Health history/);
  ok("his Health says it", await until(async () => /Can't be picked yet[\s\S]*Came off hurt on[\s\S]*Went back on at[\s\S]*medical staff have been asked/.test(await text(tid(h.page, "health")))), await text(tid(h.page, "health")));
  await floors(h.page, "health", "his Health");
  await shot(h.page, "3-parent-health", "health");
  ok("no errors on hers", h.errors.length === 0, h.errors.join("; ")); await h.ctx.close();
  const f = await open("/"); ok("the other father signs in", await signIn(f.page, "parent.bekker@example.invalid"));
  await tid(f.page, "home-injury").click(); await until(async () => (await tid(f.page, "health").count()) === 1);
  ok("he reads nothing of James", !/Whitfield|Can't be picked|came off/i.test(await f.page.innerText("body"))); await f.ctx.close();

  group("4. The physio");
  const n = await open("/"); ok("she signs in", await signIn(n.page, "medical@example.invalid"));
  ok("her Today says he is hurt", await until(async () => /James Whitfield\s+can't be picked yet/.test(await text(tid(n.page, `out-hurt-${JAMES}`)))), await text(tid(n.page, "day-out")));
  await shot(n.page, "4-physio-today", "day-out");
  await tid(n.page, "out-look").click();
  const look = tid(n.page, `hurt-look-${JAMES}`);
  ok("he is at the top of Who's out", await until(async () => /James Whitfield[\s\S]*Came off hurt on[\s\S]*Went back on/.test(await text(look))), await text(tid(n.page, "hurt-look")));
  await floors(n.page, "hurt-look", "to look at"); await shot(n.page, "4-physio", "hurt-look");
  await look.locator('[data-testid="hurt-look-record"]').click();
  ok("the form is his, and says what it is from", await until(async () => (await tid(n.page, "record-player").inputValue()) === JAMES && /Came off hurt/.test(await text(tid(n.page, "record-from")))));
  await shot(n.page, "4-physio-form", "record-injury-form");
  await tid(n.page, "record-type").fill("Invented knock"); await tid(n.page, "record-severity").selectOption("minor"); await tid(n.page, "next-review-plus-7").click(); await tid(n.page, "record-save").click();
  ok("recorded, and he is off that list", await until(async () => (await look.count()) === 0 && (await tid(n.page, "injury-saved").count()) === 1));
  ok("...as an injury recorded from it", (await dbq(`select ended_how from hurt_off`))[0]?.ended_how === "injury");
  await record(c.page, PILLAY);
  ok("another boy, sent at once", await until(async () => /parents have a message/.test(await text(mine(PILLAY)))));
  await mine(PILLAY).locator('[data-testid="hurt-mistake"]').click();
  ok("he is asked, and told what his parents will hear", /parents will be told that R Pillay wasn't hurt/.test(await text(mine(PILLAY))), await text(mine(PILLAY)));
  await mine(PILLAY).locator('[data-testid="hurt-mistake-yes"]').click();
  ok("taken back, and they are told", await until(async () => (await mine(PILLAY).count()) === 0 && (await dbq(`select 1 from notification where title = 'Not hurt: recorded by mistake'`)).length === 1));
  await record(c.page, PILLAY); await until(async () => (await dbq(`select 1 from hurt_off where ended_at is null`)).length === 1);
  ok("no errors on hers", n.errors.length === 0, n.errors.join("; ")); await n.ctx.close();
  const n2 = await open("/"); ok("she signs in again", await signIn(n2.page, "medical@example.invalid"));
  await tid(n2.page, "out-look").click();
  ok("he is there to look at", await until(async () => (await tid(n2.page, "hurt-look-nothing").count()) === 1));
  await tid(n2.page, "hurt-look-nothing").click(); await tid(n2.page, "hurt-look-nothing-yes").click();
  ok("nothing to record", await until(async () => /Nothing to record for R Pillay/.test(await text(tid(n2.page, "injury-saved")))), await text(tid(n2.page, "hurt-look")));
  ok("no errors", n2.errors.length === 0, n2.errors.join("; ")); await n2.ctx.close();

  group("5. Nobody medical at the school");
  await dbq(`update role_assignment set active = false where role = 'medical'`);
  // He had answered for the match, which is when the numbers are otherwise shut; and one is on record for him.
  await dbq(`insert into match_availability (match_id, player_id, school_id, status, declared_by) values ($1, $2, $3, 'available', (select id from app_user where email = 'parent.bekker@example.invalid')) on conflict (match_id, player_id) do nothing`, [M, BEKKER, HURT.school]);
  await dbq(`insert into emergency_contact (school_id, player_id, priority, name, relationship, phone) values ($1, $2, 1, 'Invented Bekker', 'mother', '000 000 0000')`, [HURT.school, BEKKER]);
  await record(c.page, BEKKER);
  ok("the coach is told to ring, and who closes it", await until(async () => /no medical staff on SCRBRD, so ring his parents too\. .+ closes this once/.test(await text(mine(BEKKER))) && (await mine(BEKKER).locator('[data-testid="hurt-ring"]').count()) === 1), await text(mine(BEKKER)));
  await floors(c.page, "hurt-off", "with nobody medical"); await shot(c.page, "5-coach-nobody", "hurt-off");
  await tid(c.page, "hurt-ring").click();
  ok("his parents' numbers open", await until(async () => /T Bekker came off hurt[\s\S]*Ring a parent[\s\S]*000 000 0000[\s\S]*Please ring me about/.test(await text(tid(c.page, "contact-parent-sheet")))), await text(tid(c.page, "contact-parent-sheet")));
  await shot(c.page, "5-coach-ring");
  const d = await open("/"); ok("the director signs in", await signIn(d.page, "sarah@example.invalid"));
  await (await destLocator(d.page, "injuries")).click();
  ok("it is hers to close", await until(async () => (await tid(d.page, "hurt-look-spoken").count()) === 1), await text(tid(d.page, "hurt-look")));
  await tid(d.page, "hurt-look-spoken").click(); await floors(d.page, "hurt-look", "the director's"); await shot(d.page, "5-director", "hurt-look");
  await tid(d.page, "hurt-look-spoken-yes").click();
  ok("closed", await until(async () => /Closed for T Bekker/.test(await text(tid(d.page, "injury-saved")))) && (await dbq(`select 1 from hurt_off where ended_at is null`)).length === 0);
  ok("no errors on hers or on the coach's phone", d.errors.length === 0 && c.errors.length === 0, [...d.errors, ...c.errors].join("; "));
} catch (e) {
  ok(`the hurt walk threw: ${String(e.message).slice(0, 300)}`, false);
} finally {
  await browser.close().catch(() => {});
  web.close(); apiProc.kill("SIGTERM"); await pool.end().catch(() => {});
}
if (fail && apiErr.length) console.log("\nServer stderr:\n" + apiErr.join("").split("\n").slice(0, 10).join("\n"));
console.log(`\n${"─".repeat(52)}\nBROWSER HURT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
