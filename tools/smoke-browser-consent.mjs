#!/usr/bin/env node
/**
 * Health monitoring's consent, from a browser (SCRBRD-110 phase 1, db/60;
 * the one-time card and the module gate, §9.1, Decided 1 and 2).
 *
 * tools/smoke-load.mjs proves the routes. This drives the screens a family
 * actually uses, and asks what curl cannot:
 *
 *   0. THE ONE-TIME CARD. Once a guardian's link to a child is verified and
 *      nobody has answered for him, Me asks once — the same wording, the
 *      same endpoint as the switch. "Not now" hides it on that device only
 *      and it is back on another; a yes records her answer and the card
 *      goes everywhere; a no records a refusal and the card goes too.
 *   1. HIS FILE UNDER FAMILY (Q16, decided 13 Nov: moved from Settings →
 *      Me, nothing else changed). A parent finds "Health monitoring" with her son's row,
 *      off and unanswered; turns it on with one switch and the database holds
 *      her yes; turning it off asks first, in words, and the database holds
 *      the withdrawal.
 *   2. THE MODULE GATE. Where a school has not switched workload_monitoring
 *      on, the toggle, the one-time card and the eighteen card all draw
 *      nothing — for a family that would otherwise see them — and all three
 *      are back the moment the school switches it on.
 *   3. THE EIGHTEEN CARD. A boy who has just turned eighteen, whose parent
 *      said yes while he was a child, is asked on his Me screen whether it is
 *      still all right — in today's words (her agreement ended on his
 *      birthday: phase 0 has not landed) — answers, and the card goes.
 *   4. STAFF. A coach's Me screen draws neither.
 *   5. JOINING AS A PARENT. The no-school home's join form (the role-tile
 *      sign-up is retired, Q13) shows the separate,
 *      off consent and takes no answer.
 *   6. Nothing on those pieces is set under 12px, nothing pressed is under
 *      44px, and they draw in Daylight as well as Floodlit.
 *   7. HIS OWN SIGN-IN (db/169, SCRBRD-140 Migration B, Q5/Q6). A boy of 15
 *      with his own account and no yes reads nothing; his mother opens "His
 *      own sign-in" on his file, taps "Allow his own sign-in", and his own
 *      session reads his side at once; she taps "Stop his own sign-in" and
 *      the same session reads nothing again, and its workspace is empty. A
 *      boy whose yes is the school's (R Pillay, carried over) is told so and
 *      offered no Stop.
 *
 * Leaves the database as it found it.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-consent.mjs
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { clearAccessLog } from "./clear-access-log.mjs";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { destLocator, openAbout } from "./walk-nav.mjs";

const WEB_PORT = port(4359);
const API_PORT = port(8896);
const U_FIT = "bbbbbbbb-0000-0000-0000-0000000229f1", FIT_MAIL = "walk.fitness@example.invalid";
const API = `http://127.0.0.1:${API_PORT}`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };
const HIL = "11111111-1111-1111-1111-111111111111";
const PILLAY = "aaaaaaaa-0000-0000-0000-000000000005", WHITFIELD = "aaaaaaaa-0000-0000-0000-000000000001";
const REGISTRAR = "88888888-0000-0000-0000-00000000000c";   // the office that verifies links
// The boy who turned eighteen ten days ago, and the people around him.
const SIPHO = "aaaaaaaa-0000-0000-0000-0000000000b8";
const U_SIPHO = "88888888-0000-0000-0000-0000000000b8";
const U_MUM = "88888888-0000-0000-0000-0000000000b9";
// A new account with no school, for step 5 (the join form's note).
const U_NEW = "88888888-0000-0000-0000-0000000000bc";
const A = { self: "a5510000-0000-0000-0000-0000000000b8", player: "a5510000-0000-0000-0000-0000000000b9", mum: "a5510000-0000-0000-0000-0000000000ba" };
const L = { self: "a5520000-0000-0000-0000-0000000000b8", mum: "a5520000-0000-0000-0000-0000000000b9" };
// Step 7 (db/169): a boy of 15 with his own account and no yes, and D Pillay's link to him.
const THABO = "aaaaaaaa-0000-0000-0000-0000000000c1";
const U_THABO = "88888888-0000-0000-0000-0000000000c1";
const U_DPILLAY = "88888888-0000-0000-0000-000000000005";
const A7 = { self: "a5510000-0000-0000-0000-0000000000c1", player: "a5510000-0000-0000-0000-0000000000c2", mum: "a5510000-0000-0000-0000-0000000000c3" };
const L7 = { self: "a5520000-0000-0000-0000-0000000000c1", mum: "a5520000-0000-0000-0000-0000000000c2" };

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${d}` : ""); } };
const group = (t) => console.log("\n" + t);

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-consent-secret", WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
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
/**
 * His file under Family, its Consents open (EXPERIENCE_PASS Q16, decided 13
 * Nov): the one-time card sits on his card, the switch inside Consents.
 */
