/**
 * HOW DO YOU BAT? END TO END IN A BROWSER (Kameel, 30 Dec 2026: "a player should set their batting and bowling hand"; db/261)
 *
 * On a phone, from signing in: a boy nobody has said it of opens My profile and is asked, one tap each, and his page says it;
 * he never bowls, and is not asked again; he changes his mind from the same line; his coach opens him and reads who said it.
 * The office puts it right and he reads who did, and a tap on what has moved since is asked again. A parent of a boy with no
 * sign-in says it for him; a parent of a boy with one is told why not. The floors at 390 and 320, light and dark.
 *
 * Pictures: SHOTS=dir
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
import { narrowAudit } from "./a11y-narrow.mjs";
import { mkdirSync } from "node:fs";

const WEB_PORT = port(4407);
const API_PORT = port(8957);
const API = `http://127.0.0.1:${API_PORT}`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png" };
const PILLAY = "aaaaaaaa-0000-0000-0000-000000000005";      // R Pillay, Hilton 1st XI; D Pillay's son
let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 400)}` : ""); } };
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

async function open(width, path, scheme = "dark") {
  const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, colorScheme: scheme });
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  if (process.env.WALK_CPU_THROTTLE) await (await ctx.newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate: Number(process.env.WALK_CPU_THROTTLE) });
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    if (!/Failed to load resource/.test(t)) errors.push(`console.error: ${t}`);
  });
  const keyed = [];
  // Reads only: the document itself is at the address.
  page.on("request", (r) => { if (r.url().includes("/api/")) keyed.push(r.url()); });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await page.goto(`http://localhost:${WEB_PORT}${path}`, { waitUntil: "networkidle" });
  return { ctx, page, errors, keyed };
}
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const inner = (page, id) => tid(page, id).first().innerText({ timeout: 8000 }).catch(() => "");
const click = async (page, re, ms = 4000) => {
  const l = page.locator("button:not([disabled])", { hasText: re }).first();
  if (!(await l.count())) return false;
  try { await l.click({ timeout: ms }); } catch { return false; }
  return true;
};
async function signIn(page, email) {
  await click(page, /Get Started|Log In/, 5000);
  await page.waitForTimeout(500);
  await page.locator("#login-email").fill(email);
  await click(page, /^Sign In$/, 5000);
  const landed = await page.waitForSelector('[data-testid="os-main"]', { timeout: 20000 }).then(() => true, () => false);
  await afterReads(page, 2500);
  return landed;
}
const pathOf = (page) => new URL(page.url()).pathname;
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const devToken = async (email) => (await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ email, deviceId: "own-hand-walk" }) })).json())?.token;

const SHOTS = process.env.SHOTS ?? null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
/** The whole page in one picture: the shell scrolls inside, so the window is made as tall as what is in it. */
const shot = async (page, name) => {
  if (!SHOTS) return;
  await page.waitForFunction(() => !document.querySelector('[data-testid="profile-shape"]'), null, { timeout: 20000 }).catch(() => {});
  const size = page.viewportSize();
  const tall = await page.evaluate(() => { const m = document.querySelector(".os-main"); return Math.ceil(Math.max(m?.scrollHeight ?? 0, document.documentElement.scrollHeight) + 120); });
  await page.setViewportSize({ width: size.width, height: Math.min(9000, Math.max(size.height, tall)) });
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
  await page.setViewportSize(size);
};
async function floors(page, root, label) {
  const a = await narrowAudit(page, { root: `[data-testid="${root}"]` });
  ok(`${label}: the page is there`, a.found);
  ok(`${label}: nothing read under 12px, nothing tapped under 44px`, a.small.length === 0 && a.tiny.length === 0, [...a.small, ...a.tiny].join(" · "));
  ok(`${label}: every word clears its contrast`, a.weak.length === 0, a.weak.join(" · "));
  ok(`${label}: nothing sideways or off the screen`, !(await sideways(page)) && a.offscreen.length === 0, a.offscreen.join(" · "));
}
/** From wherever he is, on a phone: the Menu, then its first line. */
async function toProfile(page) {
  await tid(page, "header-account").click();
  await tid(page, "header-account-menu").waitFor({ timeout: 5000 });
  const first = await page.$eval('[data-testid="header-account-menu"] [role="menuitem"]', (e) => e.getAttribute("data-testid"));
  await tid(page, "menu-me").click();
  await page.waitForFunction(() => document.querySelector('[data-testid="os-main"]')?.getAttribute("data-page") === "me", null, { timeout: 8000 }).catch(() => {});
  await afterReads(page, 4000);
  return first;
}


