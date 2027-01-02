/**
 * A SPONSOR TAKEN DOWN EARLY, END TO END IN A BROWSER (db/269; docs/design/BRAND_PLACEMENTS.md §7.2, D23, D24)
 *
 * A sponsor is signed and placed, and is on the overlay a stranger watches. From signing in, whoever looks after sponsors
 * ends it with a reason: it is off the overlay on the next look with nothing in its place, and the row says who, when and
 * why, under what is past. One not begun is called off. Back closes the sheet; a boy's name is refused; the director reads
 * it and has nothing to press; it works on a day the Sponsors module is off. The floors at 390, 320, 1366 and 200%, light and dark.
 *
 * No public page and no ground display carries a sponsor yet, so the overlay's own read is where it is seen and gone.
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
import { destLocator } from "./walk-nav.mjs";
import { mkdirSync } from "node:fs";

const WEB_PORT = port(4474), API_PORT = port(8974);
const API = `http://127.0.0.1:${API_PORT}`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png" };
const HIL = "11111111-1111-1111-1111-111111111111";
const TAG = `Walk Kestrel ${Date.now() % 1e6}`;   // no real brand
let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 500)}` : ""); } };
const group = (t) => console.log("\n" + t);

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development", ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "walk-not-a-key", WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
  stdio: ["ignore", "pipe", "pipe"],
});
const apiErr = [];
apiProc.stderr.on("data", (d) => apiErr.push(d.toString()));
const web = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x").pathname;
  let body, type;
  try { const f = join("apps/web/dist", url === "/" ? "index.html" : url); body = await readFile(f); type = TYPES[extname(f)] ?? "application/octet-stream"; }
  catch { body = await readFile("apps/web/dist/index.html"); type = "text/html"; }
  res.writeHead(200, { "content-type": type }); res.end(body);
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
  const errors = [], asked = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(`console.error: ${m.text()}`); });
  page.on("request", (r) => { if (r.url().includes("/api/")) asked.push(r.url()); });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await page.goto(`http://localhost:${WEB_PORT}${path}`, { waitUntil: "networkidle" });
  return { ctx, page, errors, asked };
}
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const there = (page, id, ms = 15000) => tid(page, id).first().waitFor({ timeout: ms }).then(() => true, () => false);
const inner = (page, id) => tid(page, id).first().innerText({ timeout: 8000 }).catch(() => "");
async function signIn(page, email) {
  await page.locator("button:not([disabled])", { hasText: /Get Started|Log In/ }).first().click({ timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(500);
  await page.locator("#login-email").fill(email);
  await page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click({ timeout: 5000 });
  const landed = await page.waitForSelector('[data-testid="os-main"]', { timeout: 20000 }).then(() => true, () => false);
  await afterReads(page, 2500);
  return landed;
}
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const SHOTS = process.env.SHOTS ?? null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
/** One part of the page, or the screen as it stands. */
const shot = async (page, name, root = null) => {
  if (!SHOTS) return;
  await page.waitForTimeout(300);
  if (root) await tid(page, root).first().scrollIntoViewIfNeeded().catch(() => {});
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
};
async function floors(page, root, label) {
  const a = await narrowAudit(page, { root: `[data-testid="${root}"]` });
  ok(`${label}: it is there`, a.found);
  ok(`${label}: nothing read under 12px, nothing tapped under 44px`, a.small.length === 0 && a.tiny.length === 0, [...a.small, ...a.tiny].join(" · "));
  ok(`${label}: every word clears its contrast`, a.weak.length === 0, a.weak.join(" · "));
  ok(`${label}: nothing sideways or off the screen`, !(await sideways(page)) && a.offscreen.length === 0, a.offscreen.join(" · "));
}
const tokens = new Map();
const token = async (email) => { if (!tokens.has(email)) tokens.set(email, (await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, deviceId: "sponsor-end-walk" }) })).json())?.token); return tokens.get(email); };
const ask = async (email, path, body = null) => { const r = await fetch(`${API}${path}`, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", authorization: `Bearer ${await token(email)}` }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, cache: r.headers.get("cache-control"), body: await r.json().catch(() => null) }; };
const LEAD = "bursar@example.invalid", DIRECTOR = "sarah@example.invalid";
let match = null, brand = null;
const day = async (n) => (await q("select (sa_today() + $1::int)::text as d", [n]))[0].d;
const place = async (placement, from, to, more = {}) => { const r = await ask(LEAD, "/api/sponsorships", { sponsorId: brand, placement, startsOn: await day(from), endsOn: await day(to), contractValueZar: 4321, schoolSharePct: 60, ...more }); if (!r.body?.id) throw new Error(`not placed: ${JSON.stringify(r)}`); return r.body.id; };
/** The overlay, as the stranger watching it is sent it. */
const overlay = async () => (await ask("spectator@example.invalid", `/api/read/broadcast_state?matchId=${match}`)).body?.rows?.[0];
const toSponsors = async (page) => { await (await destLocator(page, "sponsors")).click({ timeout: 8000 }); await afterReads(page, 2500); await page.locator("button", { hasText: TAG }).first().click({ timeout: 8000 }); };
const clean = async () => {
  await q("delete from sponsor where name like 'Walk Kestrel %'").catch(() => {});
  if (match) { await q("delete from match_broadcast where match_id = $1", [match]).catch(() => {}); await q("delete from match where id = $1", [match]).catch(() => {}); }
  await q("delete from feature_suppression where key = 'sponsors' and reason like 'the sponsor walk%'").catch(() => {});
};

try {
  for (let i = 0; i < 60; i++) { if (await fetch(`${API}/api/health`).then(() => true, () => false)) break; await new Promise((r) => setTimeout(r, 300)); }
  await clean();
  match = (await q("insert into match (school_id, team_code, opponent, starts_at, format, overs, status) values ($1, '1XI', 'Walk Visitors', now(), 'T20', 20, 'live') returning id", [HIL]))[0].id;
  await q("insert into match_broadcast (match_id, school_id, published) values ($1, $2, true)", [match, HIL]);
  brand = (await ask(LEAD, "/api/sponsors", { schoolId: HIL, name: TAG, category: "sportswear", logoText: "KESTREL", logoBg: "#1f4e79" })).body?.id;
  const up = await place("broadcast_overlay", -2, 60, { matchId: match }), later = await place("fixture_list", 20, 60), ground = await place("ground_board", -2, 60);

  group("It is up, and is taken down");
  const lead = await open(390, "/app"), p = lead.page;
  {
    ok("it is on the overlay", (await overlay())?.sponsor_name === TAG, JSON.stringify(await overlay()));
    ok("who looks after sponsors signs in", await signIn(p, LEAD)); await toSponsors(p);
    ok("each that stands has one button, in its own word", await there(p, `end-${up}`) && await inner(p, `end-${up}`) === "End it now" && await inner(p, `end-${later}`) === "Call it off", await inner(p, `end-${later}`));
    await shot(p, "standing-390-dark", `placement-${up}`);
    await tid(p, `end-${up}`).click(); ok("the sheet says what comes down, and where", /comes down from the broadcast overlay at one fixture, straight away\. Nothing goes up in its place/.test((await there(p, "end-what")) && await inner(p, "end-what")), await inner(p, "end-what"));
    ok("nothing is ended without a reason", await tid(p, "end-confirm").isDisabled());
    await floors(p, "modal-backdrop", "the sheet, 390 dark"); await shot(p, "sheet-390-dark");
    await p.goBack(); await tid(p, "end-what").waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
    ok("Back closes the sheet and stays on the page, and nothing was ended", await tid(p, "end-what").count() === 0 && await there(p, `end-${up}`) && (await overlay())?.sponsor_name === TAG);
    await tid(p, `end-${up}`).click(); await tid(p, "end-reason").fill("Pillay's mother has complained"); await tid(p, "end-confirm").click();
    ok("a reason that names a boy is refused, in words", await there(p, "end-refused") && /"Pillay" is a boy's name/.test(await inner(p, "end-refused")), await inner(p, "end-refused"));
    await shot(p, "refused-390-dark");
    ok("...and it is still up", (await overlay())?.sponsor_name === TAG);
    await tid(p, "end-reason").fill("Their name was spelt wrongly on the board."); await tid(p, "end-confirm").click();
    await tid(p, "end-what").waitFor({ state: "detached", timeout: 8000 }).catch(() => {});
    const now = await overlay();
    ok("it is off the overlay on the next look, and nothing is in its place", !!now && now.sponsor_name == null && now.sponsor_logo == null && now.sponsor_bg == null, JSON.stringify(now));
    await afterReads(p, 2500); await there(p, `placement-${up}`);
    const row = await inner(p, `placement-${up}`);
    ok("the row says who, when and why, and has nothing to press", /Ended early on .+ by M du Toit/.test(row) && /spelt wrongly/.test(row) && await tid(p, `end-${up}`).count() === 0, row);
    ok("...under what is past", await p.evaluate(([a]) => { const h = [...document.querySelectorAll("h3")].find((x) => /^Past \(1\)$/.test(x.textContent)); return !!h && !!(h.compareDocumentPosition(document.querySelector(`[data-testid="placement-${a}"]`)) & Node.DOCUMENT_POSITION_FOLLOWING); }, [up]));
    ok("what was agreed is as it was", (await q("select count(*)::int n from sponsorship where id = $1 and starts_on = sa_today() - 2 and ends_on = sa_today() + 60 and contract_value_zar = 4321", [up]))[0].n === 1);
    ok("it is said aloud", /is down from the broadcast overlay at one fixture\.$/.test(await inner(p, "sponsor-said")), await inner(p, "sponsor-said"));
    await shot(p, "ended-390-dark", `placement-${up}`);
    const again = await ask(LEAD, `/api/sponsorships/${up}/end`, { reason: "Another reason altogether" });
    ok("sent again it changes nothing, and says so", again.status === 200 && again.body.already === true && (await q("select reason from sponsorship_ended where sponsorship_id = $1", [up]))[0].reason === "Their name was spelt wrongly on the board.", JSON.stringify(again));

    await tid(p, `end-${later}`).click(); await there(p, "end-what");
    ok("one not begun: it won't go up", /was to go up on the fixture list on .+\. It won't\./.test(await inner(p, "end-what")), await inner(p, "end-what"));
    await tid(p, "end-reason").fill("The agreement fell through."); await tid(p, "end-confirm").click();
    await tid(p, "end-what").waitFor({ state: "detached", timeout: 8000 }).catch(() => {}); await afterReads(p, 2500); await there(p, `placement-${later}`);
    ok("...and it was called off", /Called off on .+ by M du Toit/.test(await inner(p, `placement-${later}`)), await inner(p, `placement-${later}`));
    await floors(p, "os-main", "the page, 390 dark");
    ok("no error on the way", lead.errors.length === 0, lead.errors.join(" | ")); await lead.ctx.close();
  }

  group("Who else, and a day the module is off");
  {
    const c = await open(1366, "/app", "light"), d = c.page;
    await signIn(d, DIRECTOR); await toSponsors(d); await there(d, `placement-${up}`);
    ok("the director reads who and why, and has no button", /Ended early on .+ by M du Toit/.test(await inner(d, `placement-${up}`)) && await d.locator('[data-testid^="end-"]').count() === 0);
    ok("...and the money is still kept from him", /Confidential/.test(await inner(d, `placement-${up}`)) && !/4\D?321/.test(await inner(d, "os-main"))); await c.ctx.close();
    for (const email of [DIRECTOR, "coach@example.invalid", "registrar.wes@example.invalid", "spectator@example.invalid"]) {
      const r = await ask(email, `/api/sponsorships/${ground}/end`, { reason: "I would like this to stop" });
      ok(`${email.split("@")[0]} ends nothing`, r.status === 403 && r.body.error === "not_permitted", JSON.stringify(r));
    }
    const shut = await place("scorecard_footer", -2, 60);
    await q("insert into feature_suppression (key, school_id, reason, hidden_by) values ('sponsors', $1, 'the sponsor walk', (select id from app_user where email = 'principal@example.invalid'))", [HIL]);
    const placing = await ask(LEAD, "/api/sponsorships", { sponsorId: brand, placement: "ground_board", startsOn: await day(0), endsOn: await day(1) });
    const r = await ask("principal@example.invalid", `/api/sponsorships/${shut}/end`, { reason: "The governing body has asked" });
    ok("with Sponsors off nothing is placed, and one still comes down", placing.status === 403 && r.status === 200 && r.body.already === false, JSON.stringify([placing, r]));
    await q("delete from feature_suppression where key = 'sponsors' and reason like 'the sponsor walk%'");
  }

  group("Every width, both themes");
  for (const [width, scheme, label] of /** @type {[number, "light" | "dark", string][]} */ ([[1366, "dark", "1366 dark"], [1366, "light", "1366 light"], [390, "light", "390 light"], [320, "dark", "320 dark"], [195, "light", "390 at 200%, light"]])) {
    const c = await open(width, "/app", scheme), w = c.page;
    await signIn(w, LEAD); await toSponsors(w); await there(w, `end-${ground}`);
    await floors(w, "os-main", `the page, ${label}`); await shot(w, `page-${width}-${scheme}`, `placement-${ground}`);
    await tid(w, `end-${ground}`).click(); await there(w, "end-what");
    ok(`${label}: a board at the ground is somebody's to take down`, /somebody has to take it down/.test(await inner(w, "end-what")));
    await tid(w, "end-reason").fill("The agreement has ended.");
    await floors(w, "modal-backdrop", `the sheet, ${label}`); await shot(w, `sheet-${width}-${scheme}`);
    await w.keyboard.press("Escape"); await tid(w, "end-what").waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
    ok(`${label}: kept`, await tid(w, `end-${ground}`).count() === 1 && c.errors.length === 0, c.errors.join(" | ")); await c.ctx.close();
  }
} catch (e) {
  fail++; console.log("  ✗ the walk stopped:", `${e?.message} ${e?.stack}`);
} finally {
  await clean();
  await browser.close(); web.close(); apiProc.kill(); await pool.end();
}
if (apiErr.length) console.log(apiErr.join("").split("\n").slice(0, 6).join("\n"));
console.log(`\nSPONSOR END WALK: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