async function toChildFile(page, child) {
  const l = tid(page, "nav-family").first();
  if (!(await l.count())) return false;
  try { await l.click({ timeout: 6000 }); } catch { return false; }
  try { await tid(page, `family-open-consents-${child}`).click({ timeout: 8000 }); } catch { return false; }
  await afterReads(page, 1500);
  return true;
}
/** The pupil's own Me (Q16): his eighteen card and his own row. */
async function toMine(page) {
  const l = tid(page, "nav-me").first();
  if (!(await l.count())) return false;
  try { await l.click({ timeout: 6000 }); } catch { return false; }
  await afterReads(page, 1500);
  await openAbout(page);
  return (await tid(page, "pupil-me").count()) === 1;
}
/** Settings → Me, which no longer draws health monitoring for anybody. */
async function toMe(page) {
  const l = tid(page, "nav-settings").first();
  if (!(await l.count())) return false;
  try { await l.click({ timeout: 6000 }); } catch { return false; }
  await page.waitForTimeout(1000);
  // Slice 6: Settings is the person's own; Me is its first (often its only) tab, so the strip may not be drawn.
  const me = page.locator("#settings-tab-me");
  if (await me.count()) { try { await me.click({ timeout: 4000 }); } catch { return false; } }
  await afterReads(page, 1500);
  return (await tid(page, "own-settings").count()) === 1;
}
/** Every text node under the element, and every control, measured as drawn. */
async function floors(page, root) {
  return page.$eval(`[data-testid="${root}"]`, (el) => {
    const small = [], tiny = [];
    for (const n of [el, ...el.querySelectorAll("*")]) {
      const cs = getComputedStyle(n);
      const own = [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
      if (own && parseFloat(cs.fontSize) < 12) small.push(`${n.tagName} ${cs.fontSize} "${n.textContent.trim().slice(0, 30)}"`);
      if (/^(BUTTON|SELECT|TEXTAREA|SUMMARY)$/.test(n.tagName) || (n.tagName === "INPUT" && !["checkbox", "radio"].includes(n.type)) || (n.tagName === "A" && n.getAttribute("href"))) {
        const r = n.getBoundingClientRect();
        if (r.height && r.height < 43.99) tiny.push(`${n.tagName} ${Math.round(r.height)}px "${(n.textContent || n.id).trim().slice(0, 30)}"`);
      }
    }
    return { small, tiny, bg: getComputedStyle(document.body).backgroundColor };
  }).catch(() => ({ small: ["(not drawn)"], tiny: [], bg: "" }));
}
const records = async (player) => q(`select given_by, end_reason, ended_on is null as open from health_monitoring_consent
                                      where player_id = $1 order by seq`, [player]);

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`${API}/api/health`).then((x) => x.json()); if (r?.db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }

  // The boy who turned eighteen ten days ago: his account (player and his own
  // file), his mother's link — ended on his birthday, as it is today — and
  // her yes, given a month before it. Anything a broken earlier run left
  // behind goes first.
  await q(`delete from health_monitoring_consent where player_id in ($1, $2)`, [PILLAY, SIPHO]);
  await clearAccessLog(pool, `where person_id in ($1, $2)`, [U_SIPHO, U_MUM]).catch(() => {});
  await q(`delete from app_user where id in ($1, $2)`, [U_SIPHO, U_MUM]);
  await q(`delete from player where id = $1`, [SIPHO]);
  await q(`insert into player (id, school_id, team_code, full_name, surname, squad_no, playing_role, born)
           values ($1, $2, '1XI', 'Sipho Eighteen', 'Eighteen', 88, 'bowler', (current_date - interval '18 years 10 days')::date)`, [SIPHO, HIL]);
  await q(`insert into app_user (id, school_id, email, name, role) values
             ($1, $3, 'sipho.eighteen@example.invalid', 'Sipho Eighteen', 'player'),
             ($2, $3, 'mum.eighteen@example.invalid', 'N Eighteen', 'guardian')`, [U_SIPHO, U_MUM, HIL]);
  await q(`insert into role_assignment (id, person_id, role, school_id, team_code) values
             ($1, $4, 'selfaccess', $6, null), ($2, $4, 'player', $6, '1XI'), ($3, $5, 'guardian', $6, null)`,
          [A.self, A.player, A.mum, U_SIPHO, U_MUM, HIL]);
  await q(`insert into assignment_subject (id, assignment_id, player_id, relationship, verification_state, verified_by, verified_at,
                                           consent_state, consent_version, consent_at, valid_from, valid_until) values
             ($1, $3, $5, 'self',   'verified', $6, now(), 'granted', 'popia-2026-01', now(), current_date - 30, null),
             ($2, $4, $5, 'parent', 'verified', $6, now() - interval '400 days', 'granted', 'popia-2026-01', now() - interval '400 days',
              current_date - 400, majority_on((current_date - interval '18 years 10 days')::date))`,
          [L.self, L.mum, A.self, A.mum, SIPHO, REGISTRAR]);
  await q(`insert into health_monitoring_consent (player_id, given_by, giver_assignment_id, giver_link_id, version, given_on, recorded_by)
           values ($1, 'guardian', $2, $3, 'health-monitoring-2026-09', current_date - 40, $4)`, [SIPHO, A.mum, L.mum, U_MUM]);

  // The module, ON for Hilton (§9.1, Decided 2: it arrives off everywhere;
  // the platform grants it per school). Every screen below except group 2
  // (the module gate itself) assumes it is on, exactly as smoke-load.mjs's
  // API walk does.
  await q(`delete from feature_grant where key = 'workload_monitoring' and school_id = $1`, [HIL]);
  await q(`insert into feature_grant (key, school_id, granted, note) values ('workload_monitoring', $1, true, 'smoke-browser-consent')`, [HIL]);
  // Each change says why afresh (db/181: never the last change's reason).
  const moduleOn  = (on) => q(`update feature_grant set granted = $2, note = 'smoke-browser-consent: ' || clock_timestamp()::text
                                where key = 'workload_monitoring' and school_id = $1`, [HIL, on]);
  const resetPillay = () => q(`delete from health_monitoring_consent where player_id = $1`, [PILLAY]);
  await resetPillay();

  // ── 0. The one-time card, before anyone has answered ─────────────
  group("The one-time card, once her link to him is verified");
  const first = await open();
  ok("the parent signs in", await signIn(first.page, "parent@example.invalid"));
  ok("his file under Family opens", await toChildFile(first.page, PILLAY));
  const promptTitle = await tid(first.page, `health-consent-prompt-${PILLAY}`).innerText().catch(() => "");
  ok("the card asks yes or no for him by name", /Health monitoring for R Pillay: yes or no\?/.test(promptTitle), promptTitle.slice(0, 200));
  await tid(first.page, `health-consent-words-prompt-${PILLAY}`).locator("summary").click();
  ok("...with the same terms the Settings switch uses",
     /check-in/.test(await tid(first.page, `health-consent-words-prompt-${PILLAY}`).innerText().catch(() => ""))
     && /counted either way/.test(await tid(first.page, `health-consent-words-prompt-${PILLAY}`).innerText().catch(() => "")));
  const fp = await floors(first.page, `health-consent-prompt-${PILLAY}`);
  ok("nothing in it is set under 12px", fp.small.length === 0, fp.small.slice(0, 4).join(" · "));
  ok("nothing pressed in it is under 44px", fp.tiny.length === 0, fp.tiny.slice(0, 4).join(" · "));
  await tid(first.page, `health-consent-prompt-later-${PILLAY}`).click();
  await first.page.waitForTimeout(400);
  ok("...\"Not now\" hides it, on this device", (await tid(first.page, `health-consent-prompt-${PILLAY}`).count()) === 0);
  ok("...and stores nothing: no record was made", (await records(PILLAY)).length === 0);
  await first.ctx.close();

  const another = await open();
  ok("the same parent, on another device", await signIn(another.page, "parent@example.invalid"));
  ok("his file under Family opens", await toChildFile(another.page, PILLAY));
  ok("...the card is back: \"Not now\" was this device only",
     (await tid(another.page, `health-consent-prompt-${PILLAY}`).count()) === 1);
  await tid(another.page, `health-consent-prompt-yes-${PILLAY}`).click();
  await afterReads(another.page, 1500);
  let firstRecs = await records(PILLAY);
  ok("Yes calls the same endpoint the switch does: the database holds her yes",
     firstRecs.length === 1 && firstRecs[0].given_by === "guardian" && firstRecs[0].open, JSON.stringify(firstRecs));
  ok("...and the card is gone, having really answered", (await tid(another.page, `health-consent-prompt-${PILLAY}`).count()) === 0);
  ok("...the switch now reads on, agreed by her",
     /On — agreed by you/.test(await tid(another.page, `health-consent-state-${PILLAY}`).innerText().catch(() => "")));
  ok("no page error", another.errors.length === 0, another.errors.join(" | "));
  await another.ctx.close();
  await resetPillay();

  // ── 1. A parent, on his file under Family ───────────────────────
  group("A parent turns health monitoring on, and off");
  const parent = await open();
  ok("the parent signs in", await signIn(parent.page, "parent@example.invalid"));
  ok("his file under Family opens", await toChildFile(parent.page, PILLAY));
  ok("Health monitoring is drawn for her", (await tid(parent.page, "health-consent-section").count()) === 1);
  const sw = tid(parent.page, `health-consent-switch-${PILLAY}`);
  ok("R Pillay's row is off, and nobody has answered",
     (await sw.getAttribute("aria-checked").catch(() => null)) === "false"
     && /nobody has answered/.test(await tid(parent.page, `health-consent-state-${PILLAY}`).innerText().catch(() => "")));
  ok("...the eighteen card is not drawn for her", (await tid(parent.page, "eighteen-card").count()) === 0);
  await tid(parent.page, "health-consent-words").locator("summary").click();
  ok("what it covers is in words, the nets count said to be separate",
     /check-in/.test(await tid(parent.page, "health-consent-words").innerText().catch(() => ""))
     && /counted either way/.test(await tid(parent.page, "health-consent-words").innerText().catch(() => "")));
  const f = await floors(parent.page, "health-consent-section");
  ok("nothing in it is set under 12px", f.small.length === 0, f.small.slice(0, 4).join(" · "));
  ok("nothing pressed in it is under 44px", f.tiny.length === 0, f.tiny.slice(0, 4).join(" · "));
  await sw.click();
  await afterReads(parent.page, 1500);
  ok("one switch turns it on", (await sw.getAttribute("aria-checked").catch(() => null)) === "true"
     && /On — agreed by you/.test(await tid(parent.page, `health-consent-state-${PILLAY}`).innerText().catch(() => "")));
  let recs = await records(PILLAY);
  ok("...and the database holds her yes", recs.length === 1 && recs[0].given_by === "guardian" && recs[0].open, JSON.stringify(recs));
  await sw.click();
  await parent.page.waitForTimeout(500);
  const confirm = await tid(parent.page, "health-consent-confirm").innerText().catch(() => "");
  ok("turning it off asks first, and says collection stops and nothing is deleted today",
     /Collection stops at once/.test(confirm) && /Nothing is deleted today/.test(confirm), confirm);
  recs = await records(PILLAY);
  ok("...and has not withdrawn it yet", recs.length === 1 && recs[0].open);
  const fc = await floors(parent.page, "health-consent-confirm");
  ok("the question has no type under 12px and no control under 44px", fc.small.length === 0 && fc.tiny.length === 0,
     [...fc.small, ...fc.tiny].slice(0, 4).join(" · "));
  await tid(parent.page, "health-consent-stop").click();
  await afterReads(parent.page, 1500);
  recs = await records(PILLAY);
  ok("she confirms: off, and the database holds the withdrawal",
     (await sw.getAttribute("aria-checked").catch(() => null)) === "false" && recs.length === 1 && recs[0].end_reason === "withdrawn",
     JSON.stringify(recs));
  ok("no page error for the parent", parent.errors.length === 0, parent.errors.join(" | "));
  await parent.ctx.close();
  await resetPillay();

  // ── No records a refusal, and the card goes ───────────────────────
  group("No records a refusal, and the card goes");
  const declines = await open();
  ok("the parent signs in", await signIn(declines.page, "parent@example.invalid"));
  ok("his file under Family opens", await toChildFile(declines.page, PILLAY));
  ok("the card is there before she answers", (await tid(declines.page, `health-consent-prompt-${PILLAY}`).count()) === 1);
  await tid(declines.page, `health-consent-prompt-no-${PILLAY}`).click();
  await afterReads(declines.page, 1500);
  const declineRecs = await records(PILLAY);
  ok("No calls the same endpoint: the database holds a refusal, already closed",
     declineRecs.length === 1 && declineRecs[0].given_by === "guardian" && declineRecs[0].end_reason === "refused" && !declineRecs[0].open,
     JSON.stringify(declineRecs));
  ok("...and the card is gone, having really answered", (await tid(declines.page, `health-consent-prompt-${PILLAY}`).count()) === 0);
  ok("the switch now reads off, and says she said no",
     /Off — you said no/.test(await tid(declines.page, `health-consent-state-${PILLAY}`).innerText().catch(() => "")));
  ok("no page error", declines.errors.length === 0, declines.errors.join(" | "));
  await declines.ctx.close();
  await resetPillay();

  // ── 2. The module gate ─────────────────────────────────────────────
  group("Where the module is off: no toggle, no card, no eighteen card");
  await moduleOn(false);
  const off1 = await open();
  ok("the parent signs in", await signIn(off1.page, "parent@example.invalid"));
  ok("his file under Family opens", await toChildFile(off1.page, PILLAY));
  ok("no Health monitoring section and no one-time card",
     (await tid(off1.page, "health-consent-section").count()) === 0
     && (await tid(off1.page, `health-consent-prompt-${PILLAY}`).count()) === 0);
  ok("no page error for her", off1.errors.length === 0, off1.errors.join(" | "));
  await off1.ctx.close();

  const off2 = await open();
  ok("Sipho signs in", await signIn(off2.page, "sipho.eighteen@example.invalid"));
  ok("his own Me opens", await toMine(off2.page));
  ok("...and no eighteen card, though his mother said yes and he has not answered",
     (await tid(off2.page, "eighteen-card").count()) === 0);
  ok("no page error for him", off2.errors.length === 0, off2.errors.join(" | "));
  await off2.ctx.close();

  await moduleOn(true);
  const on1 = await open();
  ok("the school switches it back on: the parent signs in", await signIn(on1.page, "parent@example.invalid"));
  ok("his file under Family opens", await toChildFile(on1.page, PILLAY));
  ok("the section and the one-time card are back",
     (await tid(on1.page, "health-consent-section").count()) === 1
     && (await tid(on1.page, `health-consent-prompt-${PILLAY}`).count()) === 1);
  ok("no page error for her", on1.errors.length === 0, on1.errors.join(" | "));
  await on1.ctx.close();

  const on2 = await open();
  ok("Sipho signs in", await signIn(on2.page, "sipho.eighteen@example.invalid"));
  ok("his own Me opens", await toMine(on2.page));
  ok("...and the eighteen card is back too", (await tid(on2.page, "eighteen-card").count()) === 1);
  ok("no page error for him", on2.errors.length === 0, on2.errors.join(" | "));
  await on2.ctx.close();

  // ── 3. Eighteen ─────────────────────────────────────────────────
  group("He turned eighteen: the card asks him once");
  const sipho = await open();
  ok("Sipho signs in", await signIn(sipho.page, "sipho.eighteen@example.invalid"));
  ok("his own Me opens", await toMine(sipho.page));
  const card = await tid(sipho.page, "eighteen-card").innerText().catch(() => "");
  ok("the card asks whether it is still all right", /You are 18 — is this still all right\?/.test(card), card.slice(0, 200));
  ok("...in today's words: her agreement ended on his birthday (phase 0 flips this)",
     /ended on your eighteenth birthday/.test(card) && /nothing about your body is being collected/.test(card), card.slice(0, 400));
  const fe = await floors(sipho.page, "eighteen-card");
  ok("the card has no type under 12px and no control under 44px", fe.small.length === 0 && fe.tiny.length === 0,
     [...fe.small, ...fe.tiny].slice(0, 4).join(" · "));
  await tid(sipho.page, "eighteen-yes").click();
  await afterReads(sipho.page, 1800);
  recs = await records(SIPHO);
  ok("he says yes for himself: the database holds his own record", recs.some((r) => r.given_by === "self" && r.open), JSON.stringify(recs));
  ok("...and the card is gone", (await tid(sipho.page, "eighteen-card").count()) === 0);
  ok("his own row now reads on, agreed by him",
     /On — agreed by you/.test(await tid(sipho.page, `health-consent-state-${SIPHO}`).innerText().catch(() => "")));
  ok("no page error for him", sipho.errors.length === 0, sipho.errors.join(" | "));
  await sipho.ctx.close();

  // ── 4. Staff ────────────────────────────────────────────────────
  group("A coach's Me screen draws neither");
  // And Settings → Me draws it for nobody now (Q16): not the parent who answers on his file.
  {
    const s2 = await open();
    ok("the parent signs in once more", await signIn(s2.page, "parent@example.invalid"));
    ok("...and her Settings → Me draws no health monitoring", (await toMe(s2.page))
       && (await tid(s2.page, "health-consent-section").count()) === 0 && (await tid(s2.page, `health-consent-prompt-${PILLAY}`).count()) === 0);
    await s2.ctx.close();
  }
  const coach = await open();
  ok("the coach signs in", await signIn(coach.page, "coach@example.invalid"));
  ok("Settings → Me opens", await toMe(coach.page));
  ok("...with no health-monitoring section and no eighteen card, nor a row to open one (slice 24d)",
     (await tid(coach.page, "health-consent-section").count()) === 0 && (await tid(coach.page, "eighteen-card").count()) === 0
     && (await tid(coach.page, "settings-row-health").count()) === 0 && (await tid(coach.page, "settings-rows").count()) === 1);
  await coach.ctx.close();

  // ── 5. Sign-up ──────────────────────────────────────────────────
  // One door (EXPERIENCE_PASS Q13, 13 Nov 2026): the role-tile sign-up this
  // used to drive is retired. A new person signs in (Google, or a code) to an
  // account with no school, and asks to join as a parent on the no-school
  // home's join form, which carries the same note: the same three checks,
  // moved from the old step's `signup-health-consent` to `join-health-note`.
  group("Asking to join as a parent says it is separate and off");
  await clearAccessLog(pool, `where person_id = $1`, [U_NEW]).catch(() => {});
  await q(`delete from app_user where id = $1`, [U_NEW]);
  await q(`insert into app_user (id, school_id, email, name, role) values ($1, null, 'a.newparent@example.invalid', 'A Newparent', 'none')`, [U_NEW]);
  const signup = await open();
  await signIn(signup.page, "a.newparent@example.invalid");
  await signup.page.waitForSelector('[data-testid="join-school"]', { timeout: 8000 }).catch(() => {});
  ok("a new account with no school lands on the no-school home, with no role asked", (await tid(signup.page, "no-school-title").count()) === 1
     && !/what.s your role/i.test(await text(signup.page)));
  if (await tid(signup.page, `join-school-${HIL}`).count()) await tid(signup.page, `join-school-${HIL}`).click();
  await tid(signup.page, "join-kind-parent").click({ timeout: 4000 }).catch(() => {});
  await signup.page.waitForTimeout(400);
  const row = await tid(signup.page, "join-health-note").innerText().catch(() => "");
  ok("the parent's join form shows health monitoring as separate and off", /separate, and off/.test(row) && /on your child's file under Family/.test(row), row);
  ok("...and takes no answer (no switch, no box)",
     (await tid(signup.page, "join-health-note").count()) === 1 && (await tid(signup.page, "join-health-note").locator("button, input").count()) === 0);
  const fs = await floors(signup.page, "join-health-note");
  ok("...with no type under 12px", fs.small.length === 0, fs.small.slice(0, 4).join(" · "));
  ok("no page error on the join form", signup.errors.length === 0, signup.errors.join(" | "));
  await signup.ctx.close();

  // ── 7. His own sign-in (db/169) ─────────────────────────────────
  group("His own sign-in: she allows it, and stops it (db/169)");
  {
    await q(`delete from app_user where id = $1`, [U_THABO]).catch(() => {});
    await q(`delete from role_assignment where id = $1`, [A7.mum]).catch(() => {});
    await q(`delete from player where id = $1`, [THABO]).catch(() => {});
    await q(`insert into player (id, school_id, team_code, full_name, surname, squad_no, playing_role, born)
             values ($1, $2, 'U16A', 'Thabo Fifteen', 'Fifteen', 87, 'batter', (current_date - interval '15 years 2 months')::date)`, [THABO, HIL]);
    await q(`insert into app_user (id, school_id, email, name, role, player_id)
             values ($1, $2, 'thabo.fifteen@example.invalid', 'Thabo Fifteen', 'player', $3)`, [U_THABO, HIL, THABO]);
    await q(`insert into role_assignment (id, person_id, role, school_id, team_code) values
               ($1, $4, 'selfaccess', $6, null), ($2, $4, 'player', $6, 'U16A'), ($3, $5, 'guardian', $6, null)`,
            [A7.self, A7.player, A7.mum, U_THABO, U_DPILLAY, HIL]);
    // His own link as the grant without the form writes it now (pending); hers verified and agreed.
    await q(`insert into assignment_subject (id, assignment_id, player_id, relationship, verification_state, verified_by, verified_at,
                                             consent_state, consent_version, consent_at, valid_from) values
               ($1, $3, $5, 'self',   'verified', $6, now(), 'pending', null, null, current_date - 30),
               ($2, $4, $5, 'parent', 'verified', $6, now(), 'granted', 'popia-2026-01', now(), current_date - 30)`,
            [L7.self, L7.mum, A7.self, A7.mum, THABO, REGISTRAR]);
    const boyToken = (await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "thabo.fifteen@example.invalid", deviceId: "consent-walk-own-signin" }) })).json()).token;
    const asBoy = async (path) => (await fetch(`${API}${path}`, { headers: { authorization: `Bearer ${boyToken}` } })).json();
    const players = async () => ((await asBoy("/api/read/players")).rows ?? []).length;
    const held = async () => ((await asBoy("/api/session")).assignments ?? []).length;
    ok("he has a session", !!boyToken);
    ok("with no yes, his session reads no player and holds nothing", (await players()) === 0 && (await held()) === 0);
    const st = await asBoy("/api/pupil/state");
    ok("...and his own screen is told it is closed", st?.ownSignIn?.pupil === true && st?.ownSignIn?.open === false && st?.claim?.state === "closed",
       JSON.stringify(st).slice(0, 200));

    const mum = await open();
    ok("his mother signs in", await signIn(mum.page, "parent@example.invalid"));
    const fam = tid(mum.page, "nav-family").first();
    if (await fam.count()) await fam.click({ timeout: 6000 }).catch(() => {});
    await afterReads(mum.page, 1500);
    const row = tid(mum.page, `family-open-signin-${THABO}`);
    ok("his file has a row for his own sign-in", (await row.count()) === 1);
    await row.click({ timeout: 6000 }).catch(() => {});
    await afterReads(mum.page, 1200);
    let words = await tid(mum.page, "own-signin-words").innerText().catch(() => "");
    ok("it says he cannot sign in, and sees what the public sees", /cannot sign in to his own page/.test(words) && /public sees/.test(words), words);
    const f7 = await floors(mum.page, `own-signin-${THABO}`);
    ok("nothing in it is under 12px, nothing pressed under 44px", f7.small.length === 0 && f7.tiny.length === 0, [...f7.small, ...f7.tiny].slice(0, 4).join(" · "));
    await tid(mum.page, "own-signin-allow").click({ timeout: 6000 }).catch(() => {});
    await afterReads(mum.page, 1500);
    words = await tid(mum.page, "own-signin-words").innerText().catch(() => "");
    ok("she allows it: the row says so, with Stop beside it", /You allowed Thabo Fifteen's own sign-in/.test(words) && (await tid(mum.page, "own-signin-stop").count()) === 1, words);
    const rec = await q(`select answer, how, given_by, terms_version from pupil_signin_consent where player_id = $1 order by seq`, [THABO]);
    ok("...recorded with her, and her terms version", rec.length === 1 && rec[0].answer === "yes" && rec[0].how === "guardian"
       && rec[0].given_by === U_DPILLAY && rec[0].terms_version === "popia-2026-01", JSON.stringify(rec));
    ok("...and his own session, unchanged, reads his side at once", (await players()) > 0 && (await held()) > 0);
    await tid(mum.page, "own-signin-stop").click({ timeout: 6000 }).catch(() => {});
    await afterReads(mum.page, 1500);
    words = await tid(mum.page, "own-signin-words").innerText().catch(() => "");
    ok("she stops it: the row says he cannot sign in", /cannot sign in to his own page/.test(words), words);
    ok("...and the same session reads nothing again, holding nothing", (await players()) === 0 && (await held()) === 0);
    // R Pillay's yes is the school's stamp, carried over at the paste. She is
    // told only what it attests (S3: no form is claimed) and, having agreed the
    // terms, may stop it herself (Kameel, 20 Nov, B); her own yes opens him again.
    const pillayRow = tid(mum.page, `family-open-signin-${PILLAY}`);
    await pillayRow.click({ timeout: 6000 }).catch(() => {});
    await afterReads(mum.page, 1200);
    const pRow = tid(mum.page, `own-signin-${PILLAY}`);
    let pw = await pRow.innerText().catch(() => "");
    ok("R Pillay's row says the school opened it when it enrolled him, and claims no form",
       /opened R Pillay's own sign-in when it enrolled him/.test(pw) && /No signed consent form was recorded/.test(pw) && !/has .*consent form .*on file/.test(pw), pw);
    ok("...and offers her Stop (B)", (await pRow.locator('[data-testid="own-signin-stop"]').count()) === 1);
    await pRow.locator('[data-testid="own-signin-stop"]').click({ timeout: 6000 }).catch(() => {});
    await afterReads(mum.page, 1500);
    pw = await pRow.innerText().catch(() => "");
    ok("she stops it: he cannot sign in", /cannot sign in to his own page/.test(pw), pw);
    const pRec = await q(`select answer, how from pupil_signin_consent where player_id = $1 order by seq`, [PILLAY]);
    ok("...recorded as her no, after the school's stamp", pRec.length === 2 && pRec[0].how === "enrolled" && pRec[1].answer === "no" && pRec[1].how === "guardian", JSON.stringify(pRec));
    await pRow.locator('[data-testid="own-signin-allow"]').click({ timeout: 6000 }).catch(() => {});
    await afterReads(mum.page, 1500);
    pw = await pRow.innerText().catch(() => "");
    ok("her own yes opens him again", /You allowed R Pillay's own sign-in/.test(pw), pw);
    ok("no page error for his mother", mum.errors.length === 0, mum.errors.join(" | "));
    await mum.ctx.close();
  }

  // ── 5c. The other side of the module: who records the load ───────
  group("The fitness coach records a session's load at 390 wide, and puts a wrong one right");
  await moduleOn(true);
  await q(`insert into app_user (id, school_id, email, name, role) values ($1, $2, $3, 'T Walk Fitness', 'none')`, [U_FIT, HIL, FIT_MAIL]);
  await q(`insert into role_assignment (person_id, role, school_id, valid_from) values ($1, 'fitness', $2, current_date - 1)`, [U_FIT, HIL]);
  const fit = await open();
  await fit.page.setViewportSize({ width: 390, height: 844 });
  ok("he signs in", await signIn(fit.page, FIT_MAIL));
  const toSquad = async () => {
    let l = await destLocator(fit.page, "squad");
    if (!(await l.count())) { await tid(fit.page, "mnav-more").click({ timeout: 4000 }).catch(() => {}); l = tid(fit.page, "drawer-squad").first(); }
    await l.click({ timeout: 6000 }); await afterReads(fit.page, 1500);
    const side = tid(fit.page, "squad-team-1XI").first();
    if (await side.count() && (await side.getAttribute("aria-pressed")) !== "true") { await side.click(); await afterReads(fit.page, 800); }
  };
  await toSquad();
  await tid(fit.page, "load-record-open").click({ timeout: 8000 });
  await tid(fit.page, "load-check").click();
  ok("an empty form says what is missing", /Choose the boy/.test(await tid(fit.page, "load-said").innerText()));
  await tid(fit.page, "load-playerId").selectOption(WHITFIELD);
  await tid(fit.page, "load-band").selectOption("24_36");
  await tid(fit.page, "load-effort").selectOption("high");
  await tid(fit.page, "load-minutes").fill("45");
  const fl2 = await floors(fit.page, "load-record");
  ok("the form keeps the floors, and nothing runs off the side", fl2.small.length === 0 && fl2.tiny.length === 0 && await fit.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), [...fl2.small, ...fl2.tiny].join(" · "));
  await tid(fit.page, "load-check").click();
  ok("it asks once, in words", /James Whitfield, .*Nets, 24 to 36 balls, high effort, 45 minutes\?/.test(await tid(fit.page, "load-ask").innerText()), await tid(fit.page, "load-ask").innerText());
  const loads = () => q(`select id, band, rpe, minutes, recorded_as, supersedes from load_entry where recorded_by = $1 order by recorded_at`, [U_FIT]);
  ok("...and has written nothing yet", (await loads()).length === 0);
  await tid(fit.page, "load-yes").click();
  await fit.page.locator('[data-testid^="load-entry-"]').first().waitFor({ timeout: 8000 }).catch(() => {});
  const [one] = await loads();
  ok("the load is written as the staff's", one?.band === "24_36" && one?.rpe === 9 && one?.minutes === 45 && one?.recorded_as === "staff", JSON.stringify(one));
  ok("...and listed", (await fit.page.locator('[data-testid^="load-entry-"]').count()) === 1, await text(fit.page));
  await tid(fit.page, `load-fix-${one?.id}`).click({ timeout: 5000 });
  ok("putting it right opens it as it was, the boy and the day held", await tid(fit.page, "load-band").inputValue() === "24_36" && await tid(fit.page, "load-playerId").isDisabled() && await tid(fit.page, "load-onDate").isDisabled());
  await tid(fit.page, "load-band").selectOption("lt12");
  await tid(fit.page, "load-check").click();
  await tid(fit.page, "load-yes").click();
  await fit.page.waitForFunction(() => /under 12 balls/.test(document.querySelector('[data-testid^="load-entry-"]')?.innerText ?? ""), undefined, { timeout: 8000 }).catch(() => {});
  const two = await loads();
  ok("a new entry takes its place, and the old one is kept", two.length === 2 && two[1].supersedes === one.id && two[1].band === "lt12", JSON.stringify(two));
  ok("...and one line is listed, the right one", (await fit.page.locator('[data-testid^="load-entry-"]').allInnerTexts()).join("|").match(/balls/g)?.length === 1 && /under 12 balls/.test(await text(fit.page)));
  const tokenOf = async (mail) => (await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: mail, deviceId: "consent-load" }) })).json()).token;
  const asked = async (mail) => (await (await fetch(`${API}/api/read/load_entries`, { headers: { authorization: `Bearer ${await tokenOf(mail)}` } })).json());
  ok("his mother, who reads his load, is not given the staff's list; his coach is", (await asked("parent.whitfield@example.invalid")).rows?.length === 0 && (await asked("coach@example.invalid")).rows?.length === 1);
  // The wrong boy's: taken back, kept on the list and marked, and out of his figures (db/229).
  const figure = async () => Number((await (await fetch(`${API}/api/read/load?playerId=${WHITFIELD}`, { headers: { authorization: `Bearer ${await tokenOf(FIT_MAIL)}` } })).json()).rows?.[0]?.units_7d);
  const before = await figure();
  await tid(fit.page, `load-take-${two[1].id}`).click({ timeout: 5000 });
  ok("taking it back is asked once, with the boy and what it was", /Take this load back from James Whitfield\? .*under 12 balls/.test(await tid(fit.page, "load-take-ask").innerText()) && (await loads()).length === 2, await tid(fit.page, "load-take-ask").innerText());
  const fl3 = await floors(fit.page, "load-record");
  ok("the question keeps the floors, and nothing runs off the side", fl3.small.length === 0 && fl3.tiny.length === 0 && await fit.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), [...fl3.small, ...fl3.tiny].join(" · "));
  await tid(fit.page, "load-take-yes").click();
  ok("it stays on the list, marked, with nothing left to press", await tid(fit.page, `load-gone-${two[1].id}`).waitFor({ timeout: 8000 }).then(() => true, () => false) && await tid(fit.page, `load-fix-${two[1].id}`).count() === 0 && await tid(fit.page, `load-take-${two[1].id}`).count() === 0);
  const [gone] = await q(`select taken_back_by from load_entry where id = $1`, [two[1].id]);
  const after = await figure();
  ok("the row is kept with who took it back, and his figure has lost the load", gone?.taken_back_by === U_FIT && before - after > 0, `${before} then ${after}`);
  // An injured boy's load is on no screen until his injury is closed, his entries among it.
  await tid(fit.page, "load-record-open").click();
  await tid(fit.page, "load-playerId").selectOption(PILLAY);
  await tid(fit.page, "load-kind").selectOption("match_elsewhere");
  await tid(fit.page, "load-units").fill("30");
  await tid(fit.page, "load-check").click();
  await tid(fit.page, "load-yes").click();
  ok("an injured boy's entry is kept and not listed, and he is told so", await tid(fit.page, "load-held").waitFor({ timeout: 8000 }).then(() => true, () => false) && (await fit.page.locator('[data-testid^="load-entry-"]').count()) === 1 && (await loads()).length === 3);
  await moduleOn(false);
  ok("switched off, it is refused", (await asked("coach@example.invalid")).error === "module_disabled");
  await moduleOn(true);
  ok("no page error for him", fit.errors.length === 0, fit.errors.join(" | "));
  await fit.ctx.close();

  // ── 6. Daylight ─────────────────────────────────────────────────
  group("The section in Daylight");
  const day = await open("daylight");
  ok("the parent signs in again", await signIn(day.page, "parent@example.invalid"));
  ok("his file under Family opens in Daylight", await toChildFile(day.page, PILLAY));
  const theme = await day.page.evaluate(() => document.documentElement.dataset.theme);
  const fl = await floors(day.page, "health-consent-section");
  ok("the theme is Daylight and the page is light", theme === "daylight" && /rgb\((2[0-9]{2}|1[89][0-9]), /.test(fl.bg), `${theme} ${fl.bg}`);
  ok("...with the same floors", fl.small.length === 0 && fl.tiny.length === 0, [...fl.small, ...fl.tiny].slice(0, 4).join(" · "));
  const on = await day.page.$eval(`[data-testid="health-consent-switch-${PILLAY}"]`,
    (b) => ({ c: getComputedStyle(b).color, bg: getComputedStyle(document.body).backgroundColor })).catch(() => null);
  ok("...and its switch is drawn in the theme's own ink", on && on.c !== on.bg, JSON.stringify(on));
  ok("no page error in Daylight", day.errors.length === 0, day.errors.join(" | "));
  await day.ctx.close();
} catch (e) {
  fail++;
  console.log("  ✗ the walk threw:", e.message);
} finally {
  await q(`delete from load_entry where recorded_by = $1`, [U_FIT]).catch(() => {});
  await clearAccessLog(pool, `where person_id = $1`, [U_FIT]).catch(() => {});
  await q(`delete from app_user where id = $1`, [U_FIT]).catch(() => {});
  await q(`delete from health_monitoring_consent where player_id in ($1, $2)`, [PILLAY, SIPHO]).catch(() => {});
  // His sign-in wrote access_log rows under his id; they go with the fixture.
  await clearAccessLog(pool, `where person_id in ($1, $2)`, [U_SIPHO, U_MUM]).catch(() => {});
  await clearAccessLog(pool, `where person_id = $1`, [U_NEW]).catch(() => {});
  await q(`delete from app_user where id in ($1, $2, $3)`, [U_SIPHO, U_MUM, U_NEW]).catch(() => {});
  await q(`delete from player where id = $1`, [SIPHO]).catch(() => {});
  await clearAccessLog(pool, `where person_id = $1`, [U_THABO]).catch(() => {});
  await q(`delete from app_user where id = $1`, [U_THABO]).catch(() => {});
  await q(`delete from role_assignment where id = $1`, [A7.mum]).catch(() => {});
  await q(`delete from player where id = $1`, [THABO]).catch(() => {});
  await q(`delete from role_request where email = 'a.newparent@example.invalid'`).catch(() => {});
  await q(`delete from feature_grant where key = 'workload_monitoring' and school_id = $1`, [HIL]).catch(() => {});
  await browser.close();
  web.close();
  apiProc.kill();
  await pool.end();
}

if (fail && apiErr.length) console.log(apiErr.join("").slice(-2000));
console.log(`\n${"─".repeat(52)}\nBROWSER CONSENT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
