#!/usr/bin/env node
/**
 * The demonstration copy, as it is shown to somebody: three seasons of invented
 * history, and a match at one tap.
 *
 *   pnpm build && node tools/run-smoke-api.mjs --browser --no-rls-verify browser-demo-start
 *   (by hand with pictures: node tools/smoke-browser-demo-start.mjs --out ./shots)
 *
 * 1  On a seeded database: the stand-in for the 330, the cast, and every
 *    history file (tools/demo/history.mjs), pasted twice to add nothing.
 * 2  The server refuses the demo routes with dev login off, and with one real
 *    account in the database.
 * 3  R Pillay, at 390, opens his passport: three seasons.
 * 4  Signed out at 390: Start a demo match now, under five seconds; again, the
 *    same match; who to tap; the public link.
 * 5  Tap Scorer: the toss, one over, and the public page follows it.
 */
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { destLocator } from "./walk-nav.mjs";
import { ownerUrl, appUrl, port, refuseUnlessLocal, dbName } from "./db-url.mjs";
import { local330Sql } from "./demo/local-330.mjs";
import { historyFiles, PILLAY } from "./demo/history.mjs";

refuseUnlessLocal("smoke-browser-demo-start");
const argv = process.argv.slice(2);
const OUT = argv.includes("--out") ? argv[argv.indexOf("--out") + 1] : null;
if (OUT) mkdirSync(OUT, { recursive: true });
const PORT = port(8991), PORT_OFF = port(8992);
const BASE = `http://127.0.0.1:${PORT}`;
const API_BASE = `window.__SCRBRD_API_BASE__ = ${JSON.stringify(BASE)};`;
const PHONE = { width: 390, height: 844 }, LAPTOP = { width: 1366, height: 768 };