const say = async (/** @type {any} */ p, what, to) => { await tid(p, `hand-${what}-${to}`).click(); await p.waitForTimeout(700); };
/** One boy with nothing said of him, and nothing kept. */
const forget = async (id) => {
  const c = await pool.connect();
  try { await c.query("begin"); await c.query("select set_config('app.hand_said', 'on', true)"); await c.query("update player set batting_style = null, bowling_arm = null, bowling_style = null where id = $1", [id]); await c.query("commit"); }
  finally { c.release(); }
  await q("delete from player_hand_change where player_id = $1", [id]);
};
const on = async (id) => (await q("select batting_style || '/' || coalesce(bowling_style, '-') || '/' || coalesce(bowling_arm, '-') as s from player where id = $1", [id]))[0]?.s;
const day = (await q("select to_char(sa_today(), 'FMDD Mon') as d"))[0].d;
const [{ id: DLAMINI }] = await q("select p.id from player p join assignment_subject g on g.player_id = p.id join role_assignment a on a.id = g.assignment_id join app_user u on u.id = a.person_id where u.email = 'sarah@example.invalid' and p.full_name = 'K Dlamini'");
const before = await q("select id, batting_style as b, bowling_arm as a, bowling_style as s from player where id = any($1)", [[PILLAY, DLAMINI]]);
const kept = await q("select * from player_hand_change where player_id = any($1)", [[PILLAY, DLAMINI]]);
const post = async (email, id, path, body) => { const r = await fetch(`${API}/api/players/${id}/${path}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${await devToken(email)}` }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null) }; };

