#!/usr/bin/env node
/**
 * Two records of one boy, by two people of the school office on their phones at 390
 * (db/236, docs/design/JOINING_TWO_RECORDS.md §9, slice 1), from signing in.
 *
 *   1. She opens "Numbers to check", reads the two records side by side, picks the
 *      one to keep, names the two forms and asks. She can't decide it herself.
 *   2. A second office person opens it, types his number from the document. A twin's
 *      number is refused in one plain sentence. His own, twice, with both boxes
 *      ticked, joins them, and the pair leaves the list.
 *   3. On his profile: who asked and who decided, and Undo, with a reason. The second
 *      person confirms.
 *   4. An injury written while the two were one is on the list until she says whose.
 *   5. Add a player, refused for his number, now asks "Is this the same boy?".
 *   6. One person in the office (db/243): she is told the principal is the second. It is
 *      on his Today, from signing in, and he decides there and confirms the undo there. No
 *      list or number of the office's opens to him. With no principal, she reads what is missing.
 *   Nothing past the edge, under 12px or tapped under 44px, in both themes. No page
 *   was sent a number, and no line of the server's holds one.
 *
 * Leaves the database as it found it, but for the use log and its people, shut.
 *   pnpm build && node tools/smoke-browser-join-records.mjs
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
import { walkKeys } from "./walk-keys.mjs";
import { HIS, joinCast, OFFICE, SCHOOL, SECOND, TWINS } from "./record-join-cast.mjs";

const WEB_PORT = port(4491);
const API_PORT = port(9292);
const API = `http://127.0.0.1:${API_PORT}`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 240)}` : ""); } };
const group = (t) => console.log("\n" + t);

const apiErr = [], apiOut = [];
let apiProc;
/** The API with these keys, or with none. */
async function serve(keys) {
  if (apiProc) { apiProc.kill(); await new Promise((r) => apiProc.once("exit", r)); }
  apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
    env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development", ...keys,
           ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "walk-not-a-key", WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
    stdio: ["ignore", "pipe", "pipe"],
  });
  apiProc.stderr.on("data", (d) => apiErr.push(d.toString()));
  apiProc.stdout.on("data", (d) => apiOut.push(d.toString()));
  for (let i = 0; i < 100; i++) { try { if ((await fetch(`${API}/api/health`)).ok) return; } catch { /* not yet */ } await new Promise((r) => setTimeout(r, 200)); }
  throw new Error("the API did not start");
}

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
async function open({ phone = true, theme = "floodlit", reduced = false } = {}) {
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

const until = async (f, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f().catch(() => false)) return true; await new Promise((r) => setTimeout(r, 200)); } return false; };
/** Both themes, where the walk is asked for pictures ($WALK_SHOTS). */
const shot = async (page, name, id) => {
  if (!process.env.WALK_SHOTS) return;
  await tid(page, id).first().evaluate((el) => el.scrollIntoView({ block: "start" })).catch(() => {});
  await page.screenshot({ path: `${process.env.WALK_SHOTS}/${name}.png`, fullPage: false });
};
const cast = joinCast(q), I = cast.ids;
const wait = (page, id, ms = 6000) => tid(page, id).first().waitFor({ state: "visible", timeout: ms }).then(() => true, () => false);
const tap = async (page, id, n = 0) => { await tid(page, id).nth(n).click({ timeout: 5000 }); await page.waitForTimeout(600); };
const numbers = async (page) => { await go(page, "staff"); if (!(await wait(page, "identity-numbers"))) return false; await tid(page, "identity-numbers").scrollIntoViewIfNeeded(); return true; };
const row = (page) => page.locator('[data-testid="number-to-check"]', { hasText: "W Dlamini" });
const type = async (page, of, number) => tid(page, `${of}-value`).fill(number);
const post = async (path, body) => {
  const { token } = await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: OFFICE, deviceId: "device-join-walk" }) })).json();
  return (await fetch(API + path, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body) })).status;
};
const sittings = [];
try {
  await cast.setUp();
  await serve(walkKeys());
  ok("his number is on the record to keep", await post(`/api/players/${I.kept}/identity-number`, { kind: "sa_id", number: HIS }) === 200);
  await cast.inDoubt();

  group("1. She asks");
  const a = await open(); sittings.push(a);
  ok("she signs in", await signIn(a.page, OFFICE));
  ok("she opens Identity numbers", await numbers(a.page));
  ok("the pair is under Numbers to check", (await row(a.page).count()) === 1);
  await row(a.page).getByText("See the two records").click();
  ok("the two side by side", await wait(a.page, "same-number") && (await tid(a.page, "same-number-record").count()) === 2);
  await tap(a.page, "same-boy");
  ok("she may ask to join them", await wait(a.page, "join-ask"));
  await tap(a.page, "join-swap"); await a.page.waitForTimeout(800);
  const words = await inner(a.page, "join-ask");
  ok("she reads which is kept and which is closed, and that it can be undone", /Kept[\s\S]*Walker Dhlamini[\s\S]*Will be closed[\s\S]*W Dlamini/i.test(words) && /can be undone/.test(words), words.slice(0, 200));
  await fits(a.page, "asking", '[data-testid="identity-numbers"]');
  await tid(a.page, "join-kept-name").fill("Admission form, Walker Dhlamini"); await tid(a.page, "join-kept-on").fill("2026-01-12");
  await tid(a.page, "join-joined-name").fill("Admission form, W Dlamini 2025"); await tid(a.page, "join-joined-on").fill("2025-01-14");
  await tap(a.page, "join-send");
  ok("asked, and it says who decides", await wait(a.page, "join-asked"));
  await afterReads(a.page, 800);
  ok("she can take it back and not decide it", await wait(a.page, "join-withdraw") && !(await tid(a.page, "join-open").count()));

  group("2. A second person decides");
  const b = await open({ theme: "daylight" }); sittings.push(b);
  ok("he signs in", await signIn(b.page, SECOND));
  await numbers(b.page);
  await tap(b.page, "join-open");
  ok("the same sheet", await wait(b.page, "join-decide") && await wait(b.page, "same-number-record"));
  await type(b.page, "join-number-kept", HIS); await type(b.page, "join-number-joined", TWINS);
  ok("not before both boxes are ticked", await tid(b.page, "join-yes").isDisabled());
  await tid(b.page, "join-seen-kept").check(); await tid(b.page, "join-seen-joined").check();
  await fits(b.page, "deciding", '[data-testid="identity-numbers"]');
  await tap(b.page, "join-yes"); await wait(b.page, "join-row-said");
  ok("a twin's number is refused in one sentence", /cannot be joined\. A join needs the same identity number on both, seen on his document/.test(await inner(b.page, "join-row-said")), await inner(b.page, "join-row-said"));
  ok("and what was typed is gone", (await tid(b.page, "join-number-kept-value").inputValue()) === "");
  await type(b.page, "join-number-kept", HIS); await type(b.page, "join-number-joined", HIS);
  await tap(b.page, "join-yes"); await afterReads(b.page, 1200);
  ok("joined: who asked and who decided", /asked and Walk Second decided/.test(await inner(b.page, "join-stands")), await inner(b.page, "join-stands"));
  ok("the pair has left Numbers to check", (await row(b.page).count()) === 0);

  group("3. Undone by two people");
  await q(`insert into injury (school_id, player_id, injury_type, date_injured, recorded_by) select $1, $2, 'Walk back', sa_today(), id from app_user where email = 'walk.join.physio@example.invalid'`, [SCHOOL, I.kept]);
  await go(a.page, "squad"); await numbers(a.page);
  await tap(a.page, "join-undo"); await tid(a.page, "join-undo-why").selectOption("not_sure");
  ok("she reads what an undo does not put back", /pick him again[\s\S]*until a parent says yes for each[\s\S]*stay on Walker Dhlamini's record[\s\S]*document seen/.test(await inner(a.page, "join-not-put-back")), await inner(a.page, "join-not-put-back"));
  await fits(a.page, "undoing", '[data-testid="record-joins"]');
  await tap(a.page, "join-undo-ask"); await afterReads(a.page, 800);
  ok("she can't confirm her own", /A second person of the office must confirm it/.test(await inner(a.page, "record-joins")) && !(await tid(a.page, "join-undo-confirm").count()));
  await go(b.page, "squad"); await numbers(b.page);
  ok("and so does the one who confirms", /pick him again/.test(await inner(b.page, "join-not-put-back")));
  await tap(b.page, "join-undo-confirm"); await afterReads(b.page, 1200);
  ok("undone, and one entry to sort", /They are two records again/.test(await inner(b.page, "record-joins")) && (await tid(b.page, "join-entry").count()) === 1, await inner(b.page, "record-joins"));
  ok("the pair is back under Numbers to check", (await row(b.page).count()) === 1);

  group("4. Whose is it");
  ok("what it is is not said", /An injury, .*written by/.test(await inner(b.page, "join-entry")) && !/back/i.test(await inner(b.page, "join-entry")), await inner(b.page, "join-entry"));
  ok("not before she has asked somebody", await tid(b.page, "join-entry-his").first().isDisabled());
  await tid(b.page, "join-sort-who").fill("Walk Physio");
  await fits(b.page, "sorting", '[data-testid="record-joins"]');
  await tap(b.page, "join-entry-his"); await afterReads(b.page, 1000);
  ok("sorted, and off the list", (await tid(b.page, "join-entry").count()) === 0);

  group("5. Add a player");
  await go(a.page, "squad");
  ok("Add a player opens", await tid(a.page, "squad-add").click({ timeout: 5000 }).then(() => wait(a.page, "add-player-number-value"), () => false));
  await a.page.getByLabel("Full Name").fill("Walker Added");
  await type(a.page, "add-player-number", HIS);
  await a.page.locator('[role="dialog"] button', { hasText: /^Add a player$/ }).click({ timeout: 5000 });
  await afterReads(a.page, 1200);
  ok("refused, with who has it", await wait(a.page, "number-said") && /Walker Dhlamini/.test(await inner(a.page, "number-said")), await inner(a.page, "number-said"));
  ok("and it is not a dead end", /Is this the same boy\? Ask to join them\./.test(await inner(a.page, "number-said")));
  // The other record's number is still kept as it was typed.
  await q(`delete from player_identity_number where player_id = $1`, [I.old]);
  await q(`alter table player disable trigger user`); await q(`update player set id_number = $2 where id = $1`, [I.old, HIS]); await q(`alter table player enable trigger user`);
  await tap(a.page, "same-boy");
  await tid(a.page, "join-pick-name").fill("dlamini"); await a.page.waitForTimeout(500);
  await tid(a.page, "join-pick-one").filter({ hasText: "W Dlamini" }).first().click({ timeout: 5000 }); await a.page.waitForTimeout(600);
  ok("she picks his other record and reads the two", await wait(a.page, "join-ask") && (await tid(a.page, "same-number-record").count()) === 2);
  ok("and that his number has to be locked first", /SCRBRD has to lock this boy's number first/.test(await inner(a.page, "join-blocked")) && !(await tid(a.page, "join-send").count()), await inner(a.page, "join-blocked"));
  await fits(a.page, "from Add a player", '[data-testid="number-said"]');

  group("6. One person in the office, and the principal");
  await q(`alter table player disable trigger user`); await q(`update player set id_number = null where id = $1`, [I.old]); await q(`alter table player enable trigger user`);
  await cast.inDoubt();
  await q(`update role_assignment set active = false, valid_until = sa_today() where role = 'schooladmin' and person_id = (select id from app_user where email = $1)`, [SECOND]);
  const HEAD = "principal@example.invalid";
  /** Signed in afresh, as the next time the app is opened. */
  const again = async (s, email) => { await s.page.reload({ waitUntil: "networkidle" }); await signIn(s.page, email); };
  const asks = async () => {
    await again(a, OFFICE); await numbers(a.page);
    await row(a.page).getByText("See the two records").click(); await wait(a.page, "same-number"); await tap(a.page, "same-boy"); await wait(a.page, "join-ask");
    await tap(a.page, "join-swap"); await a.page.waitForTimeout(800);
    const said = await inner(a.page, "join-second");
    await tid(a.page, "join-kept-name").fill("Admission form, Walker Dhlamini"); await tid(a.page, "join-kept-on").fill("2026-01-12");
    await tid(a.page, "join-joined-name").fill("Admission form, W Dlamini 2025"); await tid(a.page, "join-joined-on").fill("2025-01-14");
    await tap(a.page, "join-send"); await wait(a.page, "join-asked"); await afterReads(a.page, 800);
    return said;
  };
  const first = await asks();
  ok("she reads that the principal is the second person", /One person holds the office's job at your school on SCRBRD, so the principal is the second person\. SCRBRD asks the principal\./.test(first), first);
  await fits(a.page, "asked, for the principal", '[data-testid="record-joins"]');
  const h = await open({ theme: "daylight" }); sittings.push(h);
  ok("the principal signs in", await signIn(h.page, HEAD));
  ok("it is on Today", await wait(h.page, "ask-open-join_decide") && /Two records may be one boy: you decide[\s\S]*one person holds the office's job/.test(await inner(h.page, "asks-mine")), await inner(h.page, "asks-mine"));
  await tap(h.page, "ask-open-join_decide"); await wait(h.page, "join-open"); await tap(h.page, "join-open");
  ok("the two records, where he is", await wait(h.page, "join-decide") && await until(async () => (await tid(h.page, "same-number-record").count()) === 2), await inner(h.page, "joins-for-me"));
  await type(h.page, "join-number-kept", HIS); await type(h.page, "join-number-joined", TWINS);
  await tid(h.page, "join-seen-kept").check(); await tid(h.page, "join-seen-joined").check();
  await fits(h.page, "the principal deciding", '[data-testid="asks-mine"]'); await shot(h.page, "principal-decides", "joins-for-me");
  await tap(h.page, "join-yes"); await wait(h.page, "join-row-said");
  ok("a twin's number is refused to him too", /cannot be joined/.test(await inner(h.page, "join-row-said")), await inner(h.page, "join-row-said"));
  await type(h.page, "join-number-kept", HIS); await type(h.page, "join-number-joined", HIS); await tap(h.page, "join-yes");
  ok("joined, and nothing waits for him", await wait(h.page, "joins-for-me-done") && /That is answered\.[\s\S]*Nothing waits for you here now/.test(await inner(h.page, "joins-for-me")), await inner(h.page, "joins-for-me"));
  const his = async (path) => (await fetch(API + path, { headers: { authorization: `Bearer ${(await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: HEAD, deviceId: "device-join-head" }) })).json()).token}` } })).status;
  ok("no list, number or pair of the office's opens to him", await his(`/api/schools/${SCHOOL}/identity-numbers`) === 403 && await his(`/api/players/${I.kept}/record-join?other=${I.old}`) === 403 && await his(`/api/players/${I.kept}/identity-number/beside?other=${I.old}`) === 403,
    [await his(`/api/schools/${SCHOOL}/identity-numbers`), await his(`/api/players/${I.kept}/record-join?other=${I.old}`), await his(`/api/players/${I.kept}/identity-number/beside?other=${I.old}`)].join());
  await again(a, OFFICE); await numbers(a.page);
  ok("she reads who decided", /asked and .*Mkhize decided/.test(await inner(a.page, "join-stands")), await inner(a.page, "join-stands"));
  await tap(a.page, "join-undo"); await tid(a.page, "join-undo-why").selectOption("not_sure"); await tap(a.page, "join-undo-ask"); await afterReads(a.page, 800);
  ok("the undo waits for the principal too", /the principal is the second person/.test(await inner(a.page, "join-second")), await inner(a.page, "record-joins"));
  await again(h, HEAD);
  await wait(h.page, "ask-open-join_undo"); await tap(h.page, "ask-open-join_undo");
  ok("he reads what an undo leaves", await wait(h.page, "join-undo-confirm") && /pick him again/.test(await inner(h.page, "join-not-put-back")));
  await fits(h.page, "the principal undoing", '[data-testid="asks-mine"]'); await shot(h.page, "principal-undoes", "joins-for-me");
  await tap(h.page, "join-undo-confirm");
  ok("undone", await wait(h.page, "joins-for-me-done") && (await q(`select state from player_join where kept_id = $1 order by asked_at desc limit 1`, [I.kept]))[0].state === "undone");
  await go(h.page, "staff");
  ok("People shows him no identity numbers", (await tid(h.page, "identity-numbers").count()) === 0);
  await q(`update app_user set active = false where email = $1`, [HEAD]);
  try {
    const none = await asks();
    ok("one person in the office and no principal: she reads that it takes two, and who can add one", /Nobody else at your school can be the second person yet, and it always takes two[\s\S]*Ask SCRBRD's owner to add a second person to the office, or the principal/.test(none), none);
    await fits(a.page, "nobody to decide", '[data-testid="record-joins"]'); await shot(a.page, "nobody-second", "record-joins");
  } finally { await q(`update app_user set active = true where email = $1`, [HEAD]); }

  group("Nothing gave the number away");
  for (const s of sittings) {
    const all = (await Promise.all(s.reads)).map((r) => r.url + r.t).join("\n");
    ok("no answer or address holds it", ![HIS, TWINS].some((n) => all.includes(n)));
    ok("no console error", !s.errors.length, s.errors.join(" | "));
  }
  ok("no server line holds it", ![HIS, TWINS].some((n) => (apiErr.join("") + apiOut.join("")).includes(n)));
} catch (e) { fail++; console.log("  ✗ stopped:", e.message.split("\n")[0]); for (const s of sittings) await s.page.screenshot({ path: `${process.env.WALK_SHOTS ?? "/tmp"}/join-${sittings.indexOf(s)}.png` }).catch(() => {}); }
finally {
  await cast.tidy().catch((e) => { fail++; console.log("  ✗ tidy", e.message); });
  await browser.close(); web.close(); apiProc?.kill(); await pool.end();
}
console.log(`\nbrowser join records: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