let pass = 0, fail = 0;
const ok = (name, cond, detail = "") => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}${detail !== "" ? ` — ${String(detail).replace(/\s+/g, " ").slice(0, 400)}` : ""}`); }
  return !!cond;
};
const group = (t) => console.log(`\n${t}`);
const tmp = `/tmp/scrbrd-demo-start-${dbName()}`;
mkdirSync(tmp, { recursive: true });

const owner = new pg.Client({ connectionString: ownerUrl(), options: "-c lock_timeout=120000" });
await owner.connect();
const q = async (t, p = []) => (await owner.query(t, p)).rows;

// ══ 1 · The ground ═══════════════════════════════════════════════
group(`1 · The 330, the cast and the history (database ${dbName()})`);
if ((await q(`select count(*)::int n from player where id::text like 'de300000-0000-4000-8000-%'`))[0].n === 0) await owner.query(local330Sql());
if (!(await q(`select 1 from app_user where email = 'dos.wes@example.invalid'`)).length) {
  await new Promise((res, rej) => spawn(process.execPath, ["tools/demo-cast.mjs", join(tmp, "cast.sql")], { stdio: "ignore" })
    .on("exit", (c) => (c === 0 ? res() : rej(new Error("demo-cast failed")))));
  await owner.query(readFileSync(join(tmp, "cast.sql"), "utf8"));
}
const files = historyFiles();
const counts = async () => (await q(`select (select count(*) from match where id::text like 'de500000%')::int matches,
  (select count(*) from ball_event where device_id = 'history-pad')::int balls, (select count(*) from notification)::int notices`))[0];
const before = await counts();
for (const [name, sql] of files) { writeFileSync(join(tmp, name), sql); await owner.query(sql); }
const after = await counts();
ok(`${files.length} files: ${after.matches} matches, ${after.balls} balls`, after.matches === 66 && after.balls > 15000, JSON.stringify(after));
ok("no notice was raised for a match of years ago", after.notices === before.notices, `${before.notices} → ${after.notices}`);
for (const [, sql] of files.slice(0, 3)) await owner.query(sql);
ok("pasting again adds nothing", JSON.stringify(await counts()) === JSON.stringify(after));
ok("no two matches on one ground at once", (await q(`select count(*)::int n from match a join match b on a.ground_id = b.ground_id and a.id < b.id
  and a.starts_at between b.starts_at - interval '3 hours' and b.starts_at + interval '3 hours' where a.id::text like 'de500000%'`))[0].n === 0);
ok("every result is official", (await q(`select count(*)::int n from match m cross join lateral match_result_compute(m.id) r
  where m.id::text like 'de500000%' and not result_is_official(m.id, r.result_hash)`))[0].n === 0);
const [mine] = await q(`select count(distinct match_id)::int matches, count(*) filter (where scorer_user_id = '88888888-0000-0000-0000-000000000006')::float / count(*) share
  from ball_event where device_id = 'history-pad'`);
ok("the Scorer button's person scored most of them", mine.share > 0.7, mine.share);

// ══ The servers ══════════════════════════════════════════════════
const serve = (p, env) => spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(p), NODE_ENV: "development",
         SESSION_SECRET: "walk-not-a-key", PUBLIC_PAGES: "on", PUBLIC_NAME_INITIALS: "on",
         PUBLIC_PSEUDONYM_SECRET: "walk-not-a-key-walk-not-a-key-0123456789", PUBLIC_TRUST_PROXY_HOPS: "1",
         SERVE_CLIENT: "apps/web/dist", ...env },
  stdio: ["ignore", "ignore", "pipe"],
});
const api = serve(PORT, { ALLOW_DEV_LOGIN: "1" }), off = serve(PORT_OFF, { ALLOW_DEV_LOGIN: "0" });
const errs = [];
api.stderr.on("data", (d) => errs.push(String(d)));
const stop = () => { api.kill("SIGKILL"); off.kill("SIGKILL"); };
setTimeout(() => { console.log("  ✗ the walk did not finish in 12 minutes"); stop(); process.exit(1); }, 12 * 60e3).unref();
let browser;
try {
  for (const p of [PORT, PORT_OFF]) for (let i = 0; i < 120; i++) {
    try { if ((await (await fetch(`http://127.0.0.1:${p}/api/health`)).json()).db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  const ask = async (base, method = "GET", path = "/api/demo/match", body = null, token = null) => {
    const r = await fetch(base + path, { method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };

  group("2 · Refused where it is not a demonstration copy");
  const nOff = await q(`select count(*)::int n from match`);
  const o1 = await ask(`http://127.0.0.1:${PORT_OFF}`), o2 = await ask(`http://127.0.0.1:${PORT_OFF}`, "POST", "/api/demo/match", { overs: 20 });
  ok(`dev login off: asked ${o1.status}, pressed ${o2.status}`, o1.status === 404 && o2.status === 404);
  await q(`insert into app_user (id, school_id, email, name, role) values ('de600000-0000-4000-8000-000000000001', '11111111-1111-1111-1111-111111111111', 'a.person@school.example.com', 'A Person (walk)', 'spectator')`);
  const r1 = await ask(BASE), r2 = await ask(BASE, "POST", "/api/demo/match", { overs: 20 });
  ok(`one real account: asked ${r1.status}, pressed ${r2.status}`, r1.status === 404 && r2.status === 404);
  ok("...and no match was made", (await q(`select count(*)::int n from match`))[0].n === nOff[0].n);
  await q(`delete from app_user where id = 'de600000-0000-4000-8000-000000000001'`);
  ok("the real account gone, the demo copy answers", (await ask(BASE)).body.available === true);

  browser = await chromium.launch({ ...launchOptions() });
  async function open(size) {
    const ctx = await browser.newContext({ viewport: size, timezoneId: "Africa/Johannesburg", ...(size === PHONE ? { isMobile: true, hasTouch: true } : {}) });
    await offline(ctx);
    const page = await ctx.newPage();
    watchReads(page);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript(API_BASE);
    await page.goto(`${BASE}/app`, { waitUntil: "networkidle" });
    await page.locator("button:not([disabled]), a", { hasText: /Get Started|Log In/ }).first().click({ timeout: 8000 }).catch(() => {});
    await page.locator("#login-email").waitFor({ timeout: 8000 });
    return { page, errors };
  }
  const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
  const text = (page) => page.$eval("body", (el) => el.innerText).catch(() => "");
  const shot = async (page, name, full = true) => { if (OUT) await page.screenshot({ path: join(OUT, `${name}.png`), fullPage: full }); };
  async function until(fn, ms = 20000) {
    const end = Date.now() + ms;
    for (;;) { let v = null; try { v = await fn(); } catch { /* moved */ } if (v || Date.now() > end) return v; await new Promise((r) => setTimeout(r, 250)); }
  }

  group("3 · R Pillay's passport: a whole career, at 390");
  const t = await ask(BASE, "POST", "/api/auth/dev-login", { email: "pillay@example.invalid", deviceId: "demo-walk" });
  const at = Date.now();
  const career = await ask(BASE, "GET", `/api/read/career?playerId=${PILLAY}`, null, t.body.token);
  const took = Date.now() - at;
  const row = career.body.rows?.[0] ?? career.body[0] ?? {};
  ok(`career: ${row.bat_matches} matches, ${row.runs} runs, ${row.wickets} wickets (${took} ms)`, Number(row.bat_matches) >= 35 && Number(row.runs) > 900 && Number(row.wickets) > 10, JSON.stringify(career.body).slice(0, 300));
  const boy = await open(PHONE);
  await boy.page.locator("#login-email").fill("pillay@example.invalid");
  await boy.page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click();
  await tid(boy.page, "os-main").waitFor({ timeout: 20000 });
  await (await destLocator(boy.page, "passport")).click({ timeout: 8000 });
  ok("the passport opens", !!(await until(async () => (await tid(boy.page, "pupil-passport").count()) > 0, 90000)));
  await afterReads(boy.page, 1500);
  await shot(boy.page, "pupil-passport-390");
  const season = boy.page.locator('[data-testid="os-main"] button', { hasText: /^Season$/ }).first();
  await season.click({ timeout: 8000 }).catch(() => {});
  await afterReads(boy.page, 1500);
  const words = await until(async () => { const w = await text(boy.page); return /2024/.test(w) && /2025/.test(w) && /2026/.test(w) ? w : null; }, 60000);
  ok("...with 2024, 2025 and 2026", !!words, (await text(boy.page)).slice(0, 400));
  await shot(boy.page, "pupil-seasons-390");
  ok("no page error", boy.errors.length === 0, boy.errors.join(" | "));

  group("4 · One tap, signed out, at 390");
  const phone = await open(PHONE);
  ok("Start a demo match now is on the sign-in page", !!(await until(async () => (await tid(phone.page, "demo-start-20").count()) > 0)));
  await shot(phone.page, "demo-start-390");
  const tapped = Date.now();
  await tid(phone.page, "demo-start-20").click();
  await tid(phone.page, "demo-who").waitFor({ timeout: 20000 });
  const ms = Date.now() - tapped;
  ok(`the match is made in ${ms} ms`, ms < 5000, ms);
  await shot(phone.page, "demo-ready-390");
  const href = await tid(phone.page, "demo-public-link").getAttribute("href");
  const M = href.split("/").pop();
  ok("the public link and a copy button", /^\/live\/[0-9a-f-]{36}$/.test(href) && (await tid(phone.page, "demo-copy").count()) === 1, href);
  const again = await ask(BASE, "POST", "/api/demo/match", { overs: 5 });
  ok("pressed again, today's same match", again.body.matchId === M && again.body.fresh === false, JSON.stringify(again.body));
  const squad = await q(`select side, count(*)::int n, count(*) filter (where captain)::int c, count(*) filter (where keeper)::int k,
    bool_or(player_id = $2) pillay from match_squad where match_id = $1 and not withdrawn group by side order by side`, [M, PILLAY]);
  ok("both sides named, eleven each, a captain and a keeper, R Pillay in", squad.length === 2 && squad.every((s) => s.n === 11 && s.c === 1 && s.k === 1) && squad.some((s) => s.pillay), JSON.stringify(squad));
  const duties = await q(`select o.duty, u.email, o.assignment_id is not null linked from match_official o join app_user u on u.id = o.person_id where o.match_id = $1 order by 1`, [M]);
  ok("the Scorer button's person holds the pen, an umpire stands", duties.some((d) => d.email === "scorer@example.invalid" && d.linked) && duties.some((d) => d.duty === "umpire" && d.linked), JSON.stringify(duties));
  ok("both sides are on the public page", (await q(`select count(*)::int n from fixture_publication where match_id = $1 and published`, [M]))[0].n === 2);
  for (const [who, email] of [["the parent", "parent@example.invalid"], ["the head coach", "coach@example.invalid"], ["the physio", "medical@example.invalid"]]) {
    const tk = await ask(BASE, "POST", "/api/auth/dev-login", { email, deviceId: `demo-walk-${email}` });
    const list = await ask(BASE, "GET", "/api/read/matches", null, tk.body.token);
    ok(`${who} has the match in his list`, JSON.stringify(list.body).includes(M));
  }
  const narrow = await open({ width: 320, height: 640 });
  await tid(narrow.page, "demo-who").waitFor({ timeout: 20000 });
  const small = await narrow.page.evaluate(() => ({
    side: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    low: [...document.querySelectorAll('[data-testid="demo-start"] button, [data-testid="demo-start"] a')].filter((e) => e.getBoundingClientRect().height < 44).length }));
  ok("at 320: nothing runs off the side, nothing to tap is under 44", small.side <= 0 && small.low === 0, JSON.stringify(small));
  await shot(narrow.page, "demo-ready-320");
  const wide = await open(LAPTOP);
  await tid(wide.page, "demo-who").waitFor({ timeout: 20000 });
  await shot(wide.page, "demo-ready-1366", false);

  group("5 · The Scorer button: the toss, one over, and the public page");
  const scorer = phone;
  await tid(scorer.page, "demo-as-scorer").click();
  await tid(scorer.page, "os-main").waitFor({ timeout: 20000 });
  await afterReads(scorer.page, 1500);
  // The Scorer's home: today's match, and Start scoring.
  const startScoring = scorer.page.locator('[data-testid="os-main"] button', { hasText: /^Start scoring$/ }).first();
  ok("his home has today's match and Start scoring", !!(await until(async () => (await startScoring.count()) > 0)), (await text(scorer.page)).slice(0, 600));
  await startScoring.click({ timeout: 8000 });
  ok("the pad asks the toss", !!(await until(async () => (await tid(scorer.page, "toss-sheet").count()) > 0)));
  const legal = async () => (await q(`select count(*)::int n from ball_event where match_id = $1 and kind = 'ball'`, [M]))[0].n;
  async function ready(page) {
    for (let i = 0; i < 20; i++) {
      const dialog = (await page.locator('[role="dialog"]').count()) > 0;
      if (await tid(page, "toss-sheet").count()) {
        for (const b of ["toss-won-home", "toss-decision-bat", "toss-confirm"]) await tid(page, b).click({ timeout: 3000 }).catch(() => {});
        await afterReads(page, 600); continue;
      }
      const bowler = page.locator('[data-testid="bowler-choice"]:not([disabled])');
      if (await bowler.count()) { await bowler.first().click({ timeout: 2000 }).catch(() => {}); await afterReads(page, 400); continue; }
      if (dialog && /Available to Bat|Batting Order|Opening/i.test(await text(page))) {
        const pick = page.locator('[role="dialog"] button:not([disabled])', { hasText: /^\s*\d+\s*\n?\s*[A-Z]/ }).first();
        if (await pick.count()) { await pick.click({ timeout: 1500 }).catch(() => {}); await afterReads(page, 400); continue; }
      }
      const next = page.locator('[role="dialog"] button:not([disabled])', { hasText: /\bNEXT\b|Next\s*$|^Start|Confirm/i });
      if (dialog && await next.count()) { await next.first().click({ timeout: 2000 }).catch(() => {}); await afterReads(page, 400); continue; }
      if (!dialog && await tid(page, "scoring-blocked-fix").count()) { await tid(page, "scoring-blocked-fix").click({ timeout: 2000 }).catch(() => {}); await afterReads(page, 400); continue; }
      if (!dialog && !(await tid(page, "scoring-blocked").count()) && await tid(page, "basic-pad").count()) return true;
      if (!dialog && !(await tid(page, "basic-pad").count())) {
        await tid(page, "pad-menu").click({ timeout: 2000 }).catch(() => {});
        await tid(page, "pad-basic-scoring").click({ timeout: 2000 }).catch(() => {});
        await page.keyboard.press("Escape").catch(() => {});
      }
      await afterReads(page, 400);
    }
    return (await tid(page, "basic-pad").count()) > 0;
  }
  ok("toss called, openers and bowler named", await ready(scorer.page));
  await shot(scorer.page, "pad-ready-390", false);
  const over = [1, 4, 0, 2, 0, 1];
  for (const [i, r] of over.entries()) {
    await ready(scorer.page);
    await tid(scorer.page, r ? `run-${r}` : "key-dot").first().click({ timeout: 5000 });
    if (!(await until(async () => (await legal()) >= i + 1, 12000))) break;
  }
  ok("an over is on the server", (await legal()) === 6, await legal());
  await shot(scorer.page, "demo-scorer-390", false);
  const pub = await (await browser.newContext({ viewport: PHONE, isMobile: true, hasTouch: true })).newPage();
  await offline(pub.context());
  await pub.addInitScript(API_BASE);
  await pub.goto(`${BASE}/live/${M}`, { waitUntil: "networkidle" });
  const page8 = await until(async () => { const w = await text(pub); return /\b8\s*\/\s*0\b|\b8\/0\b|\b0\/8\b/.test(w) ? w : null; }, 30000);
  ok("the public page shows 8 for none", !!page8, (await text(pub)).slice(0, 300));
  await shot(pub, "demo-public-390", false);
} finally {
  await browser?.close();
  stop();
  await owner.end();
}
if (fail && errs.length) console.log(errs.join("").slice(-2000));
console.log(`\n${"─".repeat(60)}\nDEMO HISTORY AND ONE TAP: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
