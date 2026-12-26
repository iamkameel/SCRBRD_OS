#!/usr/bin/env node
/**
 * Safeguarding, phase 1, from a browser (db/57; SAFEGUARDING_DSO §8, §9.1).
 *
 * tools/smoke-safeguarding.mjs proves the routes. This drives the screen a
 * person actually uses, and asks what curl cannot:
 *
 *   1. A parent finds Safeguarding in the menu, is shown the school's DSO by
 *      name, is told in words that the report is confidential and NOT
 *      anonymous, is offered The Guardian's app for that, raises a concern,
 *      and is shown the receipt — a reference and a time — and nothing else.
 *   2. The DSO finds it in her inbox, on its 24-hour clock, opens it and reads
 *      the account and who raised it, and adds to the record.
 *   3. A coach at the same school sees no inbox, no concern and no notice.
 *   4. Nothing on those screens is set under 12px, nothing pressed is under
 *      44px, and the page draws in Daylight as well as Floodlit.
 *
 * Falsified by drawing the inbox for everyone (SafeguardingView.jsx's isDso
 * gate set true): the parent's and the coach's "no inbox" went red. What the
 * inbox would hold for them is the server's (smoke-safeguarding.mjs, which
 * went red six times with safeguarding.concern.read granted to principal).
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-safeguarding.mjs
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

const WEB_PORT = port(4358);
const API_PORT = port(8858);
const API = `http://127.0.0.1:${API_PORT}`;
const GUARDIAN = "https://guardian.example.invalid/report";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };
const ACCOUNT = "He told me the older boys lock him in the kit room after nets and he is scared to go back.";

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${d}` : ""); } };
const group = (t) => console.log("\n" + t);

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-safeguarding-secret", GUARDIAN_APP_URL: GUARDIAN,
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
const browser = await chromium.launch({ ...launchOptions() });

async function open(theme = "floodlit") {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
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
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};
    try { localStorage.setItem("scrbrd:theme", ${JSON.stringify(theme)}); } catch (e) {}`);
  await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
  return { ctx, page, errors };
}
const text = (page) => page.$eval("body", (el) => el.innerText);
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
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
  // A shell: the staff one, or a parent's or a pupil's app (step 4), whose header is the persona bar.
  return (await page.locator('[data-testid="os-main"]').count()) > 0 || (await page.locator('[data-testid="persona-bar"]').count()) === 1;
}
async function toSafeguarding(page) {
  const l = tid(page, "nav-safeguarding").first();
  // On a phone it is the first line of the header's Menu.
  if (!(await l.count()) && (await tid(page, "header-account").count())) { await tid(page, "header-account").click({ timeout: 5000 }).catch(() => {}); await page.waitForTimeout(250); }
  if (!(await l.count())) return false;
  try { await l.click({ timeout: 6000 }); } catch { return false; }
  await afterReads(page, 1500);
  return (await tid(page, "safeguarding").count()) > 0;
}
/** Every text node under the page, and every control, measured as drawn. */
async function floors(page, root) {
  return page.$eval(`[data-testid="${root}"]`, (el) => {
    const small = [], tiny = [];
    for (const n of el.querySelectorAll("*")) {
      const cs = getComputedStyle(n);
      const own = [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
      if (own && parseFloat(cs.fontSize) < 12) small.push(`${n.tagName} ${cs.fontSize} "${n.textContent.trim().slice(0, 30)}"`);
      if (/^(BUTTON|SELECT|TEXTAREA)$/.test(n.tagName) || (n.tagName === "INPUT" && !["checkbox", "radio"].includes(n.type)) || (n.tagName === "A" && n.getAttribute("href"))) {
        const r = n.getBoundingClientRect();
        if (r.height && r.height < 43.99) tiny.push(`${n.tagName} ${Math.round(r.height)}px "${(n.textContent || n.id).trim().slice(0, 30)}"`);
      }
    }
    return { small, tiny, bg: getComputedStyle(document.body).backgroundColor };
  });
}

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`${API}/api/health`).then((x) => x.json()); if (r?.db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }

  // ── 1. A parent raises a concern ────────────────────────────────
  group("A parent raises a concern, and keeps a reference");
  const parent = await open();
  ok("the parent signs in", await signIn(parent.page, "parent@example.invalid"));
  ok("Safeguarding is in his menu, and opens", await toSafeguarding(parent.page));
  const card = await tid(parent.page, "sg-dso-card").innerText().catch(() => "");
  ok("the card names Hilton's DSO", /N Dube/.test(card), card.slice(0, 200));
  ok("...and offers The Guardian's app for an anonymous report",
     (await tid(parent.page, "sg-guardian").first().getAttribute("href").catch(() => null)) === GUARDIAN);
  ok("a parent is shown no inbox", (await tid(parent.page, "sg-inbox").count()) === 0);
  const f = await floors(parent.page, "safeguarding");
  ok("nothing on the page is set under 12px", f.small.length === 0, f.small.slice(0, 4).join(" · "));
  ok("nothing pressed on it is under 44px", f.tiny.length === 0, f.tiny.slice(0, 4).join(" · "));

  // The form's own button, in the page: the header's "Raise a concern" says the same words now (AppHeader).
  ok("he opens the form", await parent.page.locator('[data-testid="os-main"] button:not([disabled])', { hasText: /^Raise a concern$/ }).first()
    .click({ timeout: 4000 }).then(() => parent.page.waitForTimeout(300)).then(() => true, () => false));
  const honesty = await tid(parent.page, "sg-honesty").innerText().catch(() => "");
  ok("the form says, in words, that it is confidential and not anonymous",
     /confidential, not anonymous/i.test(honesty) && /DSO will know it came from you/i.test(honesty), honesty);
  // The union's number (db/213): no line until there is one, then a number to tap. Contacts are read with the page.
  ok("with no number published, the form shows no line for one", (await tid(parent.page, "sg-union-phone").count()) === 0);
  await pool.query(`insert into school (code, name, kind, province, safeguarding_phone) values ('SGBUN', 'Safeguarding Browser Union', 'union', 'KwaZulu-Natal', '031 555 0199')`);
  await click(parent.page, /^Cancel$/);
  await afterReads(parent.page, 1200);
  await parent.page.locator('[data-testid="os-main"] button:not([disabled])', { hasText: /^Raise a concern$/ }).first().click({ timeout: 4000 });
  await parent.page.waitForTimeout(300);
  const line = tid(parent.page, "sg-union-phone");
  ok("once the union publishes one, the form says so", (await line.innerText().catch(() => "")).trim() === "If this can't wait, ring Safeguarding Browser Union on 031 555 0199",
     await line.innerText().catch(() => "no line"));
  ok("...and the number rings", (await line.locator("a").getAttribute("href").catch(() => null)) === "tel:+27315550199");
  await parent.page.setViewportSize({ width: 390, height: 844 });
  ok("...on a phone too, with nothing off the side", await parent.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth) && await line.locator("a").isVisible());
  await parent.page.setViewportSize({ width: 1280, height: 900 });
  const ff = await floors(parent.page, "sg-form");
  ok("the form has no type under 12px", ff.small.length === 0, ff.small.slice(0, 4).join(" · "));
  ok("...and no control under 44px", ff.tiny.length === 0, ff.tiny.slice(0, 4).join(" · "));
  await tid(parent.page, "sg-about-child").click();
  await tid(parent.page, "sg-nature-bullying").click();
  await tid(parent.page, "sg-certainty-suspicion").click();
  await tid(parent.page, "sg-how-told").click();
  await tid(parent.page, "sg-account").fill(ACCOUNT);
  ok("he sends it", await click(parent.page, /^Send to the DSO$/, 6000));
  await afterReads(parent.page, 1500);
  const sent = await tid(parent.page, "sg-sent").innerText().catch(() => "");
  const reference = (await tid(parent.page, "sg-reference").innerText().catch(() => "")).trim();
  ok("he is told it was received, with a reference", /Received\. The DSO has it\./.test(sent) && /^SG-[0-9A-Z]{4}-\d{4}$/.test(reference), sent);
  ok("...and nothing about who has it or what happens next", !/N Dube|inbox|assigned|clock/i.test(sent), sent);
  const [{ n: held }] = (await pool.query(
    `select count(*)::int n from safeguarding_concern c join safeguarding_concern_reporter r on r.concern_id = c.id
       join app_user u on u.id = r.reporter_id where c.reference = $1 and u.email = 'parent@example.invalid' and c.account = $2`,
    [reference, ACCOUNT])).rows;
  ok("the database holds it, as his, word for word", held === 1);
  await click(parent.page, /^Done$/);
  await afterReads(parent.page, 1200);
  ok("his page now lists the reference he raised", (await tid(parent.page, "sg-receipts").innerText().catch(() => "")).includes(reference));
  ok("no page error for the parent", parent.errors.length === 0, parent.errors.join(" | "));
  await parent.ctx.close();

  // ── 2. The DSO sees it ──────────────────────────────────────────
  group("The DSO finds it in her inbox and opens it");
  const dso = await open();
  ok("the DSO signs in", await signIn(dso.page, "dso@example.invalid"));
  ok("Safeguarding opens for her", await toSafeguarding(dso.page));
  await dso.page.waitForTimeout(800);
  const row = dso.page.locator(`[data-testid="sg-inbox-row"][data-reference="${reference}"]`);
  ok("the parent's concern is in her inbox", (await row.count()) === 1);
  ok("...on a 24-hour clock, not overdue",
     /of 24/.test(await row.innerText().catch(() => "")) && (await row.locator('[data-testid="sg-clock"]').getAttribute("data-overdue")) === "false");
  ok("...with no name in the list", !/Pillay|D Pillay/.test(await row.innerText().catch(() => "")));
  await row.click();
  await afterReads(dso.page, 1500);
  const record = await tid(dso.page, "sg-concern").innerText().catch(() => "");
  ok("she reads the account as written", (await tid(dso.page, "sg-account-read").innerText().catch(() => "")) === ACCOUNT);
  ok("...and who raised it", /D Pillay/.test(record), record.slice(0, 300));
  await tid(dso.page, "sg-note-body").fill("Spoke to the boy with his father. Kit room now locked after nets.");
  ok("she adds to the record", await click(dso.page, /^Add to the record$/));
  await afterReads(dso.page, 1200);
  ok("...and it is there", /Kit room now locked after nets/.test(await tid(dso.page, "sg-notes").innerText().catch(() => "")));
  const fd = await floors(dso.page, "sg-concern");
  ok("the concern page has no type under 12px and no control under 44px", fd.small.length === 0 && fd.tiny.length === 0,
     [...fd.small, ...fd.tiny].slice(0, 4).join(" · "));

  // A concern that names a child: his own verified parents join the list, on a tap that is logged, and are sent
  // with their link. The parent it is shared with here is the one who raised it: he is listed as any other is.
  group("The DSO tells the child's parent");
  const son = (await pool.query(`select g.player_id from assignment_subject g join role_assignment a on a.id = g.assignment_id join app_user u on u.id = a.person_id
    where u.email = 'parent@example.invalid' and g.verification_state = 'verified' limit 1`)).rows[0].player_id;
  const { token } = await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "parent@example.invalid", deviceId: "b-sg-2" }) }).then((r) => r.json());
  const raised = await fetch(`${API}/api/safeguarding/concerns`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ schoolId: "11111111-1111-1111-1111-111111111111", aboutKind: "child", subjectPlayerId: son, nature: ["bullying"], certainty: "suspicion", howLearned: "told", namedOk: false, account: ACCOUNT }) }).then((r) => r.json());
  await dso.page.setViewportSize({ width: 390, height: 844 });
  await tid(dso.page, "sg-concern").locator("button").first().click(); // back to her inbox
  await afterReads(dso.page, 1200);
  await dso.page.locator(`[data-testid="sg-inbox-row"][data-reference="${raised.reference}"]`).click();
  await afterReads(dso.page, 1500);
  const shareList = async () => (await dso.page.locator("select#sg-share-with option").allInnerTexts()).slice(1);
  const parentsOn = (/** @type {string[]} */ l) => l.filter((o) => / · (Parent|Guardian|Grandparent|Brother or sister)$/.test(o));
  const looks = async () => (await pool.query(`select count(*)::int n from access_log where resource = 'safeguarding_family'`)).rows[0].n;
  const before = await shareList(), looked = await looks();
  ok("the list is staff, each with what he is, and no parent yet", before.length > 5 && before.every((o) => / · [A-Z]/.test(o)) && parentsOn(before).length === 0, before.join(" | "));
  await tid(dso.page, "sg-share-parents").click(); await afterReads(dso.page, 1000);
  const after = await shareList();
  const verified = (await pool.query(`select u.name from assignment_subject g join role_assignment a on a.id = g.assignment_id and a.role = 'guardian' and a.active join app_user u on u.id = a.person_id
    where g.player_id = $1 and g.verification_state = 'verified'`, [son])).rows.map((r) => r.name).sort();
  ok("one tap adds the child's verified parents and nobody else's, after the staff", parentsOn(after).map((o) => o.split(" · ")[0]).sort().join() === verified.join() && verified.includes("D Pillay") && after.slice(0, before.length).join() === before.join(), after.join(" | "));
  ok("...and that look is on the record", (await looks()) === looked + 1);
  const pupils = (await pool.query(`select name from app_user where player_id is not null or role = 'player'`)).rows.map((r) => r.name);
  ok("no pupil is on it", pupils.length > 0 && !after.some((o) => pupils.some((n) => o.startsWith(`${n} ·`))), after.join(" | "));
  await dso.page.locator("select#sg-share-with").selectOption({ label: "D Pillay · Parent" });
  await dso.page.locator("input#sg-share-why").fill("He asked what the school is doing.");
  const will = await tid(dso.page, "sg-share-will").innerText().catch(() => "");
  ok("one sentence says whom, what and until when, before Share", /^D Pillay \(Parent\) is told now that you have shared something, and can read what kind of concern it is and when it happened, until the end of \w+ \d+ \w+\.$/.test(will), will);
  const fs = await floors(dso.page, "sg-concern");
  ok("at 390 the form keeps its floors and nothing runs off the side", fs.small.length === 0 && fs.tiny.length === 0 && await dso.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), [...fs.small, ...fs.tiny].slice(0, 4).join(" · "));
  if (process.env.SATURDAY_SHOTS) await tid(dso.page, "sg-shares").screenshot({ path: join(process.env.SATURDAY_SHOTS, "share-parent.png") });
  await click(dso.page, /^Share$/); await afterReads(dso.page, 1200);
  ok("he is on the concern as knowing", /D Pillay · What kind of concern, and when/.test((await tid(dso.page, "sg-shares").innerText()).replace(/\s+/g, " ")), await tid(dso.page, "sg-shares").innerText());
  const [sh] = (await pool.query(`select sh.with_link_id, g.player_id from safeguarding_share sh join safeguarding_concern c on c.id = sh.concern_id left join assignment_subject g on g.id = sh.with_link_id where c.reference = $1`, [raised.reference])).rows;
  ok("...shared through his verified link to the boy", !!sh?.with_link_id && sh.player_id === son, JSON.stringify(sh));
  ok("no page error for the DSO", dso.errors.length === 0, dso.errors.join(" | "));
  await dso.ctx.close();

  // ── 3. A coach sees nothing ─────────────────────────────────────
  group("A coach at the same school sees nothing of it");
  const coach = await open();
  ok("the coach signs in", await signIn(coach.page, "coach@example.invalid"));
  ok("Safeguarding opens for him too — he may raise one", await toSafeguarding(coach.page));
  await afterReads(coach.page, 800);
  ok("...but there is no inbox", (await tid(coach.page, "sg-inbox").count()) === 0);
  const page = await text(coach.page);
  ok("...no reference and no account anywhere on it", !page.includes(reference) && !page.includes("kit room"));
  const alerts = await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "coach@example.invalid", deviceId: "b-sg" }) }).then((r) => r.json())
    .then(({ token }) => fetch(`${API}/api/read/notifications`, { headers: { authorization: `Bearer ${token}` } }).then((r) => r.json()));
  ok("...and no safeguarding notice", !(alerts?.rows ?? []).some((n) => n.kind === "safeguarding"));
  await coach.ctx.close();

  // ── 4. Daylight ─────────────────────────────────────────────────
  group("The page in Daylight");
  const day = await open("daylight");
  ok("the parent signs in again", await signIn(day.page, "parent@example.invalid"));
  ok("Safeguarding opens in Daylight", await toSafeguarding(day.page));
  const theme = await day.page.evaluate(() => document.documentElement.dataset.theme);
  const fl = await floors(day.page, "safeguarding");
  ok("the theme is Daylight and the page is light", theme === "daylight" && /rgb\((2[0-9]{2}|1[89][0-9]), /.test(fl.bg), `${theme} ${fl.bg}`);
  ok("...with the same floors", fl.small.length === 0 && fl.tiny.length === 0, [...fl.small, ...fl.tiny].slice(0, 4).join(" · "));
  ok("no page error in Daylight", day.errors.length === 0, day.errors.join(" | "));
  await day.ctx.close();
} catch (e) {
  fail++;
  console.log("  ✗ the walk threw:", e.message);
} finally {
  await browser.close();
  web.close();
  apiProc.kill();
  await pool.end();
}

if (fail && apiErr.length) console.log(apiErr.join("").slice(-2000));
console.log(`\n${"─".repeat(52)}\nBROWSER SAFEGUARDING: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