try {
  for (let i = 0; i < 60; i++) { if (await fetch(`${API}/api/health`).then(() => true, () => false)) break; await new Promise((r) => setTimeout(r, 300)); }
  await forget(PILLAY); await forget(DLAMINI);

  group("A boy is asked, on his own phone");
  const him = await open(390, "/app");
  {
    const p = him.page;
    ok("he signs in", await signIn(p, "pillay@example.invalid")); await toProfile(p); await tid(p, "ask-hand").waitFor({ timeout: 15000 }).catch(() => {});
    ok("his page asks how he bats, and nothing else yet", /How do you bat\?/.test(await inner(p, "ask-hand")) && await tid(p, "ask-hand").count() === 1 && await tid(p, "hand-bat-R").count() === 1 && await tid(p, "hand-bowl-F").count() === 0, await inner(p, "ask-hand"));
    ok("with no field to type in", await p.locator('[data-testid="ask-hand"] :is(input, select, textarea)').count() === 0);
    const top = await tid(p, "ask-hand").boundingBox();
    ok("near the top: a thumb's scroll away at most", !!top && top.y < 844, JSON.stringify(top));
    await floors(p, "ask-hand", "how do you bat, 390 dark"); await shot(p, "ask-bat-390-dark");
    await say(p, "bat", "L");
    ok("one tap keeps it, and it says so", await on(PILLAY) === "L/-/-" && /Saved/.test(await inner(p, "hand-saved")), `${await on(PILLAY)} ${await inner(p, "hand-saved")}`);
    ok("...the top of his page says it at once", /Left-hand bat/.test(await inner(p, "profile-head")), await inner(p, "profile-head"));
    ok("then what he bowls, in four words", /What do you bowl\?/.test(await inner(p, "ask-hand")) && (await tid(p, "ask-hand").locator("button").allInnerTexts()).map((t) => t.trim()).join("|") === "Fast|Medium|Spin|I don't bowl", await inner(p, "ask-hand"));
    ok("...and he is at the new question, not at the top of the page", /What do you bowl/.test(await p.evaluate(() => document.activeElement?.textContent ?? "")));
    await floors(p, "ask-hand", "what do you bowl, 390 dark"); await shot(p, "ask-bowl-390-dark");
    await say(p, "bowl", "S");
    ok("then the arm", /Which arm do you bowl with\?/.test(await inner(p, "ask-hand")), await inner(p, "ask-hand"));
    await say(p, "arm", "L");
    ok("answered, the card is gone and what he said is kept", await tid(p, "ask-hand").count() === 0 && await on(PILLAY) === "L/S/L" && /Saved/.test(await inner(p, "hand-saved")), await on(PILLAY));
    ok("...and the top of his page says all of it", /Left-hand bat/.test(await inner(p, "profile-head")) && /Bowls left-arm spin/.test(await inner(p, "profile-head")), await inner(p, "profile-head"));
    await tid(p, "hand-change").click(); await tid(p, "change-hand").waitFor({ timeout: 5000 });
    ok("the same line opens what he said, and that he said it, with the day", (await inner(p, "set-by-bat")) === `Set by you, ${day}` && await tid(p, "hand-bowl-S").getAttribute("aria-pressed") === "true", await inner(p, "set-by-bat"));
    await floors(p, "change-hand", "changing it, 390 dark"); await shot(p, "change-390-dark");
    await say(p, "bowl", "none");
    ok("he doesn't bowl after all: kept, said so, and no arm to ask", await on(PILLAY) === "L/-/-" && await tid(p, "change-arm").count() === 0 && /Saved/.test(await inner(p, "saved-bowl")), await on(PILLAY));
    await p.keyboard.press("Escape"); await p.reload({ waitUntil: "networkidle" }); await tid(p, "profile-head").waitFor({ timeout: 20000 }).catch(() => {}); await afterReads(p, 4000);
    ok("opened again, he is not asked again", await tid(p, "ask-hand").count() === 0 && /Doesn't bowl/.test(await inner(p, "profile-head")), await inner(p, "profile-head"));
  }

  group("Nobody else says it, and nothing else moves");
  {
    const row = JSON.stringify((await q("select to_jsonb(p) - 'batting_style' - 'bowling_arm' - 'bowling_style' - 'updated_at' as r from player p where id = $1", [PILLAY]))[0].r);
    const mine = await post("pillay@example.invalid", PILLAY, "hand", { what: "bat", to: "R", seen: { bat: "L", arm: null, bowl: "none" }, fullName: "Somebody Else", teamCode: "U13A", squadNo: 99 });
    const after = JSON.stringify((await q("select to_jsonb(p) - 'batting_style' - 'bowling_arm' - 'bowling_style' - 'updated_at' as r from player p where id = $1", [PILLAY]))[0].r);
    ok("a name and a side sent with it move nothing", mine.status === 200 && row === after && await on(PILLAY) === "R/-/-", JSON.stringify(mine));
    const other = await post("pillay@example.invalid", DLAMINI, "hand", { what: "bat", to: "R", seen: {} }), nobody = await post("pillay@example.invalid", "aaaaaaaa-0000-4000-8000-0000000000ff", "hand", { what: "bat", to: "R", seen: {} });
    ok("another boy is a boy who is not there", other.status === 404 && JSON.stringify(other) === JSON.stringify(nobody), JSON.stringify([other, nobody]));
    ok("his coach doesn't say it either", (await post("coach@example.invalid", PILLAY, "hand", { what: "bat", to: "L", seen: { bat: "R", arm: null, bowl: "none" } })).status === 404);
  }

  group("His coach sees it, and who said it");
  {
    const c = await open(390, `/app/players/${PILLAY}`), p = c.page;
    ok("the coach signs in", await signIn(p, "coach@example.invalid"));
    if (!(await tid(p, "profile-head").count())) await p.goto(`http://localhost:${WEB_PORT}/app/players/${PILLAY}`, { waitUntil: "networkidle" });
    await tid(p, "hand-set-by").waitFor({ timeout: 20000 }).catch(() => {});
    ok("right-hand bat, doesn't bowl, set by him", /Right-hand bat/.test(await inner(p, "profile-head")) && /Doesn't bowl/.test(await inner(p, "profile-head")) && (await inner(p, "hand-set-by")) === `Set by him, ${day}`, `${pathOf(p)} ${await inner(p, "profile-head")}`);
    ok("...and nothing asks the coach, or lets him change it here", await tid(p, "ask-hand").count() === 0 && await tid(p, "hand-change").count() === 0);
    ok("no error", c.errors.length === 0, c.errors.join(" | ")); await c.ctx.close();
  }

  group("The office puts it right, and he reads who did");
  {
    const p = him.page;
    await tid(p, "hand-change").click(); await tid(p, "change-hand").waitFor({ timeout: 5000 });
    const right = await post("registrar@example.invalid", PILLAY, "style", { battingStyle: "L", bowlingArm: "R", bowlingStyle: "M" });
    ok("the office corrects it as it always could", right.status === 200 && await on(PILLAY) === "L/M/R", JSON.stringify(right));
    await say(p, "bat", "R");
    ok("his tap on what has moved writes nothing: he is shown what it is now, and asked again", await on(PILLAY) === "L/M/R" && /It says Left-hand now/.test(await inner(p, "hand-moved")) && await tid(p, "hand-bat-L").getAttribute("aria-pressed") === "true", `${await on(PILLAY)} ${await inner(p, "hand-moved")}`);
    ok("...and who changed it, and when", (await inner(p, "set-by-bat")) === `Set by the school, ${day}`, await inner(p, "set-by-bat"));
    await shot(p, "moved-390-dark"); await p.keyboard.press("Escape"); await p.waitForTimeout(300);
    ok("the top of his page says it too", (await inner(p, "hand-set-by")) === `Set by the school, ${day}`, await inner(p, "profile-head"));
    await p.emulateMedia({ colorScheme: "light" }); await p.waitForTimeout(400); await floors(p, "profile-head", "the top of his page, 390 light"); await shot(p, "corrected-390-light");
    ok("no error on his page", him.errors.length === 0, him.errors.join(" | ")); await him.ctx.close();
  }

  group("The one screen at 320, and in the light");
  {
    await forget(PILLAY);
    for (const [w, scheme] of /** @type {[number, "light" | "dark"][]} */ ([[320, "light"], [390, "light"], [320, "dark"]])) {
      const c = await open(w, "/app", scheme), p = c.page;
      await signIn(p, "pillay@example.invalid"); await toProfile(p); await tid(p, "ask-hand").waitFor({ timeout: 15000 }).catch(() => {});
      await floors(p, "ask-hand", `how do you bat, ${w} ${scheme}`); await shot(p, `ask-bat-${w}-${scheme}`);
      if (w === 320 && scheme === "light") {
        // His signal drops as he taps: it says so, and the same tap keeps it once it is back.
        await c.ctx.route("**/hand", (r) => r.abort()); await say(p, "bat", "R"); await p.waitForTimeout(800);
        ok("a tap that didn't save says so, and he is still asked", /didn't save/i.test(await inner(p, "hand-lost")) && await tid(p, "hand-bat-R").count() === 1, await inner(p, "ask-hand"));
        await c.ctx.unroute("**/hand"); await say(p, "bat", "R"); await floors(p, "ask-hand", "what do you bowl, 320 light"); await shot(p, "ask-bowl-320-light");
        await say(p, "bowl", "F"); await say(p, "arm", "R"); await tid(p, "hand-change").click(); await tid(p, "change-hand").waitFor({ timeout: 5000 });
        await floors(p, "change-hand", "changing it, 320 light"); await shot(p, "change-320-light"); await forget(PILLAY);
      }
      await c.ctx.close();
    }
  }

  group("A parent says it for a boy with no sign-in, and is told why not for one who has one");
  {
    const c = await open(390, "/app"), p = c.page;
    ok("she signs in", await signIn(p, "sarah@example.invalid"));
    await p.evaluate(() => { history.pushState(null, "", "/app/family"); dispatchEvent(new PopStateEvent("popstate")); }); await afterReads(p, 3000);
    await tid(p, `family-open-career-${DLAMINI}`).click({ timeout: 15000 }).catch(() => {}); await tid(p, "ask-hand").waitFor({ timeout: 15000 }).catch(() => {});
    ok("his page asks her about him, in her words", /How does K Dlamini bat\?|How does \w+ bat\?/.test(await inner(p, "ask-hand")), `${pathOf(p)} ${await inner(p, "ask-hand")}`);
    await floors(p, "ask-hand", "a parent is asked, 390 dark"); await shot(p, "parent-asked-390-dark");
    await say(p, "bat", "R"); ok("...and he doesn't bowl, not I", /He doesn't bowl/.test(await inner(p, "ask-hand")) && !/\bI don't/.test(await inner(p, "ask-hand"))); await say(p, "bowl", "M"); await say(p, "arm", "R");
    ok("kept, as said by a parent", await on(DLAMINI) === "R/M/R" && (await q("select string_agg(distinct by_kind, ',') as k from player_hand_change where player_id = $1", [DLAMINI]))[0].k === "family", await on(DLAMINI));
    ok("...and the page is right", await tid(p, "ask-hand").count() === 0 && /Bowls right-arm medium/.test(await inner(p, "profile-head")), await inner(p, "profile-head"));
    ok("no error", c.errors.length === 0, c.errors.join(" | ")); await c.ctx.close();
  }
  {
    const c = await open(390, "/app"), p = c.page;
    await signIn(p, "parent@example.invalid");
    await p.evaluate(() => { history.pushState(null, "", "/app/family"); dispatchEvent(new PopStateEvent("popstate")); }); await afterReads(p, 3000);
    await tid(p, `family-open-career-${PILLAY}`).click({ timeout: 15000 }).catch(() => {}); await tid(p, "hand-his-own").waitFor({ timeout: 15000 }).catch(() => {});
    ok("she is not asked: he has his own sign-in, and says it himself", await tid(p, "ask-hand").count() === 0 && /has his own sign-in, so he says this himself/.test(await inner(p, "hand-his-own")), await inner(p, "hand-his-own"));
    await floors(p, "family-career", "a parent told why not, 390 dark"); await shot(p, "parent-why-not-390-dark");
    const sent = await post("parent@example.invalid", PILLAY, "hand", { what: "bat", to: "R", seen: { bat: null, arm: null, bowl: null } });
    ok("...and sending it anyway is refused in the same word", sent.status === 403 && sent.body?.error === "own_sign_in" && (await on(PILLAY)) == null, JSON.stringify(sent));
    await c.ctx.close();
  }
} catch (e) {
  fail++; console.log("  ✗ the walk stopped:", e?.stack ?? e);
} finally {
  for (const b of before) { await forget(b.id).catch(() => {}); await q("update player set batting_style = $2, bowling_arm = $3, bowling_style = $4 where id = $1", [b.id, b.b, b.a, b.s]).catch(() => {}); await q("delete from player_hand_change where player_id = $1", [b.id]).catch(() => {}); }
  for (const k of kept) await q("insert into player_hand_change (player_id, what, was, became, by_id, by_kind, at) values ($1, $2, $3, $4, $5, $6, $7)", [k.player_id, k.what, k.was, k.became, k.by_id, k.by_kind, k.at]).catch(() => {});
  await browser.close(); web.close(); apiProc.kill(); await pool.end();
}
if (apiErr.length) console.log(apiErr.join("").split("\n").slice(0, 6).join("\n"));
console.log(`\nOWN HAND WALK: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
