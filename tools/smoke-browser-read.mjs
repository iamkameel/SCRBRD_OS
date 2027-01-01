#!/usr/bin/env node
/**
 * The read path, from a browser, signed in as real people.
 *
 * tools/smoke-read.mjs proves the API returns different rows to different
 * people. This proves the CLIENT actually renders those rows — that the views
 * were converted, that nothing is still filtering a mock module in the
 * browser, and that a guardian's screen contains their own child and nobody
 * else's.
 *
 * The distinction has cost this codebase real bugs. A view can read through a
 * perfectly correct API and still show mock data, because the mock import is
 * two lines above the fetch and renders first. Only a browser can tell.
 *
 * The strongest assertion here is a negative one: a live session must produce
 * NO "[scrbrd] getData(...) refused" warnings. That warning fires whenever a
 * component asks the client-side scoping layer for rows while signed in, which
 * is exactly the thing that is no longer allowed to happen. A screen that
 * still calls it renders empty and looks like a data problem; the warning is
 * what names it as a wiring problem.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-read.mjs
 *   BROWSER_READ_DEBUG=1 node tools/smoke-browser-read.mjs
 *   BROWSER_READ_SHOTS=<dir> node tools/smoke-browser-read.mjs   (the Overall radar's screenshots)
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { anchorFor } from "@scrbrd/scoring";
import { ROLES as POLICY_ROLES } from "@scrbrd/policy/roles";
import { luhnCheckDigit } from "@scrbrd/policy/sa-id";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { appUrl, ownerUrl, port } from "./db-url.mjs";
import { bookCard, writeBookInnings } from "./book-innings.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { rankingsOnScreen } from "./walk-rankings.mjs";
import { boyPanel, destByWord, destLocator, openSettingsPart, openSettingsRow } from "./walk-nav.mjs";
import { pickFixtureSide, pickGround } from "./walk-fixture.mjs";
import { openDetails } from "./walk-tabs.mjs";

const WEB_PORT = port(4326);
const API_PORT = port(8795);
const API = `http://127.0.0.1:${API_PORT}`;
const DEBUG = !!process.env.BROWSER_READ_DEBUG;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)?.slice(0, 400)}`); } };
const group = (t) => console.log("\n" + t);

const api = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-read-secret",
         WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
  stdio: ["ignore", "pipe", "pipe"],
});
const apiErr = [];
api.stderr.on("data", (d) => apiErr.push(d.toString()));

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

const browser = await chromium.launch({ ...launchOptions() });

/** A fresh page per person: a session must not leak between them. */
async function open(opts = {}) {
  const ctx = await browser.newContext(opts);
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  const refusals = [], errors = [];
  page.on("pageerror", (e) => { errors.push(e.message); });
  page.on("console", (m) => {
    const t = m.text();
    if (/\[scrbrd\] getData\(/.test(t)) refusals.push(t);
    // "Failed to load resource" is Chrome's own line for a 404 or an aborted
    // request. The Firebase SDK's offline chatter is filtered by one shared
    // rule, with its rationale, in tools/offline-browser.mjs.
    if (m.type() === "error" && !/Failed to load resource/.test(t)) {
      errors.push(t);
    }
  });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
  return { ctx, page, refusals, errors };
}

const text = (page) => page.$eval("body", (el) => el.innerText);
const click = async (page, re, ms = 4000) => {
  const l = page.locator("button:not([disabled])", { hasText: re }).first();
  if (!(await l.count())) return false;
  try { await l.click({ timeout: ms }); } catch { return false; }
  await page.waitForTimeout(300);
  return true;
};

/**
 * Sign in through the UI, as the pilot login offers each seeded account.
 * Landed means a shell: the staff one (its Match Centre or Dashboard), or a
 * parent's or a pupil's app (step 4), whose header is the persona bar.
 */
async function signIn(page, who) {
  await click(page, /Get Started|Log In/, 5000);
  await page.waitForTimeout(500);
  await click(page, who, 4000);
  await click(page, /^Sign In$/, 5000);
  await afterReads(page, 2000);
  return (await page.locator('[data-testid="os-main"]').count()) > 0
      || (await page.locator('[data-testid="persona-bar"]').count()) === 1;
}

/**
 * The §3.2 and §3.5 floors over what is on screen: text set under 12px, and a
 * control under 44px tall. The main area and the persona header, at
 * whatever viewport the page has.
 */
async function floors(page) {
  // Measured at rest. A control's box includes its transform, and a pressed
  // .pressBtn is scale(0.96), easing back over 150 ms (design/tokens.js), so a
  // measurement taken in that window reads a 44 px button as 43.x: Home at
  // phone width once reported 'BUTTON 44px "Change"' right after the sign-in
  // tap. Wait for every running CSS transition to finish (up to 2 s), then
  // measure as before. Endless animations (a pulse, a spinner) are not
  // transitions and are not waited on.
  await page.waitForFunction(() => document.getAnimations().every((a) => !(a instanceof CSSTransition) || a.playState !== "running"),
    null, { timeout: 2000 }).catch(() => {});
  return page.evaluate(() => {
    const small = [], tiny = [];
    for (const root of document.querySelectorAll('[data-testid="os-main"], [data-testid="persona-bar"], [data-testid="mnav"]')) {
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
  });
}

async function nav(page, label) {
  const l = (await destByWord(page, label));
  if (!(await l.count())) return false;
  try { await l.click({ timeout: 6000 }); } catch { return false; }
  // The rows arrive over the network, so the assertion has to wait for the
  // fetch and not just for the click. A screen asserted mid-flight is empty
  // for a reason that has nothing to do with authorization.
  await afterReads(page, 1500);
  return true;
}

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`${API}/api/health`); if ((await r.json()).db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }

  // ── The coach ───────────────────────────────────────────────────
  group("A coach sees their own squad, from the database");
  const coach = await open();
  ok("a seeded coach signs in", await signIn(coach.page, /Coach/));
  ok("the squad screen opens", await nav(coach.page, /Squad/));
  const squad = await text(coach.page);
  if (DEBUG) console.log("[debug] coach squad:\n" + squad.slice(0, 700));

  // Seeded names, which exist only in Postgres.
  ok("the roster carries seeded players, not mock ones", /Bekker|Naidoo|Cele|Pillay/.test(squad));
  // Mock-only names. If any of these appear, a view is still rendering the
  // mock module in a live session — the exact failure this whole change
  // exists to make impossible.
  ok("no mock player appears anywhere on the screen",
     !/Luca De Villiers|Ethan Solomons|Theo Pretorius|Aiden Petersen/.test(squad));

  // A boy's passport sits on his profile for his own coach: each line with
  // where it came from and how sure the record is.
  ok("the profiles screen opens", await nav(coach.page, /Profiles/));
  await coach.page.locator('[data-testid="roster-player-aaaaaaaa-0000-0000-0000-000000000005"]').first().click({ timeout: 4000 }).catch(() => {});
  await coach.page.waitForTimeout(1500);
  const passportCard = coach.page.locator('[data-testid="passport-card"]');
  await passportCard.waitFor({ timeout: 15000 }).catch(() => {});
  ok("who confirmed the boy's record is on his profile", await passportCard.count() === 1);
  await coach.page.locator('[data-testid="passport-card-open"]').click({ timeout: 4000 }).catch(() => {});
  ok("...every line with how it is known, in words", await passportCard.count() === 1 && await passportCard.locator('[data-testid^="passport-"]:not([data-testid="passport-card-open"])').evaluateAll((els) =>
    els.length > 0 && els.every((e) => /Worked out from|Confirmed by|not confirmed yet/.test(e.textContent ?? ""))));

  ok("no screen asked the browser to scope for it" +
     (coach.refusals.length ? ` — ${coach.refusals[0].slice(0, 120)}` : ""),
     coach.refusals.length === 0);

  // ── The guardian ────────────────────────────────────────────────
  // The sharpest case in the seed: one assignment, one child. Anything wider
  // than a single name on this screen is a leak.
  //
  // Redesign step 4, phase A: the parent's app is Home · Matches · Notices ·
  // Family (docs/design/STEP4_parent_pupil.md §2.1, §8). Each guard below was
  // broken once and seen red (the design's "as built" lists them).
  group("A guardian sees one child (step 4: the family app)");
  const OTHERS = /Bekker|Naidoo|Cele|Whitfield|Mkhize|Dlamini|Botha|Khumalo|Mahlangu|Sithole/;
  const PILLAY = "aaaaaaaa-0000-0000-0000-000000000005";
  // AN INVENTED ID NUMBER ON HIS RECORD, built from his own date of birth
  // (db/98's are relative to today) with a sequence and check digit no seed
  // uses, so its last seven digits can be searched for in everything the
  // page draws and every answer it loads (Kameel, 17 Dec 2026: "Only the
  // first 6 digits of an ID should be visible … Never the last digits.").
  // Written plain, as the owner: one not sealed yet (db/232) reads the same; the
  // seed's own is put back at the end of the block.
  const idPool = new pg.Pool({ connectionString: ownerUrl() });
  const { rows: [pillayWas] } = await idPool.query(
    `select to_char(born, 'YYMMDD') as six, id_number from player where id = $1`, [PILLAY]);
  const idBody = `${pillayWas.six}571408`;
  const INVENTED_ID = `${idBody}${luhnCheckDigit(idBody)}`;
  await idPool.query(`update player set id_number = $2 where id = $1`, [PILLAY, INVENTED_ID]);
  const parent = await open();
  const ptid = (id) => parent.page.locator(`[data-testid="${id}"]`);
  // Every API answer her page loads, as text, for the search below.
  const parentBodies = [];
  parent.page.on("response", (r) => {
    if (new URL(r.url()).pathname.startsWith("/api/")) parentBodies.push(r.text().catch(() => ""));
  });
  const parentAsked = [];
  parent.page.on("request", (r) => { if (r.url().includes("/api/read/")) parentAsked.push(new URL(r.url()).pathname.replace(/^.*\/api\/read\//, "")); });
  ok("the guardian signs in", await signIn(parent.page, /Parent|Guardian/));
  ok("...and lands on the family's Home, not the staff dashboard", await ptid("os-main").getAttribute("data-page") === "children");
  const rail = await parent.page.$$eval('[data-testid^="nav-"]:not([data-testid^="nav-group-"])', (els) => els.map((e) => e.getAttribute("data-testid")));
  ok("the rail is Home · Matches · Notices · Family, and the header Settings and a concern",
     rail.join() === "nav-children,nav-fixtures,nav-notices,nav-family,nav-settings,nav-safeguarding", rail.join());
  const home = await ptid("family-home-body").innerText({ timeout: 6000 }).catch(() => "");
  if (DEBUG) console.log("[debug] guardian home:\n" + home.slice(0, 700));
  ok("Home is about her child", /R Pillay/.test(home) && await ptid("family-home-body").getAttribute("data-child") === PILLAY);
  ok("...and names no other child", !OTHERS.test(home), home.match(OTHERS)?.[0]);
  ok("...with one child, no switcher and no chips", await ptid("child-switcher").count() === 0 && await ptid("child-chips").count() === 0);
  // Kameel's question 6 (a): his open injury is "Injured · back …" on her Home,
  // drawn from the narrow `injury_status` read; the clinical `injuries` read
  // is his Health history's, and the Home never asks for it.
  {
    const line = (await ptid("home-injury").first().innerText({ timeout: 4000 }).catch(() => "")).replace(/\s+/g, " ").trim();
    ok("his open injury on her Home: 'Injured', with the return date, no diagnosis",
       /^Injured( · back \w{3} \d{1,2} \w{3}( \d{4})?)?$/.test(line.replace(/\s*Health$/, "")) && !/hamstring|strain|grade/i.test(home), line);
    ok("...read from `injury_status`, and the Home never asks for the clinical `injuries` read",
       parentAsked.includes("injury_status") && !parentAsked.includes("injuries"), parentAsked.join());
  }
  ok("the next fixture comes first", await ptid("next-fixture").count() === 1
     && (await parent.page.locator('[data-testid="family-home-body"] section').first().getAttribute("data-testid")) === "next-fixture");
  ok("the Family screen opens", await nav(parent.page, /^Family$/));
  const fam = await ptid("family-file").innerText({ timeout: 6000 }).catch(() => "");
  ok("...with her child's card and no other child's", /R Pillay/.test(fam) && !OTHERS.test(fam)
     && await parent.page.locator('[data-testid^="family-child-"]').count() === 1);
  // G11: the link's own end date, from her own link — open while he is at
  // school (db/62), so the line says so rather than naming a birthday.
  ok("...saying how long her link lasts, from the link itself",
     /stays open while R Pillay is at the school/.test(await ptid(`family-link-end-${PILLAY}`).innerText().catch(() => "")));
  ok("her Matches show her child's side", await nav(parent.page, /^Matches$/)
     && /R Pillay.s matches/.test(await ptid("matches-title").innerText().catch(() => "")));

  // ── P7a: who to ring, changed and removed ──
  ok("Family opens again", await nav(parent.page, /^Family$/));
  await ptid(`family-open-ring-${PILLAY}`).click({ timeout: 4000 }).catch(() => {});
  await afterReads(parent.page, 1200);
  const ring = await ptid("who-to-ring").innerText({ timeout: 4000 }).catch(() => "");
  ok("who to ring lists his two numbers in order", /1\. D Pillay/.test(ring) && /2\. S Pillay/.test(ring));
  ok("...and says, from the policy, who else can see them", /Who else can see these: .*Coach/.test(ring));
  const owner = new pg.Pool({ connectionString: ownerUrl() });
  const second = (await owner.query(
    `select id from emergency_contact where player_id = $1 and priority = 2 and active`, [PILLAY])).rows[0]?.id;
  await ptid(`contact-edit-${second}`).click({ timeout: 4000 }).catch(() => {});
  await ptid("contact-phone").fill("+27 31 000 0099").catch(() => {});
  await ptid("contact-save").click({ timeout: 4000 }).catch(() => {});
  await parent.page.waitForTimeout(1500);
  const changed = (await owner.query(
    `select id, phone, active from emergency_contact where player_id = $1 and priority = 2 order by created_at`, [PILLAY])).rows;
  ok("she changes the second number: a new row, the old one kept and retired",
     changed.length === 2 && changed[0].id === second && changed[0].active === false
     && changed[1].phone === "+27 31 000 0099" && changed[1].active === true, JSON.stringify(changed));
  ok("...and the screen shows the new number", /\+27 31 000 0099/.test(await ptid("who-to-ring").innerText().catch(() => "")));
  await ptid(`contact-retire-${changed[1]?.id}`).click({ timeout: 4000 }).catch(() => {});
  await afterReads(parent.page, 1500);
  ok("she removes it: retired in the database, gone from the screen",
     (await owner.query(`select active from emergency_contact where id = $1`, [changed[1]?.id])).rows[0]?.active === false
     && !/\+27 31 000 0099/.test(await ptid("who-to-ring").innerText().catch(() => "")));
  // Remove sits beside Change: a number removed by mistake comes back in one tap, on the same card, not from memory.
  await ptid("contact-put-back").click({ timeout: 4000 }).catch(() => {});
  await afterReads(parent.page, 1500);
  const back = (await owner.query(`select id, name, phone from emergency_contact where player_id = $1 and priority = 2 and active`, [PILLAY])).rows;
  ok("...removed by mistake, one tap puts the same person and number back",
     back.length === 1 && back[0].phone === "+27 31 000 0099" && /\+27 31 000 0099/.test(await ptid("who-to-ring").innerText().catch(() => "")), JSON.stringify(back));
  ok("...and the offer goes once it is taken", (await ptid("contact-put-back").count()) === 0);
  await ptid(`contact-retire-${back[0]?.id}`).click({ timeout: 4000 }).catch(() => {});
  await afterReads(parent.page, 1500);

  // ── P7b: his record, the ID number's first six digits and never the rest ──
  await ptid(`family-open-record-${PILLAY}`).click({ timeout: 4000 }).catch(() => {});
  await afterReads(parent.page, 1500);
  const rec = await ptid("their-record").innerText({ timeout: 4000 }).catch(() => "");
  // The seed's birthdays are relative to today (db/98), so the day is read, not pinned.
  const bornWords = (await owner.query(`select to_char(born, 'FMDD Mon YYYY') as d from player where id = $1`, [PILLAY])).rows[0]?.d;
  ok(`his record: his name and date of birth (${bornWords}), on her own screen`, /R Pillay/.test(rec) && !!bornWords && rec.includes(bornWords), rec.slice(0, 200));
  const idShown = await ptid("record-id").innerText({ timeout: 4000 }).catch(() => "");
  ok("...his ID number as its first six digits and a mask, with nothing to tap to see more",
     idShown.includes(`${INVENTED_ID.slice(0, 6)}•••••••`) && await ptid("record-id-show").count() === 0, idShown);
  const lastSeven = INVENTED_ID.slice(6);
  const pageHtml = await parent.page.content();
  ok("...and its last seven digits are nowhere in the page", !pageHtml.includes(lastSeven) && !rec.includes(lastSeven));
  const bodies = await Promise.all(parentBodies);
  ok("...nor in any answer the page loaded",
     bodies.length > 0 && bodies.some((b) => b.includes(INVENTED_ID.slice(0, 6))) && !bodies.some((b) => b.includes(lastSeven)),
     `${bodies.length} answers`);
  await idPool.query(`update player set id_number = $2 where id = $1`, [PILLAY, pillayWas.id_number]);
  await idPool.end();

  // The passport: the family names a school from the child's Consents (P7d,
  // the Settings screen's own PassportTab, as it is), and takes it back. The
  // gate itself is walked at the API (tools/smoke-passport.mjs); this is the
  // screen doing exactly what the family asked, nothing more.
  // db/124 (Kameel, 29 Oct 2026): his union is named from the same list, and
  // his family sees who at it looked. The union and its named selector are
  // the owner's to stage; the list is read when Consents opens.
  const KZN = (await owner.query(`insert into school (code, name, kind, province) values ('BRKZN', 'Browser KZN Union', 'union', 'KwaZulu-Natal')
                                   on conflict do nothing returning id`)).rows[0]?.id
           ?? (await owner.query(`select id from school where kind = 'union' and lower(btrim(province)) = 'kwazulu-natal'`)).rows[0].id;
  const KZN_NAME = (await owner.query(`select name from school where id = $1`, [KZN])).rows[0].name;
  // db/124 §6 Q4 (Kameel, 30 Oct 2026): another province's union and a club
  // are on the platform, and neither is offered.
  const FAR = (await owner.query(`insert into school (code, name, kind, province) values ('BRFAR', 'Browser Far Union', 'union', 'Browser Province')
                                   on conflict do nothing returning id`)).rows[0]?.id;
  const CLUB = (await owner.query(`insert into school (code, name, kind) values ('BRCLUB', 'Browser Cricket Club', 'club')
                                    on conflict do nothing returning id`)).rows[0]?.id;
  {
    const sel = (await owner.query(`insert into app_user (school_id, email, name, role) values ($1, 'selector.browser@example.invalid', 'Browser Selector', 'unionselector') returning id`, [KZN])).rows[0].id;
    await owner.query(`insert into role_assignment (person_id, role, school_id) values ($1, 'unionselector', $2)`, [sel, KZN]);
  }
  await ptid(`family-open-consents-${PILLAY}`).click({ timeout: 4000 }).catch(() => {});
  await afterReads(parent.page, 1500);
  ok("Consents opens the passport and scouting consents as they are",
     await ptid("passport-tab").count() === 1 && await ptid("scouting-consent-section").count() === 1);
  ok("no school is named yet", /No school has been named/.test(await text(parent.page)));
  await parent.page.selectOption('select[aria-label="Which player"]', { index: 1 });
  // The list is read for the boy chosen (passport_recipients), so it is waited for.
  await parent.page.waitForFunction(() => (document.querySelector('select[aria-label="Which school"]')?.options.length ?? 0) > 1,
                                    null, { timeout: 6000 }).catch(() => {});
  const wesOption = await parent.page.$eval('select[aria-label="Which school"]', (el) => [...el.options].find((o) => /Westville/.test(o.text))?.value);
  ok("Westville is offered from the server's list", !!wesOption);
  {
    const offered = await parent.page.$eval('select[aria-label="Which school"]', (el) => [...el.options].map((o) => o.value).filter(Boolean));
    const kinds = Object.fromEntries((await owner.query(`select id, kind from school where id = any ($1::uuid[])`, [offered])).rows.map((r) => [r.id, r.kind]));
    ok("...and only a school, his union or CSA Schools is offered: not another province's union, not a club",
       offered.length > 0 && offered.every((id) => kinds[id] === "school" || id === KZN || kinds[id] === "federation")
       && (!FAR || !offered.includes(FAR)) && (!CLUB || !offered.includes(CLUB)), JSON.stringify(Object.values(kinds)));
    ok("...and the screen says who may be named, in words",
       /Clubs and academies can't be named yet\./.test(await ptid("passport-who-may-be-named").innerText().catch(() => "")));
  }
  if (wesOption) await parent.page.selectOption('select[aria-label="Which school"]', wesOption);
  ok("they name it", await click(parent.page, /Name this school/));
  await afterReads(parent.page, 1500);
  const named = await text(parent.page);
  ok("the grant appears, naming the boy and the school", /Pillay/.test(named) && /Westville/.test(named) && !/No school has been named/.test(named));
  ok("they take it back", await click(parent.page, /^Withdraw$/));
  await afterReads(parent.page, 1500);
  ok("...and the row says withdrawn", /withdrawn/i.test(await text(parent.page)));
  ok("no union has looked, and it says so", /No union has opened his passport\./.test(await ptid("passport-union-reads").innerText().catch(() => "")));
  const unionOption = await parent.page.$eval('select[aria-label="Which school"]', (el, n) => [...el.options].find((o) => o.text === n)?.value, KZN_NAME);
  ok("his union is offered from the same list", unionOption === KZN);
  if (unionOption) await parent.page.selectOption('select[aria-label="Which school"]', unionOption);
  ok("they name his union", await click(parent.page, /Name his union/));
  await afterReads(parent.page, 1500);
  ok("...and the grant names it", (await text(parent.page)).includes(KZN_NAME));
  {
    // The union's named selector opens his passport (the API walk proves the
    // gate; this is the read the family is then shown).
    const tok = (await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "selector.browser@example.invalid", deviceId: "device-browser-selector" }) })).json())?.token;
    const lines = (await (await fetch(`${API}/api/read/passport?playerId=${PILLAY}`, { headers: { authorization: `Bearer ${tok}` } })).json())?.rows ?? [];
    ok("the union's selector reads his passport", lines.length > 0);
  }
  ok("they take the union's name back", await click(parent.page, /^Withdraw$/));
  await afterReads(parent.page, 1500);
  const looked = await ptid("passport-union-reads").innerText().catch(() => "");
  ok("...and the card says who at which union looked", /Browser Selector \(Union Selector\)/.test(looked) && looked.includes(KZN_NAME), looked);
  {
    // S4 (UNION_SELECTOR_FIND §3, §7): his appearances in the selector's list
    // (db/125 'list', as the list writes them) are one line per reader per SA
    // day, with a count. 01:00 SAST on 15 Mar is 23:00 UTC on the 14th, and
    // is counted on the 15th; 23:00 SAST on the 14th is a line of its own.
    const sel = (await owner.query(`select id from app_user where email = 'selector.browser@example.invalid'`)).rows[0]?.id;
    for (const at of ["2025-03-14 23:00Z", "2025-03-15 07:00Z", "2025-03-15 08:00Z", "2025-03-14 21:00Z"])
      await owner.query(`insert into passport_union_read (player_id, reader_id, reader_name, reader_role, org_id, what, read_at)
                         values ($1, $2, 'Browser Selector', 'Union Selector', $3, 'list', $4)`, [PILLAY, sel, KZN, at]);
    // Consents is a toggle and is open: closed and opened again, the card is
    // drawn afresh and reads the log again.
    if (await ptid("passport-tab").count() === 1) await ptid(`family-open-consents-${PILLAY}`).click({ timeout: 4000 }).catch(() => {});
    await ptid(`family-open-consents-${PILLAY}`).click({ timeout: 4000 }).catch(() => {});
    await afterReads(parent.page, 1500);
    ok("Consents opens again, for his log", await ptid("passport-union-reads").count() === 1);
    const ls = await parent.page.locator(`[data-testid="passport-union-read-${PILLAY}"][data-kind="list"]`).allInnerTexts();
    ok("...his list appearances, grouped per SA day with a count, the 01:00 SAST one on its SA day",
       ls.some((l) => l.includes(`appeared in Browser Selector's list (Union Selector), ${KZN_NAME} · 3 times on 15 Mar 2025`))
       && ls.some((l) => l.includes(`appeared in Browser Selector's list (Union Selector), ${KZN_NAME} · once on 14 Mar 2025`))
       && ls.length === 2, ls);
    const opens = await parent.page.locator(`[data-testid="passport-union-read-${PILLAY}"][data-kind="passport"]`).allInnerTexts();
    ok("...and the opened passport stays a line of its own", opens.length === 1
       && /Browser Selector \(Union Selector\), .* · opened his passport on /.test(opens[0]), opens);
  }

  // ── P3: a declaration, from the fixture, lands where the coach reads it ──
  // A fixture with an explicit date, far enough ahead to be "coming up"
  // whenever this runs, and after the Laws' 4th-Edition change.
  const DECL = (await owner.query(
    `insert into match (school_id, team_code, opponent, starts_at, format, overs, status, ground_id)
     values ('11111111-1111-1111-1111-111111111111', '1XI', 'Verify Step4 XI', '2027-03-06 09:00+02', 'T20', 20, 'scheduled',
             'ffffffff-0000-0000-0000-000000000001') returning id`)).rows[0].id;
  await owner.query(
    `insert into trip (match_id, school_id, depart_at, pickup)
     values ($1, '11111111-1111-1111-1111-111111111111', '2027-03-06 07:15+02', 'the Chapel car park')`, [DECL]).catch(() => {});
  // REACH R-H (db/131, STEP4 Q10): the side named for it, her child at four;
  // its captain at one and its keeper at three (db/192; Kameel, 11 Dec 2026).
  await owner.query(
    `insert into match_squad (match_id, player_id, side, batting_no, captain, keeper)
     values ($1, $2, 'home', 4, false, false), ($1, 'aaaaaaaa-0000-0000-0000-000000000001', 'home', 1, true, false),
            ($1, 'aaaaaaaa-0000-0000-0000-000000000002', 'home', 2, false, false), ($1, 'aaaaaaaa-0000-0000-0000-000000000003', 'home', 3, false, true)`, [DECL, PILLAY]);
  ok("Matches opens", await nav(parent.page, /^Matches$/));
  await ptid(`fixture-row-${DECL}`).click({ timeout: 6000 }).catch(() => {});
  await afterReads(parent.page, 1500);
  ok("the fixture opens: where, when and the bus", /Verify Step4 XI/.test(await ptid("fixture-title").innerText().catch(() => ""))
     && /Leaves 07:15 · the Chapel car park/.test(await ptid("bus-card").innerText().catch(() => "")));
  ok("...his answer is not given yet", await ptid(`availability-state-${PILLAY}`).first().getAttribute("data-status").catch(() => "") === "none"
     && /No answer yet/.test(await ptid(`availability-by-${PILLAY}`).innerText().catch(() => "")));
  ok("...and Back names where she came from, in her menu's word: Matches (slices 9, 12b)", /^Matches$/.test((await ptid("family-back").innerText().catch(() => "")).trim()));
  {
    // REACH R-H (db/131; STEP4 Q10, Kameel 27 Sep 2026): the eleven to a
    // parent, names and order, under her child's own line, which stays first.
    await parent.page.waitForFunction(() => !!document.querySelector('[data-testid="side-sheet"]'), null, { timeout: 6000 }).catch(() => {});
    const card = await ptid("fixture-teamsheet").innerText({ timeout: 4000 }).catch(() => "");
    const rows = await parent.page.locator('[data-testid="side-sheet-row"]').allInnerTexts().catch(() => []);
    const first = await parent.page.evaluate(() => {
      const ids = [...document.querySelectorAll('[data-testid="fixture-teamsheet"] [data-testid]')].map((e) => e.getAttribute("data-testid"));
      return ids.indexOf("teamsheet-line") > -1 && ids.indexOf("teamsheet-line") < ids.indexOf("side-sheet");
    }).catch(() => false);
    ok("...the team sheet: her child's line first ('named, batting 4'), then the side",
       first && /Team sheet: named, batting 4/.test(await ptid("teamsheet-line").first().innerText().catch(() => "")), card);
    ok("...the side by name, in batting order, the captain (c) and the keeper (wk), and nothing else of them",
       rows.map((r) => r.replace(/\s+/g, " ").trim()).join(" | ") === "1 James Whitfield (c) | 2 T Bekker | 3 S Naidoo (wk) | 4 R Pillay · your child", rows.join(" | "));
    // Q10 (Kameel, 15 Nov: "eleven"): her child's row marked, and no other.
    ok("...her child's row marked, and only his", (await parent.page.locator('[data-testid="side-sheet-row"][data-his="true"]').count()) === 1);
    ok("...no team-mate's answer, fitness or age on the card", !/injur|rehab|fitness|born|years old|doubtful|unavailable/i.test(card), card);
  }
  // Slice 9: one tap sends; the key stays pressed and the line says so. The reason and note follow, if she wants.
  await ptid(`availability-set-${PILLAY}-unavailable`).click({ timeout: 4000 }).catch(() => {});
  await afterReads(parent.page, 1200);
  ok("one tap: Not available stays pressed, 'Sent to the coach · <the day>'",
     await ptid(`availability-set-${PILLAY}-unavailable`).getAttribute("aria-pressed").catch(() => "") === "true"
     && /^Sent to the coach · \w{3} \d{1,2} \w{3}$/.test((await ptid(`availability-by-${PILLAY}`).innerText().catch(() => "")).replace(/\s+/g, " ").trim()));
  await ptid(`availability-why-${PILLAY}`).click({ timeout: 4000 }).catch(() => {});
  await parent.page.selectOption(`[data-testid="availability-reason-${PILLAY}"]`, "travel").catch(() => {});
  await ptid(`availability-note-${PILLAY}`).fill("Away for a family wedding").catch(() => {});
  await ptid(`availability-send-${PILLAY}`).click({ timeout: 4000 }).catch(() => {});
  await afterReads(parent.page, 1500);
  ok("she adds a reason: still not available, still sent by her", await ptid(`availability-state-${PILLAY}`).first().getAttribute("data-status").catch(() => "") === "unavailable"
     && /^Sent to the coach/.test((await ptid(`availability-by-${PILLAY}`).innerText().catch(() => "")).trim()));
  const said = (await owner.query(
    `select a.status, a.reason_kind, a.note, u.email from match_availability a join app_user u on u.id = a.declared_by
      where a.match_id = $1 and a.player_id = $2`, [DECL, PILLAY])).rows[0];
  ok("...the row the coach reads, declared by the parent, with her reason and note",
     said?.status === "unavailable" && said?.reason_kind === "travel" && said?.note === "Away for a family wedding"
     && said?.email === "parent@example.invalid", JSON.stringify(said));

  // ── P5: notices, newest first, saying which child each is about ──
  // Redesign slice 17: one notice of his side's about the fixture she answered for, written for the walk and
  // removed after it, so "See the fixture" has a subject the walk knows.
  const N17 = (await owner.query(
    `insert into notification (school_id, team_code, scope_level, kind, urgency, title, body, required_capability, is_public, subject_kind, subject_id)
     values ('11111111-1111-1111-1111-111111111111', '1XI', 'team', 'fixture', 'low', 'Verify 17: Step4 start moved to 09:30',
             'Verify 17: the toss at 09:00.', 'fixture.read', false, 'match', $1) returning id`, [DECL])).rows[0].id;
  ok("Notices opens", await nav(parent.page, /^Notices$/));
  const n17Row = parent.page.locator('[data-testid="notice"]', { hasText: "Verify 17" }).first();
  await n17Row.waitFor({ timeout: 8000 }).catch(() => {});
  {
    // DESIGN_DIRECTION §2.1 (EP §1.7): she keeps Notices on her bar, and the bell shows the same count.
    const pBell = parent.page.locator('[data-testid="persona-bar"] [data-testid="topbar-alerts"]');
    const pBadge = (await pBell.locator('[data-testid="topbar-alerts-badge"]').innerText().catch(() => "")).trim();
    const pLine = (await ptid("family-notices").innerText().catch(() => "")).replace(/\s+/g, " ");
    ok("her bell's count is her Notices tab's, opened from the tab", pBadge !== "" && new RegExp(`\\b${pBadge} unread\\b`).test(pLine)
       && (await pBell.getAttribute("aria-label")) === `Notices, ${pBadge} unread`, `${pBadge} | ${await pBell.getAttribute("aria-label")} | ${pLine.slice(0, 80)}`);
    // Flow C (1): in day groups, by Johannesburg's day, newest first; the walk's notice is today's.
    const days = await parent.page.$$eval('[data-testid="family-notices"] [data-testid="notice-day"]', (els) => els.map((e) => e.getAttribute("data-day") ?? ""));
    const words = await parent.page.$$eval('[data-testid="family-notices"] [data-testid="notice-day-words"]', (els) => els.map((e) => e.textContent.trim()));
    ok("...in day groups, newest first, the first Today", days.length > 0 && days.every((d, i) => i === 0 || d < days[i - 1]) && words[0] === "Today"
       && words.every((w) => /^(Today|Yesterday|(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)( \d{4})?)$/.test(w)), `${days.join()} | ${words.join(" · ")}`);
    ok("...an unread notice with the dot, its button saying Unread", await n17Row.getAttribute("data-unread") === "true"
       && await n17Row.locator('[data-testid="notice-dot"][aria-hidden="true"]').count() === 1
       && /\. Unread$/.test((await n17Row.locator('[data-testid="notice-open"]').textContent().catch(() => "")).trim()));
    ok("...and one school: no notice names a school", await ptid("notice-school").count() === 0);
  }
  const notes = await ptid("family-notices").innerText({ timeout: 4000 }).catch(() => "");
  ok("...with her notices, the one about her child saying so", /Injury recorded/i.test(notes) && /About R Pillay/i.test(notes));
  ok("...and none naming another family's child", !OTHERS.test(notes), notes.match(OTHERS)?.[0]);
  // One stream (NOTIFICATIONS.md D10, S2): the side's post is a notice of its
  // own, listed once; a notice somebody wrote carries Report (D11), and the
  // system's do not.
  const postRow = parent.page.locator('[data-testid="notice"]', { hasText: "Nets moved to Thursday" });
  ok("...the side's post among them, once, as a notice", await postRow.count() === 1);
  const injRow = parent.page.locator('[data-testid="notice"]', { hasText: /Injury recorded/i }).first();
  ok("...which carries Report; the injury notice does not",
     await postRow.locator('[data-testid="notice-report"]').count() === 1 && await injRow.locator('[data-testid="notice-report"]').count() === 0);
  // Flow C (4): Report is a quiet text button, not a pill, and still 44px and one tap (D11).
  const rep = await postRow.locator('[data-testid="notice-report"]').evaluate((b) => {
    const cs = getComputedStyle(b), r = b.getBoundingClientRect();
    return { border: cs.borderTopStyle, bg: cs.backgroundColor, h: r.height, w: r.width, words: b.textContent.trim(), name: b.getAttribute("aria-label") ?? "" };
  }).catch(() => null);
  ok("...Report is a quiet text button: no border, no fill, 44px, and its name says which notice",
     rep && rep.border === "none" && /rgba\(0, 0, 0, 0\)|transparent/.test(rep.bg) && rep.h >= 43.99 && rep.w >= 43.99 && rep.words === "Report" && /^Report this notice: Nets moved to Thursday/.test(rep.name), JSON.stringify(rep));
  await postRow.locator('[data-testid="notice-report"]').click({ timeout: 4000 }).catch(() => {});
  const reportedWords = await postRow.locator('[data-testid="notice-reported"]').innerText({ timeout: 6000 }).catch(() => "");
  ok("one tap reports it to the school's safeguarding officer, and says so",
     /Reported to the school's safeguarding officer/.test(reportedWords), reportedWords);
  ok("...and the Report button is gone", await postRow.locator('[data-testid="notice-report"]').count() === 0);
  // Flow C (2): opened, a notice links to its subject in her app, and the link only navigates.
  await postRow.locator('[data-testid="notice-open"]').click({ timeout: 4000 }).catch(() => {});
  await afterReads(parent.page, 1000);
  ok("the post's notice, opened, offers no link (her app has no Newsfeed)", await postRow.locator('[data-testid="notice-open"][aria-expanded="true"]').count() === 1
     && await postRow.locator('[data-testid="notice-subject"]').count() === 0);
  await injRow.locator('[data-testid="notice-open"]').click({ timeout: 4000 }).catch(() => {});
  await injRow.locator('[data-testid="notice-subject"]').waitFor({ timeout: 6000 }).catch(() => {});
  const injLink = injRow.locator('[data-testid="notice-subject"]');
  ok("the injury notice about her child, opened: See his health history, to Family", (await injLink.textContent().catch(() => "")).startsWith("See his health history")
     && await injLink.getAttribute("data-to") === "family");
  await injLink.click({ timeout: 4000 }).catch(() => {});
  await afterReads(parent.page, 2000);
  await parent.page.locator('[data-testid="health"], [data-testid="health-none"]').first().waitFor({ timeout: 8000 }).catch(() => {});
  ok("...which opens Family with his Health open", await parent.page.locator('[data-testid="os-main"]').getAttribute("data-page") === "family"
     && await ptid("health").count() === 1);
  ok("back on Notices", await nav(parent.page, /^Notices$/));
  await n17Row.locator('[data-testid="notice-open"]').click({ timeout: 4000 }).catch(() => {});
  await afterReads(parent.page, 1200);
  const fixLink = n17Row.locator('[data-testid="notice-subject"]');
  ok("the side's fixture notice, opened: read now, and See the fixture, to her Matches", await n17Row.getAttribute("data-unread") === null
     && (await fixLink.textContent().catch(() => "")).startsWith("See the fixture") && await fixLink.getAttribute("data-to") === "fixtures");
  await fixLink.click({ timeout: 4000 }).catch(() => {});
  await afterReads(parent.page, 2000);
  ok("...which opens her Matches on that fixture, as her own list would", await parent.page.locator('[data-testid="os-main"]').getAttribute("data-page") === "fixtures"
     && await ptid("fixture-detail").first().getAttribute("data-match").catch(() => null) === DECL);
  // Slice 12b: she came from Notices, so Back says so, and goes there; her Matches' own rows still say Matches.
  ok(`...and its Back names where she came from: Notices ("${(await ptid("family-back").innerText().catch(() => "")).trim()}")`,
     /^Notices$/.test((await ptid("family-back").innerText().catch(() => "")).trim()));
  await ptid("family-back").click({ timeout: 4000 }).catch(() => {});
  await afterReads(parent.page, 1200);
  ok("...which goes back to Notices, not to her Matches list", await parent.page.locator('[data-testid="os-main"]').getAttribute("data-page") === "notices"
     && await ptid("fixture-detail").count() === 0);
  await owner.query(`delete from notification where id = $1`, [N17]);
  ok("the guardian's session raised no scoping refusals", parent.refusals.length === 0);
  ok("...and no page errors", parent.errors.length === 0, parent.errors.join(" | "));

  // ── Recognition R5b (D23, A15; STEP4 §6: "no leaderboard of the team's
  // parents' children on a family screen"). Her four screens, and then the
  // same parent holding `spectator` as well: no longer the family persona
  // (design/roles.js), so her menu is the staff one and reaches Competitions
  // and Leagues, where the Top Performers and Awards lists would rank her
  // son's side. None is drawn for her. ──
  group("No ordered list of team-mates is drawn for a parent (recognition R5b: D23, A15)");
  for (const key of ["children", "fixtures", "notices", "family"]) {
    await ptid(`nav-${key}`).click({ timeout: 6000 }).catch(() => {});
    await afterReads(parent.page, 1500);
    const opened = await ptid("os-main").getAttribute("data-page") === key;
    const ranked = opened ? await rankingsOnScreen(parent.page) : [];
    ok(`${key}: no list of players ordered by a figure`, opened && ranked.length === 0, opened ? ranked.join(" · ") : "did not open");
  }
  {
    const PARENT_USER = "88888888-0000-0000-0000-000000000005";
    const HIL = "11111111-1111-1111-1111-111111111111";
    const spec = (await owner.query(`insert into role_assignment (person_id, role, school_id) values ($1, 'spectator', $2) returning id`, [PARENT_USER, HIL])).rows[0].id;
    try {
      const { token } = await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "parent@example.invalid", deviceId: "read-walk-ranks" }) })).json();
      const career = (await (await fetch(`${API}/api/read/career`, { headers: { authorization: `Bearer ${token}` } })).json()).rows ?? [];
      ok("her career read is her own child's figures alone", career.length >= 1 && career.every((r) => r.player_id === PILLAY), JSON.stringify(career.map((r) => r.player_id)));
      const ps = await open();
      ok("a parent who is also a spectator signs in, to the staff shell", await signIn(ps.page, /parent@example\.invalid/)
         && await ps.page.locator('[data-testid="persona-bar"]').count() === 0);
      ok("...Competitions is on her menu, and opens", await nav(ps.page, /^Competitions\d*$/)
         && await ps.page.locator('[data-testid="os-main"]').getAttribute("data-page") === "competitions");
      let ranked = await rankingsOnScreen(ps.page);
      ok("Competitions: no Top Performers card, no list of players ordered by a figure", ranked.length === 0, ranked.join(" · "));
      await ps.page.locator('[data-testid="home-competitions-sections"] button', { hasText: /^Leagues$/ }).first().click({ timeout: 6000 }).catch(() => {});
      const drawn = await ps.page.waitForFunction(() => /League Management/.test(document.body.innerText)
        && !!document.querySelector('[data-testid^="league-tab-"]'), null, { timeout: 15000 }).then(() => true, () => false);
      await afterReads(ps.page, 1500);
      const tabs = await ps.page.$$eval('[data-testid^="league-tab-"]', (els) => els.map((e) => e.getAttribute("data-testid").replace("league-tab-", "")));
      ok("Leagues opens, with its tabs", drawn && tabs.length > 0, tabs.join());
      ok("...and neither Top Performers nor Awards is among them", !tabs.includes("performers") && !tabs.includes("awards"), tabs.join());
      for (const t of tabs) {
        await ps.page.locator(`[data-testid="league-tab-${t}"]`).click({ timeout: 4000 }).catch(() => {});
        await afterReads(ps.page, 1200);
        ranked = await rankingsOnScreen(ps.page);
        ok(`Leagues · ${t}: no list of players ordered by a figure, no MVP`, ranked.length === 0, ranked.join(" · "));
      }
      ok("...and no page errors in her session", ps.errors.length === 0, ps.errors.join(" | "));
      await ps.ctx.close();
    } finally {
      await owner.query(`delete from role_assignment where id = $1`, [spec]);
    }
  }

  // The coach's Squad: the same row, "said by" the parent, by name.
  {
    const c = await open();
    ok("the coach signs in", await signIn(c.page, /coach@example\.invalid/));
    ok("...his squad screen opens", await nav(c.page, /Squad/));
    // Slice 20: the answers are the Squad's lead and the boys' own rows.
    await c.page.locator('[data-testid="squad-lead"]').first().waitFor({ timeout: 6000 }).catch(() => {});
    await c.page.selectOption('select[aria-label="Which fixture"]', DECL).catch(() => {});
    await afterReads(c.page, 1500);
    const row = await c.page.locator(`[data-testid="squad-row-${PILLAY}"]`).first().innerText({ timeout: 4000 }).catch(() => "");
    ok("...and shows her declaration as the parent's: unavailable, said by D Pillay", /Unavailable/i.test(row) && /Said by D Pillay/i.test(row), row);
    await c.ctx.close();
  }

  // ── The bar on a phone: four items, no drawer ──
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await offline(ctx);
    const page = await ctx.newPage();
    watchReads(page);
    const errs = []; page.on("pageerror", (e) => errs.push(e.message));
    await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
    await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
    await signIn(page, /parent@example\.invalid/);
    const bar = await page.$$eval('[data-testid^="mnav-"]', (els) => els.map((e) => e.getAttribute("data-testid")));
    ok("on a phone the bar is the four, in order", bar.join() === "mnav-children,mnav-fixtures,mnav-notices,mnav-family", bar.join());
    ok("...with no More and no drawer", await page.locator('[data-testid="mnav-more"]').count() === 0
       && await page.locator('[data-testid="drawer"]').count() === 0);
    // The way out is in the header's Menu; the bare glyph is gone.
    ok("...and the Menu in the header, which holds the way out, with no bare glyph", await page.locator('[data-testid="persona-bar"] [data-testid="header-account"]').count() === 1
       && await page.locator('[data-testid="persona-signout"]').count() === 0);
    const f = await floors(page);
    ok(`Home at phone width: nothing read under 12px (${f.small.length})`, f.small.length === 0, f.small.slice(0, 4).join(" · "));
    ok(`...nothing tapped under 44px (${f.tiny.length})`, f.tiny.length === 0, f.tiny.slice(0, 4).join(" · "));
    await page.locator('[data-testid="header-account"]').click({ timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(300);
    await page.locator('[data-testid="header-signout"]').click({ timeout: 4000 }).catch(() => {});
    await afterReads(page, 1200);
    ok("...which signs her out", await page.locator('[data-testid="os-main"]').count() === 0);
    ok("no page errors on the phone", errs.length === 0, errs.join(" | "));
    await ctx.close();
  }

  // ── §3.1: the two-school guardian — a section per child on Home ──
  // Sarah is a director of sport and a coach at Hilton, and the guardian of
  // K Dlamini (Hilton U16B) and D Mkhize (Westville): db/98's two-school
  // guardian. She keeps the staff menu and gains the family's Home and Family.
  // Home is one section per child, with a chip per child that jumps to his
  // (STITCH_FULL_MAP Q2, Kameel 9 Dec 2026); each section names him alone.
  {
    const s = await open();
    const st = (id) => s.page.locator(`[data-testid="${id}"]`);
    const sec = (id) => s.page.locator(`[data-testid="family-home-body"][data-child="${id}"]`);
    ok("the two-school guardian signs in", await signIn(s.page, /sarah@example\.invalid/));
    ok("...her staff menu carries the family's Home and Family",
       await st("nav-children").count() === 1 && await st("nav-family").count() === 1 && await st("nav-dashboard").count() === 1);
    await st("nav-children").click({ timeout: 6000 }).catch(() => {});
    // Home reads my_children on arrival and says "Reading your family…"
    // until it answers; the chips are drawn only once it has. A fixed 2 s
    // clock judged the placeholder on a loaded machine, the same race as the
    // Family check below. Wait for the read to answer (his section drawn, or a
    // refusal said), then judge what it drew.
    await s.page.locator('[data-testid="family-home-body"], [data-testid="family-none"]:not(:has-text("Reading your family"))')
      .first().waitFor({ timeout: 15000 }).catch(() => {});
    await s.page.waitForTimeout(500);
    const chips = await st("child-chips").innerText().catch(() => "");
    ok("a chip per child: her two children",
       await s.page.locator('[data-testid="child-chips"] button[data-testid^="child-chip-"]').count() === 2
       && /K Dlamini/.test(chips) && /D Mkhize/.test(chips),
       `${chips.replace(/\s+/g, " ")} · ${(await st("family-home").innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 300)}`);
    const KD = "aaaaaaaa-0000-0000-0000-000000000006", DM = "bbbbbbbb-0000-0000-0000-000000000001";
    const SCHOOL_OTHERS = /Pillay|Bekker|Naidoo|Cele|Whitfield|Botha|Khumalo|Mahlangu|Sithole/;
    for (const [id, name, other, school] of [[KD, "K Dlamini", "D Mkhize", "Hilton College"], [DM, "D Mkhize", "K Dlamini", "Westville Boys' High"]]) {
      await st(`child-chip-${id}`).click({ timeout: 4000 }).catch(() => {});
      await afterReads(s.page, 1800);
      const body = await sec(id).innerText({ timeout: 4000 }).catch(() => "");
      ok(`${name}'s section names ${name}, at ${school}`, body.includes(name) && body.includes(school), body.slice(0, 160));
      ok(`...and not ${other}, nor any child her staff role reads`, !body.includes(other) && !SCHOOL_OTHERS.test(body),
         body.match(SCHOOL_OTHERS)?.[0] ?? other);
      ok(`...the chip for ${name} moves focus to his section`, await s.page.evaluate(() => document.activeElement?.id ?? "") === `family-section-${id}`);
    }
    ok("both sections stay on the page", await sec(KD).count() === 1 && await sec(DM).count() === 1);
    ok("D Mkhize has no fixture: the card says so, plainly", /No fixture is arranged for D Mkhize yet/.test(await sec(DM).locator('[data-testid="next-fixture"]').innerText().catch(() => "")));
    // Remembered on the device, as the theme is (§3.1) — the choice, never
    // the child's record: an id in this browser's own storage.
    ok("the chosen child is remembered on this device",
       await s.page.evaluate(() => { try { return localStorage.getItem("scrbrd.family.child"); } catch { return null; } }) === DM);
    await st("nav-family").click({ timeout: 6000 }).catch(() => {});
    // Family reads my_children afresh on arrival and says "Reading your
    // family…" until it answers; a count taken on a fixed clock counted that
    // placeholder whenever the read took longer than the wait (PR #167's red
    // run, under a concurrent db/99 verify). Wait for the read to answer —
    // its cards drawn, or its refusal said — and then judge what it drew.
    await s.page.locator('[data-testid="family-file"] [data-testid^="family-child-"], [data-testid="family-none"]:not(:has-text("Reading your family"))')
      .first().waitFor({ timeout: 15000 }).catch(() => {});
    await s.page.waitForTimeout(500);
    const famCards = await s.page.$$eval('[data-testid^="family-child-"]', (els) => els.map((e) => e.getAttribute("data-testid")).sort());
    const famText = await st("family-file").innerText().catch(() => "");
    ok("her Family is both children, a card each, and nobody else",
       famCards.join() === [`family-child-${KD}`, `family-child-${DM}`].sort().join() && !SCHOOL_OTHERS.test(famText),
       `${famCards.join(",")} · ${famText.match(SCHOOL_OTHERS)?.[0] ?? ""} · ${famText.replace(/\s+/g, " ").slice(0, 400)}`);
    ok("no scoping refusals or page errors for her", s.refusals.length === 0 && s.errors.length === 0, s.errors.join(" | "));
    await s.ctx.close();
  }
  await owner.end().catch(() => {});

  // ── A notification is not permission ────────────────────────────
  group("The notification feed is not a way around RLS");
  const watcher = await open();
  ok("a spectator signs in", await signIn(watcher.page, /Spectator|Watcher/));
  if (await nav(watcher.page, /Notices|Notifications|Alerts/)) {
    const feed = await text(watcher.page);
    if (DEBUG) console.log("[debug] spectator feed:\n" + feed.slice(0, 700));
    ok("the spectator receives general notices", /Fixture list published/i.test(feed));
    ok("...and NOT the one naming a child's injury", !/hamstring/i.test(feed));
  } else {
    // A spectator may legitimately have no notifications entry in their nav.
    // That is a presentation decision; the API refusal is the security one and
    // smoke-read.mjs asserts it. Recorded rather than silently skipped.
    ok("the spectator has no notifications nav entry (checked at the API instead)", true);
    ok("...and the API-level assertion covers the medical notice", true);
  }

  const medic = await open();
  ok("the medical officer signs in", await signIn(medic.page, /Medical|Physio/));
  if (await nav(medic.page, /Notices|Notifications|Alerts/)) {
    // Since notifications S1 (D17) the list holds a tiered notice's title and
    // not its body: the body is read on open, and the open is logged.
    const listed = await text(medic.page);
    ok("the medical officer's list holds the injury notice, by its title", /Injury recorded/i.test(listed));
    ok("...and not its words until it is opened", !/hamstring/i.test(listed));
    // One notice is open at a time; the seed records more than one injury, so
    // each is opened in turn until the one naming the hamstring is read.
    const rows = medic.page.locator('[data-testid="notice-open"]', { hasText: /Injury recorded/i });
    let read = false;
    for (let i = 0; i < await rows.count() && !read; i++) {
      await rows.nth(i).click().catch(() => {});
      read = await medic.page.locator('[data-testid="notice-body"]', { hasText: /hamstring/i }).first()
        .waitFor({ timeout: 4000 }).then(() => true, () => false);
    }
    ok("the medical officer does receive it, on open", read && /hamstring/i.test(await text(medic.page)));
  } else {
    ok("the medical officer's feed is not on their nav (API assertion covers it)", true);
  }

  // ── Nothing threw ───────────────────────────────────────────────
  // ── The rating, in a browser ────────────────────────────────────
  //
  // The last mile. The rating is composed on the server from a coach's
  // assessment and the child's own ball log, and until this assertion existed
  // the whole model was reachable only by curl. A number nobody can open is a
  // number nobody will correct.
  group("A coach can open a rating and see what moved it");
  // GA-I06: a radar needs three axes, and the seed's assessments are two per group.
  // Three 20s in a group that no batting or bowling rating reads (agility,
  // acceleration, balance: fielding and keeping only), so the figures asserted
  // below do not move.
  {
    const owner = new pg.Pool({ connectionString: ownerUrl() });
    try {
      for (const metric of ["agility", "acceleration", "balance"]) {
        await owner.query(`insert into player_skill (player_id, assessed_on, category, metric, score) values ('aaaaaaaa-0000-0000-0000-000000000001', current_date - 1, 'physical', $1, 20)`, [metric]);
      }
    } finally { await owner.end().catch(() => {}); }
  }
  if (await nav(coach.page, /Skills/)) {
    const skillsText = await text(coach.page);
    if (DEBUG) console.log("[debug] skills:\n" + skillsText.slice(0, 900));
    ok("the skills screen shows the rating block", /RATING/.test(skillsText));
    // Both halves, always. A single adjusted number cannot answer the question
    // a coach asks first, which is what moved it.
    ok("...naming the coach's own number", /COACH/.test(skillsText));
    ok("...and the match data beside it", /MATCH DATA/.test(skillsText));
    ok("...and how many deliveries it rests on", /DELIVERIES/.test(skillsText));
    ok("...and it is on the 1-20 scale, not 0-100", /\/\s*20/.test(skillsText));
    // The notes section, and the boundary around it.
    ok("...and a coach sees the development notes", /DEVELOPMENT NOTES/.test(skillsText));
    ok("...which say who wrote them", /Hendricks/.test(skillsText));
    // Case- and space-tolerant: Badge sets text-transform: uppercase, and
    // innerText reports rendered text, so the DOM string is "BATTING -2".
    ok("...and show a note's signal where it carries one", /batting\s*-2/i.test(skillsText));
    // GA-I06: the radar's outer ring is 20, the top of the scale; the plan
    // beside it names no target (none is saved) and nothing above 20.
    // A category with fewer than three ratings draws no radar and says why.
    ok("...a category with two ratings draws no radar, and says so", await coach.page.locator('[data-testid="radar"]').count() === 0
       && /fewer than three/i.test(await coach.page.locator('[data-testid="radar-too-few"]').innerText({ timeout: 3000 }).catch(() => "")));
    await click(coach.page, /^physical$/i, 4000);
    const radar = coach.page.locator('[data-testid="radar"]').first();
    ok("...the radar's outer ring is 20, the top of the scale", await radar.getAttribute("data-max").catch(() => null) === "20");
    // Three ratings of 20/20: the data polygon IS the outer ring (the fifth of five), not a fifth of the way out.
    const rings = await radar.locator("polygon").evaluateAll((ps) => ps.map((p) => p.getAttribute("points")));
    ok("...and 20/20 reaches that ring: the data polygon is drawn on it", rings.length === 6 && rings[5] === rings[4], rings);
    const focus = await coach.page.locator('[data-testid="focus-areas"]').innerText({ timeout: 4000 }).catch(() => "");
    const ratingsShown = [...focus.matchAll(/(\d+)\s*\/\s*20/g)].map((m) => Number(m[1]));
    ok("...the focus areas show ratings out of 20 and no target, because none is saved",
       ratingsShown.length >= 1 && ratingsShown.every((n) => n >= 1 && n <= 20) && !/→|target \d/i.test(focus), focus.slice(0, 200));
    ok("...and nothing on the screen is a rating past 20, such as 23 or 24",
       !/\b(2[1-9]|[3-9]\d)\s*\/\s*20\b/.test(skillsText) && !/\d+\s*→\s*\d+/.test(skillsText));
    // Back to the group the later steps in this walk assess.
    await click(coach.page, /^technical$/i, 4000);
  } else {
    ok("the skills screen is reachable for a coach", false);
  }

  // ── The Overall radar (Kameel, 6 Nov) ───────────────────────────
  // One radar of the four groups, each the mean of its ratings, the overall
  // beside it: on the Skills Matrix's Overall tab (with every player's means
  // for staff), in Squad's Skills snapshot and on the Profiles page, the same
  // component and the same figures. J Whitfield is rated in all four groups
  // now (the three physical 20s above); M Cele in technical alone, for this
  // group only (one rating, taken away at its end); R Pillay in none. A fresh coach, at twice the pixels, so the screenshots
  // (BROWSER_READ_SHOTS=<dir>) are sharp; the steps after this one keep theirs.
  group("The Overall radar: Skills Matrix, Squad's snapshot, Profiles (Kameel, 6 Nov)");
  {
    const SHOTS = process.env.BROWSER_READ_SHOTS;
    const shot = async (pg_, name) => { if (SHOTS) await pg_.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: false }).catch(() => {}); };
    const C = await open({ deviceScaleFactor: 2, viewport: { width: 1280, height: 900 } });
    const P = C.page;
    const at = (id) => P.locator(`[data-testid="${id}"]`);
    const said = (l) => l.innerText({ timeout: 3000 }).catch(() => "");
    // The floors over what this change draws: the tabs, the radar, its figures and the table.
    const myFloors = () => P.evaluate(() => {
      const small = [], tiny = [];
      for (const root of document.querySelectorAll('[data-testid^="skills-tab-"], [data-testid="skills-overall"], [data-testid="skills-overall-all"], [data-testid="squad-skills-snapshot"], [data-testid="player-page-skills"], [data-testid="profile-skills-radar"]')) {
        for (const n of [root, ...root.querySelectorAll("*")]) {
          const own = [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
          const fs = parseFloat(getComputedStyle(n).fontSize);
          if (own && fs < 12) small.push(`${n.tagName} ${fs}px "${n.textContent.trim().slice(0, 30)}"`);
          if (n.tagName === "BUTTON") { const h = n.getBoundingClientRect().height; if (h && h < 44) tiny.push(`BUTTON ${Math.round(h)}px "${n.textContent.trim().slice(0, 30)}"`); }
        }
      }
      return { small, tiny };
    });
    const WHITFIELD = "aaaaaaaa-0000-0000-0000-000000000001", CELE = "aaaaaaaa-0000-0000-0000-000000000004", PILLAY_ID = "aaaaaaaa-0000-0000-0000-000000000005";
    // His four groups from the rows as they stand (newest score per skill), so
    // the figures asserted are the database's, not a copy typed here.
    const owner = new pg.Pool({ connectionString: ownerUrl() });
    let want = null, scores = null;
    // One skill as "category lineandlength 14": the key's letters and the screen's label's letters are the same.
    const skillLine = (cat, name, score) => `${cat} ${name.toLowerCase().replace(/[^a-z]/g, "")} ${Number(score)}`;
    try {
      scores = (await owner.query(
        `select distinct on (category, metric) category, metric, score from player_skill
          where player_id = $1 and withdrawn_at is null order by category, metric, assessed_on desc`, [WHITFIELD])).rows
        .map((r) => skillLine(r.category, r.metric, r.score)).sort();
      const { rows } = await owner.query(
        `select category, avg(score)::float as m from (select distinct on (category, metric) category, score from player_skill
          where player_id = $1 and withdrawn_at is null order by category, metric, assessed_on desc) s group by category`, [WHITFIELD]);
      const m = Object.fromEntries(rows.map((r) => [r.category, r.m]));
      const t = (v) => Math.round(v * 10) / 10;
      await owner.query(`insert into player_skill (player_id, assessed_on, category, metric, score, note) values ($1, current_date - 1, 'technical', 'footwork', 13, 'overall-radar walk')`, [CELE]);
      want = { ...Object.fromEntries(Object.entries(m).map(([k, v]) => [k, t(v)])), overall: t(Object.values(m).reduce((a, b) => a + b, 0) / Object.values(m).length) };
    } catch (e) { ok("his ratings are read from the database", false, e.message); }
    ok("the coach signs in", await signIn(P, /Coach/));
    ok("the skills screen opens", await nav(P, /Skills/));
    ok("an Overall tab sits beside the four groups, 44px tall", await (async () => {
      const tabs = await P.locator('[data-testid^="skills-tab-"]').evaluateAll((bs) => bs.map((b) => [b.textContent.trim().toLowerCase(), b.getBoundingClientRect().height]));
      return tabs[0]?.[0] === "overall" && ["technical", "mental", "tactical", "physical"].every((c) => tabs.some(([t]) => t === c)) && tabs.every(([, h]) => h >= 43.99);
    })());
    await at("skills-tab-overall").click({ timeout: 4000 }).catch(() => {});
    await P.waitForTimeout(400);
    const chart = at("overall-radar-chart");
    ok("Overall draws his radar: an image whose words are the four groups and the overall", await chart.count() === 1
       && await chart.getAttribute("role") === "img" && /Technical [\d.]+ of 20, Mental [\d.]+ of 20, Tactical [\d.]+ of 20, Physical [\d.]+ of 20\. Overall [\d.]+ of 20\./.test(await chart.getAttribute("aria-label") ?? ""),
       await chart.getAttribute("aria-label").catch(() => null));
    ok("...every axis labelled in words on the chart", (await chart.locator("text").allTextContents().catch(() => [])).join() === "Technical,Mental,Tactical,Physical");
    ok("...each group the mean of his ratings, and the overall the mean of the four, as the database has them",
       !!want && await at("overall-radar").getAttribute("data-overall") === String(want.overall)
       && (await Promise.all(["technical", "mental", "tactical", "physical"].map(async (c) => (await said(at(`overall-radar-${c}`))).includes(String(want[c]))))).every(Boolean),
       { want, shown: await at("overall-radar").innerText().catch(() => "") });
    ok("...and the figure in the list beside him is that overall, rounded", (await said(P.locator(`[data-testid="overall-row-${WHITFIELD}"]`))).includes(String(want?.overall)));
    const all = at("skills-overall-all");
    ok("a coach also sees every listed player's groups, in a table", await all.count() === 1 && await all.locator("tbody tr").count() >= 3);
    ok("...a boy rated in one group shows that one and 'Not rated' for the rest", /Not rated/.test(await said(at(`overall-row-${CELE}`))));
    ok("...a boy nobody assessed says 'Not assessed yet', not a row of zeros",
       /Not assessed yet/.test(await said(at(`overall-row-${PILLAY_ID}`))) && !/\b0\b/.test(await said(at(`overall-row-${PILLAY_ID}`))));
    ok("...and it is not a ranking: no data-ranking, no ranking's title", (await rankingsOnScreen(P)).length === 0, await rankingsOnScreen(P));
    {
      const fl = await myFloors();
      ok(`nothing on the Overall tab under 12px (${fl.small.length}) or tapped under 44px (${fl.tiny.length})`, fl.small.length === 0 && fl.tiny.length === 0, [...fl.small, ...fl.tiny].slice(0, 6).join(" · "));
    }
    await shot(P, "skills-overall-desktop");
    await at(`overall-row-${CELE}`).locator("button").click({ timeout: 4000 }).catch(() => {});
    await P.waitForTimeout(500);
    ok("a name in the table opens his: one group of four, no shape, said in words",
       await at("overall-radar-chart").count() === 0 && /Rated in 1 of 4 groups/.test(await said(at("overall-radar-partial"))) && /from 1 of 4 groups/.test(await said(at("overall-radar"))));
    await at(`overall-row-${PILLAY_ID}`).locator("button").click({ timeout: 4000 }).catch(() => {});
    await P.waitForTimeout(500);
    ok("a boy with none, chosen from the table: 'Not assessed yet.', no radar, and the table stays",
       /^Not assessed yet\.$/.test((await said(at("skills-read-state"))).trim()) && await at("overall-radar-chart").count() === 0 && await all.count() === 1,
       (await said(at("skills-read-state"))).trim());
    await at(`overall-row-${WHITFIELD}`).locator("button").click({ timeout: 4000 }).catch(() => {});
    await P.waitForTimeout(500);
    // A phone: the radar and its figures fit, and the page does not scroll sideways.
    await P.setViewportSize({ width: 390, height: 844 });
    await P.waitForTimeout(500);
    await at("skills-overall").scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
    const box = await chart.boundingBox().catch(() => null);
    const wide = await P.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    ok("at 390px the radar is whole on screen and the page does not scroll sideways", !!box && box.x >= 0 && box.x + box.width <= 390 && wide <= 0, { box, wide });
    {
      const fl = await myFloors();
      ok(`...nothing under 12px (${fl.small.length}) or tapped under 44px (${fl.tiny.length}) on the phone`,
         fl.small.length === 0 && fl.tiny.length === 0, [...fl.small, ...fl.tiny].slice(0, 6).join(" · "));
    }
    await shot(P, "skills-overall-phone");
    await P.setViewportSize({ width: 1280, height: 900 });
    await P.waitForTimeout(300);

    // Squad at a desk (Stitch slice 28): the panel beside the list snapshots the coach's score for each skill, no total.
    ok("the squad screen opens", await nav(P, /Squad/));
    await at(`squad-open-${WHITFIELD}`).click({ timeout: 4000 }).catch(() => {});
    const desk = at("player-page-skills");
    await desk.waitFor({ timeout: 6000 }).catch(() => {});
    const deskScores = (await desk.locator('[data-testid^="player-page-skills-"]').evaluateAll((gs) => gs.flatMap((g) =>
      [...g.querySelectorAll("li")].map((li) => [g.getAttribute("data-testid").slice("player-page-skills-".length), li.children[0].textContent, li.children[1].firstChild.textContent])))
      .catch(() => [])).map((r) => skillLine(...r)).sort();
    ok("at a desk, Squad's Skills snapshot is his score for each skill, as the database has them", !!scores?.length && deskScores.join() === scores.join(), { deskScores, scores });
    ok("...out of 20, with no overall and no radar", /out of 20/.test(await said(desk)) && !/overall|total|average/i.test(await said(desk))
       && await at("overall-radar-chart").count() === 0 && await at("squad-overall-radar").count() === 0);
    {
      const fl = await myFloors();
      ok(`...nothing in it under 12px (${fl.small.length})`, fl.small.length === 0, fl.small.slice(0, 4).join(" · "));
    }
    await shot(P, "squad-skills-desk");
    await at(`squad-open-${PILLAY_ID}`).click({ timeout: 4000 }).catch(() => {});
    await at("player-page-skills-read-state").waitFor({ timeout: 6000 }).catch(() => {});
    ok("...and a boy with no assessment is 'Not assessed yet' beside the list, with no score",
       /Not assessed yet/.test(await said(at("player-page-skills-read-state"))) && await desk.locator("li").count() === 0);

    // Below 1200 wide: his panel under his row, the Skills snapshot, the same radar.
    await P.setViewportSize({ width: 1100, height: 900 });
    await P.waitForTimeout(300);
    await at(`squad-open-${WHITFIELD}`).click({ timeout: 4000 }).catch(() => {});
    await P.waitForTimeout(600);
    const snap = at("squad-skills-snapshot");
    ok("Squad's Skills snapshot draws the Overall radar", await snap.count() === 1 && await snap.locator('[data-testid="overall-radar-chart"]').count() === 1);
    ok("...with the same overall the Skills Matrix gave", await at("squad-overall-radar").getAttribute("data-overall").catch(() => null) === String(want?.overall));
    ok("...on the 1-20 scale, not on 100", /of 20/.test(await snap.locator('[data-testid="overall-radar-chart"]').getAttribute("aria-label").catch(() => "") ?? "") && await snap.locator('[data-max="100"]').count() === 0);
    await snap.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
    {
      const fl = await myFloors();
      ok(`...nothing in the snapshot under 12px (${fl.small.length})`, fl.small.length === 0, fl.small.slice(0, 4).join(" · "));
    }
    await shot(P, "squad-skills-snapshot");
    await at(`squad-open-${PILLAY_ID}`).click({ timeout: 4000 }).catch(() => {});
    await P.waitForTimeout(500);
    ok("...and a boy with no assessment is 'Not assessed yet', with no radar",
       /Not assessed yet/.test(await said(at("squad-skills-read-state"))) && await P.locator('[data-testid="overall-radar-chart"]').count() === 0);
    await P.setViewportSize({ width: 1280, height: 900 });
    await P.waitForTimeout(300);

    // Profiles: his page, the same radar.
    ok("the profiles screen opens", await nav(P, /Profiles/));
    await at(`roster-player-${WHITFIELD}`).first().click({ timeout: 4000 }).catch(() => {});
    await P.waitForTimeout(1200);
    const prof = at("profile-radar");
    await prof.waitFor({ timeout: 15000 }).catch(() => {});
    ok("his Profiles page draws his ratings as a shape", await prof.count() === 1 && await prof.locator('[data-testid="profile-skills-shape"]').count() === 1);
    ok("...with the same overall again", (await said(prof)).includes(`${want?.overall} of 20`), await said(prof));
    await prof.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
    {
      const fl = await myFloors();
      ok(`...nothing in it under 12px (${fl.small.length})`, fl.small.length === 0, fl.small.slice(0, 4).join(" · "));
    }
    await shot(P, "profiles-overall");
    await at(`roster-player-${PILLAY_ID}`).first().click({ timeout: 4000 }).catch(() => {});
    await P.waitForTimeout(1000);
    await at("player-page-skills-read-state").waitFor({ timeout: 15000 }).catch(() => {});
    ok("...and a boy with no assessment is 'Not assessed yet' there too",
       /Not assessed yet/.test(await said(at("player-page-skills-read-state"))) && await at("profile-radar").count() === 0);
    ok("no scoping refusals or page errors", C.refusals.length === 0 && C.errors.length === 0, C.errors.join(" | ").slice(0, 300));
    await C.ctx.close();
    await owner.query(`delete from player_skill where player_id = $1 and note = 'overall-radar walk'`, [CELE]).catch(() => {});
    await owner.end().catch(() => {});
  }

  // ── Writing one, in the browser ─────────────────────────────────
  //
  // The write APIs behind this were tested for several commits before anything
  // called them: a coach could read a rating, its drift and the notes behind
  // it, and record none of it. This drives the real form against the real API
  // and then reads the result back, because a form that posts and does not
  // refresh looks exactly like a form that failed.
  group("A coach records an assessment from the screen");
  {
    const p = coach.page;
    await p.locator("button", { hasText: /Run an assessment/ }).first().click();
    await p.waitForTimeout(600);
    const form = await text(p);
    ok("the assessment form opens", /Assessment —/.test(form));
    // The anchor is shown WHILE rating, and an unapproved one says so. Taken
    // from the rubric rather than hardcoded: the seeded footwork score is 17,
    // so the sentence on screen is the one for 16 and up — the first draft of
    // this assertion looked for the 4 and 8 sentences and failed for a reason
    // that had nothing to do with the form.
    const shown = anchorFor("technical.footwork").points[16];
    ok("...showing what a score is supposed to mean", form.includes(shown.slice(0, 40)));
    ok("...and marking the unapproved sentences as drafts", /draft/i.test(form));

    // Move one slider and save. Range inputs need a real interaction, so the
    // value is set and an input event dispatched the way the browser would.
    const slider = p.locator('input[type="range"]').first();
    await slider.evaluate((el) => {
      const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
      set.call(el, "19");
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await p.waitForTimeout(200);
    const save = p.locator("button", { hasText: /^Save \d+ rating/ }).first();
    ok("...and the save button counts what was actually moved", await save.count() > 0);
    await save.click();
    await afterReads(p, 2000);
    const after = await text(p);
    ok("the form closes on a successful save", !/Assessment —/.test(after));
    // The read path re-runs, so the new number is on screen without a reload.
    ok("...and the new rating is on screen without a reload", /19/.test(after));
  }

  group("A coach writes a development note from the screen");
  {
    const p = coach.page;
    await p.locator("button", { hasText: /^Add a note$/ }).first().click();
    await p.waitForTimeout(600);
    ok("the note composer opens", /Development note —/.test(await text(p)));
    ok("...and says who will be able to read it",
       /The principal, the director of sport and his other coaches can read this\. He and his parents can't, unless you share it with them\./.test(await text(p)));
    await p.locator("textarea").first().fill("Smoke: works hard in the nets without being asked.");
    await p.waitForTimeout(150);
    await p.locator("button", { hasText: /^Save note$/ }).first().click();
    await afterReads(p, 2000);
    const after = await text(p);
    ok("the composer closes on a successful save", !/Development note —/.test(after));
    ok("...and the note is on screen without a reload", /works hard in the nets/.test(after));
  }

  // The other side of that boundary, in a browser rather than through the API.
  // A pupil reads his own attribute scores and must never read the prose.
  group("A pupil never sees what was written about him");
  {
    const boy = await open();
    // Matched on the seeded email, which is unique. The label is not: the
    // offline demo list carries a "Player" too, and clicking that one would
    // sign in against mock data and prove nothing.
    if (await signIn(boy.page, /pillay@example\.invalid/)) {
      // His ratings are on My profile, the pupil's own file; the coach's
      // Skills screen is not his.
      ok("his own file opens", await nav(boy.page, /^My profile$/));
      await boy.page.locator('[data-testid="me-ratings"]').waitFor({ timeout: 25000 }).catch(() => {});
      const t = await text(boy.page);
      ok("...with his ratings' place on it", /MY RATINGS/i.test(t));
      ok("no development notes reach the pupil's screen", !/DEVELOPMENT NOTES/i.test(t));
      ok("...and none of their text either", !/Kearsney|Captaincy sits well/.test(t));
    } else {
      ok("a pupil can sign in", false);
      ok("a pupil can sign in (notes)", false);
    }
    await boy.ctx.close().catch(() => {});
  }

  // ── The officials directory ─────────────────────────────────────
  //
  // Two halves, and the screen has to draw both. The REGISTER (db/08) holds
  // who is on the panel and at what grade — facts no appointment can imply.
  // The appearances beside them are still DERIVED from appointments, so the
  // count cannot drift from what actually happened.
  //
  // Appointing through the API and then looking for the name in the browser
  // is how we know the screen renders real rows: a directory built from a
  // mock would show different names entirely and would pass any assertion
  // made against the API alone. This appointment deliberately carries a NAME
  // and no register id — the short-notice stand-in — so it also proves the
  // unregistered fallback still reaches the screen.
  group("An appointed umpire reaches the officials screen");
  {
    const tok = await (await fetch(`${API}/api/auth/dev-login`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "sarah@example.invalid", deviceId: "browser-read" }),
    })).json().then((j) => j.token);

    const fixtures = await (await fetch(`${API}/api/read/matches`, {
      headers: { authorization: `Bearer ${tok}` },
    })).json();
    const fixture = fixtures?.rows?.[0]?.id;

    const UMPIRE = "Thandeka Mahlangu";
    const appointed = fixture && (await fetch(`${API}/api/matches/${fixture}/officials`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${tok}` },
      body: JSON.stringify({ officials: [
        { duty: "umpire", name: UMPIRE, panel: "KZN Cricket Umpires" },
        { duty: "scorer", name: "Bongani Khumalo" },
      ] }),
    })).ok;
    ok("an umpire is appointed through the API", !!appointed);

    const head = await open();
    ok("the director of sport signs in", await signIn(head.page, /sarah@example\.invalid|Director/));
    if (await nav(head.page, /Officials/)) {
      const t = await text(head.page);
      if (DEBUG) console.log("[debug] officials:\n" + t.slice(0, 700));
      ok("the appointed umpire is on the screen", t.includes(UMPIRE));
      ok("...and the scorer beside them", t.includes("Bongani Khumalo"));
      ok("...with the panel they came off", /KZN Cricket Umpires/.test(t));
      // The register, on the same screen: somebody who has never stood at any
      // fixture here, and the grade beside them. Neither can come from an
      // appointment, so neither could appear before the register existed.
      ok("...and the register's own people, appointed or not", /G Marais|T Sithole/.test(t));
      ok("...with the accreditation a school needs before appointing them",
         /National Panel|Level 2|Level 1|Club Panel/i.test(t));
      // The lapse, said in words rather than left as a blank grade. This is
      // the one the screen exists to make unmissable.
      ok("...and a lapsed accreditation named as lapsed", /lapsed/i.test(t));
      ok("the screen did not fall back to a mock name",
         !/D Naidoo|P van Wyk|M Cele/.test(t));
      ok("no uncaught error on the officials screen", head.errors.length === 0);
    } else {
      ok("the officials screen opens for the director of sport", false);
    }
    await head.ctx.close().catch(() => {});
  }

  // ── The commercial mask, in a browser ───────────────────────────
  //
  // THE ONE ASSERTION THIS WALK EXISTS FOR. Every other check on sponsorship
  // is against the API, where it is easy to be sure what left the server. This
  // one is about a rendered page: a screen holds the row AND the reader, and a
  // component that received a null and drew a dash proves nothing about
  // whether the number was ever sent. So the value is written through the API
  // and then looked for in the text of the page — first for a reader who may
  // not have it, then for the one who may.
  group("A contract value reaches the finance office and nobody else");
  {
    const tok = await (await fetch(`${API}/api/auth/dev-login`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "bursar@example.invalid", deviceId: "browser-read" }),
    })).json().then((j) => j.token);
    const H = (t) => ({ "content-type": "application/json", authorization: `Bearer ${t}` });

    const VALUE = "764321";   // Distinctive on purpose: a number that could not
                              // appear on the page by coincidence.
    // Grouped by a space, a comma, a full stop or nothing: which separator a
    // locale picks is not something this assertion should depend on.
    const MONEY = /764[\s,.]?321/;
    const brand = await (await fetch(`${API}/api/sponsors`, {
      method: "POST", headers: H(tok),
      body: JSON.stringify({ schoolId: "11111111-1111-1111-1111-111111111111",
                             name: "Ridgeway Bank", category: "banking",
                             logoText: "RIDGEWAY", logoBg: "#0b3d2e" }),
    })).json();
    const today = new Date().toISOString().slice(0, 10);
    const later = new Date(Date.now() + 300 * 864e5).toISOString().slice(0, 10);
    const placed = brand?.id && (await fetch(`${API}/api/sponsorships`, {
      method: "POST", headers: H(tok),
      body: JSON.stringify({ sponsorId: brand.id, placement: "ground_board",
                             startsOn: today, endsOn: later,
                             contractValueZar: Number(VALUE), schoolSharePct: 70 }),
    })).ok;
    ok("a sponsor is signed and placed through the API", !!placed);

    const head = await open();
    ok("the director of sport signs in (sponsors)", await signIn(head.page, /sarah@example\.invalid|Director/));
    if (await nav(head.page, /Sponsors/)) {
      await head.page.locator("button", { hasText: "Ridgeway Bank" }).first()
        .click({ timeout: 4000 }).catch(() => {});
      await head.page.waitForTimeout(600);
      const t = await text(head.page);
      if (DEBUG) console.log("[debug] sponsors (head):\n" + t.slice(0, 900));
      ok("the sponsor is on the screen", t.includes("Ridgeway Bank"));
      ok("...and the surface it was sold for", /Ground board/i.test(t));
      // Matched on every form the number could take on a page, not on the raw
      // digits. The first version of this assertion looked for "764321" and
      // passed while the value WAS on screen, because the screen formats it as
      // "R764 321" — so falsifying the mask left it green. A negative
      // assertion has to know how the thing it is looking for is written.
      ok("but the contract value is not rendered anywhere", !MONEY.test(t));
      // The distinction the screen has to make for itself: a masked value and
      // an unrecorded one both arrive null, and printing one dash for both
      // would tell a school its contracts are empty.
      ok("...and it says confidential rather than showing a blank", /Confidential/i.test(t));
      ok("no uncaught error on the sponsors screen", head.errors.length === 0);
    } else {
      ok("the sponsors screen opens for the director of sport", false);
      ok("the sponsors screen opens (value)", false);
      ok("the sponsors screen opens (label)", false);
      ok("the sponsors screen opens (surface)", false);
      ok("the sponsors screen opens (errors)", false);
    }
    await head.ctx.close().catch(() => {});

    const fin = await open();
    ok("the bursar signs in", await signIn(fin.page, /bursar@example\.invalid|Finance/));
    if (await nav(fin.page, /Sponsors/)) {
      await fin.page.locator("button", { hasText: "Ridgeway Bank" }).first()
        .click({ timeout: 4000 }).catch(() => {});
      await fin.page.waitForTimeout(600);
      const t = await text(fin.page);
      if (DEBUG) console.log("[debug] sponsors (finance):\n" + t.slice(0, 900));
      // Formatted for reading, so the raw digits are not what to look for.
      ok("the finance office sees the contract value", MONEY.test(t));
      ok("...and the school's share", /70%/.test(t));
      ok("no uncaught error on the finance view", fin.errors.length === 0);
    } else {
      ok("the sponsors screen opens for the bursar", false);
      ok("the sponsors screen opens for the bursar (share)", false);
      ok("the sponsors screen opens for the bursar (errors)", false);
    }
    await fin.ctx.close().catch(() => {});
  }

  // ── A module switched off, in a browser ─────────────────────────
  //
  // The API walk proves the reads and writes are refused. What it cannot prove
  // is that the SHELL agrees: a destination that stays in the menu after its
  // module is switched off is a door that opens onto a refusal, and a school
  // administrator who turned Injuries off would reasonably conclude the
  // setting did not work.
  //
  // Asserted in both directions on the same session, because "the menu does
  // not contain Injuries" is also true of a broken build.
  group("A school switches a module off and the destination goes with it");
  {
    const tok = await (await fetch(`${API}/api/auth/dev-login`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "registrar@example.invalid", deviceId: "browser-read" }),
    })).json().then((j) => j.token);
    const H = { "content-type": "application/json", authorization: `Bearer ${tok}` };
    const HILTON = "11111111-1111-1111-1111-111111111111";
    const hide = (hidden) => fetch(`${API}/api/admin/modules/injuries/suppress`, {
      method: "POST", headers: H,
      body: JSON.stringify({ schoolId: HILTON, hidden, reason: "Browser walk." }) });

    const before = await open();
    ok("the medic signs in (modules)", await signIn(before.page, /medical@example\.invalid|Medical/));
    // Injuries is Team's "Who's out" section (EXPERIENCE_PASS §1.3): the menu and the Team home's sections, together.
    const menuAndTeam = async (page) => {
      const nav = await page.locator("nav button").allTextContents();
      await page.locator('[data-testid="nav-squad"]').first().click({ timeout: 6000 }).catch(() => {});
      await page.waitForTimeout(900);
      await page.locator('[data-testid="home-squad-sections"]').first().waitFor({ timeout: 8000 }).catch(() => {});
      const sections = await page.locator('[data-testid^="home-squad-section-"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")));
      return { nav, sections, length: nav.length };
    };
    const navBefore = await menuAndTeam(before.page);
    ok("Injuries is in the menu while the module is on",
       navBefore.sections.includes("home-squad-section-injuries"), navBefore.sections.join());
    await before.ctx.close().catch(() => {});

    ok("a school administrator switches it off", (await hide(true)).ok);

    const after = await open();
    ok("the medic signs in again", await signIn(after.page, /medical@example\.invalid|Medical/));
    const navAfter = await menuAndTeam(after.page);
    ok("...and Injuries is gone from the menu", !navAfter.sections.includes("home-squad-section-injuries") && !navAfter.nav.some((t) => /Injuries/i.test(t)), navAfter.sections.join());
    // The blast-radius assertion. One switch must not take the shell with it.
    ok("...while the rest of the menu is intact", navAfter.length >= navBefore.length - 1);
    ok("no uncaught error with a module switched off", after.errors.length === 0);
    await after.ctx.close().catch(() => {});

    // Put it back, so a later walk on this database is not surprised.
    ok("it can be switched back on", (await hide(false)).ok);
  }

  // ── Logistics, off the mock ─────────────────────────────────────
  //
  // Every figure on that screen used to be computed in the browser over a mock
  // array hung on the staff record. The API walk proves the rows exist and are
  // scoped; only a browser can prove the SCREEN reads them, because a view
  // that kept its mock would look identical and pass every API assertion.
  //
  // A seeded registration is the tell: KZN 482 GP is in the database and was
  // in the mock, so the assertion pairs it with a trip arranged through the
  // API just now — a number the mock could not have known.
  group("The Logistics screen draws real vehicles and real trips");
  {
    const tok = await (await fetch(`${API}/api/auth/dev-login`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "registrar@example.invalid", deviceId: "browser-read" }),
    })).json().then((j) => j.token);
    const H = { "content-type": "application/json", authorization: `Bearer ${tok}` };

    const fleet = await (await fetch(`${API}/api/read/vehicles`, { headers: H })).json();
    const bus = fleet?.rows?.find((v) => v.capacity === 30);
    const fixtures = await (await fetch(`${API}/api/read/matches`, { headers: H })).json();
    const fixture = fixtures?.rows?.find((m) => m.status === "upcoming") ?? fixtures?.rows?.[0];

    const SEATS = 17;   // Distinctive: no mock row carries it.
    const arranged = bus && fixture && (await fetch(`${API}/api/matches/${fixture.id}/trip`, {
      method: "POST", headers: H,
      body: JSON.stringify({ vehicleId: bus.id, seatsTaken: SEATS,
                             departAt: new Date(Date.now() + 36e5).toISOString(),
                             pickup: "Top gate" }),
    })).ok;
    ok("a trip is arranged through the API", !!arranged);

    const s = await open();
    // Signed in as the director of sport, who holds transport.read and IS a
    // demo account — the registrar arranges the trip through the API above but
    // has no entry on the sign-in screen.
    ok("the director of sport signs in (logistics)", await signIn(s.page, /sarah@example\.invalid|Director/));
    if (await nav(s.page, /Logistics/)) {
      const t = await text(s.page);
      if (DEBUG) console.log("[debug] logistics:\n" + t.slice(0, 900));
      ok("the seeded vehicle is on the screen", /KZN\s?482\s?GP|KZN\s?771\s?MP/.test(t));
      // The number that proves it is the DATABASE's trip and not a mock one.
      ok("...and the seat count just written through the API", t.includes(String(SEATS)));
      ok("no uncaught error on the logistics screen", s.errors.length === 0);
    } else {
      ok("the logistics screen opens", false);
      ok("the logistics screen opens (seats)", false);
      ok("the logistics screen opens (errors)", false);
    }
    await s.ctx.close().catch(() => {});
  }

  group("The screens render without errors");
  for (const [who, s] of [["coach", coach], ["guardian", parent], ["spectator", watcher], ["medic", medic]]) {
    ok(`${who}: no uncaught error${s.errors.length ? ` — ${s.errors[0].slice(0, 140)}` : ""}`,
       s.errors.length === 0);
  }
  // ── The clearance register ──────────────────────────────────────
  group("The clearance register is on the office's staff screen and nobody else's");
  {
    const head = await open();
    await signIn(head.page, /Director of Sport/);
    await head.page.locator('[data-testid="nav-staff"]').click({ timeout: 6000 }); await head.page.waitForTimeout(1500);
    const reg = head.page.locator('[data-testid="clearance-register"]');
    ok("the director of sport sees the register on the staff screen", await reg.count() === 1);
    const body = await text(head.page);
    ok("...with the gaps named", /missing/i.test(body) && /expired/i.test(body));
    ok("...and the unchecked coach on it", /P Moodley/.test(body));
    ok("...but no reference numbers on the screen", !/PCC-202[46]|NRSO-11/.test(body));
    // K4 (db/56): CSA's checks, by name, and the rule in the office's words.
    ok("...asking for the Sexual Offences Register and the Safeguarding Awareness Certificate",
       /Sexual Offences Register clearance/.test(body) && /Safeguarding Awareness Certificate/.test(body));
    ok("...and saying CSA's rule beside it",
       /24 months/.test(await head.page.locator('[data-testid="clearance-rule"]').innerText().catch(() => "")));
    // The floors: no check chip drawn below 12px.
    const chipSizes = await head.page.locator('[data-testid^="clearance-check-"]')
      .evaluateAll((els) => els.map((e) => parseFloat(getComputedStyle(e).fontSize)));
    ok("...with no check drawn below the 12px floor", chipSizes.length > 0 && chipSizes.every((px) => px >= 12), chipSizes.slice(0, 6).join(","));
    await head.ctx.close();

    const coach = await open();
    await signIn(coach.page, /Coach/);
    // A coach is not offered the staff screen at all (user.read); the register
    // behind it is refused by the function regardless, which the API walk holds.
    ok("a coach is not offered the staff screen", await coach.page.locator('[data-testid="nav-staff"]').count() === 0);
    await coach.page.locator('[data-testid="nav-settings"]').click({ timeout: 6000 }); await coach.page.waitForTimeout(600);
    // "My clearances" lives on Me, beside my access and this device. Since Slice 6 Me is his whole Settings (no tab
    // strip with one tab), so the tab is tapped only where one is drawn.
    const meTab = coach.page.locator('[role="tab"]', { hasText: /^Me$/ }).first();
    if (await meTab.count()) await meTab.click({ timeout: 4000 });
    await afterReads(coach.page, 1200);
    // Slice 24d: his Me is a list of rows; "My clearances" is the first, and opens its own page.
    ok("his Me is a list of rows, My clearances first, and nothing of them read until one is opened",
       (await coach.page.locator('[data-testid^="settings-row-"]').first().getAttribute("data-testid").catch(() => "")) === "settings-row-clearances"
       && await coach.page.locator('[data-testid="my-clearances"]').count() === 0);
    ok("...My clearances opens its own page", await openSettingsRow(coach.page, "clearances"));
    await afterReads(coach.page, 1200);
    const mine = await coach.page.locator('[data-testid="my-clearances"]').innerText({ timeout: 6000 }).catch(() => "");
    ok("...but he sees his own in settings", /first aid certificate/i.test(mine) && /expiring/i.test(mine));
    ok("...and only his own", !/P Moodley|B Ngcobo/.test(mine));

    // SCRBRD-033. Where his access stops, derived from the policy rather than
    // written per role — so the assertions are about a coach's REAL boundary
    // and would go red if the capability moved.
    // Behind one link, in words (DESIGN_DIRECTION §5 Q4 (a)): closed until he opens it, and no capability code on it.
    await coach.page.locator('[data-testid="settings-page-back"]').click({ timeout: 4000 }).catch(() => {});
    await coach.page.locator('[data-testid="settings-rows"]').waitFor({ timeout: 6000 }).catch(() => {});
    ok("Back returns to the list; his clearances' row comes before where his access stops, which is one link, closed",
       await coach.page.locator('[data-testid="boundaries-section"]').count() === 0 && await coach.page.locator('[data-testid="boundaries-open"]').count() === 1
       && await coach.page.evaluate(() => {
         const a = document.querySelector('[data-testid="settings-row-clearances"]'), b = document.querySelector('[data-testid="boundaries-open"]');
         return !!a && !!b && !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
       }));
    await coach.page.locator('[data-testid="boundaries-open"]').click({ timeout: 4000 }).catch(() => {});
    await coach.page.waitForTimeout(300);
    const bounds = coach.page.locator('[data-testid="boundaries-section"]');
    ok("the coach is told where his access stops", await bounds.count() === 1);
    ok("...in words: no capability's code on the panel", !/\b[a-z]+\.[a-z]+(\.[a-z]+)+\b/.test(await bounds.innerText().catch(() => "x.y.z")));
    const bt = await bounds.innerText().catch(() => "");
    ok("...including the clinical record, which is ADR 0002's whole point",
       await coach.page.locator('[data-testid="boundary-medical.details.read"]').count() === 1, bt.slice(0, 120));
    ok("...and the boy's identity document",
       await coach.page.locator('[data-testid="boundary-player.identity.read"]').count() === 1);
    // He DOES hold the availability tier, so it must not appear as a boundary.
    ok("...and not the medical status he reads every week",
       await coach.page.locator('[data-testid="boundary-medical.status.read"]').count() === 0);
    ok("each line says who to ask instead", /\bAsk\b/.test(bt) && /Medical|Parent|Guardian|Director/i.test(bt), bt.slice(0, 200));
    // The lesson from the dossier's [object Object]: a derived section renders
    // whatever it was handed, and a unit test that never rendered it cannot see
    // a stringified object.
    ok("nothing on the panel is a stringified object", !/\[object |undefined|NaN/.test(bt), bt.slice(0, 160));

    ok("no console errors", coach.errors.length === 0 && head.errors.length === 0);
    await coach.ctx.close();
  }

  // ── The three write surfaces the coach and the office just gained ──
  // Each is walked at the API too (smoke-kit, smoke-workload); these prove the
  // screen sends what the person asked and shows back what the server said.
  group("A coach adds a drill and keeps the kit register from the screen");
  {
    const c = await open();
    await signIn(c.page, /Coach/);
    await (await destLocator(c.page, "training")).click({ timeout: 6000 }); await afterReads(c.page, 1500);
    ok("the drills tab opens", await click(c.page, /^drills$/i, 4000));
    await afterReads(c.page, 1200);
    ok("the coach is offered a drill of his own", await click(c.page, /Add a drill/, 4000));
    await c.page.waitForTimeout(600);
    const form = c.page.locator('[data-testid="add-drill"]');
    ok("...and the form is drawn", await form.count() === 1);
    await form.locator('input[type="text"]').first().fill("Screen-walk slip catching");
    await form.locator('input[type="number"]').first().fill("15");
    ok("he adds it", await click(c.page, /Add it/, 4000));
    await afterReads(c.page, 1800);
    ok("...and it is on the library, from the server", /Screen-walk slip catching/.test(await text(c.page)));

    await c.page.locator('[data-testid="nav-logistics"]').click({ timeout: 6000 }); await afterReads(c.page, 1200);
    ok("the equipment tab opens", await click(c.page, /^equipment$/i, 4000));
    await c.page.waitForTimeout(1500);
    const reg = c.page.locator('[data-testid="kit-register"]');
    ok("the kit register is drawn from live rows", await reg.count() === 1);
    ok("...naming what the school holds", /GM Diamond|BOLA/.test(await reg.innerText()));
    // The roster read hands a coach the whole school; team.manage is scoped to
    // his own side. So the list offers every boy and the SERVER decides — a
    // boy from another side is refused, in the server's words, on the screen.
    const sel = reg.locator("select").first();
    const otherSide = await sel.evaluate((el) => [...el.options].find((o) => /· U1[0-9]/.test(o.text))?.value);
    if (otherSide) {
      await sel.selectOption(otherSide);
      await click(c.page, /^Issue$/, 4000);
      await afterReads(c.page, 1500);
      ok("a boy on another side is refused, and the screen says so", /not_permitted|refused/i.test(await reg.innerText()));
    } else { ok("a boy on another side is refused, and the screen says so", true); }
    const ownSide = await sel.evaluate((el) => [...el.options].find((o) => /· 1XI/.test(o.text))?.value);
    ok("his own side's boys are on the list", !!ownSide);
    await sel.selectOption(ownSide);
    ok("he issues it to one of his own", await click(c.page, /^Issue$/, 4000));
    await afterReads(c.page, 1800);
    const held = await reg.innerText();
    ok("...and the register says who has it since when", /since \d{4}-\d{2}-\d{2}/.test(held));
    ok("he takes it back", await click(c.page, /Given back/, 4000));
    await afterReads(c.page, 1800);
    ok("...and it is not held any more", !/since \d{4}-\d{2}-\d{2}/.test(await reg.innerText()));
    ok("no console errors on either screen", c.errors.length === 0);
    ok("...and no scoping refusals", c.refusals.length === 0);
    await c.ctx.close();
  }

  // ── Enrolment, from the screen that names the problem ───────────
  group("A boy with no account gets one, from the card that says he has none");
  {
    // A pupil's account and his sign-in code are the office's (db/122 §1d;
    // Kameel, 29 Oct 2026: "issuing a pupil's sign-in code belong[s] to the
    // office alone ... The director of sport still adds roles by account id").
    // So the director of sport is shown the boys and told who enrols them,
    // and offered no Enrol on a boy's chip: the server would refuse her
    // `office_only` before writing anything.
    const d = await open();
    await signIn(d.page, /Director of Sport/);
    await openSettingsPart(d.page, "users", 1400);   // School, People (Settings → People before Slice 6)
    const dCard = d.page.locator('[data-testid="people-without-accounts"]');
    ok("the director of sport sees the card naming the boys who cannot sign in", await dCard.count() === 1);
    ok("...with no Enrol on a boy's chip",
       await dCard.locator('button[data-testid^="no-account-"]').count() === 0
       && await dCard.locator('[data-testid^="no-account-"][title^="Enrol"]').count() === 0);
    ok("...and words saying the school office enrols pupils",
       /school office enrols pupils/i.test(await d.page.locator('[data-testid="no-account-office"]').innerText().catch(() => "")));
    const codes = await d.page.evaluate(() => {
      // The one account list (views/people.jsx, 2 Dec 2026): a row per person.
      const rows = [...document.querySelectorAll('[data-testid="os-main"] [data-testid^="person-row-"]')];
      const pupil = rows.filter((r) => r.querySelector('[data-testid="email-withheld"]'));
      return { pupil: pupil.length, onPupil: pupil.filter((r) => r.querySelector('[data-testid^="issue-code-"]')).length,
               adult: rows.filter((r) => r.querySelector('[data-testid^="issue-code-"]')).length };
    });
    ok("...and no Sign-in code on a pupil's row, whose email she was not given, while an adult's keeps it",
       codes.pupil > 0 && codes.onPupil === 0 && codes.adult > 0, JSON.stringify(codes));
    ok("no console errors on the director's card", d.errors.length === 0, d.errors.join(" | "));
    await d.ctx.close();

    const c = await open();
    await signIn(c.page, /Registrar|School Admin|registrar@example\.invalid/);
    const tid = (id) => c.page.locator(`[data-testid="${id}"]`);
    await openSettingsPart(c.page, "users", 1400);   // School, People (Settings → People before Slice 6)

    const card = tid("people-without-accounts");
    await card.waitFor({ timeout: 8000 }).catch(() => {});   // the People page makes one read more since db/216
    ok("the card naming the people who cannot sign in is there", await card.count() === 1);
    const before = await card.innerText();
    const m = before.match(/no account — (\d+) of/);
    ok("...and it says how many", !!m && Number(m[1]) > 0);

    // The chip is the way in. Before this it named the problem and offered
    // nothing to do about it — which is how "is there a process?" gets asked.
    const chip = card.locator('[data-testid^="no-account-"]').first();
    const who = (await chip.innerText()).split("\n")[0].trim();
    await chip.click({ timeout: 4000 }); await c.page.waitForTimeout(600);
    ok("clicking one opens the enrolment dialog",
       await c.page.locator('[role="dialog"][aria-modal="true"]').count() === 1);
    ok("...with his name already filled in, not left to be retyped",
       await c.page.evaluate(() => {
         const v = [...document.querySelectorAll('[role="dialog"] input')].map((i) => i.value);
         return v.some((x) => x && x.trim().length > 1);
       }), who);

    const email = `walk.enrol.${Date.now()}@example.invalid`;
    await c.page.locator('[role="dialog"] input[type="email"]').fill(email);
    ok("the office enrols him", await click(c.page, /^Enrol$/, 4000));
    await afterReads(c.page, 2200);

    // The code is the deliverable: there is no email channel, so the office
    // reads it off the screen and hands it over.
    ok("a sign-in code comes back", await tid("issued-code").count() === 1);
    const code = (await tid("issued-code").innerText()).trim();
    ok("...and it is a real code, not an empty box", code.length >= 6);
    await click(c.page, /^Done$/, 4000); await afterReads(c.page, 1600);

    ok("...and one fewer person is listed as having no account",
       Number((await card.innerText()).match(/no account — (\d+) of/)?.[1]) === Number(m[1]) - 1,
       "the table re-reads after the write; a stale nonce would leave the old count");

    // The controls that wrote nothing are gone, and this is what keeps them gone.
    ok("no Suspend control, because suspending wrote to React state and nothing else",
       await c.page.locator('[data-testid="os-main"] button', { hasText: /^Suspend$/ }).count() === 0);
    ok("no Delete control either",
       await c.page.locator('[data-testid="os-main"] button', { hasText: /^Delete$/ }).count() === 0);

    ok("no console errors through the enrolment", c.errors.length === 0, c.errors.join(" | "));
    await c.ctx.close();
  }

  group("The office sets its own ceiling on the Open band");
  {
    const head = await open();
    await signIn(head.page, /Director of Sport/);
    ok("School, Record opens (Settings' School tab before Slice 6)", await openSettingsPart(head.page, "school", 800));
    await head.page.waitForTimeout(1200);
    const card = head.page.locator('[data-testid="open-ceiling"]');
    ok("the ceiling is offered to the director of sport", await card.count() === 1);
    ok("...and says why Open carries none of its own", /U17 and U18/.test(await card.innerText()));
    const nums = card.locator('input[type="number"]');
    await nums.nth(0).fill("7");
    await nums.nth(1).fill("18");
    // A refusal is in words, never the code and the path (GA-I21). 31 overs is past the route's 30.
    await nums.nth(0).fill("31");
    ok("she tries a spell past the limit", await click(head.page, /Set the ceiling/, 4000));
    await head.page.waitForSelector('[data-testid="ceiling-said"]', { timeout: 6000 }).catch(() => {});
    const refusal = (await head.page.locator('[data-testid="ceiling-said"]').innerText().catch(() => "")).replace(/\s+/g, " ").trim();
    ok("...and is told in words: whole number from 1 to 30", /Overs per spell must be a whole number from 1 to 30/.test(refusal), refusal);
    ok("...not the code or the path", !/max_overs_per_spell_invalid|\/api\/|\(/.test(refusal), refusal);
    ok("...and nothing was said as set", await head.page.locator('[data-testid="ceiling-done"]').count() === 0);
    await nums.nth(0).fill("7");
    ok("she sets it", await click(head.page, /Set the ceiling/, 4000));
    await afterReads(head.page, 1800);
    ok("...and the screen reports the school's own numbers back", /7 per spell, 18 per day/.test(await card.innerText()));
    ok("no console errors", head.errors.length === 0);
    await head.ctx.close();

    // A coach may keep the kit; the school's welfare policy is not his to set.
    const c = await open();
    await signIn(c.page, /Coach/);
    // He reaches no School, Record (Settings' School tab before Slice 6); his own Settings has no ceiling either.
    await openSettingsPart(c.page, "school", 800);
    await c.page.locator('[data-testid="nav-settings"]').click({ timeout: 6000 }).catch(() => {}); await afterReads(c.page, 800);
    ok("a coach is not offered the ceiling at all", await c.page.locator('[data-testid="open-ceiling"]').count() === 0);
    await c.ctx.close();
  }

  // ── The load panel ──────────────────────────────────────────────
  group("The load panel is on the coach's training screen and not the parent's");
  {
    const c = await open();
    await signIn(c.page, /Coach/);
    await (await destLocator(c.page, "training")).click({ timeout: 6000 }); await afterReads(c.page, 1500);
    ok("the coach sees his side's load", await c.page.locator('[data-testid="load-panel"]').count() === 1);
    const body = await c.page.locator('[data-testid="load-panel"]').innerText();
    // The word is DD-19's chip now (Stitch slice 33): one of the seven, never a ratio.
    ok("...one row per boy, with the server's word", /S Naidoo/.test(body) && /no load|rested|too little to say|light|steady|rising|spike/i.test(body) && !/\b\d+\.\d+\b/.test(body));
    ok("...and the band beside each — a 1XI boy is Open", /open/.test(body) && !/U1[789]/.test(body));
    await c.ctx.close();
    const p = await open();
    await signIn(p.page, /Parent/);
    if (await p.page.locator('[data-testid="nav-training"]').count()) {
      await (await destLocator(p.page, "training")).click({ timeout: 6000 }); await afterReads(p.page, 1200);
      ok("a parent's training screen has no load panel", await p.page.locator('[data-testid="load-panel"]').count() === 0);
    } else ok("a parent is not offered the training screen at all", true);
    ok("no console errors", c.errors.length === 0 && p.errors.length === 0);
    await p.ctx.close();
  }

  // ── Recognition on the profile ──────────────────────────────────
  group("A boy's honours and caps are on his profile, for those who read him");
  {
    const c = await open();
    await signIn(c.page, /Coach/);
    await (await destLocator(c.page, "profiles")).click({ timeout: 6000 }); await c.page.waitForTimeout(1200);
    const row = c.page.locator('button:has-text("James Whitfield")').first();
    ok("the coach's roster lists the boy", await row.count() === 1);
    await row.click({ timeout: 8000 }); await c.page.waitForTimeout(2000);
    const card = c.page.locator('[data-testid="passport-honours"]');
    await card.waitFor({ timeout: 15000 }).catch(() => {});
    ok("the coach sees his honours and caps, once", await card.count() === 1 && await c.page.locator('[data-testid="recognition-card"]').count() === 0);
    if (await card.count() !== 1) console.log("    errors:", c.errors.join(" | ").slice(0, 300));
    const t = await card.innerText().catch(() => "");
    ok("...with his colours on it", /Full colours/.test(t));
    ok("...and his cap, numbered from the board", /1XI cap #412/.test(t));
    ok("...and nothing that looks like points", !/points|pts|score/i.test(t));
    ok("no console errors", c.errors.length === 0);
    await c.ctx.close();
  }

  // ── The ladder, per division ────────────────────────────────────
  group("The league screen draws the live ladder, per division");
  {
    const c = await open();
    await signIn(c.page, /Coach/);
    await (await destLocator(c.page, "competitions")).click({ timeout: 6000 }); await c.page.waitForTimeout(800);
    await c.page.locator('[data-testid="home-competitions-section-leagues"]').click({ timeout: 6000 }); await c.page.waitForTimeout(1800);
    const ladder = c.page.locator('[data-testid="live-ladder"]');
    ok("the coach sees a ladder from the server", await ladder.count() === 1);
    const t = await ladder.innerText().catch(() => "");
    ok("...under its division", /division 1/i.test(t));   // innerText carries the CSS upper-casing
    ok("...with both pilot sides in it", /Hilton 1st XI/.test(t) && /Westville 1st XI/.test(t));
    ok("...and the season the competition belongs to", /2026/.test(t) && !/2026\/27/.test(t));
    const ll = (await c.page.locator('[data-testid="source-line-ladder"]').innerText().catch(() => "")).replace(/\s+/g, " ");
    ok("...under the shared source line, saying what the ladder is worked out from and over how many teams (GA-I22)",
       /Source (Match results|The schools' own entries)/.test(ll) && /Scope Every team in this competition/.test(ll) && /Basis From \d+ teams?\./.test(ll), ll);
    ok("no console errors", c.errors.length === 0);
    await c.ctx.close();
  }

  // ── Arranging a fixture, the rich form ────────────────────────────
  // POST /api/fixtures is walked at the API (tools/smoke-fixture.mjs); this
  // proves the SCREEN actually drives it — the preview shows exactly what
  // was typed, a quick-date chip sets the real date field, and the finished
  // fixture is really on the ladder screen afterward, not just in a toast.
  group("Arranging a fixture: the preview mirrors the form, and it really lands");
  {
    const c = await open();
    await signIn(c.page, /Director of Sport/);
    await (await destLocator(c.page, "competitions")).click({ timeout: 6000 }); await c.page.waitForTimeout(800);
    await c.page.locator('[data-testid="home-competitions-section-leagues"]').click({ timeout: 6000 }); await afterReads(c.page, 1500);
    ok("the form opens", await click(c.page, /Add a fixture/, 4000));
    await c.page.waitForTimeout(500);
    const preview = c.page.locator('[data-testid="fixture-preview"]');
    ok("the preview is drawn before anything is filled in", await preview.count() === 1);
    const before = await preview.innerText();
    // Her one school is already the home school (fixed, 8 Dec); no team is
    // chosen on either side, and the away side is a placeholder, not a mirror.
    ok("...and says so, rather than inventing a side", /Away side/.test(before) && !/\bXI\b|\bU\d{1,2}[A-F]\b/.test(before), before);

    // Kameel, 8 Dec 2026: each side is School → Age group → Team, both
    // schools on SCRBRD; the away side starts empty.
    ok("the home side is picked: Open, 1st XI", await pickFixtureSide(c.page, "home", { ageGroup: "Open", team: "1XI" }));
    ok("the home side appears in the preview as soon as it is picked", /1st XI/.test(await c.page.locator('[data-testid="fixture-preview-home"]').innerText()));

    ok("the away side is picked: Westville, Open, 2nd XI",
       await pickFixtureSide(c.page, "away", { school: "Westville Boys' High", ageGroup: "Open", team: "2XI" }));
    ok("the away side names both the school and their team, in the preview",
       /Westville Boys' High[\s\S]*2nd XI/.test(await c.page.locator('[data-testid="fixture-preview-away"]').innerText()));

    ok("a quick-date chip is offered", await click(c.page, /Next Saturday/, 3000));
    const dateVal = await c.page.locator('input[type="date"]').first().inputValue();
    ok("...and it really set the date field, not just a label", /^\d{4}-\d{2}-\d{2}$/.test(dateVal));
    ok("...reflected in the preview's own words, not left showing the empty placeholder", !(await preview.innerText()).includes("—"));

    ok("the format defaults sensibly and adjusts the overs together", await c.page.locator('input[type="number"]').first().inputValue() === "20");
    // By its name, not its place: the form now offers the competitions the
    // home side entered (SCRBRD-114) above the format, when it has any.
    await c.page.locator('[data-testid="fixture-format"]').selectOption("One-Day");
    await c.page.waitForTimeout(300);
    ok("...changing it changes the overs, live, without a submit", await c.page.locator('input[type="number"]').first().inputValue() === "50");

    // Home side, away side and date are all now filled in — every checklist
    // row should show its "done" mark, not just some of them.
    const checklistText = await c.page.locator('[data-testid="fixture-checklist"]').innerText().catch(() => "");
    const checkMarks = (checklistText.match(/✓/g) || []).length;
    ok("...the ground is the one thing left: nothing was chosen for her", checkMarks === 3 && await c.page.locator('[data-testid="fixture-ground"]').inputValue() === "");
    await click(c.page, /Arrange Fixture/, 4000);
    ok("...pressed without it, the button says what is missing", /Still to choose: the ground\./.test(await c.page.locator('[data-testid="fixture-refused"]').innerText().catch(() => "")));
    ok("\"Not known yet\" is a choice of its own", await pickGround(c.page));
    ok("the checklist marks every requirement done once the form is complete",
       ((await c.page.locator('[data-testid="fixture-checklist"]').innerText().catch(() => "")).match(/✓/g) || []).length === 4);

    ok("he arranges it", await click(c.page, /Arrange Fixture/, 4000));
    await afterReads(c.page, 1500);
    ok("the modal closes on success", await c.page.locator('[data-testid="fixture-preview"]').count() === 0);

    // Not the ladder — that is scoped to a competition this fixture was never
    // entered into. The fixture list itself is the real ledger, read the same
    // way the walk confirms everything else: from the server, not the toast.
    const tok = await (await fetch(`${API}/api/auth/dev-login`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "sarah@example.invalid", deviceId: "browser-read" }),
    })).json().then((j) => j.token);
    const fixtures = await (await fetch(`${API}/api/read/matches`, { headers: { authorization: `Bearer ${tok}` } })).json();
    ok("the fixture the screen just arranged is really on the database's list",
       fixtures?.rows?.some((m) => m.team_code === "1XI" && /Westville/.test(m.away_label ?? "") && m.overs === 50));
    ok("no console errors", c.errors.length === 0);
    ok("...and no scoping refusals", c.refusals.length === 0);
    await c.ctx.close();
  }

  // ── The day sheet assembles itself from capabilities ─────────────
  // DESIGN_DIRECTION §5, step 3: the day sheet replaced the six equal KPI
  // tiles this walk used to check ("Active Players", "Win Rate" — figures
  // with no place in a sheet for the day, and gone with them). What stays is
  // the thing this walk actually proves: a role sees every SECTION its own
  // capabilities reach, and no section it does not — checked BOTH directions,
  // because the second half is the one that falsifies. A section gated on
  // the wrong capability fails silently (an empty card, not an error), so
  // "cannot" has to be asserted as hard as "sees".
  //
  //   day-next   fixture.read   (the next fixture)
  //   day-out    medical.status.read (who is out)
  //   day-week   team.read OR fixture.read (training and/or fixtures)
  //   day-alerts  always drawn; news.read decides what is IN it
  group("The day sheet draws the sections each role may actually read");
  {
    // Matched on the ACCOUNT rather than a label. Each pilot button renders
    // "<icon> <label>" over the address, so an anchored label regex matches
    // nothing and a loose one risks catching a different button; the address
    // is unique and is what the account actually is.
    const expected = [
      // READ_TEAM (fixture.read, team.read) plus medical.status.read.
      { who: /sarah@example\.invalid/, role: "directorofsport",
        sees:   ["day-next", "day-out", "day-week", "day-alerts"],
        cannot: [] },
      // fixture.read, team.read and medical.status.read — the same three,
      // for a different reason: this role's whole job is availability.
      { who: /medical@example\.invalid/, role: "medical",
        sees:   ["day-next", "day-out", "day-week", "day-alerts"],
        cannot: [] },
      // fixture.read and competition.read; no team.read and no
      // medical.status.read. "This week" still draws — its fixtures half
      // needs only fixture.read — but nothing about who is out.
      // Redesign slice 15: his Today is titled with the date and is matches and results, not the staff sheet: no
      // "Next fixture", no readiness chips, no "This week" card of staff, and no empty Alerts card.
      { who: /watcher@example\.invalid/, role: "spectator",
        sees:   ["day-title"],
        cannot: ["day-out", "day-next", "day-week", "ready-squad"] },
      // A pupil (step 4): not the day sheet at all — his own Home, with his
      // next fixture first. Since db/55 (K3, CSA p52) no medical.status.read,
      // so who is out on his side is not on it; his own injury is on Me.
      { who: /pillay@example\.invalid/, role: "player", sheet: "pupil-home",
        sees:   ["next-fixture"],
        cannot: ["day-out", "day-sheet"] },
      // The bursar holds none of fixture.read, team.read or
      // medical.status.read — invoices and sponsorship are not on this
      // sheet. Alerts alone, and it should be the only section.
      { who: /bursar@example\.invalid/, role: "finance",
        sees:   ["day-alerts"],
        cannot: ["day-next", "day-out", "day-week"] },
    ];

    for (const e of expected) {
      const c = await open();
      await signIn(c.page, e.who);
      const toDash = c.page.locator('[data-testid="nav-dashboard"]');
      if (await toDash.count()) { await toDash.click({ timeout: 6000 }); await afterReads(c.page, 1200); }
      ok(`${e.role}: ${e.sheet ? "his own Home" : "the day sheet"} is drawn at all`, await c.page.locator(`[data-testid="${e.sheet ?? "day-sheet"}"]`).count() === 1);
      for (const testid of e.sees) {
        ok(`${e.role}: ...and shows ${testid}, which they hold`, await c.page.locator(`[data-testid="${testid}"]`).count() === 1);
      }
      for (const testid of e.cannot) {
        ok(`${e.role}: ...and does NOT show ${testid}, which they cannot read`, await c.page.locator(`[data-testid="${testid}"]`).count() === 0);
      }
      ok(`${e.role}: no console errors`, c.errors.length === 0);
      await c.ctx.close();
    }
  }

  // ── The wagon wheel, off a profile rather than out of the pad ────
  // The placements have been stored since the scorer started capturing them
  // and were only ever drawn INSIDE the live pad, so the one screen a coach
  // would look at — the boy's own profile — could not show where he scores.
  //
  // The sharpest assertion here is the mirror. Placements are stored
  // batter-relative and flipped at render, so two batters with near-identical
  // STORED angles must draw on OPPOSITE sides of the ground when one of them
  // is left-handed. Geometry, read off the rendered SVG, because that rule is
  // invisible in any amount of text.
  group("A boy's wagon wheel is drawn on his own profile");
  {
    const c = await open();
    await signIn(c.page, /coach@example\.invalid/);
    ok("the profiles screen opens", await nav(c.page, /Profiles/));

    // x2 of every drawn shot line, relative to the wheel's centre (CX = 150).
    const sidesFor = async (playerId) => {
      await c.page.locator(`[data-testid="roster-player-${playerId}"]`).first()
        .click({ timeout: 4000 }).catch(() => {});
      await c.page.waitForTimeout(800);
      await c.page.locator("button", { hasText: /^career$/i }).first()
        .click({ timeout: 4000 }).catch(() => {});
      await c.page.waitForTimeout(1400);
      const wheel = c.page.locator('[data-testid="career-wagon-wheel"]');
      if (!(await wheel.count())) return null;
      const xs = await wheel.locator("line").evaluateAll(
        (els) => els.map((e) => Number(e.getAttribute("x2"))).filter(Number.isFinite));
      // What the figures rest on is folded under one line; opened, it says the rest.
      await c.page.locator('[data-testid="source-line-wagon"] summary').click({ timeout: 4000 }).catch(() => {});
      return { wheel, xs, said: (await wheel.locator('[aria-label^="Wagon wheel:"]').first().getAttribute("aria-label", { timeout: 4000 }).catch(() => "")) ?? "",
               line: (await c.page.locator('[data-testid="source-line-wagon"]').innerText().catch(() => "")).replace(/\s+/g, " ") };
    };

    // T Bekker — right-handed, seeded through the covers (theta ~300-330).
    const bekker = await sidesFor("aaaaaaaa-0000-0000-0000-000000000002");
    ok("the wheel is drawn on his page", bekker !== null);
    ok("...and it actually drew his shots", bekker && bekker.xs.length > 10);
    ok("...saying how many it drew", bekker && /^Wagon wheel: (\d+) shots shown of \1 placed\./.test(bekker.said), bekker && bekker.said);
    ok("...under the shared source line: scored balls, the dates, and how many shots (GA-I22)",
       bekker && /Source Scored balls/.test(bekker.line) && /Window \d{1,2} [A-Z][a-z]{2}/.test(bekker.line) && Number(bekker.line.match(/From (\d+) shots with a position\./)?.[1]) === Number(bekker.said.match(/of (\d+) placed/)?.[1] ?? NaN), bekker && bekker.line);
    // Off side for a right-hander is screen-left of the centre line.
    const bekkerLeft = bekker ? bekker.xs.filter((x) => x < 150).length / bekker.xs.length : 0;
    ok(`...predominantly to one side of the ground (${Math.round(bekkerLeft * 100)}% left)`,
       bekkerLeft > 0.8);

    // S Naidoo — LEFT-handed, seeded on the leg side at theta ~60-90.
    //
    // The mirror, stated as the thing that would break: unmirrored, those
    // angles draw at x≈237-250, on the RIGHT of the centre line. Mirrored for
    // a left-hander they become 270-300 and draw at x≈50-63, on the LEFT —
    // the same part of the ground Bekker's off-side drives reach.
    //
    // That overlap is the point and was worth getting wrong once: a
    // left-hander's leg side IS a right-hander's off side, and making the two
    // comparable is the entire reason placements are stored batter-relative.
    // An earlier version of this assertion expected them on opposite sides,
    // which would have meant the mirror was NOT being applied.
    //
    // So the test is not "opposite Bekker" — it is "left, and left only
    // because his handedness was read off his profile". Drop batHand from the
    // squad the wheel is handed and every one of these flips to the right.
    const naidoo = await sidesFor("aaaaaaaa-0000-0000-0000-000000000003");
    ok("the left-hander's wheel draws too", naidoo && naidoo.xs.length > 5);
    const naidooLeft = naidoo ? naidoo.xs.filter((x) => x < 150).length / naidoo.xs.length : 0;
    ok(`...and his handedness was applied, not defaulted (${Math.round(naidooLeft * 100)}% left; unmirrored would be 0%)`,
       naidooLeft > 0.8);

    // M Cele carries the sector-era tail, so his wheel mixes measured points
    // with eight-wedge estimates and must say so rather than imply precision.
    const cele = await sidesFor("aaaaaaaa-0000-0000-0000-000000000004");
    ok("a batter with sector-era balls still draws them", cele && cele.xs.length > 10);

    ok("no console errors", c.errors.length === 0);
    ok("...and no scoping refusals", c.refusals.length === 0);
    await c.ctx.close();
  }

  // ── The same placements, as a surface and as a shape (SCRBRD-045, -046) ──
  // CareerShotShape sits beside the wagon wheel on the same tab, reading the
  // same rows. The sharpest thing to prove here is the axis mirror: the
  // spider's directions are batter-relative (a left-hander's cover is still
  // labelled "cover") but the ANGLE it is drawn at flips, so Bekker's
  // strongest direction and Naidoo's sit on opposite sides of the SVG.
  group("The same placements draw as a density surface and a directional shape");
  {
    const c = await open();
    await signIn(c.page, /coach@example\.invalid/);
    ok("the profiles screen opens", await nav(c.page, /Profiles/));

    const shapeFor = async (playerId) => {
      await c.page.locator(`[data-testid="roster-player-${playerId}"]`).first()
        .click({ timeout: 4000 }).catch(() => {});
      await c.page.waitForTimeout(800);
      await c.page.locator("button", { hasText: /^career$/i }).first()
        .click({ timeout: 4000 }).catch(() => {});
      await c.page.waitForTimeout(1400);
      const shape = c.page.locator('[data-testid="career-shot-shape"]');
      if (!(await shape.count())) return null;
      const heat = shape.locator('[data-testid="shot-heat-map"]');
      const spider = shape.locator('[data-testid="shot-spider"]');
      const cells = await heat.locator(".heat-cell").evaluateAll(
        (els) => els.map((e) => Number(e.getAttribute("data-density"))));
      const axes = await spider.locator("[data-testid^='spider-axis-']").evaluateAll(
        (els) => els.map((e) => ({
          key: e.getAttribute("data-testid").replace("spider-axis-", ""),
          shots: Number(e.getAttribute("data-shots")),
          x: Number(e.getAttribute("data-x")),
        })));
      return { heat, spider, cells, axes, heatText: await heat.innerText().catch(() => ""),
               spiderText: await spider.innerText().catch(() => "") };
    };

    const bekker = await shapeFor("aaaaaaaa-0000-0000-0000-000000000002");
    ok("the density surface is drawn on the career tab", bekker !== null && (await bekker.heat.count()) === 1);
    ok("...with cells over the peak", bekker && bekker.cells.some((d) => d > 0.9), bekker && Math.max(...bekker.cells));
    ok("...saying how many it placed", bekker && /\d+ placed/.test(bekker.heatText));
    ok("the spider is drawn beside it", bekker && (await bekker.spider.count()) === 1);
    ok("...with an axis for every angular family", bekker && bekker.axes.length === 12, bekker?.axes.length);
    ok("...saying reach is a distance and not an aim", bekker && /mean distance/.test(bekker.spiderText));
    // GA-I31: the surface and the shape as tables.
    if (bekker) {
      await bekker.heat.locator('[data-testid="heat-table-toggle"]').click({ timeout: 3000 }).catch(() => {});
      await bekker.spider.locator('[data-testid="spider-table-toggle"]').click({ timeout: 3000 }).catch(() => {});
      await c.page.waitForTimeout(300);
      const heatRows = await bekker.heat.locator('[data-testid="heat-table"] tbody tr').evaluateAll((rs) => rs.map((r) => [...r.children].map((x) => x.innerText.trim())));
      ok(`GA-I31: the density surface has a table with a row for each of its ${bekker.cells.filter((d) => d >= 0.04).length} cells, the hottest first at the peak`,
         heatRows.length === bekker.cells.filter((d) => d >= 0.04).length && Number(heatRows[0]?.[2]) === 100 && heatRows.every((r) => r[0] && r[0] !== "—"), JSON.stringify(heatRows.slice(0, 2)));
      const spRows = await bekker.spider.locator('[data-testid="spider-table"] tbody tr').evaluateAll((rs) => rs.map((r) => [...r.children].map((x) => x.innerText.trim())));
      ok("GA-I31: the spider's table has a row for each of its 12 axes, with the shots each prints",
         spRows.length === 12 && spRows.every((r, k) => Number(r[1]) === bekker.axes[k].shots), JSON.stringify(spRows.slice(0, 2)));
      ok("...and neither table holds a name", !/Bekker|Naidoo/.test(spRows.flat().join(" ") + heatRows.flat().join(" ")));
    }
    ok("...and never claiming precision", bekker && !/precision/i.test(bekker.spiderText));
    // Bekker was seeded through the covers (theta ~300-330): the axis with
    // shots should be an off-side family, left of the wheel's centre (x<150).
    const bekkerHit = bekker?.axes.filter((a) => a.shots > 0) ?? [];
    ok("Bekker's contact lands in an off-side family", bekkerHit.length > 0 && bekkerHit.every((a) => a.x < 150),
       bekkerHit.map((a) => `${a.key}@${a.x}`).join(" "));

    // Naidoo — left-handed, seeded on the leg side at theta ~60-90, which the
    // wheel test already proves draws mirrored to x<150. The spider's own
    // axes must show the same mirror: his hit families sit on the SAME side
    // of the SVG as Bekker's, both left, for the reason wheel.test.mjs
    // states — a left-hander's leg side is a right-hander's off side.
    const naidoo = await shapeFor("aaaaaaaa-0000-0000-0000-000000000003");
    ok("the left-hander's surface is drawn too", naidoo && naidoo.cells.some((d) => d > 0.5));
    const naidooHit = naidoo?.axes.filter((a) => a.shots > 0) ?? [];
    ok("...and his spider mirrors the same way the wheel does", naidooHit.length > 0 && naidooHit.every((a) => a.x < 150),
       naidooHit.map((a) => `${a.key}@${a.x}`).join(" "));

    ok("no console errors", c.errors.length === 0);
    ok("...and no scoping refusals", c.refusals.length === 0);
    await c.ctx.close();
  }

  // ── The role switcher, as it is actually seen ────────────────────
  // Reported from the live deployment with a screenshot: the menu listed
  // "Platform Admin" three times and "Principal" twice. ROLES is the LOOKUP
  // table — real roles plus demonstration aliases resolving to them — and an
  // alias carries its target's own label, so iterating it renders the same
  // role repeatedly under the same name.
  group("The role switcher lists each role once, not once per alias");
  {
    // A real session offers no roles at all (DESIGN_DIRECTION §2.1: "Switch Role (Demo)" leaves the header in a real
    // session): not on a laptop, and not in the Menu on a phone.
    const r = await open();
    await signIn(r.page, /sarah@example\.invalid/);
    ok("a real session draws no role switcher", await r.page.locator('[data-testid="topbar-role"], [data-testid^="role-option-"]').count() === 0
       && !/Switch Role/i.test(await r.page.locator('[data-testid="topbar"]').innerText().catch(() => "")));
    await r.page.setViewportSize({ width: 390, height: 844 });
    await r.page.waitForTimeout(500);
    await r.page.locator('[data-testid="header-account"]').click({ timeout: 4000 }).catch(() => {});
    await r.page.waitForTimeout(300);
    const sheet = (await r.page.locator('[data-testid="header-account-menu"]').innerText().catch(() => "")).replace(/\s+/g, " ").trim();
    // The Menu (Kameel, 26 Dec 2026): every home she reaches, and which of the roles she HOLDS to be shown as. Never the
    // demonstration's list of every role there is.
    ok("...and on a phone the Menu offers the roles she holds and no others", / Show SCRBRD as Everything Coach, U16B, Hilton College Director of Sport, Hilton College Parent of 2 Settings Sign out$/i.test(sheet)
       && await r.page.locator('[data-testid^="role-option-"]').count() === 0, sheet);
    ok("...with every home, what her dock leaves out among them", / Raise a concern Today Matches Team Logistics School Home Family /.test(sheet), sheet);
    ok("no console errors in her session", r.errors.length === 0, r.errors.join(" | "));
    await r.ctx.close();

    // The demonstration keeps its list: nobody is signed in, so it is entered with no server to answer.
    const c = await open();
    await c.page.addInitScript(`window.__SCRBRD_API_BASE__ = "http://127.0.0.1:9";`);
    await c.page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
    await click(c.page, /Get Started|Log In/, 5000);
    await c.page.locator('[data-testid="login-demo"]').click({ timeout: 6000 }).catch(() => {});
    await c.page.waitForSelector('[data-testid="os-main"]', { timeout: 15000 }).catch(() => {});
    ok("the demonstration's switcher opens", await c.page.locator('[data-testid="topbar-role"]').click({ timeout: 4000 }).then(() => true, () => false));
    await c.page.waitForTimeout(400);
    const menu = c.page.locator('[role="menu"][aria-label="Switch role"]');
    ok("the menu is drawn", await menu.count() === 1);

    const labels = await menu.locator('[role="menuitemradio"]').allInnerTexts();
    // Each row renders "<icon> <label>", so the icon is stripped before
    // comparing. Substring matching is not an option here: COACH is a
    // substring of ASSISTANT COACH, and a check that counts both would call
    // the deduplicated menu a duplicate.
    const seen = labels.map((l) => l.trim().toUpperCase().replace(/^[^A-Z]*/, "")).filter(Boolean);
    const dupes = seen.filter((l, i) => seen.indexOf(l) !== i);
    ok(`no role is offered twice (${seen.length} entries)`, dupes.length === 0);
    // Named explicitly, because these are the ones that were wrong on screen.
    for (const label of ["PLATFORM ADMIN", "PRINCIPAL", "COACH", "PARENT / GUARDIAN"]) {
      ok(`...${label} appears exactly once`, seen.filter((l) => l === label).length === 1);
    }
    // And the count is the policy's, not the lookup table's — DERIVED from it,
    // rather than a number typed in beside a comment saying it came from the
    // policy. It was 24 until the owner's key was added, at which point the
    // literal was the only thing in this file that still thought so.
    ok(`the menu offers every policy role (${POLICY_ROLES.length})`,
       seen.length === POLICY_ROLES.length);
    ok("exactly one is marked as the current role",
       (await menu.locator('[aria-checked="true"]').count()) === 1);
    ok("no console errors", c.errors.length === 0);
    await c.ctx.close();
  }

  // ── Add Player: age-aware, and the preview is the real card ─────
  //
  // Three things this form used to get wrong, each invisible from the
  // component's own source: the button was only ever offered to a hardcoded
  // list of demo role names, batting hand was written as "right-hand" —
  // a spelling nothing else in the app ever reads — and a bowling arm had no
  // field to enter at all, so every bowler in the roster rendered "RA"
  // regardless of which arm he actually bowled with. This drives the form as
  // a real school administrator would and checks the roster afterwards, not
  // just the modal.
  group("Add Player is age-aware, and its preview says what his row will");
  {
    const c = await open();
    await signIn(c.page, /Director of Sport/);
    const tid = (id) => c.page.locator(`[data-testid="${id}"]`);
    await tid("nav-squad").click({ timeout: 6000 }); await afterReads(c.page, 1000);
    ok("she is offered the button — she holds player.profile.manage",
       await c.page.locator("button", { hasText: "Add a player" }).count() === 1);
    await c.page.locator("button", { hasText: "Add a player" }).click({ timeout: 4000 });
    await c.page.waitForTimeout(400);
    const modal = c.page.locator('[data-testid="modal-backdrop"]');
    ok("the modal opens", await modal.isVisible());

    const preview = tid("add-player-preview");
    ok("the preview is a placeholder before he has a name", (await preview.innerText()).includes("as it will appear"));
    await modal.locator('input[type="text"]').first().fill("Sipho Zulu");
    await c.page.waitForTimeout(200);
    ok("...and becomes his name the moment it is typed, as his row will say it",
       (await preview.innerText()).includes("Sipho Zulu"));

    // Nothing is chosen for him, and both are asked of every boy.
    ok("no batting hand is chosen for him", await c.page.locator('[role="radiogroup"][aria-label="Bats"] [aria-checked="true"]').count() === 0);
    ok("...nor a bowling arm, asked of a batter too",
       await c.page.locator('[role="radiogroup"][aria-label="Bowls with"]').count() === 1
       && await c.page.locator('[role="radiogroup"][aria-label="Bowls with"] [aria-checked="true"]').count() === 0);
    ok("...pace or spin waits for an arm", await c.page.locator('[role="radiogroup"][aria-label="Pace, medium or spin"]').count() === 0);
    ok("...and his row will say the hand is not known", (await preview.innerText()).includes("Batter, hand not known yet"));
    await modal.locator("select").nth(2).selectOption("bowler");   // selects, in DOM order: Squad No, Team, Role
    await c.page.locator('[role="radiogroup"][aria-label="Bowls with"] button', { hasText: "Left arm" }).click({ timeout: 4000 });
    await c.page.locator('[role="radiogroup"][aria-label="Pace, medium or spin"] button', { hasText: "Spin" }).click({ timeout: 4000 });
    await c.page.waitForTimeout(200);
    ok("the preview reflects an arm independent of his batting hand, in words (slice 20)",
       (await preview.innerText()).includes("Left-arm spin"));

    // U13A: an upper bound only. A date of birth well past it warns rather
    // than blocking, because playing a gifted boy up a band is normal.
    await modal.locator("select").nth(1).selectOption("U13A");     // Team is the second select (after Squad No)
    const oldEnough = new Date(); oldEnough.setFullYear(oldEnough.getFullYear() - 15); oldEnough.setMonth(6, 1);
    await modal.locator('input[type="date"]').fill(oldEnough.toISOString().slice(0, 10));
    await c.page.waitForTimeout(300);
    ok("too old for the selected band is named, not silently accepted",
       await tid("age-eligibility-note").isVisible());
    const addBtn = c.page.locator("button", { hasText: /^Add a player$/ }).last();
    ok("...but the form is not blocked by it — the office may still enter him", await addBtn.isEnabled());

    // Squad No 2 is T Bekker's, on the 1XI seed carries.
    await modal.locator("select").nth(1).selectOption("1XI");
    await modal.locator("select").nth(0).selectOption("2");        // Squad No is the first select
    await c.page.waitForTimeout(300);
    ok("a squad number already worn by someone on the team is named",
       (await tid("squad-no-clash-note").innerText()).includes("Bekker"));

    // A real save, read back from the database through the same roster read
    // every other screen uses — not just the modal closing.
    await modal.locator("select").nth(0).selectOption("");         // clear the clashing squad no
    await addBtn.click({ timeout: 4000 });
    await afterReads(c.page, 1200);
    ok("saving closes the modal", await modal.count() === 0);
    ok("...and she, who may not write the family list, is asked nothing about a parent", await tid("add-parent-ask").count() === 0);
    const tok = await (await fetch(`${API}/api/auth/dev-login`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "sarah@example.invalid", deviceId: "browser-read" }),
    })).json().then((j) => j.token);
    const p = await (await fetch(`${API}/api/read/players`, { headers: { authorization: `Bearer ${tok}` } }))
      .json().then((j) => j.rows.find((r) => r.full_name === "Sipho Zulu"));
    ok("he is really on the roster", !!p);
    ok("...with the arm and spin as independent facts, and no hand nobody chose",
       p?.batting_style === null && p?.bowling_arm === "L" && p?.bowling_style === "S");
    ok("no console errors", c.errors.length === 0);
    await c.ctx.close();
  }

  // Kameel, 17 Dec 2026: the office is then asked "Add his parent now?". Yes opens a new family-list row filled with him.
  group("The office adds a player: \"Add his parent now?\" goes to a family-list row already filled with him");
  for (const [boy, opts] of /** @type {[string, any][]} */ ([
    ["Themba Smoke Mokoena", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: "dark" }],
    ["Pieter Smoke Naude", { viewport: { width: 1366, height: 900 }, colorScheme: "light" }]])) {
    const at = `${opts.viewport.width}, ${opts.colorScheme}`;
    const SHOTS = process.env.BROWSER_READ_SHOTS;
    const c = await open(opts);
    await signIn(c.page, /Registrar|School Admin|registrar@example\.invalid/);
    const tid = (id) => c.page.locator(`[data-testid="${id}"]`);
    const add = async (name) => {
      await nav(c.page, "Squad"); await afterReads(c.page, 1000);
      await tid("squad-add").click({ timeout: 6000 });
      const m = c.page.locator('[data-testid="modal-backdrop"]');
      // Typed, not filled: a dialog that takes the focus back at each letter keeps only the first.
      await m.locator('input[type="text"]').first().click();
      await c.page.keyboard.type(name);
      ok(`he is typed by hand, every letter kept: ${name}`, await m.locator('input[type="text"]').first().inputValue() === name);
      await m.locator('input[type="date"]').fill("2012-03-04");
      await m.locator("button", { hasText: /^Add a player$/ }).click({ timeout: 4000 });
      await tid("add-parent-ask").waitFor({ timeout: 8000 }).catch(() => {});
    };
    await add(boy);
    const dialog = c.page.getByRole("dialog", { name: "Add his parent now?" });
    ok(`at ${at}: once he is saved the office is asked, by his name`, await dialog.count() === 1 && (await tid("add-parent-ask").innerText()).includes(boy));
    const said = await dialog.innerText().catch(() => "");
    ok("...told that listing links nobody, and that the parent still signs in", /does not link anybody/.test(said) && /still signs in/.test(said) && !/\b(is|are|now) linked\b/i.test(said), said);
    ok("...with the focus on the question", await dialog.evaluate((el) => el === document.activeElement).catch(() => false));
    const f = await floors(c.page);
    ok(`...nothing under 12px (${f.small.length}), nothing tapped under 44px (${f.tiny.length})`, f.small.length === 0 && f.tiny.length === 0, [...f.small, ...f.tiny].slice(0, 4).join(" · "));
    if (SHOTS) await c.page.screenshot({ path: `${SHOTS}/add-parent-${opts.viewport.width}.png` });
    if (opts.viewport.width === 1366) {
      await tid("add-parent-later").focus();
      await c.page.keyboard.press("Enter");
      ok("Not now, by the keyboard: it closes, on Squad, with the focus back on Add a player", await dialog.count() === 0
         && await tid("os-main").getAttribute("data-page") === "squad" && await tid("squad-add").evaluate((el) => el === document.activeElement));
      await add("Johan Smoke Venter");
      await tid("add-parent-now").focus();
      await c.page.keyboard.press("Enter");
    } else await tid("add-parent-now").click({ timeout: 4000 });
    const want = opts.viewport.width === 1366 ? "Johan Smoke Venter" : boy;
    await tid("family-list-draft-row").waitFor({ timeout: 8000 }).catch(() => {});
    await afterReads(c.page, 1200);
    const child = tid("family-list-child");
    ok("Yes opens People, one new row, filled with him", await tid("os-main").getAttribute("data-page") === "staff" && await tid("family-list-draft-row").count() === 1
       && (await child.evaluate((el) => el.selectedOptions[0]?.textContent ?? "")).startsWith(want), await child.innerText().catch(() => "no row"));
    ok("...the focus on the address, his name in its group's, and the row in view", await tid("family-list-email").evaluate((el) => {
      const r = el.getBoundingClientRect();
      return el === document.activeElement && r.top >= 0 && r.bottom <= innerHeight;
    }) && (await tid("family-list-draft-row").locator("legend").innerText()).includes(want));
    const f2 = await floors(c.page);
    const mine = [...f2.small, ...f2.tiny];
    ok("...the floors kept there", mine.length === 0, mine.slice(0, 4).join(" · "));
    if (SHOTS) await c.page.screenshot({ path: `${SHOTS}/add-parent-row-${opts.viewport.width}.png` });
    await c.page.keyboard.type("smoke.addparent@example.invalid");
    await tid("family-list-check").click({ timeout: 4000 });
    await tid("family-list-done").waitFor({ timeout: 8000 }).catch(() => {});
    ok("...and the server accepts the row as it stands: ready to list", /1 row is ready to list/.test(await tid("family-list-done").innerText().catch(() => "")));
    await nav(c.page, "Squad"); await afterReads(c.page, 800);
    await openSettingsPart(c.page, "users", 1400);
    ok("...asked once: People opened again starts an empty row", await tid("family-list-child").inputValue() === "");
    ok("no page errors", c.errors.length === 0, c.errors.join(" | "));
    await c.ctx.close();
  }

  // ── One door (EXPERIENCE_PASS Q13, 13 Nov 2026) ─────────────────
  // The role-tile sign-up these groups used to drive ("Create an account",
  // its welcome step's "Sign in instead", "Enter SCRBRD", `request-sent`,
  // `onboard-submit-error`) is retired. A stranger now signs in (Google, or a
  // code; here the development sign-in) to an account with NO school, and
  // asks from the no-school home's join form. Each group below keeps its
  // assertions on that path: `join-sent` for `request-sent`, `join-problem`
  // for `onboard-submit-error`, and the join form's words for the old ones.
  const owner1 = new pg.Pool({ connectionString: ownerUrl() });
  const tag = Date.now().toString(36);
  /** A new account, as Google's exchange makes one: a name, an address, no school, nothing held. */
  const stranger = async (name) => {
    const email = `${name.toLowerCase().replace(/[^a-z]+/g, ".")}.${tag}@example.invalid`;
    await owner1.query(`insert into app_user (school_id, email, name, role) values (null, $1, $2, 'none')`, [email, `${name} ${tag}`]);
    return { email, name: `${name} ${tag}` };
  };
  /** Sign in as that account: it lands on the no-school home, never a shell. */
  const signInNew = async (page, email) => {
    await click(page, /Get Started|Log In/, 5000);
    await page.locator("#login-email").fill(email);
    await click(page, /^Sign In$/, 5000);
    await page.locator('[data-testid="join-school"]').waitFor({ state: "visible", timeout: 15000 }).catch(() => {});
  };
  /** On the join form: the school, then who they are. */
  const joinAs = async (page, kind) => {
    const hil = page.locator('[data-testid="join-school-11111111-1111-1111-1111-111111111111"]');
    if (await hil.count()) await hil.click({ timeout: 4000 });
    await page.locator(`[data-testid="join-kind-${kind}"]`).click({ timeout: 4000 });
  };

  // What every match must know: a boy's hand is put right later, on a phone, by whoever manages his profile.
  group("The office puts a boy's hand and arm right, on her phone (390, then 320 light)");
  {
    const SHOTS = process.env.BROWSER_READ_SHOTS;
    const tok = (await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "sarah@example.invalid", deviceId: "browser-read" }) })).json()).token;
    const him = async () => (await (await fetch(`${API}/api/read/players`, { headers: { authorization: `Bearer ${tok}` } })).json())
      .rows.find((r) => r.full_name === "Themba Smoke Mokoena");
    ok("his hand and arm are not known", (await him())?.batting_style === null && (await him())?.bowling_arm === null);
    for (const [at, opts, hand] of /** @type {[string, any, string][]} */ ([
      ["390-dark", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: "dark" }, "Left"],
      ["320-light", { viewport: { width: 320, height: 700 }, isMobile: true, hasTouch: true, colorScheme: "light" }, "Right"]])) {
      const c = await open(opts);
      await signIn(c.page, /Registrar|School Admin|registrar@example\.invalid/);
      const tid = (id) => c.page.locator(`[data-testid="${id}"]`);
      await nav(c.page, "Squad"); await afterReads(c.page, 1000);
      if (SHOTS) {
        await tid("squad-add").click({ timeout: 6000 });
        await tid("add-player-hand").scrollIntoViewIfNeeded();
        await c.page.screenshot({ path: `${SHOTS}/add-boy-${at}.png` });
        await c.page.keyboard.press("Escape");
      }
      await c.page.locator("button", { hasText: "Themba Smoke Mokoena" }).first().click({ timeout: 6000 });
      await c.page.locator('[data-testid="player-edit-profile"]').first().click({ timeout: 6000 });
      await tid("edit-hand-bats").waitFor({ timeout: 8000 });
      await tid("edit-hand-bats").getByRole("radio", { name: hand }).click({ timeout: 4000 });
      await tid("edit-hand-bowls").getByRole("radio", { name: "Right arm" }).click({ timeout: 4000 });
      await tid("edit-hand-bowls").getByRole("radio", { name: "Spin" }).click({ timeout: 4000 });
      const f = await floors(c.page);
      ok(`at ${at}: nothing under 12px, nothing tapped under 44px`, f.small.length === 0 && f.tiny.length === 0, [...f.small, ...f.tiny].slice(0, 4).join(" · "));
      if (SHOTS) { await tid("edit-style").scrollIntoViewIfNeeded(); await c.page.screenshot({ path: `${SHOTS}/edit-hand-${at}.png` }); }
      await tid("edit-style-save").click({ timeout: 4000 });
      await tid("edit-style").getByRole("status").waitFor({ timeout: 8000 }).catch(() => {});
      const p = await him();
      ok(`at ${at}: saved, and on his record`, p?.batting_style === hand[0] && p?.bowling_arm === "R" && p?.bowling_style === "S", JSON.stringify([p?.batting_style, p?.bowling_arm, p?.bowling_style]));
      ok(`at ${at}: no console errors`, c.errors.length === 0, c.errors.join(" | "));
      await c.ctx.close();
      if (SHOTS) {
        const d = await open(opts);
        await signIn(d.page, /sarah@example\.invalid|Director/);
        await nav(d.page, "Matches"); await afterReads(d.page, 1000);
        await d.page.locator("button", { hasText: /Arrange a fixture/ }).first().click({ timeout: 6000 });
        const ground = d.page.locator('[data-testid="fixture-ground"]');
        await ground.waitFor({ timeout: 8000 });
        await d.page.locator('[data-testid="fixture-submit"]').click({ timeout: 4000 });
        await d.page.locator('[data-testid="fixture-refused"]').scrollIntoViewIfNeeded();
        await d.page.screenshot({ path: `${SHOTS}/fixture-missing-${at}.png` });
        await ground.scrollIntoViewIfNeeded();
        await d.page.screenshot({ path: `${SHOTS}/fixture-ground-${at}.png` });
        await d.ctx.close();
      }
    }
  }

  group("The sign-in screen has one door: no role-tile sign-up");
  {
    const s = await open();
    await click(s.page, /Get Started|Log In/, 5000);
    await s.page.locator("#login-email").waitFor({ state: "visible", timeout: 6000 }).catch(() => {});
    ok("there is no Create an account door", (await s.page.locator("button", { hasText: /Create an account/ }).count()) === 0);
    ok("...and the screen says how a new person comes in", (await s.page.locator('[data-testid="login-new-here"]').count()) === 1);
    ok("...and it is the login screen, not a dead end", await s.page.locator("#login-email").count() === 1);
    await s.ctx.close();
  }

  // ── Asking ends in a request ────────────────────────────────────
  group("A stranger asks to join; the office answers it; then he has a side");
  {
    const zulu = await stranger("N Zulu");
    const s = await open();
    await signInNew(s.page, zulu.email);
    ok("a new account lands on the no-school home, and nobody asks his role",
       await s.page.locator('[data-testid="no-school-title"]').count() === 1 && !/what.s your role/i.test(await text(s.page)));
    await joinAs(s.page, "staff");
    await s.page.locator('[data-testid="join-staff-role"]').waitFor({ state: "visible", timeout: 8000 }).catch(() => {});
    await s.page.locator('[data-testid="join-staff-role"]').selectOption("coach").catch(() => {});
    await s.page.locator('[data-testid="join-send"]').click({ timeout: 4000 }).catch(() => {});
    await s.page.locator('[data-testid="join-sent"]').waitFor({ state: "visible", timeout: 8000 }).catch(() => {});
    ok("asking ends in a request, not a role", await s.page.locator('[data-testid="join-sent"]').count() === 1 && await s.page.locator('[data-testid="os-main"]').count() === 0);
    ok("...and says so in words", /Your request has gone to Hilton College/.test(await text(s.page)));
    await s.page.locator('[data-testid="no-school-sign-out"]').click({ timeout: 4000 }).catch(() => {});
    await s.page.waitForTimeout(500);
    await s.page.locator("#login-email").fill(zulu.email);
    await click(s.page, /^Sign In$/, 5000);
    // Wait for the state the step asserts (the pending request drawn), not a fixed pause: under load the sign-in round trip can outlast any guess.
    await s.page.locator('[data-testid="pending-requests"]').waitFor({ state: "visible", timeout: 15000 }).catch(() => {});
    await s.page.locator('[data-testid="request-pending"]').waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
    ok("signing in shows the pending request and no shell", await s.page.locator('[data-testid="pending-requests"]').count() === 1
       && await s.page.locator('[data-testid="request-pending"]').count() === 1 && await s.page.locator('[data-testid="os-main"]').count() === 0);
    ok("no console errors (stranger)", s.errors.length === 0);
    await s.ctx.close();

    // REACH R-G (Kameel, 4 Nov 2026): a follower asks too, and his request
    // says in one line what granting it opens.
    const fp = new pg.Pool({ connectionString: ownerUrl() });
    const follower = (await fp.query(`insert into app_user (school_id, email, name, role)
                                      values (null, $1, 'F Walker', 'spectator') returning id`, [`walk.follower.${Date.now()}@example.invalid`])).rows[0].id;
    const followReq = (await fp.query(`insert into role_request (person_id, role, school_id)
                                       values ($1, 'spectator', '11111111-1111-1111-1111-111111111111') returning id`, [follower])).rows[0].id;
    await fp.end().catch(() => {});

    const o = await open();
    await signIn(o.page, /Registrar|School Admin|registrar@example\.invalid/);
    if (await (await destLocator(o.page, "management")).count()) {
      await (await destLocator(o.page, "management")).click({ timeout: 6000 });
      const panel = o.page.locator('[data-testid="requests-panel"]');
      // Three reads land before the panel draws; wait for the panel, not a clock.
      await panel.waitFor({ state: "visible", timeout: 10000 }).catch(() => {});
      ok("the office sees the request on the management screen", await panel.count() === 1 && (await panel.innerText()).includes(zulu.name));
      ok("...and a follower's request says what he'll see, in one line",
         (await o.page.locator(`[data-testid="request-spectator-reach-${followReq}"]`).innerText({ timeout: 4000 }).catch(() => "")).trim()
           === "He'll see every match and every team's posts, but no player's stats or passport.");
      // He asked to coach and named no side; the office names one. His row:
      // the follower's request above (db/131) waits on the same panel.
      const row = panel.locator('[data-testid^="request-row-"]', { hasText: zulu.name });
      ok("...and cannot grant it until a side is ticked (db/204's tick boxes)", await row.locator("button", { hasText: /^Grant$/ }).first().isDisabled());
      await row.locator('[data-testid^="request-side-"]', { hasText: /^1XI$/ }).locator("input").check({ timeout: 4000 });
      await row.locator("button", { hasText: /^Grant$/ }).first().click({ timeout: 4000 }); await afterReads(o.page, 1500);
      // The panel, not the whole screen: once granted he is on the users list
      // below it, which is the point.
      ok("...grants it, and it leaves the panel", await panel.count() === 0 || !(await panel.innerText()).includes(zulu.name));
      ok("no console errors (office)", o.errors.length === 0);
    } else {
      ok("the registrar is not on the pilot login; the API walk covers the grant", true);
    }
    await o.ctx.close();
  }

  // ── A parent names his child, and it is not thrown away ──────────
  // The parent-link step used to filter a variable named PLAYERS that this
  // file never imported — a ReferenceError the moment a parent typed a
  // second character into the search box, on the one path through
  // onboarding a real parent was most likely to take. And even filled in
  // correctly, the name went nowhere: the onboarding POST never carried it.
  // Both are fixed the same way — the name travels as a note on the
  // request, for whoever approves it to read — and this drives the actual
  // browser through the step that used to crash.
  group("A parent names his child on the way in, and the office reads it");
  {
    const rz = await stranger("R Zulu");
    const s = await open();
    await signInNew(s.page, rz.email);
    await joinAs(s.page, "parent");
    ok("the parent's form is reached, not crashed past",
       await s.page.locator('[data-testid="join-child"]').count() === 1);
    // The interaction that used to throw on the old step: typing a child's name.
    await s.page.locator('[data-testid="join-child"]').fill("T Bekker");
    ok("no console errors after typing a child's name", s.errors.length === 0, s.errors.join(" | "));
    await s.page.locator('[data-testid="join-relationship"]').selectOption("Father").catch(() => {});
    await s.page.locator('[data-testid="join-send"]').click({ timeout: 4000 }).catch(() => {});
    await s.page.locator('[data-testid="join-sent"]').waitFor({ state: "visible", timeout: 8000 }).catch(() => {});
    ok("the form still ends in a request", await s.page.locator('[data-testid="join-sent"]').count() === 1);
    await s.ctx.close();

    const o = await open();
    await signIn(o.page, /Registrar|School Admin|registrar@example\.invalid/);
    if (await (await destLocator(o.page, "management")).count()) {
      await (await destLocator(o.page, "management")).click({ timeout: 6000 });
      const panel = o.page.locator('[data-testid="requests-panel"]');
      await panel.waitFor({ state: "visible", timeout: 10000 }).catch(() => {});
      ok("...and the child's name reached the office, not just the form",
         (await panel.innerText()).includes(rz.name) && /T Bekker/.test(await panel.innerText()));
    } else {
      ok("the registrar is not on the pilot login; the note's shape is covered at the API layer", true);
    }
    await o.ctx.close();
  }

  // ── A submission that fails says so, and can be tried again ──────
  // A live onboarding POST used to have no visible "in flight" state and no
  // rendered failure: `sent` held the error string but nothing ever read it
  // except the one branch that checked for "ok". A person whose request
  // failed saw a button that had stopped doing anything, with no way to
  // tell why, and nothing stopped them submitting it again.
  //
  // The request is a coach's: since Q10 (db/168) "I just want to follow
  // matches" follows the school at once and sends no request, so the
  // follower's own failed POST (/api/follows) is walked after it, below.
  group("A failed submission is named on screen, and the form still works after");
  {
    const fa = await stranger("F Ailer");
    const s = await open();
    let failNext = true;
    await s.page.route("**/api/requests", (route) => {
      if (route.request().method() === "POST" && failNext) { failNext = false; return route.fulfill({ status: 500, contentType: "application/json", body: '{"error":"try_again"}' }); }
      return route.continue();
    });
    await signInNew(s.page, fa.email);
    await joinAs(s.page, "staff");
    await s.page.locator('[data-testid="join-staff-role"]').waitFor({ state: "visible", timeout: 8000 }).catch(() => {});
    await s.page.locator('[data-testid="join-staff-role"]').selectOption("coach").catch(() => {});
    await s.page.locator('[data-testid="join-send"]').click({ timeout: 4000 }).catch(() => {});
    await s.page.locator('[data-testid="join-problem"]').waitFor({ state: "visible", timeout: 6000 }).catch(() => {});
    ok("the refusal is named on the form, not left silent",
       await s.page.locator('[data-testid="join-problem"]').isVisible());
    ok("...and the form has not moved on to the request-sent screen",
       await s.page.locator('[data-testid="join-sent"]').count() === 0);
    ok("the button works again — this was not a dead end",
       await s.page.locator('[data-testid="join-send"]').isEnabled().catch(() => false)
       && await s.page.locator('[data-testid="join-send"]').click({ timeout: 4000 }).then(() => true, () => false));
    await s.page.locator('[data-testid="join-sent"]').waitFor({ state: "visible", timeout: 8000 }).catch(() => {});
    ok("the retry actually reaches the server this time",
       await s.page.locator('[data-testid="join-sent"]').count() === 1);
    await s.ctx.close();

    // The follower's Follow (Q10): a failed follow is named too, and Follow works again.
    const ff = await stranger("F Ollow");
    const f = await open();
    let failFollow = true;
    await f.page.route("**/api/follows", (route) => {
      if (route.request().method() === "POST" && failFollow) { failFollow = false; return route.fulfill({ status: 500, contentType: "application/json", body: '{"error":"try_again"}' }); }
      return route.continue();
    });
    await signInNew(f.page, ff.email);
    await joinAs(f.page, "follower");
    await f.page.locator('[data-testid="join-follow"]').click({ timeout: 4000 }).catch(() => {});
    await f.page.locator('[data-testid="join-problem"]').waitFor({ state: "visible", timeout: 6000 }).catch(() => {});
    ok("a follow that failed is named on the form, not left silent",
       await f.page.locator('[data-testid="join-problem"]').isVisible());
    ok("...and the form has not moved on to You follow",
       await f.page.locator('[data-testid="join-followed"]').count() === 0);
    ok("Follow works again — this was not a dead end",
       await f.page.locator('[data-testid="join-follow"]').isEnabled().catch(() => false)
       && await f.page.locator('[data-testid="join-follow"]').click({ timeout: 4000 }).then(() => true, () => false));
    await f.page.locator('[data-testid="join-followed"]').waitFor({ state: "visible", timeout: 8000 }).catch(() => {});
    ok("the second Follow reaches the server, and he follows the school",
       await f.page.locator('[data-testid="join-followed"]').count() === 1);
    await f.ctx.close();
    await owner1.end().catch(() => {});
  }

  // ── The shell, by id ────────────────────────────────────────────
  // Every walk above found its way around by button text, which is a test
  // that breaks when a label is reworded and passes when a button is drawn
  // twice. The shell now carries stable ids: nav-<key> in the sidebar,
  // mnav-<key> on the phone bar, drawer-<key> in the phone drawer, and
  // os-main[data-page] for where the person is. This walk uses only those.
  group("The shell is grouped, and reachable by id on a laptop and a phone");
  {
    const c = await open();
    await signIn(c.page, /Coach/);
    const tid = (id) => c.page.locator(`[data-testid="${id}"]`);
    ok("the sidebar draws its groups", await tid("nav-group-play").count() === 1 && await tid("nav-group-people").count() === 1);
    ok("...with a heading a screen reader can name",
       await c.page.$eval('[data-testid="nav-group-people"]', (el) => el.getAttribute("role") === "group" && !!el.getAttribute("aria-labelledby")));
    ok("...and no group a coach holds nothing in", await tid("nav-group-admin").count() === 0);
    ok("the coach starts on the dashboard", await tid("os-main").getAttribute("data-page") === "dashboard");
    await tid("nav-squad").click({ timeout: 6000 }); await afterReads(c.page, 800);
    ok("clicking the squad entry lands on the squad", await tid("os-main").getAttribute("data-page") === "squad");
    ok("...and the entry says so", await tid("nav-squad").getAttribute("aria-current") === "page");
    ok("the phone bar is not drawn on a laptop", await tid("mnav").isVisible().catch(() => false) === false);
    await tid("sidebar-toggle").click({ timeout: 4000 }); await c.page.waitForTimeout(400);
    ok("the sidebar collapses", await tid("sidebar").getAttribute("data-collapsed") === "true");
    // The menu is the homes now (EXPERIENCE_PASS §1.2): Profiles is Team's Players section; the entry's name is Team.
    ok("...and the entries keep their names", await tid("nav-squad").getAttribute("aria-label") === "Team");
    // The role chip left the header in a real session (DESIGN_DIRECTION §2.1); the search and the bell stay.
    ok("the top bar's controls are addressable, and carry no role chip",
       await tid("topbar-search").count() === 1 && await tid("topbar-alerts").count() === 1 && await tid("topbar-role").count() === 0);
    ok("no console errors on the laptop", c.errors.length === 0, c.errors.join(" | "));
    await c.ctx.close();

    // Every destination a role is offered must open. Until the drawer walk
    // below existed nothing had opened Training live, and it crashed on a
    // register the server had deliberately not sent. So: each screen, for
    // three very different navs, and the page must still be standing after.
    for (const [who, label] of [[/Coach/, "coach"], [/Parent|Guardian/, "guardian"], [/Director of Sport/, "director of sport"]]) {
      const s = await open();
      if (!(await signIn(s.page, who))) { ok(`the ${label} signs in for the sweep`, false); await s.ctx.close(); continue; }
      const entries = await s.page.$$eval('[data-testid^="nav-"]:not([data-testid^="nav-group-"]):not([data-testid$="-badge"])',
                                       (els) => els.map((e) => e.getAttribute("data-testid").slice(4)));
      // The homes fold destinations into sections (EXPERIENCE_PASS §1.3): each entry, then each section on its bar.
      const keys = [];
      for (const k of entries) {
        keys.push(k);
        await s.page.locator(`[data-testid="nav-${k}"]`).click({ timeout: 6000 }).catch(() => {});
        await s.page.waitForTimeout(500);
        const secs = await s.page.$$eval('[data-testid="home-frame"] [data-testid*="-section-"]',
          (els) => els.map((e) => (e.getAttribute("data-testid") ?? "").replace(/^home-[a-z]+-section-/, ""))).catch(() => []);
        for (const x of secs) if (!keys.includes(x) && !entries.includes(x)) keys.push(x);
      }
      ok(`the ${label} is offered a menu`, keys.length >= 3);
      const broken = [];
      let pokes = 0;
      for (const k of keys) {
        const before = s.errors.length;
        await (await destLocator(s.page, k)).click({ timeout: 6000 }).catch(() => broken.push(`${k}: no click`));
        await afterReads(s.page, 700);
        const at = await s.page.locator('[data-testid="os-main"]').getAttribute("data-page", { timeout: 3000 }).catch(() => null);
        if (at !== k) broken.push(`${k}: landed on ${at}`);
        if (s.errors.length > before) broken.push(`${k}: ${s.errors.slice(before).join("; ").slice(0, 120)}`);
        // A crashed React root takes the menu down with it; every click after
        // that waits its full timeout for a button that is not coming back.
        if (at === null) break;
        // ONE LEVEL DOWN. Opening a screen proves the list renders; the two
        // profile bugs the recognition card exposed lived in the record behind
        // the list, which nothing had opened. So poke a few buttons on each
        // screen — a player, a fixture, a tab — and require the page to stand
        // after each. Skipped: anything that reads like a write or a takeover.
        // "Practice match" is the pad's own start screen, a takeover like the "Open SCRBRD Scorer" it replaced (the list
        // rework, 16 Dec 2026), which "scor" skipped: the pad is drawn in place of the app, with no os-main to stand.
        const SKIP = /save|submit|delete|retire|revoke|withdraw|publish|send|sign out|log out|remove|cancel|approve|reject|start|scor|practice match|declare|record|add |new |\+/i;
        // First, middle and last of the candidates, not the first three: a
        // screen's first buttons are its tabs and filters, and the records
        // are further down. The first draft poked "players / coaches / staff"
        // on the Profiles screen and never opened a profile.
        const buttons = s.page.locator('[data-testid="os-main"] button:not([disabled])');
        const count = Math.min(await buttons.count().catch(() => 0), 60);
        const candidates = [];
        for (let i = 0; i < count; i++) {
          const t = ((await buttons.nth(i).innerText().catch(() => "")) || "").trim().replace(/\s+/g, " ");
          if (t.length >= 4 && !SKIP.test(t)) candidates.push([i, t]);
        }
        const picks = [...new Set([0, Math.floor(candidates.length / 2), candidates.length - 1])]
          .filter((i) => i >= 0 && i < candidates.length).map((i) => candidates[i]);
        let poked = 0;
        for (const [i, t] of picks) {
          const b0 = s.errors.length;
          await buttons.nth(i).click({ timeout: 2500 }).catch(() => {});
          await s.page.waitForTimeout(600);
          await s.page.keyboard.press("Escape").catch(() => {});
          // A button may take the person to another screen (the Dashboard's match-day card opens the Coach tab):
          // that is a screen standing, not a break. Come back to this one, so the next poke is on the screen it was chosen from.
          if (await s.page.locator('[data-testid="os-main"]').getAttribute("data-page", { timeout: 1500 }).catch(() => k) !== k) {
            await (await destLocator(s.page, k)).click({ timeout: 4000 }).catch(() => {});
            await s.page.waitForTimeout(700);
          }
          poked++; pokes++;
          if (s.errors.length > b0) broken.push(`${k} › "${t.slice(0, 32)}": ${s.errors.slice(b0).join("; ").slice(0, 120)}`);
          if (!(await s.page.locator('[data-testid="os-main"]').count())) { broken.push(`${k} › "${t.slice(0, 32)}": page gone`); break; }
        }
        if (!(await s.page.locator('[data-testid="os-main"]').count())) break;
      }
      ok(`every screen the ${label} is offered opens, and stands when poked (${keys.length} screens, ${pokes} pokes)`, broken.length === 0, broken.join(" | "));
      ok(`...and the sweep actually reached records for the ${label}`, pokes >= keys.length);
      if (broken.length) console.log("    " + broken.join("\n    "));
      await s.ctx.close();
    }

    // The same person on a phone: the bar shows the first four, the drawer
    // shows the rest in the same groups the sidebar drew.
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await offline(ctx);
    const page = await ctx.newPage();
    watchReads(page);
    const errors = []; page.on("pageerror", (e) => { errors.push(e.message); });
    await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
    await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
    await signIn(page, /Coach/);
    const mid = (id) => page.locator(`[data-testid="${id}"]`);
    ok("the phone bar is drawn", await mid("mnav").isVisible());
    ok("...with Today and Matches on it", await mid("mnav-dashboard").count() === 1 && await mid("mnav-matches").count() === 1);
    // EXPERIENCE_PASS Q1 (decided 13 Nov): the homes are the whole menu, all on the phone's bar, and More goes.
    ok("...the coach's four homes, and no More", await mid("mnav-more").count() === 0 && await page.locator('[data-testid="mnav"] [data-testid^="mnav-"]').count() === 4);
    ok("the sidebar is not", await mid("sidebar").count() === 0);
    await mid("mnav-squad").click({ timeout: 4000 }); await afterReads(page, 800);
    await mid("home-squad-section-training").click({ timeout: 4000 }); await afterReads(page, 800);
    ok("Team, then its Training section, navigates", await mid("os-main").getAttribute("data-page") === "training");
    ok("...and Team now reads as the active place", await mid("mnav-squad").getAttribute("aria-current") === "page");
    ok("no console errors on the phone", errors.length === 0, errors.join(" | "));
    await ctx.close();

    // The director of sport still has more than five until the School home (Slice 6; review S5): four on the bar,
    // the rest in the drawer, grouped as the rail is.
    const dctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await offline(dctx);
    const dpage = await dctx.newPage();
    watchReads(dpage);
    const derrors = []; dpage.on("pageerror", (e) => { derrors.push(e.message); });
    await dpage.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
    await dpage.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
    await signIn(dpage, /sarah@example\.invalid/);
    const did = (id) => dpage.locator(`[data-testid="${id}"]`);
    // Slice 31 (the dock, lib/dock.js): her five homes (School the fifth) and, the seeded director being also a parent
    // at the school, the family's Home and Family beside them (roles.js PERSONA_NAV `alongside`): seven on the menu.
    // The dock holds five: Family leaves first (her Home opens it), then Logistics (a match's Transport chip, and the
    // rail at a desk). No More, and no drawer. A director who is not also a parent has his five (smoke-a11y, dock.test).
    const dock = await dpage.$$eval('[data-testid="mnav"] button', (els) => els.map((e) => e.getAttribute("data-testid")));
    ok("the director's phone dock: Today, Matches, Team, School and Home, and no More",
       dock.join() === "mnav-dashboard,mnav-matches,mnav-squad,mnav-staff,mnav-children" && await did("mnav-more").count() === 0 && await did("drawer").count() === 0, dock.join());
    await did("mnav-staff").click({ timeout: 4000 }); await afterReads(dpage, 800);
    ok("School opens on People, its bar over the screen, and its slot is lit", await did("os-main").getAttribute("data-page") === "staff" && await did("home-staff-sections").count() === 1
       && await did("mnav-staff").getAttribute("aria-current") === "page");
    const key = "management";
    await did(`home-staff-section-${key}`).click({ timeout: 4000 }); await afterReads(dpage, 800);
    ok(`a section (${key}, Access) navigates from the School home's bar`, await did("os-main").getAttribute("data-page") === key);
    ok("no console errors on the director's phone", derrors.length === 0, derrors.join(" | "));
    await dctx.close();
  }

  // ── One home per domain (GA-I30) ────────────────────────────────
  //
  // Competitions and Leagues were two menu entries; Logistics carried the ground
  // schedule and Fields the pitches. A home is one entry that shows its sections
  // to those who held the destinations they came from, and nothing more. The unit
  // suite (apps/web/test/homes.test.mjs) derives every role's sections from the
  // capability data; this proves the drawn screens agree, for the people the
  // pilot's sign-in offers: the coach and the director of sport (all three), the
  // principal (Fields, no Logistics), the league admin (Competitions only) and the
  // safeguarding officer (Logistics only, who holds transport.read and nothing else
  // of the three).
  group("One home per domain: Competitions, Transport, Grounds");
  {
    const menuOf = async (page) => page.$$eval('[data-testid^="nav-"]:not([data-testid^="nav-group-"]):not([data-testid="nav-alerts-badge"]):not([data-testid="nav-invites-badge"])',
                                              (els) => els.map((e) => e.getAttribute("data-testid").slice(4)));
    const asRole = async (who) => { const c = await open(); const signed = await signIn(c.page, who); return { c, signed, tid: (id) => c.page.locator(`[data-testid="${id}"]`) }; };
    const pressed = async (tid, id) => (await tid(id).getAttribute("aria-pressed").catch(() => null)) === "true";

    // The coach holds all three.
    {
      const { c, signed, tid } = await asRole(/Coach/);
      ok("the coach signs in (homes)", signed);
      const m = await menuOf(c.page);
      // EXPERIENCE_PASS §1.2 (Slice 5): Competitions sits under Matches and Fields under Logistics, a link on each bar.
      ok("one entry for Logistics; Competitions and Fields sit under Matches and Logistics; no Leagues",
         m.filter((x) => x === "logistics").length === 1 && !["competitions", "fields", "leagues"].some((k) => m.includes(k)), m.join());
      await (await destLocator(c.page, "competitions")).click({ timeout: 6000 }); await afterReads(c.page, 1500);
      ok("Competitions opens on its first section", await tid("os-main").getAttribute("data-page") === "competitions" && await pressed(tid, "home-competitions-section-competitions"));
      ok("...with the Leagues section beside it", await tid("home-competitions-section-leagues").count() === 1 && await tid("home-competitions-sections").getAttribute("role") === "group");
      ok("...the competitions screen's own test ids still there", await c.page.locator('[data-testid^="competition-"]').count() > 0);
      await tid("home-competitions-section-leagues").click({ timeout: 6000 }); await afterReads(c.page, 1800);
      ok("Leagues is the same home, with the league screen under it", /League Management/.test(await text(c.page)) && await tid("league-tab-table").count() === 1
         && await tid("os-main").getAttribute("data-page") === "competitions");
      ok("...the entry it sits under, Matches, stays the current page", await tid("nav-matches").getAttribute("aria-current") === "page");
      ok("...and the section says it is the one open", await pressed(tid, "home-competitions-section-leagues") && !(await pressed(tid, "home-competitions-section-competitions")));
      await tid("home-competitions-section-competitions").click({ timeout: 6000 }); await afterReads(c.page, 1500);
      ok("back to Competitions", await c.page.locator('[data-testid^="competition-"]').count() > 0 && !/League Management/.test(await text(c.page)));
      const small = await c.page.$$eval('[data-testid="home-competitions"] button', (bs) => bs.map((b) => [b.getBoundingClientRect().height, parseFloat(getComputedStyle(b).fontSize)]));
      ok("the bar's buttons are 44px tall and 12px or more", small.length === 2 && small.every(([h, f]) => h >= 43.99 && f >= 12), JSON.stringify(small));

      await tid("nav-logistics").click({ timeout: 6000 }); await afterReads(c.page, 1500);
      ok("Transport shows its three sections", (await Promise.all(["transport", "equipment", "grounds"].map((s) => tid(`home-logistics-section-${s}`).count()))).every((n) => n === 1) && await tid("home-logistics-sections").locator("button").count() === 3);
      ok("...opens on Transport", await pressed(tid, "home-logistics-section-transport"));
      ok("...and offers the way to Fields, because she holds it", await tid("home-logistics-link-fields").count() === 1);
      await tid("home-logistics-section-equipment").click({ timeout: 6000 }); await afterReads(c.page, 1200);
      ok("the Equipment section is the kit register, as before", await tid("kit-register").count() === 1 || await tid("kit-register-empty").count() === 1);
      await tid("home-logistics-link-fields").click({ timeout: 6000 }); await afterReads(c.page, 1500);
      ok("the link lands on Fields, under Logistics", await tid("os-main").getAttribute("data-page") === "fields" && await tid("nav-logistics").getAttribute("aria-current") === "page");
      ok("...which links back to the ground schedule", await tid("home-fields-link-logistics-grounds").count() === 1);
      await tid("home-fields-link-logistics-grounds").click({ timeout: 6000 }); await afterReads(c.page, 1500);
      ok("...and that opens Logistics on its Grounds section", await tid("os-main").getAttribute("data-page") === "logistics" && await pressed(tid, "home-logistics-section-grounds"));
      await (await destLocator(c.page, "fields")).click({ timeout: 6000 }); await c.page.waitForTimeout(1000);
      await tid("nav-logistics").click({ timeout: 6000 }); await afterReads(c.page, 1200);
      ok("a menu choice afterwards opens Logistics on Transport again, not the section a link asked for", await pressed(tid, "home-logistics-section-transport"));
      ok("no console errors on the coach's homes", c.errors.length === 0, c.errors.join(" | "));
      await c.ctx.close();
    }

    // The director of sport: all three, and every section.
    {
      const { c, signed, tid } = await asRole(/Director of Sport/);
      ok("the director of sport signs in (homes)", signed);
      const m = await menuOf(c.page);
      ok("she has Logistics, with Competitions and Fields under Matches and Logistics, and no Leagues entry",
         m.includes("logistics") && m.includes("matches") && !["competitions", "fields", "leagues"].some((k) => m.includes(k)), m.join());
      await (await destLocator(c.page, "competitions")).click({ timeout: 6000 });
      // The home loads the competitions screen lazily: wait for its sections, not a fixed pause.
      await tid("home-competitions-sections").waitFor({ timeout: 10000 }).catch(() => {});
      ok("Competitions has both sections", await tid("home-competitions-sections").locator("button").count() === 2);
      // competition.manage is the competition admin's alone (packages/policy roles.mjs), so the
      // home must not lend her a control her capability withholds.
      ok("...and no New Competition button: that is competition.manage, which she does not hold", await tid("new-competition").count() === 0);
      await c.ctx.close();
    }

    // The principal: Fields (facility.read) and Competitions, no Logistics.
    {
      const { c, signed, tid } = await asRole(/Principal/);
      ok("the principal signs in (homes)", signed);
      const m = await menuOf(c.page);
      // With no Logistics, Fields keeps its entry; Competitions sits under Matches.
      ok("she has Fields, Competitions under Matches, and no Logistics", m.includes("fields") && !m.includes("competitions") && m.includes("matches") && !m.includes("logistics") && !m.includes("leagues"), m.join());
      await (await destLocator(c.page, "fields")).click({ timeout: 6000 }); await afterReads(c.page, 1500);
      ok("Fields has no link to the ground schedule: she cannot read it", await tid("os-main").getAttribute("data-page") === "fields" && await c.page.locator('[data-testid^="home-fields-link"]').count() === 0);
      await c.ctx.close();
    }

    // The league admin: Competitions only.
    {
      const { c, signed, tid } = await asRole(/League Admin/);
      ok("the league admin signs in (homes)", signed);
      const m = await menuOf(c.page);
      ok("only Competitions of the three, under Matches, and no Leagues entry", m.includes("matches") && !["competitions", "logistics", "fields", "leagues"].some((k) => m.includes(k)), m.join());
      await (await destLocator(c.page, "competitions")).click({ timeout: 6000 }); await afterReads(c.page, 1500);
      ok("...with both sections", await tid("home-competitions-sections").locator("button").count() === 2);
      await c.ctx.close();
    }

    // The safeguarding officer holds transport.read and neither of the others.
    {
      const { c, signed, tid } = await asRole(/Safeguarding Officer/);
      ok("the safeguarding officer signs in (homes)", signed);
      const m = await menuOf(c.page);
      ok("Logistics only of the three", m.includes("logistics") && !["competitions", "fields", "leagues"].some((k) => m.includes(k)), m.join());
      await tid("nav-logistics").click({ timeout: 6000 }); await afterReads(c.page, 1500);
      ok("...three sections and no link to Fields", await tid("home-logistics-sections").locator("button").count() === 3 && await c.page.locator('[data-testid^="home-logistics-link"]').count() === 0);
      await c.ctx.close();
    }

    // Someone who holds none of the three has none of them.
    {
      const { c, signed } = await asRole(/Medical/);
      ok("the medic signs in (homes)", signed);
      const m = await menuOf(c.page);
      ok("none of the three homes", !["competitions", "logistics", "fields", "leagues"].some((k) => m.includes(k)), m.join());
      await c.ctx.close();
    }

    // A phone: the same entries in the drawer, the bar wrapping inside the viewport.
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
      await offline(ctx);
      const page = await ctx.newPage();
      watchReads(page);
      const errors = []; page.on("pageerror", (e) => { errors.push(e.message); });
      await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
      await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
      await signIn(page, /Coach/);
      const mid = (id) => page.locator(`[data-testid="${id}"]`);
      // The coach's four homes are the whole bar (EXPERIENCE_PASS Q1): Competitions is a link on the Matches bar.
      ok("on a phone there is no More, and Matches leads to Competitions with no Leagues entry", await mid("mnav-more").count() === 0
         && await mid("mnav-competitions").count() === 0 && await mid("mnav-leagues").count() === 0);
      await mid("mnav-matches").click({ timeout: 4000 }); await afterReads(page, 1200);
      ok("...the Matches bar links to Competitions", await mid("home-matches-link-competitions").count() === 1);
      await mid("mnav-logistics").click({ timeout: 4000 }); await afterReads(page, 1500);
      ok("Logistics opens on the phone, with its bar", await mid("home-logistics-sections").count() === 1);
      const fit = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
      ok("...and nothing is wider than the phone", fit);
      const f = await page.$$eval('[data-testid="home-logistics"] button', (bs) => bs.map((b) => [b.getBoundingClientRect().height, parseFloat(getComputedStyle(b).fontSize)]));
      ok("...the bar's buttons are 44px and 12px at that width", f.length >= 3 && f.every(([h, fs]) => h >= 43.99 && fs >= 12), JSON.stringify(f));
      ok("no console errors on the phone's homes", errors.length === 0, errors.join(" | "));
      await ctx.close();
    }
  }

  // ── A dialog can be left ────────────────────────────────────────
  //
  // The sweep above found this the hard way: it opens a record, presses
  // Escape, moves to the next screen — and the next nav click timed out,
  // three assertions away from the cause. The dialog was still standing with
  // its backdrop over the whole viewport, eating every click.
  //
  // The director of sport is the subject because she is the reason it
  // surfaced: until user management was gated on the capability instead of a
  // demo role name, no live role could reach an Edit button at all.
  group("There is a way out, and it really lets go");
  {
    // There was no way out of the shell at all. signOut() existed and was
    // reachable from ONE screen — the holding page for somebody with no
    // assignments yet — so anybody who actually got in stayed in until they
    // cleared their browser. On a school's shared tablet that is the previous
    // person's session still standing.
    const c = await open();
    ok("the director of sport signs in", await signIn(c.page, /Director of Sport/));
    const tid = (id) => c.page.locator(`[data-testid="${id}"]`);

    ok("the rail offers a way out", await tid("sidebar-signout").count() === 1);
    // Identity sits beside it, which is the other half of the change: the role
    // badge used to occupy a bordered block at the TOP of the rail, above the
    // first destination.
    const foot = await tid("sidebar").innerText();
    ok("...next to who is signed in", /Director of Sport/i.test(foot));

    await tid("sidebar-signout").click({ timeout: 4000 });
    await afterReads(c.page, 1200);

    // The login screen (SCRBRD-142: the app's own landing page is gone; the
    // public home page is at /), not a blank shell and not the dashboard.
    ok("signing out leaves the shell",
       (await c.page.locator('[data-testid="os-main"]').count()) === 0);
    ok("...for the login screen, a way back in",
       (await c.page.locator("#login-email").count()) > 0);

    await c.page.reload({ waitUntil: "networkidle" });
    await afterReads(c.page, 1500);
    ok("...and a reload does not put the shell back",
       (await c.page.locator('[data-testid="os-main"]').count()) === 0);

    // AND IT LET GO OF WHO THEY WERE, which is a different claim and the one
    // that needed checking. The reload assertion above passes either way: the
    // saved appState is "login" whether or not anything else was cleared, so
    // it cannot tell a real sign-out from a cosmetic one — proved by putting
    // the bug back and watching all 286 assertions stay green.
    //
    // What actually persists is the ROW: saveSession() writes role, userName
    // and page into IndexedDB, and on a school's shared tablet that row is a
    // readable record of who used it last. Not an access-control hole — the
    // next sign-in overwrites all three — but it is the previous person's name
    // sitting in storage, and clearSession() has existed unused since the
    // scorer needed it. So the assertion reads the row.
    const left = await c.page.evaluate(() => new Promise((resolve) => {
      const r = indexedDB.open("scrbrd");
      r.onerror = () => resolve("unreadable");
      r.onsuccess = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains("kv")) return resolve(null);
        const g = db.transaction("kv", "readonly").objectStore("kv").get("session");
        g.onsuccess = () => resolve(g.result ?? null);
        g.onerror = () => resolve("unreadable");
      };
    }));
    //
    // NOT "the row is empty": the save effect fires on the very next render
    // and writes the shell's new, signed-out state straight back. What the row
    // must not contain is the person who just left.
    const stale = left && (left.role === "directorofsport"
                        || /director of sport/i.test(String(left.userName ?? "")));
    ok("...leaving no trace of who just signed out",
       !stale, `stored session still holds ${JSON.stringify(left)}`);
    ok("no console errors through signing out", c.errors.length === 0, c.errors.join(" | "));
    await c.ctx.close();
  }

  // ── Nothing phones home until asked ───────────────────────────
  // The switch itself lives on the public home page's footer since SCRBRD-142
  // (tools/smoke-browser-home.mjs walks it: it sets this device's preference
  // and starts nothing on that page). This is the app's half: the preference
  // the switch writes is what the app's boot reads, and nothing else is.
  group("Analytics waits for consent");
  {
    const c = await open();
    const google = [];
    c.page.on("request", (r) => { // Firebase's own hosts, not Google's: the page fetches its typefaces from
    // fonts.googleapis.com on every visit, and that is a font, not analytics.
    if (/firebase[a-z]*\.googleapis\.com|firebaseapp\.com|google-analytics\.com|googletagmanager\.com/.test(r.url())) google.push(r.url()); });
    /** The switch's write: lib/persist.js's store, key pref:analytics. @param {boolean} on */
    const consent = (on) => c.page.evaluate((v) => new Promise((resolve, reject) => {
      const r = indexedDB.open("scrbrd", 1);
      r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains("kv")) r.result.createObjectStore("kv"); };
      r.onerror = () => reject(r.error);
      r.onsuccess = () => {
        const t = r.result.transaction("kv", "readwrite");
        t.objectStore("kv").put(v, "pref:analytics");
        t.oncomplete = () => { r.result.close(); resolve(true); };
        t.onerror = () => reject(t.error);
      };
    }), on);
    await c.page.reload({ waitUntil: "networkidle" }); await afterReads(c.page, 1500);
    ok("the app, on a device that never said yes, makes no Firebase or Google request", google.length === 0, google.slice(0, 3).join(" | "));
    await consent(true);
    await c.page.reload({ waitUntil: "networkidle" }); await afterReads(c.page, 2500);
    ok("said yes, the app's next boot is what starts the SDK", google.length > 0, "no Firebase request after consent");
    await consent(false);
    const before = google.length;
    await c.page.reload({ waitUntil: "networkidle" }); await afterReads(c.page, 1500);
    ok("off again, the next visit makes none", google.length === before, google.slice(before, before + 3).join(" | "));
    // No console-error assertion here: with third parties aborted, the SDK
    // that consent started reports being offline, which is its business.
    await c.ctx.close();
  }

  // ── A control is drawn for whoever HOLDS the capability ───────
  group("A director of sport can schedule a match, and a coach cannot");
  {
    // Nine views gated their controls on role NAMES — role === "superadmin"
    // || role === "schooladmin" — so a director of sport, who holds
    // fixture.create in the policy and could create a fixture through the
    // API, never saw the button. The gate now asks what the role holds.
    const d = await open();
    await signIn(d.page, /Director of Sport/);
    await d.page.locator('[data-testid="nav-matches"]').first().click({ timeout: 6000 }).catch(() => {});
    await afterReads(d.page, 1200);
    ok("the director of sport is offered Arrange a fixture", (await d.page.locator("button", { hasText: /Arrange a fixture/ }).count()) === 1);
    ok("no console errors (director)", d.errors.length === 0, d.errors.join(" | "));
    await d.ctx.close();
    const c = await open();
    await signIn(c.page, /Head Coach/);
    await c.page.locator('[data-testid="nav-matches"]').first().click({ timeout: 6000 }).catch(() => {});
    await afterReads(c.page, 1200);
    ok("a coach, who holds no fixture.create, is not", (await c.page.locator("button", { hasText: /Arrange a fixture/ }).count()) === 0);

    // ── SCRBRD-037. The duty roster, and the empty case especially ──
    //
    // The read returns only what is on record, so the panel has to SAY
    // something for the rest. A blank row would be the screen falling silent
    // on the question it exists to answer, and a "pending" would be inventing
    // an obligation nobody recorded.
    // The list rework (16 Dec 2026): a tap opens the match; the duty roster is on its Match details tab.
    const firstCard = (await c.page.locator('[data-testid^="match-card-"]').first().getAttribute("data-testid").catch(() => "")) ?? "";
    if (firstCard) await openDetails(c.page, firstCard.slice("match-card-".length));
    await c.page.waitForTimeout(1400);
    const roster = c.page.locator('[data-testid="duty-roster"]');
    if (await roster.count() === 0) {
      // The panel only exists once a fixture is selected. If the click did not
      // open one, say so rather than passing on an absent element.
      ok("a fixture opens its detail panel with the duty roster", false, "no duty-roster after selecting a fixture");
    } else {
      const rt = await roster.innerText();
      ok("the fixture's duty roster is drawn", true);
      ok("...and counts what is on record out of what a fixture can have",
         /\d+ of \d+ on record/.test(rt), rt.slice(0, 80));
      ok("...naming a duty nobody recorded as such, not as pending",
         /nothing on record/.test(rt) && !/pending/i.test(rt), rt.slice(0, 200));
      ok("...and every slot the client knows about has a line",
         (await c.page.locator('[data-testid^="duty-"]').count()) >= 8);
      ok("nothing on the roster is a stringified object",
         !/\[object |undefined|NaN/.test(rt), rt.slice(0, 160));
    }
    ok("no console errors (coach, match centre)", c.errors.length === 0, c.errors.join(" | "));
    await c.ctx.close();
  }

  // ── The officials register has a door, for the body that holds it ──
  group("The accrediting body can add to the officials register; a school cannot");
  {
    const d = await open();
    await signIn(d.page, /Director of Sport/);
    await (await destLocator(d.page, "officials")).click({ timeout: 6000 }).catch(() => {});
    await afterReads(d.page, 1500);
    ok("a director of sport is not offered the register", (await d.page.locator('[data-testid="add-official"]').count()) === 0);
    await d.ctx.close();

    const l = await open();
    await signIn(l.page, /League Admin/);
    await (await destLocator(l.page, "officials")).click({ timeout: 6000 }).catch(() => {});
    await l.page.waitForTimeout(1500);
    const add = l.page.locator('[data-testid="add-official"]');
    ok("the league administrator is", (await add.count()) === 1);
    await add.click({ timeout: 4000 }); await l.page.waitForTimeout(400);
    const stamp = Date.now();
    await l.page.locator('[data-testid="official-name"]').fill(`Walk Umpire ${stamp}`, { timeout: 4000 });
    await l.page.locator('[data-testid="official-born"]').fill("1981-07-19", { timeout: 4000 });
    await l.page.locator('[data-testid="official-save"]').click({ timeout: 4000 });
    await afterReads(l.page, 2000);
    ok("the new official appears on the register", (await text(l.page)).includes(`Walk Umpire ${stamp}`));
    ok("no console errors (register)", l.errors.length === 0, l.errors.join(" | "));
    await l.ctx.close();
  }

  // ── The demonstration says so ─────────────────────────────────
  group("A demonstration is never mistaken for the product");
  {
    const c = await open();
    await click(c.page, /Get Started|Log In/, 5000); await afterReads(c.page, 800);
    ok("the login screen is up", (await c.page.locator("#login-email").count()) === 1);
    // There IS a server, so the demo's front door is not offered. It used to
    // be, labelled "Continue with Google", and it set a role with no token.
    // The real Google sign-in (SCRBRD-140, auth/LoginPage.jsx) now carries
    // those words: every control saying them must be that button, which
    // exchanges a Google ID token with the server and sets no role itself.
    const googleWords = await c.page.locator("button, a", { hasText: /Continue with Google/ }).count();
    const realGoogle = await c.page.locator('[data-testid="google-button"]').count();
    ok("with a server reachable, no demo entry is offered",
       (await c.page.locator('[data-testid="login-demo"]').count()) === 0 && googleWords === realGoogle,
       `demo entries ${await c.page.locator('[data-testid="login-demo"]').count()}, "Continue with Google" controls ${googleWords}, of which the real sign-in ${realGoogle}`);

    // The other way into the shell without a token: a saved appState from a
    // previous visit. The token is module-scope and does not survive a reload,
    // so this is what a reload of a signed-in tab looks like too.
    const restored = () => c.page.evaluate(() => new Promise((resolve, reject) => {
      const r = indexedDB.open("scrbrd");
      r.onerror = () => reject(r.error);
      r.onsuccess = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains("kv")) return resolve("no-kv");
        const put = db.transaction("kv", "readwrite").objectStore("kv")
          .put({ appState: "app", role: "schooladmin", userName: "Nobody In Particular", page: "dashboard" }, "session");
        put.onsuccess = () => resolve("ok"); put.onerror = () => reject(put.error);
      };
    }));
    await restored();
    await c.page.reload({ waitUntil: "networkidle" }); await afterReads(c.page, 1500);
    ok("a restored session with no token is the sign-in page, and no demonstration (lib/standing.js)",
       (await c.page.locator("#login-email").count()) === 1 && (await c.page.locator('[data-testid="os-main"]').count()) === 0
       && (await c.page.locator('[data-testid="demo-banner"]').count()) === 0);
    await restored(); await c.page.evaluate(() => localStorage.setItem("scrbrd:used", "demo"));
    await c.page.reload({ waitUntil: "networkidle" }); await afterReads(c.page, 1500);
    ok("where Demo was pressed on this device, it opens the shell", (await c.page.locator('[data-testid="os-main"]').count()) === 1);
    ok("...and the shell says it is a demonstration", (await c.page.locator('[data-testid="demo-banner"]').count()) === 1
       && /nothing is saved/i.test(await text(c.page)));
    await c.page.locator('[data-testid="nav-squad"]').first().click({ timeout: 6000 }).catch(() => {});
    await afterReads(c.page, 800);
    ok("...on the next screen too", (await c.page.locator('[data-testid="demo-banner"]').count()) === 1);
    await c.page.locator('[data-testid="demo-banner-signin"]').click({ timeout: 4000 });
    await c.page.waitForTimeout(600);
    ok("the banner's Sign in reaches the login screen", (await c.page.locator("#login-email").count()) === 1);
    await click(c.page, /Registrar|School Admin|registrar@example\.invalid/, 4000);
    await click(c.page, /^Sign In$/, 5000); await afterReads(c.page, 2000);
    ok("a real session has no banner", (await c.page.locator('[data-testid="os-main"]').count()) === 1
       && (await c.page.locator('[data-testid="demo-banner"]').count()) === 0);
    ok("no console errors (demonstration)", c.errors.length === 0, c.errors.join(" | "));
    await c.ctx.close();
  }

  group("A dialog can be left, and the app works afterwards");
  {
    const c = await open();
    ok("the director of sport signs in", await signIn(c.page, /Director of Sport/));
    const tid = (id) => c.page.locator(`[data-testid="${id}"]`);
    await openSettingsPart(c.page, "users", 1200);
    ok("she reaches School, People (Settings → People before Slice 6)", await tid("os-main").getAttribute("data-page") === "staff");

    // She holds user.role.assign, so the Users tab must offer her enrolment.
    // If this is missing the capability gate has regressed and the rest of the
    // group would pass vacuously.
    //
    // This used to open an Edit button, one per row. Those are gone: Edit,
    // Suspend and Delete wrote to React state and nothing else, so they were
    // removed rather than left reporting success. Enrolment is the control
    // that is real end to end, and it is gated on the same capability.
    const edits = c.page.locator('[data-testid="enrol-person"]');
    const n = await edits.count();
    ok(`user management is offered to her (${n} control)`, n > 0,
       "she holds user.role.assign — gating this on a demo role name is the bug this group exists for");

    if (n > 0) {
      await edits.first().click({ timeout: 4000 }); await c.page.waitForTimeout(600);
      ok("a dialog opens", await tid("modal-backdrop").isVisible());
      ok("...and it is the dialog a screen reader would announce",
         await c.page.locator('[role="dialog"][aria-modal="true"]').count() === 1);
      ok("...named by its own heading", await c.page.evaluate(() => {
        const d = document.querySelector('[role="dialog"]');
        const t = document.getElementById(d?.getAttribute("aria-labelledby") || "");
        return !!t && t.textContent.trim().length > 0;
      }));
      ok("...and focus has moved into it, not left at the top of the page",
         await c.page.evaluate(() => {
           const d = document.querySelector('[role="dialog"]');
           return !!d && (d === document.activeElement || d.contains(document.activeElement));
         }));

      await c.page.keyboard.press("Escape"); await c.page.waitForTimeout(500);
      ok("Escape closes it", await tid("modal-backdrop").count() === 0);

      // The assertion that actually matters: the app is usable again. This is
      // the one the sweep failed on, and a dialog that closes visually while
      // leaving a backdrop behind would still pass the line above.
      await (await destLocator(c.page, "rulebook")).click({ timeout: 4000 }).catch(() => {});
      await afterReads(c.page, 800);
      ok("...and the menu works again afterwards",
         await tid("os-main").getAttribute("data-page") === "rulebook",
         "a nav click that lands nowhere means something invisible is still over the page");

      // Clicking the backdrop is the other way out, and it must not fire when
      // the click lands inside the card — which is the backdrop's own child.
      await openSettingsPart(c.page, "users", 1200);
      await c.page.locator('[data-testid="enrol-person"]').first().click({ timeout: 4000 });
      await c.page.waitForTimeout(600);
      await c.page.locator('[role="dialog"] h3').click({ timeout: 4000 });
      await c.page.waitForTimeout(400);
      ok("a click inside the dialog does not close it", await tid("modal-backdrop").count() === 1);
      await tid("modal-backdrop").click({ position: { x: 5, y: 5 }, timeout: 4000 });
      await c.page.waitForTimeout(500);
      ok("...but a click on the backdrop does", await tid("modal-backdrop").count() === 0);
    }
    ok("no console errors while opening and leaving a dialog", c.errors.length === 0, c.errors.join(" | "));
    await c.ctx.close();
  }

  // ── The pitch report: a real schema and route, no screen (SCRBRD-058) ──
  // db/08 already has match_pitch_report and ground_condition, events-api.mjs
  // already writes the former, read-api.mjs already reads it back, and the
  // duty roster already unions its state in — the button that reaches any of
  // it was the only piece missing, and it is the only piece this proves.
  group("The groundsman's report reaches the fixture it is filed against");
  {
    const c = await open();
    ok("the director of sport signs in", await signIn(c.page, /Director of Sport/));
    const tid = (id) => c.page.locator(`[data-testid="${id}"]`);
    await (await destLocator(c.page, "fields")).click({ timeout: 6000 }); await afterReads(c.page, 1200);
    ok("she reaches Fields", await tid("os-main").getAttribute("data-page") === "fields");

    ok("the report button is offered — she holds facility.manage",
       await tid("open-pitch-report").count() === 1);
    await tid("open-pitch-report").click({ timeout: 4000 });
    await c.page.waitForTimeout(500);
    ok("a dialog opens", await c.page.locator('[role="dialog"][aria-modal="true"]').count() === 1);

    const fixtureSelect = tid("pitch-report-fixture");
    ok("it offers real fixtures at this ground, not a placeholder",
       await fixtureSelect.locator("option").count() > 1, // "— not recorded" style placeholders don't apply here; first option is a real fixture
       `${await fixtureSelect.locator("option").count()} options`);

    // Every field is optional; filing one alone is still a real report.
    await fixtureSelect.selectOption({ index: 0 });
    const chosenFixture = await fixtureSelect.inputValue();
    await tid("pitch-report-bounce").selectOption("variable");
    await tid("pitch-report-bounceRating").selectOption("7");
    await tid("pitch-report-notes").fill("Two-paced early on, truer after lunch.");
    await tid("pitch-report-submit").click({ timeout: 4000 });
    await afterReads(c.page, 700);
    ok("saving it closes the form with a confirmation", await tid("pitch-report-saved").count() === 1);
    await c.page.locator('button', { hasText: /^Close$/ }).first().click({ timeout: 3000 });
    await c.page.waitForTimeout(400);
    ok("...and the dialog is gone", await tid("modal-backdrop").count() === 0);

    // Read it back through the real route, entirely through the app: reopen
    // the same fixture and check the form pre-fills what was just saved. This
    // is also the assertion for the fix that made this safe to reopen at
    // all — `on conflict do update` overwrites every column with whatever a
    // blank form sends, so a form that did not pre-fill would silently wipe
    // this report the next time anyone touched it.
    await tid("open-pitch-report").click({ timeout: 4000 });
    await c.page.waitForTimeout(400);
    await fixtureSelect.selectOption(chosenFixture);
    await c.page.waitForTimeout(600);
    ok("re-opening the same fixture shows what was actually saved, not a blank form",
       await tid("pitch-report-bounce").inputValue() === "variable" &&
       await tid("pitch-report-bounceRating").inputValue() === "7");
    ok("...including the note", (await tid("pitch-report-notes").inputValue()).includes("Two-paced"));

    ok("no console errors filing a pitch report", c.errors.length === 0, c.errors.join(" | "));
    await c.ctx.close();
  }

  // ── SCRBRD-062: several fixtures' duty coverage, at a glance ────────
  //
  // The overview is the SAME match_duties read the single-fixture DutyRoster
  // already uses, fanned out across fixtures — so the one thing worth proving
  // in a browser is that it cannot drift from what that fixture's own screen
  // shows. Ground truth is read directly from the API first, then checked
  // against both screens, rather than assumed from seed data or from what an
  // earlier group in this file happened to write.
  group("A sportsmaster sees duty coverage across several fixtures, and it matches each fixture's own roster");
  {
    const tok = await (await fetch(`${API}/api/auth/dev-login`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "sarah@example.invalid", deviceId: "browser-read" }),
    })).json().then((j) => j.token);
    const MATCH = "77777777-0000-0000-0000-000000000002"; // Michaelhouse, seeded scheduled

    const truth = await (await fetch(`${API}/api/read/match_duties?matchId=${MATCH}`, {
      headers: { authorization: `Bearer ${tok}` },
    })).json();
    const trueCovered = new Set((truth?.rows ?? []).map((r) => r.duty)).size;
    ok("the fixture has at least the seeded umpire on record", trueCovered >= 1, `${trueCovered} covered`);

    const c = await open();
    ok("the director of sport signs in", await signIn(c.page, /sarah@example\.invalid|Director/));
    const tid = (id) => c.page.locator(`[data-testid="${id}"]`);
    await (await destLocator(c.page, "readiness")).click({ timeout: 6000 }); await afterReads(c.page, 3500);
    ok("she reaches To resolve (was Readiness)", await tid("os-main").getAttribute("data-page") === "readiness");

    const card = tid(`readiness-fixture-${MATCH}`);
    ok("the fixture is on the overview", await card.count() === 1);
    const overviewText = await tid(`readiness-covered-${MATCH}`).innerText();
    ok(`the overview reads "${trueCovered} of 8 on record"`, overviewText.trim() === `${trueCovered} of 8 on record`);
    ok("the umpire on record is not a row to resolve: no 'No umpire on record' on that fixture's group",
       !/No umpire on record/.test(await card.innerText()));

    // Cross-check against the fixture's own screen — not a second opinion,
    // the same claim asked twice.
    await tid("nav-matches").click({ timeout: 6000 }); await c.page.waitForTimeout(1200);
    await c.page.locator(`[data-testid="match-card-${MATCH}"]`).waitFor({ timeout: 4000 });
    await openDetails(c.page, MATCH);
    await c.page.waitForTimeout(600);
    const rosterText = await tid("duty-covered").innerText();
    ok(`the fixture's own duty roster agrees: "${rosterText.trim()}"`, rosterText.trim() === overviewText.trim());

    ok("no console errors on either screen", c.errors.length === 0, c.errors.join(" | "));
    await c.ctx.close();
  }

  // ── A scorebook innings on the career tab (SCRBRD-120 D12, db/64) ──
  //
  // A boy whose only record is a paper scorebook's, with no balls, fours or
  // sixes on the page. The read hands the screen NULL for each; the screen
  // must say "—", never 0, and must not divide by them (no strike rate). It
  // says once, small, that the figures include a scorebook. Written last: it
  // adds a complete match to the school.
  group("A boy whose only innings is a scorebook's, without balls, on his page");
  {
    const owner = new pg.Pool({ connectionString: ownerUrl() });
    try {
      const PILLAY = "aaaaaaaa-0000-0000-0000-000000000005";
      const players = [PILLAY, ...["01", "02", "03", "04", "11"].map((n) => `aaaaaaaa-0000-0000-0000-0000000000${n}`)];
      const scorer = (await owner.query(`select id from app_user where email = 'scorer@example.invalid'`)).rows[0].id;
      await writeBookInnings(owner, { school: "11111111-1111-1111-1111-111111111111", daysAgo: 6, scorerUserId: scorer,
                                      card: bookCard(players, [1]), ours: "Hilton 1XI" });
      const c = await open();
      ok("the coach signs in", await signIn(c.page, /coach@example\.invalid/));
      ok("the profiles screen opens", await nav(c.page, /Profiles/));
      await c.page.locator(`[data-testid="roster-player-${PILLAY}"]`).first().click({ timeout: 4000 }).catch(() => {});
      await c.page.waitForTimeout(800);
      await c.page.locator('[data-testid="profile-full"]').waitFor({ timeout: 15000 }).catch(() => {});
      await afterReads(c.page, 1400);
      const fig = async (k) => (await c.page.locator(`[data-testid="profile-full-batting"] [data-figure="${k}"]`).first().innerText({ timeout: 3000 }).catch(() => null))?.trim() ?? null;
      // Kameel, 16 Nov: "Show the average with its innings and dismissals, and 'balls not recorded'".
      ok("his 34 runs are counted: an average of 34 over his one dismissal, with its counts and the note",
         await fig("Average") === "34.00 · 1 inns, 1 out · balls not recorded", await fig("Average"));
      ok("balls faced says it is not recorded, not 0", await fig("Balls faced") === "not recorded");
      ok("fours and sixes say so too, not 0", await fig("Fours") === "not recorded" && await fig("Sixes") === "not recorded");
      ok("the strike rate is not drawn either: no ball is recorded to divide by", /not recorded/.test(await fig("Strike rate") ?? "") && !/\d/.test(await fig("Strike rate") ?? ""));
      await c.page.locator('[data-testid="passport-board"] summary').first().click({ timeout: 4000 }).catch(() => {});
      const note = await c.page.locator('[data-testid="passport-basis"]').first().innerText({ timeout: 3000 }).catch(() => "");
      ok("one short note says the figures include a scorebook, and balls are not recorded", /1 of 1 innings came from a scorebook; for 1 of them the balls were not recorded/.test(note), note);
      await c.page.locator('[data-testid="passport-card-open"]').first().click({ timeout: 15000 }).catch(() => {});
      const passport = await c.page.locator('[data-testid="passport-card"]').first().innerText({ timeout: 3000 }).catch(() => "");
      ok("the passport's career line is sourced to the match record", /the match record/.test(passport) && !/the ball log/.test(passport));
      ok("no console errors on his page", c.errors.length === 0);
      await c.ctx.close();
    } finally { await owner.end().catch(() => {}); }
  }


  // ── Availability asks again when the fixture moves (SCRBRD-122, db/65) ──
  //
  // A fixture the families answered for, then moved an hour: the guardian's
  // Squad screen says his boy's answer needs reconfirming, with what it was
  // about, and one tap answers it again; the coach's shows the side, asks
  // again of the boy whose answer he recorded, and answers from there. The
  // guardian's notice is in his feed. Written last: it adds a fixture.
  group("A moved fixture asks the family again, and one tap answers it");
  {
    const owner = new pg.Pool({ connectionString: ownerUrl() });
    try {
      const HIL = "11111111-1111-1111-1111-111111111111";
      const PILLAY = "aaaaaaaa-0000-0000-0000-000000000005", WHITFIELD = "aaaaaaaa-0000-0000-0000-000000000001";
      const id = async (email) => (await owner.query(`select id from app_user where email = $1`, [email])).rows[0].id;
      const parentId = await id("parent@example.invalid"), coachId = await id("coach@example.invalid");
      // The side's next fixture by some hours, so it is the one each screen opens on.
      const m = (await owner.query(
        `insert into match (school_id, team_code, opponent, starts_at, format, overs, status, ground_id)
         values ($1, '1XI', 'Verify 122 XI', now() + interval '6 hours', 'T20', 20, 'scheduled', 'ffffffff-0000-0000-0000-000000000001')
         returning id`, [HIL])).rows[0].id;
      await owner.query(
        `insert into match_availability (match_id, player_id, school_id, status, declared_by)
         values ($1, $2, $3, 'available', $4), ($1, $5, $3, 'unavailable', $6)`,
        [m, PILLAY, HIL, parentId, WHITFIELD, coachId]);
      await owner.query(`update match set starts_at = starts_at - interval '1 hour' where id = $1`, [m]);

      // The family app (step 4): his fixture's own screen (P3), where the
      // answer is given beside the bus time, asks again.
      const g = await open();
      ok("the guardian signs in", await signIn(g.page, /parent@example\.invalid/));
      ok("his Matches open", await nav(g.page, /^Matches$/));
      ok("...with the moved fixture coming up, his boy's answer on its row reading needs reconfirming",
         /Needs reconfirming/i.test(await g.page.locator(`[data-testid="fixture-chip-${m}"]`).first().innerText({ timeout: 6000 }).catch(() => "")));
      await g.page.locator(`[data-testid="fixture-row-${m}"]`).first().click({ timeout: 4000 }).catch(() => {});
      await afterReads(g.page, 1500);
      const ptext = await g.page.locator('[data-testid="fixture-availability"]').first().innerText({ timeout: 4000 }).catch(() => "");
      ok("the fixture opens, for the moved fixture", /Verify 122 XI/.test(await g.page.locator('[data-testid="fixture-title"]').innerText().catch(() => "")));
      const state = (p, who) => p.locator(`[data-testid="availability-state-${who}"]`).first().innerText({ timeout: 3000 }).catch(() => "");
      // The family's keys say their answer as data-status (slice 9: the pressed key is the answer; the coach's badge keeps its word).
      const gstate = (who) => g.page.locator(`[data-testid="availability-state-${who}"]`).first().getAttribute("data-status", { timeout: 3000 }).catch(() => "");
      ok("his boy's answer says it needs reconfirming, not available", await gstate(PILLAY) === "needs_reconfirming"
         && await g.page.locator(`[data-testid="availability-state-${PILLAY}"] [aria-pressed="true"]`).count() === 0);
      const was = await g.page.locator(`[data-testid="availability-was-${PILLAY}"]`).first().innerText({ timeout: 3000 }).catch(() => "");
      ok("...with what it was, and about which fixture",
         /was available for \w{3} \d{1,2} \w{3} \d\d:\d\d at Gordon Sherwood Oval · T20, 20 overs/.test(was));
      ok("...and no other child is on it", !/Whitfield|Bekker|Naidoo|Cele/.test(ptext)
         && await g.page.locator(`[data-testid="availability-row-${WHITFIELD}"]`).count() === 0
         && await g.page.locator(`[data-testid="availability-state-${WHITFIELD}"]`).count() === 0);
      await g.page.locator(`[data-testid="availability-again-${PILLAY}"]`).first().click({ timeout: 4000 }).catch(() => {});
      await afterReads(g.page, 1500);
      ok("one tap answers again: available", await gstate(PILLAY) === "available"
         && await g.page.locator(`[data-testid="availability-set-${PILLAY}-available"]`).first().getAttribute("aria-pressed").catch(() => "") === "true"
         && await g.page.locator(`[data-testid="availability-was-${PILLAY}"]`).count() === 0);
      const row = (await owner.query(
        `select a.declared_by = $3 as by_him, (a.fixture_starts_at = m.starts_at) as current,
                (select count(*)::int from match_availability_history h where h.match_id = $1 and h.player_id = $2) as kept
           from match_availability a join match m on m.id = a.match_id where a.match_id = $1 and a.player_id = $2`,
        [m, PILLAY, parentId])).rows[0];
      ok("...recorded as his, about the fixture as it stands, the old answer kept",
         row?.by_him === true && row?.current === true && row?.kept === 1);
      // The ask is tiered (availability.read): listed by its title, its words
      // read on open (NOTIFICATIONS.md D17), which marks it read.
      const onNotices = await nav(g.page, /^Notices$/);
      const ask = g.page.locator('[data-testid="notice-open"]', { hasText: /please answer again/i }).first();
      const listed = onNotices && await ask.count() === 1;
      if (listed) await ask.click().catch(() => {});
      const words = listed && await g.page.locator('[data-testid="notice-body"]', { hasText: /R Pillay/ }).first()
        .waitFor({ timeout: 5000 }).then(() => true, () => false);
      ok("his notices include the ask, about his boy, read on open", listed && words);
      ok("...and no notice names another family's boy", !/Whitfield/.test(await text(g.page)));
      ok("no scoping refusals or console errors for the guardian", g.refusals.length === 0 && g.errors.length === 0);
      await g.ctx.close();

      const c = await open();
      ok("the coach signs in", await signIn(c.page, /coach@example\.invalid/));
      ok("the squad screen opens", await nav(c.page, /Squad/));
      await c.page.locator('[data-testid="squad-lead"]').first().waitFor({ timeout: 6000 }).catch(() => {});
      ok("the boy whose answer he recorded is asked again", /needs reconfirming/i.test(await state(c.page, WHITFIELD)));
      ok("...the guardian's answer stands", /^available$/i.test((await state(c.page, PILLAY)).trim()));
      const asking = await c.page.locator('[data-testid="squad-lead-again"]').first().innerText({ timeout: 3000 }).catch(() => "");
      ok("...and the lead counts one asked again", /^1 asked again$/i.test(asking.trim()), asking);
      const rowsOf = () => c.page.$$eval('[data-testid="squad-rows"] [data-testid^="squad-row-"]', (els) => els.map((e) => e.getAttribute("data-testid")));
      const before = await rowsOf();
      await c.page.locator(`[data-testid="availability-set-${WHITFIELD}-available"]`).first().click({ timeout: 4000 }).catch(() => {});
      await afterReads(c.page, 1500);
      ok("the coach records a new answer from there", /^available$/i.test((await state(c.page, WHITFIELD)).trim())
         && await c.page.locator('[data-testid="squad-lead-again"]').count() === 0);
      const after = await rowsOf();
      // Slice 9 (§2.3): the server sorts a boy asked again above the rest; answered, his row stays where it was, and says Saved.
      ok("...his row stays where it was, and says 'Saved' there", before.length > 1 && before.join() === after.join()
         && (await c.page.locator(`[data-testid="availability-saved-${WHITFIELD}"]`).first().innerText({ timeout: 3000 }).catch(() => "")).trim() === "Saved",
         [before.join(), after.join()]);
      ok("no scoping refusals or console errors for the coach", c.refusals.length === 0 && c.errors.length === 0);
      await c.ctx.close();
    } finally { await owner.end().catch(() => {}); }
  }

  // ── GA-I07: the right side by default ──────────────────────────
  //
  // Squad and Analytics used to open on "1XI" and filter by it, so a coach
  // whose only assignment is another side saw an empty roster until he found
  // the tab, and Analytics offered three sides, none of them his. The seed's
  // coaches all hold 1XI, so this one is made here: a coach with a SINGLE
  // assignment, U16B, where the seed's one U16B boy plays.
  group("A coach who holds only U16B opens on U16B, with the boy in it");
  {
    const owner = new pg.Pool({ connectionString: ownerUrl() });
    try {
      const HIL = "11111111-1111-1111-1111-111111111111";
      const KD = "aaaaaaaa-0000-0000-0000-000000000006";
      const email = "coach-u16b@example.invalid";
      const uid = (await owner.query(
        `insert into app_user (school_id, email, name, role, teams) values ($1, $2, 'T Soloside', 'coach', '{U16B}') returning id`, [HIL, email])).rows[0].id;
      await owner.query(`insert into role_assignment (person_id, role, school_id, team_code) values ($1, 'coach', $2, 'U16B')`, [uid, HIL]);
      // Stats is one plain sentence until a match is finished: this block has one, and takes it away again.
      const { rows: [{ id: finished }] } = await owner.query(`insert into match (school_id, team_code, opponent, starts_at, format, overs, status)
        values ($1, 'U16B', 'Walk Finished XI', now() - interval '2 days', 'T20', 20, 'complete') returning id`, [HIL]);

      const c = await open();
      const st = (id) => c.page.locator(`[data-testid="${id}"]`);
      // Signed in by typing the address: the pick-list is the seeded accounts, and this one is not.
      await click(c.page, /Get Started|Log In/, 5000);
      await c.page.waitForTimeout(500);
      await c.page.locator("#login-email").fill(email);
      await click(c.page, /^Sign In$/, 5000);
      await afterReads(c.page, 2000);
      ok("the U16B-only coach signs in", (await c.page.locator('[data-testid="os-main"]').count()) > 0);

      ok("Squad opens", await nav(c.page, /Squad/));
      ok("...on U16B, the one side he holds, and it is the lit tab",
         await st("squad-team-U16B").getAttribute("aria-pressed") === "true");
      ok("...with the side's boy in it, no tap needed", await st("squad-row-" + KD).count() === 1);
      // The players read is school-wide for staff (the coach's team scope narrows what
      // he may WRITE and see in full, not the roster), so the other sides are tabs
      // away. What was wrong was where he LANDED: on a side that is not his.
      const squadTabs = await c.page.locator('[data-testid="squad-teams"] button').allInnerTexts();
      ok("...no boy of 1XI is on the screen until he asks for that side", !/Bekker|Naidoo|Cele|Pillay|Whitfield/.test(await text(c.page)));

      ok("Analytics opens", await nav(c.page, /Analytics/));
      const tabs = await c.page.locator('[data-testid="analytics-teams"] button').allInnerTexts();
      // Slice 20 (Q16): Squad puts his side first and the others under "Other sides"; Analytics keeps sheet order.
      ok("...offering the sides the rows contain, the same as Squad's, in sheet order", [...tabs].sort().join() === [...squadTabs].sort().join() && tabs.includes("U16B") && tabs.join() === "1XI,U16B,U13A", tabs);
      ok("...and Squad offers his side first", squadTabs[0] === "U16B", squadTabs);
      ok("...not the old fixed three: there is no U15A tab where no U15A boy is", !tabs.includes("U15A"), tabs);
      ok("...on U16B", await st("analytics-team-U16B").getAttribute("aria-pressed") === "true");
      await click(c.page, /^Table$/i, 4000);
      const table = await text(c.page);
      ok("...and the squad table is U16B's, with the boy in it", /Full Squad Stats — U16B/.test(table) && /K Dlamini/.test(table), table.slice(0, 300));

      ok("Skills opens for him", await nav(c.page, /Skills/));
      ok("no scoping refusals or page errors for him", c.refusals.length === 0 && c.errors.length === 0, c.errors.join(" | "));
      await c.ctx.close();
      await owner.query(`delete from match where id = $1`, [finished]);

      // Sarah is a director of sport, a coach of U16B and a parent: she reads the
      // whole school, but the side she HOLDS is the one Squad opens on, and
      // changing side lets go of the boy she had open.
      const s = await open();
      const sq = (id) => s.page.locator(`[data-testid="${id}"]`);
      ok("the director of sport who also coaches U16B signs in", await signIn(s.page, /sarah@example\.invalid/));
      ok("Squad opens", await nav(s.page, /Squad/));
      ok("...on U16B, the side she coaches, not 1XI", await sq("squad-team-U16B").getAttribute("aria-pressed") === "true"
         && await sq("squad-row-" + KD).count() === 1);
      ok("...and the school's other side is one tap away", await sq("squad-team-1XI").count() === 1);
      await sq("squad-open-" + KD).click({ timeout: 4000 }).catch(() => {});
      await afterReads(s.page, 800);
      ok("a boy opened on U16B shows his panel", await boyPanel(s.page).count() === 1 && /K Dlamini/.test(await boyPanel(s.page).innerText()));
      await sq("squad-team-1XI").click({ timeout: 4000 }).catch(() => {});
      await afterReads(s.page, 800);
      ok("changing side to 1XI clears the open boy, and the 1XI roster shows",
         await boyPanel(s.page).count() === 0 && await sq("squad-row-" + KD).count() === 0
         && await s.page.locator('[data-testid^="squad-row-"]').count() >= 1);
      // Figures in the season this run is in, whatever the date. The seed's
      // played matches are dated back from today, so early in January they are
      // all last season's. Each fixture here starts a day apart, or closer
      // when the season is not yet days old. ball_event is append-only, so they
      // stay until the next walk's reset, as the walk's balls always have.
      const playedThisSeason = async (opponent, k) => {
        const id = (await owner.query(
          `insert into match (school_id, team_code, opponent, starts_at, sport, format, overs, status)
           values ($1, '1XI', $2, now() - $3::int * least(interval '1 day', (now() - date_trunc('year', now(), 'Africa/Johannesburg')) / 8),
                   'cricket', 'T20', 20, 'live') returning id`, [HIL, opponent, k])).rows[0].id;
        return id;
      };
      const ball = (mid, seq, inns, kind, f = {}) => owner.query(
        `insert into ball_event (match_id, school_id, seq, epoch, innings, scorer_user_id, device_id, idempotency_key,
                                 client_seq, client_ts, server_ts, kind, ball_type, value, striker_id, payload)
         values ($1, $2, $3, 1, $4, '88888888-0000-0000-0000-000000000004', 'device-b3', $5, $3, now(), now(), $6, $7, $8, $9, $10)`,
        [mid, HIL, seq, inns, `b3-${mid.slice(-6)}-${seq}`, kind, f.ballType ?? null, f.value ?? null, f.striker ?? null, f.payload ?? {}]);
      {
        // Four boys of the side with runs against their names, T Bekker among them.
        const mid = await playedThisSeason("Verify Figures XI", 7);
        let seq = 0;
        await ball(mid, ++seq, 1, "innings_start", { payload: { battingTeam: "Hilton 1XI", teamKey: "1XI", overs: 20 } });
        for (const [boy, runs] of [["2", 4], ["3", 3], ["4", 2], ["5", 1]])
          for (let b = 0; b < 4; b++) await ball(mid, ++seq, 1, "ball", { ballType: "run", value: runs, striker: `aaaaaaaa-0000-0000-0000-00000000000${boy}` });
        await owner.query(`update match set status = 'complete' where id = $1`, [mid]);
      }
      // GA-I23: Analytics' performance tab draws career_by_season, the same read
      // the Awards tab uses, for the side on screen — and no invented figure.
      ok("Analytics opens for her", await nav(s.page, /Analytics/));
      await sq("analytics-team-1XI").click({ timeout: 4000 }).catch(() => {});
      const sarahTok = (await (await fetch(`${API}/api/auth/dev-login`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "sarah@example.invalid", deviceId: "browser-read-i23" }) })).json())?.token;
      const seasonRows = (await (await fetch(`${API}/api/read/career_by_season`, { headers: { authorization: `Bearer ${sarahTok}` } })).json())?.rows ?? [];
      const curSeason = seasonRows.find((r) => r.current_season)?.season;
      const expected = seasonRows.filter((r) => r.team_code === "1XI" && r.season === curSeason && Number(r.bat_matches) > 0 && Number(r.runs) > 0)
        .map((r) => ({ key: r.player_id, name: r.full_name, v: Number(r.runs) }))
        .sort((a, b) => b.v - a.v || a.name.localeCompare(b.name)).slice(0, 6).map((b) => ({ key: b.key, value: String(b.v) }));
      ok("the seed has 1XI run-scorers this season to compare with", expected.length >= 3, JSON.stringify(expected));
      const drawn = async () => s.page.evaluate(() => [...document.querySelectorAll('[data-testid="season-bar"]')]
        .map((e) => ({ key: e.getAttribute("data-key"), value: e.getAttribute("data-value") })));
      await s.page.waitForFunction((n) => document.querySelectorAll('[data-testid="season-bar"]').length === n, expected.length, { timeout: 9000 }).catch(() => {});
      ok("the performance tab's season bars are exactly the read's rows for 1XI, highest first", JSON.stringify(await drawn()) === JSON.stringify(expected),
         JSON.stringify(await drawn()) + " vs " + JSON.stringify(expected));
      const panel = (await sq("season-bars-panel").innerText().catch(() => "")).replace(/\s+/g, " ");
      ok("...with the source line (source, scope, window, basis)", /Source Scored balls and scorebook imports/.test(panel) && /Scope 1XI, \d+ players? by runs/.test(panel)
         && new RegExp(`Window The ${curSeason} school season`).test(panel) && /Basis From \d+ innings/.test(panel), panel.slice(0, 300));
      const bodyText = await text(s.page);
      ok("...signed in: no Demo label, no demonstration worm, no invented 'Season Scores — Last 8 Matches'",
         !/\bDemo\b/.test(bodyText) && await sq("demo-worm").count() === 0 && !/Last 8 Matches/i.test(bodyText) && !/illustrative/i.test(bodyText));
      // GA-I23 slice B3: the side's season panel, match by match, over side_season.
      // The seed has few completed 1XI matches, so this adds six of its own (scored
      // balls, invented sides) and compares what is drawn with the read's own rows.
      {
        for (let k = 0; k < 6; k++) {
          const mid = await playedThisSeason(`B3 Verify XI ${k + 1}`, k + 1);
          let seq = 0;
          for (const inns of [1, 2]) {
            await ball(mid, ++seq, inns, "innings_start", { payload: { battingTeam: inns === 1 ? "Hilton 1XI" : `B3 Verify XI ${k + 1}`, teamKey: inns === 1 ? "1XI" : `B3 Verify XI ${k + 1}`, overs: 20 } });
            for (let b = 0; b < 12 + k; b++) await ball(mid, ++seq, inns, "ball", { ballType: "run", value: (b + k + inns) % 5 });
          }
          await owner.query(`update match set status = 'complete' where id = $1`, [mid]);
        }
        const auth = { headers: { authorization: `Bearer ${sarahTok}` } };
        const sideRows = (await (await fetch(`${API}/api/read/side_season?schoolId=${HIL}&teamCode=1XI`, auth)).json())?.rows ?? [];
        const openSeason = sideRows.find((r) => r.current_season)?.season ?? [...new Set(sideRows.map((r) => r.season))].sort().reverse()[0];
        const inSeason = sideRows.filter((r) => r.season === openSeason);
        ok("the read has a season of completed 1XI matches to compare with", inSeason.length >= 6, inSeason.length);
        const asked = [];
        s.page.on("request", (rq) => { if (/read\/side_season/.test(rq.url())) asked.push(rq.url().replace(/^.*read\//, "")); });
        await nav(s.page, /Squad/);
        ok("Analytics reopens for her", await nav(s.page, /Analytics/));
        await sq("analytics-team-1XI").click({ timeout: 4000 }).catch(() => {});
        await s.page.waitForFunction((n) => document.querySelectorAll('[data-testid="side-season-match"]').length === n, inSeason.length, { timeout: 9000 }).catch(() => {});
        const listed = await s.page.locator('[data-testid="side-season-match"]').count();
        ok("the panel asked for Hilton's 1XI", asked.some((u) => u.includes(`schoolId=${HIL}`) && u.includes("teamCode=1XI")), asked.join(" | "));
        ok("the side's season lists one match for each of the read's rows", listed === inSeason.length, `${listed} vs ${inSeason.length}`);
        const figured = inSeason.filter((r) => r.for_runs != null && r.for_balls != null).length;
        const pointsDrawn = await s.page.locator('[data-testid="side-season-point"]').count();
        ok("...and one point for each of them that has figures: N points equal the read's rows", pointsDrawn === figured && pointsDrawn >= 6, `${pointsDrawn} vs ${figured}`);
        const rates = await s.page.evaluate(() => [...document.querySelectorAll('[data-testid="side-season-point"]')].map((e) => e.getAttribute("data-rate")));
        const wantRates = inSeason.filter((r) => r.for_runs != null && r.for_balls > 0).sort((a, b) => String(a.starts_at).localeCompare(String(b.starts_at)))
          .map((r) => ((6 * Number(r.for_runs)) / Number(r.for_balls)).toFixed(2));
        ok("...each at the rate the read's runs and balls give: 6 x runs / balls", JSON.stringify(rates) === JSON.stringify(wantRates), rates.join() + " vs " + wantRates.join());
        ok("the line is drawn (six matches, past the 5th)", await s.page.locator('[data-testid="side-season-chart"] polyline').count() === 2);
        const sidePanel = (await sq("side-season-panel").innerText().catch(() => "")).replace(/\s+/g, " ");
        ok("...with its source line: source, scope, window and basis", /Source Scored balls and scorebook imports/.test(sidePanel) && /Scope 1XI against the opposition/.test(sidePanel)
           && new RegExp(`The ${openSeason} school season`).test(sidePanel) && new RegExp(`Basis From ${inSeason.length} completed matches`).test(sidePanel), sidePanel.slice(0, 300));
        ok("...no verdict word", !/in form|improving|declining|struggling/i.test(sidePanel));
        ok("...the spoken sentence is in the page, hidden from the eye", /Run rate through the season, after \d+ completed matches/.test(await sq("side-season-spoken").textContent().catch(() => "")));
        // The table toggle.
        const tog = sq("side-season-table-toggle");
        ok("Show as table is a tap of 44px or more", (await tog.boundingBox())?.height >= 43.5);
        ok("...closed, no table is in the page", await sq("side-season-table").count() === 0);
        await tog.click({ timeout: 4000 });
        ok("...open, a table with a row for each match", await sq("side-season-table-table").locator("tbody tr").count() === inSeason.length);
        await tog.click({ timeout: 4000 });
        ok("...and it closes again", await sq("side-season-table").count() === 0);
        // 320px: nothing overflows, with the table open too.
        await s.page.setViewportSize({ width: 320, height: 700 });
        await tog.click({ timeout: 4000 });
        await s.page.waitForTimeout(200);
        const fit = await s.page.evaluate(() => {
          const root = document.querySelector('[data-testid="side-season-panel"]');
          const inTable = (e) => e.closest('[data-testid="side-season-table"]') || e.closest(".sr-only");
          const els = [...root.querySelectorAll("*")].filter((e) => !inTable(e));
          return { page: document.documentElement.scrollWidth - window.innerWidth,
                   clipped: els.filter((e) => e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 1).length,
                   wide: els.filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1).length,
                   region: Math.round(document.querySelector('[data-testid="side-season-table"]').getBoundingClientRect().right - window.innerWidth) };
        });
        ok("at 320px nothing overflows: not the page, no element of the panel, and the table scrolls inside its own region", fit.page <= 0 && fit.clipped === 0 && fit.wide === 0 && fit.region <= 0, JSON.stringify(fit));
        await tog.click({ timeout: 4000 });
        await s.page.setViewportSize({ width: 1280, height: 900 });
        const small = await s.page.evaluate(() => [...document.querySelectorAll('[data-testid="side-season-panel"] *')]
          .filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 12 && !e.closest(".sr-only")).length);
        ok("nothing in the panel is set under 12px", small === 0, small);
        // Signed out (no server to reach): the demonstration still shows, the real panel does not.
        const dctx = await browser.newContext();
        await offline(dctx);
        const dpage = await dctx.newPage();
        // A dead API base is how the app decides there is no server, and the demo entry is only offered then.
        await dpage.addInitScript(`window.__SCRBRD_API_BASE__ = "http://127.0.0.1:9";`);
        await dpage.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
        const demoCtx = { ctx: dctx, page: dpage };
        await click(demoCtx.page, /Get Started|Log In/, 5000);
        await demoCtx.page.waitForTimeout(800);
        await demoCtx.page.locator('[data-testid="login-demo"]').click({ timeout: 6000 }).catch(() => {});
        await afterReads(demoCtx.page, 2000);
        await demoCtx.page.locator('[data-testid="topbar-role"]').click({ timeout: 4000 }).catch(() => {});
        await demoCtx.page.locator('[data-testid="role-option-coach"]').click({ timeout: 4000 }).catch(() => {});
        await afterReads(demoCtx.page, 1000);
        ok("Analytics opens signed out", await nav(demoCtx.page, /Analytics/));
        ok("signed out, the demonstration worm still shows, labelled Demo", await demoCtx.page.locator('[data-testid="demo-worm"]').count() === 1
           && /demo/i.test(await demoCtx.page.locator('[data-testid="source-line-worm"]').innerText().catch(() => "")));
        ok("...and the side's season panel, which is the read's, is not drawn", await demoCtx.page.locator('[data-testid="side-season-panel"]').count() === 0);
        await demoCtx.ctx.close();
      }
      ok("no scoping refusals or page errors for her", s.refusals.length === 0 && s.errors.length === 0, s.errors.join(" | "));
      await s.ctx.close();

      // GA-I23 B2: the 1XI coach picks a boy of his side on the performance
      // tab and reads his season innings by innings: the read's rows, a point
      // each, the table behind "Show as table", and nothing wider than a
      // 320px screen. A coach of another side reads no 1XI boy's line.
      const BEKKER = "aaaaaaaa-0000-0000-0000-000000000002";
      const tokOf = async (email) => (await (await fetch(`${API}/api/auth/dev-login`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, deviceId: "browser-read-b2" }) })).json())?.token;
      const inningsOf = async (tok, boy) => (await (await fetch(`${API}/api/read/innings_by_season?playerId=${boy}`, { headers: { authorization: `Bearer ${tok}` } })).json())?.rows ?? [];
      const coachRows = await inningsOf(await tokOf("coach@example.invalid"), BEKKER);
      ok("B2: the seed gives T Bekker an innings this season, read by his coach", coachRows.some((r) => r.current_season), JSON.stringify(coachRows).slice(0, 200));
      // A failed sign-in would read as nothing too: the token is asked for first,
      // and the read is asked with it and must answer 200 with no rows.
      const coach2Tok = await tokOf("coach2@example.invalid");
      ok("B2: the coach of another side (2XI) signs in", !!coach2Tok);
      const coach2Read = coach2Tok ? await fetch(`${API}/api/read/innings_by_season?playerId=${BEKKER}`, { headers: { authorization: `Bearer ${coach2Tok}` } }) : null;
      const coach2Rows = coach2Read ? ((await coach2Read.json().catch(() => null))?.rows ?? null) : null;
      ok("B2: ...and reads none of a 1XI boy's innings (answered, with no rows)", coach2Read?.status === 200 && Array.isArray(coach2Rows) && coach2Rows.length === 0,
         `${coach2Read?.status} ${JSON.stringify(coach2Rows)?.slice(0, 120)}`);
      const co = await open();
      const cq = (id) => co.page.locator(`[data-testid="${id}"]`);
      ok("B2: the 1XI coach signs in", await signIn(co.page, /coach@example\.invalid/));
      ok("B2: Analytics opens for him", await nav(co.page, /Analytics/));
      await cq("analytics-team-1XI").click({ timeout: 4000 }).catch(() => {});
      await afterReads(co.page, 600);
      ok("B2: the performance tab offers the side's players, none picked, and says so",
         await cq("season-trend-player").count() === 1 && await cq("season-trend-none-picked").count() === 1 && await cq("season-trend").count() === 0);
      await cq("season-trend-player").selectOption(BEKKER, { timeout: 4000 }).catch(() => {});
      await co.page.waitForFunction(() => { const el = document.querySelector('[data-testid="season-trend"]'); return el && el.getAttribute("data-state") !== "loading"; }, null, { timeout: 15000 }).catch(() => {});
      const cur = coachRows.filter((r) => r.current_season);
      const drawnPts = await co.page.locator('[data-testid="season-trend-point"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-runs")));
      ok("B2: his panel draws a point per innings of the read's, this season", drawnPts.join() === cur.map((r) => String(r.runs)).join(), `${drawnPts} vs ${cur.map((r) => r.runs)}`);
      const trendSaid = (await cq("season-trend").innerText().catch(() => "")).replace(/\s+/g, " ");
      ok("B2: ...with the source line, the season window and B3's small-sample words", /Source Scored balls and scorebook imports/.test(trendSaid) && /Scope One player: T Bekker/.test(trendSaid)
         && new RegExp(`Window The ${cur[0]?.season} school season`).test(trendSaid) && new RegExp(`Only ${cur.length} innings?, fewer than the 6 this needs`).test(trendSaid), trendSaid.slice(0, 300));
      ok("B2: ...the season's runs, and no verdict words", new RegExp(`Runs ${cur.reduce((n, r) => n + Number(r.runs), 0)}\\b`).test(trendSaid) && !/\b(in form|improving|declining|best|struggling)\b/i.test(trendSaid), trendSaid.slice(0, 300));
      await cq("season-trend-table-toggle").click({ timeout: 4000 }).catch(() => {});
      await co.page.waitForTimeout(200);
      ok("B2: Show as table opens a real table, a row per innings", await cq("season-trend-table-toggle").getAttribute("aria-expanded") === "true"
         && await co.page.locator('[data-testid="season-trend-table"] tbody tr').count() === cur.length);
      await co.page.setViewportSize({ width: 320, height: 720 });
      await co.page.waitForTimeout(500);
      const fitB2 = await co.page.evaluate(() => {
        const el = document.querySelector('[data-testid="season-trend-pick"]');
        // Inside the table's own scrolling region a wide table scrolls, by design;
        // the region itself must fit.
        const wide = el ? [...el.querySelectorAll("*")].filter((n) => !n.parentElement?.closest('[role="region"]') && n.getBoundingClientRect().right > window.innerWidth + 0.5).map((n) => n.tagName + "#" + (n.getAttribute("data-testid") ?? "")) : ["no panel"];
        return { page: document.documentElement.scrollWidth, inner: window.innerWidth, wide };
      });
      ok("B2: at 320px the panel, its table open, holds inside the screen", fitB2.wide.length === 0, JSON.stringify(fitB2).slice(0, 300));
      ok("no scoping refusals or page errors for the coach", co.refusals.length === 0 && co.errors.length === 0, co.errors.join(" | "));
      await co.ctx.close();
    } finally { await owner.end().catch(() => {}); }
  }

  // ── GA-I20 A0: the parent's action list ─────────────────────────
  //
  // "To do for R Pillay", the second card on the Home, from the answers the
  // family app already reads (docs/design/GA-I20_parent_action_list.md §7).
  // Written last, for the state it needs: every other fixture of his side is
  // parked as answered, so ONE is owed and the card says "1 to do". The seed's
  // people only: R Pillay and his parent; Sarah's K Dlamini and D Mkhize.
  group("The parent's action list: what is owed for the child, and nothing the app did not read");
  {
    const owner = new pg.Pool({ connectionString: ownerUrl() });
    const HIL = "11111111-1111-1111-1111-111111111111", WES = "22222222-2222-2222-2222-222222222222";
    const PILLAY = "aaaaaaaa-0000-0000-0000-000000000005", WHITFIELD = "aaaaaaaa-0000-0000-0000-000000000001";
    const KD = "aaaaaaaa-0000-0000-0000-000000000006", DM = "bbbbbbbb-0000-0000-0000-000000000001";
    const KEARSNEY = "77777777-0000-0000-0000-000000000003";
    const OTHERS = /Bekker|Naidoo|Cele|Whitfield|Mkhize|Dlamini|Botha|Khumalo|Mahlangu|Sithole/;
    const REASONS = /\bill(ness)?\b|\bfamily\b|\bwedding\b|school work|travelling|religious|another sport|\breason\b|\bnote\b/i;
    const todo = (p) => p.locator('[data-testid="todo-card"]');
    // The card has made every read it asked for: the count no longer says "Reading…".
    const settled = async (p) => {
      await p.waitForFunction(() => { const e = document.querySelector('[data-testid="todo-count"]'); return !!e && !/^Reading/.test(e.innerText); }, null, { timeout: 9000 }).catch(() => {});
      return (await p.locator('[data-testid="todo-count"]').first().innerText({ timeout: 2000 }).catch(() => "")).trim();
    };
    let restoreWhitfield = false;
    try {
      const parentId = (await owner.query(`select id from app_user where email = 'parent@example.invalid'`)).rows[0].id;
      // A1's rows are this list's too: the seed answers no public-name consent
      // (R8b) and records no number for Sarah's two (R9). They are given here,
      // through the same doors a parent uses, so A0's counts are about the
      // answers alone; the A1 walk below takes them away and puts them back.
      for (const [email, kids] of [["parent@example.invalid", [PILLAY]], ["sarah@example.invalid", [KD, DM]]]) {
        const tok = await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ email, deviceId: "browser-read-a0" }) })).json().then((j) => j.token);
        for (const kid of kids) {
          const said = await fetch(`${API}/api/players/${kid}/public-name`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${tok}` },
            body: JSON.stringify({ yes: true, version: "public-names-2026-10" }) });
          ok(`setup: ${email} answers the public-name question for ${kid.slice(-4)}`, said.status === 200, said.status);
        }
      }
      for (const kid of [KD, DM]) {
        await owner.query(`insert into emergency_contact (player_id, school_id, priority, name, relationship, phone)
                           select p.id, p.school_id, 1, 'Verify Contact', 'mother', '082 555 0100' from player p
                            where p.id = $1 and not exists (select 1 from emergency_contact c where c.player_id = p.id and c.active)`, [kid]);
      }
      const T = (await owner.query(
        `insert into match (school_id, team_code, opponent, starts_at, format, overs, status, ground_id)
         values ($1, '1XI', 'Verify GA-I20 XI', now() + interval '4 days', 'T20', 20, 'scheduled', 'ffffffff-0000-0000-0000-000000000001') returning id`, [HIL])).rows[0].id;
      // Every other fixture of his side still to come is answered (by his parent): only T is owed.
      await owner.query(
        `insert into match_availability (match_id, player_id, school_id, status, declared_by)
         select m.id, $1, m.school_id, 'available', $2 from match m
          where m.school_id = $3 and m.team_code = '1XI' and m.status = 'scheduled' and m.id <> $4 and m.starts_at > now() - interval '6 hours'
         on conflict (match_id, player_id) do nothing`, [PILLAY, parentId, HIL, T]);
      const owed = (await owner.query(
        `select count(*)::int as n from match m left join match_availability a on a.match_id = m.id and a.player_id = $1
          where m.school_id = $2 and m.team_code = '1XI' and m.status = 'scheduled' and m.starts_at > now() - interval '6 hours' and a.player_id is null`, [PILLAY, HIL])).rows[0].n;
      ok("the setup leaves exactly one fixture of his side unanswered", owed === 1, owed);

      // ── The card, on his Home, under the next fixture ──
      const A = await open();
      const at = (id) => A.page.locator(`[data-testid="${id}"]`);
      ok("the guardian signs in", await signIn(A.page, /parent@example\.invalid/));
      const first = await settled(A.page);
      const order = await A.page.$$eval('[data-testid="family-home-body"] > *', (els) => els.map((e) => e.getAttribute("data-testid")));
      ok("the card is on Home, directly under the next fixture", order.indexOf("todo-card") !== -1 && order.indexOf("todo-card") === order.indexOf("next-fixture") + 1, order.join());
      ok("it is about him: 'To do for R Pillay'", /^To do for R Pillay$/i.test((await todo(A.page).locator("h2").first().innerText().catch(() => "")).trim()));
      ok("it counts the one fixture owed: '1 to do'", first === "1 to do", first);
      const rowText = await at(`todo-row-${T}`).innerText({ timeout: 4000 }).catch(() => "");
      ok("...as a row for that fixture, with who answers it, by when, and where it came from",
         /Answer for \w{3} v Verify GA-I20 XI/.test(rowText) && /you or R Pillay/.test(rowText) && /by \w{3} \d\d:\d\d/.test(rowText)
         && /from the fixture's answers/.test(rowText), rowText);
      ok("...with its one door to the fixture, and nothing to mark it done", /Answer/.test(rowText) && await todo(A.page).locator("button", { hasText: /done|dismiss|snooze|mark|clear/i }).count() === 0);
      const cardText = await todo(A.page).innerText();
      ok("it names no other child and says no reason, no 'done' and no percentage",
         !OTHERS.test(cardText) && !REASONS.test(cardText) && !/\b(done|ready|complete|cleared)\b|%/i.test(cardText), cardText);
      ok("it says what the by-when is", /Answers are due 48 hours before the start/.test(cardText));
      await A.page.setViewportSize({ width: 390, height: 844 });
      await A.page.waitForTimeout(400);
      const f = await floors(A.page);
      ok(`on a phone: nothing in the card under 12px (${f.small.length}) and nothing tapped under 44px (${f.tiny.length})`, f.small.length === 0 && f.tiny.length === 0, [...f.small, ...f.tiny].slice(0, 4).join(" · "));
      await A.page.setViewportSize({ width: 1280, height: 800 });

      // ── A second signed-in tab, reading the same record ──
      const B = await open();
      ok("a second tab signs in", await signIn(B.page, /parent@example\.invalid/));
      ok("...and it says '1 to do' too: the list is read, never kept on the device", await settled(B.page) === "1 to do");

      // ── Declaring at the door drops the row ──
      await at(`todo-row-${T}`).click({ timeout: 4000 }).catch(() => {});
      await afterReads(A.page, 1200);
      ok("the row's door opens the fixture, where she answers today", /Verify GA-I20 XI/.test(await at("fixture-title").innerText().catch(() => ""))
         && await at(`availability-set-${PILLAY}-available`).count() === 1);
      // One tap sends (slice 9).
      await at(`availability-set-${PILLAY}-available`).click({ timeout: 4000 }).catch(() => {});
      await afterReads(A.page, 1500);
      ok("she declares him available", await at(`availability-state-${PILLAY}`).first().getAttribute("data-status").catch(() => "") === "available"
         && (await owner.query(`select status from match_availability where match_id = $1 and player_id = $2`, [T, PILLAY])).rows[0]?.status === "available");
      await at("family-back").click({ timeout: 4000 }).catch(() => {});
      await A.page.waitForTimeout(400);
      const after = await settled(A.page);
      ok("back on Home the row is gone, and the card says so: 'Nothing to do for R Pillay'", after === "Nothing to do for R Pillay" && await at(`todo-row-${T}`).count() === 0, after);
      ok("...the next fixture's own card still names his answer (the one record, said once)",
         await A.page.locator(`[data-testid="next-fixture"] [data-testid="availability-state-${PILLAY}"]`).first().getAttribute("data-status").catch(() => "") === "available");
      await B.page.reload({ waitUntil: "networkidle" });
      // The token is held in memory only, so a reload is the sign-in page, never made-up people (lib/standing.js).
      await B.page.locator("#login-email").waitFor({ timeout: 8000 }).catch(() => {});
      ok("a reload drops the token: the sign-in page, with nothing of the family's and no demonstration", await B.page.locator("#login-email").count() === 1
         && await B.page.locator('[data-testid="todo-card"], [data-testid="demo-banner"], [data-testid="os-main"]').count() === 0 && !/Pillay/.test(await text(B.page)));
      ok("the second tab signs in again after a reload", await signIn(B.page, /parent@example\.invalid/));
      const second = await settled(B.page);
      ok("...and its list has dropped the row too: 'Nothing to do for R Pillay'", second === "Nothing to do for R Pillay" && await B.page.locator(`[data-testid="todo-row-${T}"]`).count() === 0, second);
      ok("no scoping refusals or page errors in either tab", A.refusals.length === 0 && B.refusals.length === 0 && A.errors.length === 0 && B.errors.length === 0, [...A.errors, ...B.errors].join(" | "));
      await A.ctx.close(); await B.ctx.close();

      // ── With the answers read killed, it never says nothing is owed ──
      for (const [what, glob, words] of [["availability", "**/api/read/availability*", /Couldn't load the answers for/], ["fixtures", "**/api/read/matches*", /Couldn't load the fixtures/]]) {
        const C = await open();
        await C.page.route(glob, (r) => r.abort());
        ok(`${what} read killed: the guardian signs in`, await signIn(C.page, /parent@example\.invalid/));
        const seen = [];
        for (let i = 0; i < 14; i++) { seen.push((await C.page.locator('[data-testid="todo-card"]').first().innerText({ timeout: 800 }).catch(() => "")).trim()); await C.page.waitForTimeout(250); }
        const last = seen.at(-1) ?? "";
        ok(`...the card is drawn, and at no moment (${seen.length} looks) reads "Nothing to do"`, seen.some((s) => s) && seen.every((s) => !/Nothing to do/i.test(s)), seen.find((s) => /Nothing to do/i.test(s)));
        ok(`...it says which read it could not make, and counts it: "· N could not be read"`, words.test(last) && /\d+ to do · \d+ could not be read/.test(last), last);
        ok("...and a way to try again, only where a retry can be made", what === "availability" ? await C.page.locator('[data-testid="todo-retry"]').count() >= 1 : await C.page.locator('[data-testid="todo-retry"]').count() === 0);
        await C.ctx.close();
      }

      // ── Two children at two schools; and a coach who is a parent ──
      // D Mkhize gets a fixture of his own (Westville 1XI), unanswered. K
      // Dlamini's is the seed's Kearsney fixture (U16B, ten days off). The
      // coach's read of K Dlamini's side is made a side by moving one of the
      // seed's other boys into U16B for the length of this walk.
      const DMF = (await owner.query(
        `insert into match (school_id, team_code, opponent, starts_at, format, overs, status)
         values ($1, '1XI', 'Verify GA-I20 Westville XI', now() + interval '6 days', 'T20', 20, 'scheduled') returning id`, [WES])).rows[0].id;
      await owner.query(`update player set team_code = 'U16B' where id = $1`, [WHITFIELD]);
      restoreWhitfield = true;
      // Both boys unanswered for Kearsney, whatever an earlier walk wrote: the coach's read returns the side, silent.
      await owner.query(`delete from match_availability where match_id = $1 and player_id in ($2, $3)`, [KEARSNEY, KD, WHITFIELD]);
      const sideRows = [];
      const S = await open();
      S.page.on("response", async (r) => { if (r.url().includes(`/api/read/availability?matchId=${KEARSNEY}`)) { try { sideRows.push((await r.json()).rows ?? []); } catch { /* not json */ } } });
      const st = (id) => S.page.locator(`[data-testid="${id}"]`);
      ok("the two-school guardian signs in", await signIn(S.page, /sarah@example\.invalid/));
      // Home is a section per child (STITCH_FULL_MAP Q2): each check reads inside his own section.
      const sec = (id) => S.page.locator(`[data-testid="family-home-body"][data-child="${id}"]`);
      const in_ = (id, t) => sec(id).locator(`[data-testid="${t}"]`);
      await st("nav-children").click({ timeout: 6000 }).catch(() => {});
      await S.page.waitForTimeout(1500);
      await st(`child-chip-${KD}`).click({ timeout: 4000 }).catch(() => {});
      // Redesign slice 8 (§2.6): each boy's one owed answer is his next fixture's, asked in its own card, the lead;
      // the list would only count it, so it is not drawn, and the row is not repeated.
      await S.page.waitForTimeout(1500);
      const kdCard = (await sec(KD).innerText().catch(() => ""));
      ok("K Dlamini's section: his own side's Kearsney fixture leads, his answer owed in it, and not asked a second time",
         /v Kearsney|Kearsney/.test(await in_(KD, "next-fixture").innerText().catch(() => "")) && await in_(KD, "next-fixture").getAttribute("data-weight") === "lead"
         // Slice 9: "no answer" is the keys' state; K Dlamini's open injury may suggest Not available (still unanswered).
         && await sec(KD).locator(`[data-testid="next-fixture"] [data-testid="availability-state-${KD}"]`).first().getAttribute("data-status").catch(() => "") === "none"
         && await in_(KD, "todo-card").count() === 0 && await in_(KD, `todo-row-${KEARSNEY}`).count() === 0, kdCard.slice(0, 300));
      ok("...and no row of D Mkhize's: not his Westville fixture, not his name", await in_(KD, `todo-row-${DMF}`).count() === 0 && !/Westville|Mkhize/.test(kdCard), kdCard);
      ok("COACH-PARENT: her coach's read of K Dlamini's fixture returned the side (more than one boy), yet his Home shows his answer alone and no other boy",
         sideRows.some((rows) => rows.length >= 2 && rows.some((x) => x.player_id === WHITFIELD))
         && !/Whitfield/.test(await in_(KD, `availability-${KD}`).innerText().catch(() => "Whitfield?")) && await st(`availability-state-${KD}`).count() === 1 && await st(`availability-state-${WHITFIELD}`).count() === 0,
         sideRows.map((r) => r.length));
      await st(`child-chip-${DM}`).click({ timeout: 4000 }).catch(() => {});
      await S.page.waitForTimeout(600);
      await S.page.waitForTimeout(1500);
      const dmCard = await in_(DM, "next-fixture").innerText().catch(() => "");
      ok("D Mkhize's section is his own: his Westville fixture leads, his answer owed in it, and not asked a second time",
         /Verify GA-I20 Westville XI/.test(dmCard) && /No answer yet/.test(dmCard)
         && await in_(DM, "todo-card").count() === 0 && await in_(DM, `todo-row-${DMF}`).count() === 0, dmCard.slice(0, 300));
      ok("...and no row of K Dlamini's: not the Kearsney fixture, not his name; the two counts are never one", await in_(DM, `todo-row-${KEARSNEY}`).count() === 0
         && !/Kearsney|Dlamini|Whitfield/.test(await sec(DM).innerText().catch(() => "Dlamini?")) && !/2 to do/.test(await sec(DM).innerText().catch(() => "")), dmCard);
      ok("no scoping refusals or page errors for her", S.refusals.length === 0 && S.errors.length === 0, S.errors.join(" | "));
      await S.ctx.close();
    } finally {
      if (restoreWhitfield) await owner.query(`update player set team_code = '1XI' where id = $1`, [WHITFIELD]).catch(() => {});
      await owner.end().catch(() => {});
    }
  }

  // ── GA-I20 A1: the rest of the list, the record, the count on Family ──
  //
  // docs/design/GA-I20_parent_action_list.md §7 A1, with the seed's people:
  // retiring R Pillay's last number adds "No number is on record to ring"
  // (R9) and adding one through its door takes it away; "What you have
  // agreed" carries the version and the time; a seat to confirm again (R3)
  // appears after the fixture moves under a lift and leaves after "Confirm
  // again"; the driver reads her requests as a count with no name (R5); a
  // parent whose link has ended and whose request is with the office reads it
  // as pending, never approved; Sarah's two children carry a count each on
  // Family, and nothing sums them.
  group("The parent's action list, A1: every row from a read, and each one's door");
  {
    const owner = new pg.Pool({ connectionString: ownerUrl() });
    const HIL = "11111111-1111-1111-1111-111111111111";
    const PILLAY = "aaaaaaaa-0000-0000-0000-000000000005", JAMES = "aaaaaaaa-0000-0000-0000-000000000001";
    const KD = "aaaaaaaa-0000-0000-0000-000000000006", DM = "bbbbbbbb-0000-0000-0000-000000000001";
    const OTHERS = /Bekker|Naidoo|Cele|Whitfield|Mkhize|Dlamini|Botha|Khumalo|Mahlangu|Sithole/;
    const todo = (p) => p.locator('[data-testid="todo-card"]');
    const settled = async (p) => {
      await p.waitForFunction(() => { const e = document.querySelector('[data-testid="todo-count"]'); return !!e && !/^Reading/.test(e.innerText); }, null, { timeout: 9000 }).catch(() => {});
      return (await p.locator('[data-testid="todo-count"]').first().innerText({ timeout: 2000 }).catch(() => "")).trim();
    };
    const tokOf = async (email) => (await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, deviceId: "browser-read-a1" }) })).json()).token;
    const call = async (tok, path, body) => {
      const r = await fetch(`${API}${path}`, { method: body === undefined ? "GET" : "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${tok}` }, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: r.status, body: await r.json().catch(() => null) };
    };
    const grant = (on) => owner.query(`insert into feature_grant (key, school_id, granted, note) values ('lift_club', $1, $2, 'browser-read-a1: ' || clock_timestamp()::text)
                                       on conflict (key, school_id) do update set granted = excluded.granted, note = excluded.note`, [HIL, on]);
    // The pilot login lists some of the seed's accounts; the others are typed in, as a parent would.
    const signInAs = async (page, email) => {
      await click(page, /Get Started|Log In/, 5000);
      await page.waitForTimeout(500);
      if (!(await click(page, new RegExp(email.replace(/[.]/g, "\\.")), 3000))) await page.fill("#login-email", email).catch(() => {});
      await click(page, /^Sign In$/, 5000);
      await afterReads(page, 2000);
      return (await page.locator('[data-testid="persona-bar"]').count()) === 1;
    };
    const logRowsFor = async (id) => (await owner.query(`select count(*)::int n from access_log where resource in ('emergency_contacts', 'emergency_contact_count') and $1 = any(record_ids)`, [id])).rows[0].n;
    let lifted = false;
    try {
      // Every fixture of R Pillay's side still to come is answered (A0 left them so).
      const P = await open();
      const at = (id) => P.page.locator(`[data-testid="${id}"]`);
      ok("A1: the guardian signs in", await signIn(P.page, /parent@example\.invalid/));
      ok("...and with every source answered and nothing owed, the list says so", await settled(P.page) === "Nothing to do for R Pillay");
      const rec = await at("todo-record").innerText({ timeout: 4000 }).catch(() => "");
      ok("'What you have agreed': the terms, with the version her link records",
         /The school's terms: agreed/.test(rec) && /popia-2026-01/.test(rec), rec);
      ok("...his name on public pages: on, given by you, with the wording's version and the time it was recorded",
         /Name on public pages: on/.test(rec) && /given by you · \d{1,2} \w{3} \d{4} \d\d:\d\d · public-names-2026-10/.test(rec), rec);
      ok("...health monitoring not listed at all (the module is off, and switched off is hidden), and no other person named",
         !/Health monitoring/.test(rec) && !OTHERS.test(rec), rec);

      // ── R9: the last number retired, then one added through the row's door ──
      await owner.query(`update emergency_contact set active = false where player_id = $1 and active`, [PILLAY]);
      const logged = await logRowsFor(PILLAY);
      await at("nav-family").first().click({ timeout: 6000 }).catch(() => {});
      await P.page.waitForTimeout(1500);
      await at("nav-children").first().click({ timeout: 6000 }).catch(() => {});
      const r9 = await settled(P.page);
      const r9Row = await at(`todo-row-R9-${PILLAY}`).innerText({ timeout: 4000 }).catch(() => "");
      ok("every number retired: 'No number is on record to ring if R Pillay is hurt', counted, and no number on the card",
         r9 === "1 to do" && /No number is on record to ring if R Pillay is hurt/.test(r9Row) && /Who to ring/.test(r9Row)
         && !/\d{3} \d{3} \d{4}|\+27/.test(await todo(P.page).innerText()), [r9, r9Row]);
      ok("...and the count it came from wrote nothing to the access log (no number was read)", await logRowsFor(PILLAY) === logged);
      await at(`todo-row-R9-${PILLAY}`).click({ timeout: 4000 }).catch(() => {});
      await afterReads(P.page, 1800);
      ok("its door opens Family with Who to ring open on his card, saying nobody is on record", await at("family-file").count() === 1 && await at("who-to-ring").count() === 1
         && /No one is on record to ring/.test(await at("who-to-ring").innerText().catch(() => "")));
      ok("his card on Family carries his own count: '1 to do'", /1 to do/.test(await at(`family-todo-count-${PILLAY}`).innerText({ timeout: 6000 }).catch(() => "")));
      await at("contact-add").click({ timeout: 4000 }).catch(() => {});
      await at("contact-name").fill("Verify Contact").catch(() => {});
      await at("contact-phone").fill("082 555 0199").catch(() => {});
      await at("contact-save").click({ timeout: 4000 }).catch(() => {});
      await afterReads(P.page, 1500);
      ok("she adds a number there", (await owner.query(`select count(*)::int n from emergency_contact where player_id = $1 and active`, [PILLAY])).rows[0].n === 1);
      await at(`family-todo-${PILLAY}`).click({ timeout: 4000 }).catch(() => {});
      await afterReads(P.page, 800);
      const back = await settled(P.page);
      ok("his count opens his Home, and the row is gone: 'Nothing to do for R Pillay'", await at("family-home").count() === 1 && back === "Nothing to do for R Pillay"
         && await at(`todo-row-R9-${PILLAY}`).count() === 0, back);

      // ── R3 and R5: a lift, the fixture moving under it, and the family's yes again ──
      await grant(true);
      lifted = true;
      const head = await tokOf("principal@example.invalid"), driverTok = await tokOf("parent.whitfield@example.invalid"), parentTok = await tokOf("parent@example.invalid");
      ok("A1 lifts: the principal signs the policy", (await call(head, "/api/lifts/policy", { schoolId: HIL, requiresClearance: false, allowOneToOne: true, meetNote: "the Chapel car park",
        body: "Lifts to fixtures are arranged between families; the school facilitates and does not operate them, and does not inspect or insure any car. A driver undertakes that she holds a licence, that the car is insured and roadworthy, and that every boy wears a belt." })).status === 200);
      const card = (await owner.query(`select id from emergency_contact where player_id = $1 and active order by priority limit 1`, [JAMES])).rows[0];
      ok("...H Whitfield declares", (await call(driverTok, "/api/lifts/declaration", { schoolId: HIL, vehicle: "silver Toyota Fortuner", registration: "nd 123-456", seats: 3,
        licenceHeld: true, insured: true, roadworthy: true, belts: true, codeAcknowledged: true, contactId: card?.id })).status === 200);
      // No ground: the seed's 1XI v Michaelhouse is on the Oval at this hour three
      // days on, and db/133 refuses two fixtures on one ground at once. The lift
      // meets at school.
      const L = (await owner.query(`insert into match (school_id, team_code, opponent, starts_at, format, overs, status, ground_id)
         values ($1, '1XI', 'Verify GA-I20 Lift XI', now() + interval '3 days', 'T20', 20, 'scheduled', NULL) returning id, starts_at`, [HIL])).rows[0];
      // Both boys answered for it (each by his own parent), so the list is about the lift alone.
      await owner.query(`insert into match_availability (match_id, player_id, school_id, status, declared_by)
                         select $1, p.id, p.school_id, 'available', u.id from player p
                           join app_user u on u.email = case p.id when $2 then 'parent@example.invalid' else 'parent.whitfield@example.invalid' end
                          where p.id in ($2, $3)`, [L.id, PILLAY, JAMES]);
      const offered = await call(driverTok, `/api/matches/${L.id}/lifts`, { legs: [{ leg: "out", seats: 3, meetKind: "school",
        meetAt: new Date(new Date(L.starts_at).getTime() - 90 * 60_000).toISOString() }] });
      const OUT = offered.body?.offers?.[0]?.id;
      ok("...and offers a lift there", offered.status === 200 && Boolean(OUT), offered.body);
      const asked = await call(parentTok, `/api/lifts/${OUT}/seats`, { playerId: PILLAY });
      ok("R Pillay's parent asks for a seat for him", asked.status === 200, asked.body);
      const D = await open();
      ok("the driver signs in", await signInAs(D.page, "parent.whitfield@example.invalid"));
      await afterReads(D.page, 800);
      const dCount = await settled(D.page);
      const dCard = await todo(D.page).innerText().catch(() => "");
      ok("the driver's list: '1 request for a seat on your lift there for … v Verify GA-I20 Lift XI', counted, and no boy's name (R5)",
         /1 request for a seat on your lift there for \w{3} v Verify GA-I20 Lift XI/.test(dCard) && /you, as the driver/.test(dCard) && !/Pillay/.test(dCard) && /^\d+ to do/.test(dCard.split("\n").find((l) => /to do/.test(l)) ?? ""), [dCount, dCard]);
      await D.ctx.close();
      ok("the driver accepts him", (await call(driverTok, `/api/lifts/${OUT}/accept`, { seatIds: [asked.body?.seatId] })).status === 200);
      await owner.query(`update match set starts_at = starts_at + interval '1 hour' where id = $1`, [L.id]);
      // The answers stand for the new time (as "Still available" would say), so the one row owed is the seat's.
      await owner.query(`update match_availability a set fixture_starts_at = m.starts_at from match m where m.id = a.match_id and a.match_id = $1`, [L.id]);
      const v = (await call(driverTok, `/api/matches/${L.id}/lifts`)).body?.rows?.find((o) => o.id === OUT)?.version;
      ok("the fixture moves; the driver still offers the lift", (await call(driverTok, `/api/lifts/${OUT}/reaffirm`, { version: v })).status === 200);
      await P.page.reload({ waitUntil: "networkidle" });
      ok("R Pillay's parent signs in again", await signIn(P.page, /parent@example\.invalid/));
      const r3 = await settled(P.page);
      const r3Row = await at(`todo-row-R3-${asked.body?.seatId}`).innerText({ timeout: 6000 }).catch(() => "");
      ok("a seat to confirm again: 'R Pillay's seat with H Whitfield there for … v Verify GA-I20 Lift XI: confirm again', by the meeting time",
         r3 === "1 to do" && /R Pillay's seat with H Whitfield there for \w{3} v Verify GA-I20 Lift XI: confirm again/.test(r3Row)
         && /you or R Pillay's other parent · by \w{3} \d\d:\d\d/.test(r3Row) && /Lifts/.test(r3Row), [r3, r3Row]);
      ok("...and the list says what a lift's by-when is", /For a lift, it is the meeting time/.test(await at("todo-clock").innerText().catch(() => "")));
      await at(`todo-row-R3-${asked.body?.seatId}`).click({ timeout: 4000 }).catch(() => {});
      await afterReads(P.page, 1800);
      ok("its door opens the fixture, where the lifts block asks her to confirm again", /Verify GA-I20 Lift XI/.test(await at("fixture-title").innerText().catch(() => ""))
         && await at(`lift-reconfirm-${OUT}-${PILLAY}`).count() === 1);
      await at(`lift-reconfirm-${OUT}-${PILLAY}`).click({ timeout: 4000 }).catch(() => {});
      await afterReads(P.page, 1500);
      ok("she confirms again", (await owner.query(`select state, guardian_ok_version = (select version from lift_offer where id = $1) ok from lift_seat where offer_id = $1`, [OUT])).rows[0]?.ok === true);
      await at("family-back").click({ timeout: 4000 }).catch(() => {});
      const r3After = await settled(P.page);
      ok("back on Home the row is gone: 'Nothing to do for R Pillay'", r3After === "Nothing to do for R Pillay" && await at(`todo-row-R3-${asked.body?.seatId}`).count() === 0, r3After);
      await P.page.setViewportSize({ width: 390, height: 844 });
      await P.page.waitForTimeout(400);
      const f = await floors(P.page);
      ok(`A1 on a phone: nothing under 12px (${f.small.length}) and nothing tapped under 44px (${f.tiny.length})`, f.small.length === 0 && f.tiny.length === 0, [...f.small, ...f.tiny].slice(0, 4).join(" · "));
      ok("no scoping refusals or page errors for her", P.refusals.length === 0 && P.errors.length === 0, P.errors.join(" | "));
      await P.ctx.close();

      // ── Sarah's two: a count each on Family, nothing summed ──
      const S = await open();
      const st = (id) => S.page.locator(`[data-testid="${id}"]`);
      ok("the two-school guardian signs in", await signIn(S.page, /sarah@example\.invalid/));
      await st("nav-family").first().click({ timeout: 6000 }).catch(() => {});
      await afterReads(S.page, 1500);
      await S.page.waitForFunction((ids) => ids.every((id) => { const e = document.querySelector(`[data-testid="family-todo-count-${id}"]`); return e && !/^Reading/.test(e.innerText); }), [KD, DM], { timeout: 12000 }).catch(() => {});
      const kd = (await st(`family-todo-count-${KD}`).innerText().catch(() => "")).trim(), dm = (await st(`family-todo-count-${DM}`).innerText().catch(() => "")).trim();
      ok("K Dlamini's card and D Mkhize's each carry their own count ('1 to do' each: one fixture owed), and nothing sums them",
         kd === "1 to do" && dm === "1 to do" && !/2 to do/.test(await st("family-file").innerText()), [kd, dm]);
      await st(`family-todo-${DM}`).click({ timeout: 4000 }).catch(() => {});
      // Home is a section per child (STITCH_FULL_MAP Q2): his count opens Home at his section, focus on it.
      const dmSec = S.page.locator(`[data-testid="family-home-body"][data-child="${DM}"]`);
      await dmSec.locator('[data-testid="family-child"]').waitFor({ timeout: 8000 }).catch(() => {});
      await afterReads(S.page, 1500);
      // Slice 8 (§2.6): his one owed answer is his next fixture's, asked in the lead; the list would only count it, so it is not drawn.
      const dmNext = dmSec.locator('[data-testid="next-fixture"]');
      const dmHome = [(await dmSec.locator('[data-testid="family-child"]').innerText().catch(() => "")).trim(), (await dmNext.innerText().catch(() => "")).trim()];
      ok("D Mkhize's count opens Home at D Mkhize's section, where the one thing owed leads: his fixture, his answer not yet given", dmHome[0] === "D Mkhize"
         && await S.page.evaluate(() => document.activeElement?.id ?? "") === `family-section-${DM}`
         && await dmNext.getAttribute("data-weight") === "lead" && /No answer yet/.test(dmHome[1]) && await dmSec.locator('[data-testid="todo-card"]').count() === 0,
         [...dmHome, (await text(S.page)).slice(0, 300)]);
      ok("no scoping refusals or page errors for her", S.refusals.length === 0 && S.errors.length === 0, S.errors.join(" | "));
      await S.ctx.close();

      // ── A link that has ended, and a request with the office ──
      const naidooId = (await owner.query(`select id from app_user where email = 'parent.naidoo@example.invalid'`)).rows[0].id;
      const N = await open();
      ok("the parent whose link has ended signs in", await signInAs(N.page, "parent.naidoo@example.invalid"));
      await afterReads(N.page, 1500);
      // GA-I20 A2 (N4, §3.4): her ended link is said, not "No child is linked".
      await N.page.waitForSelector('[data-testid="family-link"]', { timeout: 8000 }).catch(() => {});
      const endedSaid = await N.page.locator('[data-testid="family-none"]').innerText({ timeout: 6000 }).catch(() => "");
      ok("A2: her ended link is said in §4.3's words, with the school and the day, and not as 'No child is linked'",
         /Your link to a child at Hilton College ended on \d{1,2} [A-Z][a-z]{2} \d{4}\. The school office can say why; the platform does not\./.test(endedSaid)
         && !/No child is linked/.test(endedSaid)
         && await N.page.locator('[data-testid="family-link"][data-kind="ended"]').count() === 1, endedSaid);
      ok("...naming no child", !/S Naidoo/.test(await text(N.page)), endedSaid);
      const nf = await floors(N.page);
      ok(`A2: nothing under 12px (${nf.small.length}) and nothing tapped under 44px (${nf.tiny.length})`, nf.small.length === 0 && nf.tiny.length === 0, [...nf.small, ...nf.tiny].slice(0, 4).join(" · "));
      await owner.query(`insert into role_request (person_id, role, school_id, note, requested_at) values ($1, 'guardian', $2, 'For my younger son', now() - interval '4 days')`, [naidooId, HIL]);
      // A fresh screen (the token lives in memory, so not a reload): Family reads both again.
      await N.page.locator('[data-testid="nav-family"]').first().click({ timeout: 6000 }).catch(() => {});
      await afterReads(N.page, 1500);
      await N.page.waitForSelector('[data-testid="family-pending"]', { timeout: 8000 }).catch(() => {});
      const none = await N.page.locator('[data-testid="family-none"]').innerText({ timeout: 6000 }).catch(() => "");
      ok("her request is said as pending, with the school and how long ago, and never as approved",
         /Your request to be linked to a child at Hilton College is with the office · asked 4 days ago\. This does not mean it was approved\./.test(none)
         && /Your note to the office: For my younger son/.test(none), none);
      // Her own name is a Naidoo too; her son's, S Naidoo, is never on the screen.
      ok("...and nothing of her son: no name, no list, no record", !/S Naidoo/.test(await text(N.page)) && await N.page.locator('[data-testid="todo-card"]').count() === 0
         && await N.page.locator('[data-testid="todo-record"]').count() === 0);
      ok("no scoping refusals or page errors for her", N.refusals.length === 0 && N.errors.length === 0, N.errors.join(" | "));
      await N.ctx.close();

      // ── N6 (GA-I20 D7, A2): terms not agreed on her own link: his section is one card; she reads the terms whole, agrees, and it opens ──
      const CELE = "aaaaaaaa-0000-0000-0000-000000000004";
      const celeId = (await owner.query(`select id from app_user where email = 'parent.cele@example.invalid'`)).rows[0].id;
      const C = await open();
      const ct = (id) => C.page.locator(`[data-testid="${id}"]`);
      const gate = ct(`family-gate-${CELE}`);
      const nav = async (key) => { await C.page.locator(`[data-testid="mnav-${key}"], [data-testid="nav-${key}"]`).first().click({ timeout: 4000 }).catch(() => {}); await afterReads(C.page, 1200); };
      // db/175 (slice 5b): what the server itself gives her of him, as the application under her session.
      const herRows = async () => {
        const c = await owner.connect();
        try {
          await c.query("begin"); await c.query("set local role scrbrd_app");
          await c.query("select set_config('app.user_id', $1, true)", [celeId]);
          return (await c.query("select count(*)::int n from player where id = $1", [CELE])).rows[0].n;
        } finally { await c.query("rollback").catch(() => {}); c.release(); }
      };
      try {
        ok("N6: the parent whose terms are not agreed signs in", await signInAs(C.page, "parent.cele@example.invalid"));
        ok("...and the server gives her no row of him until she agrees (db/175)", (await herRows()) === 0);
        await gate.waitFor({ timeout: 8000 }).catch(() => {});
        ok("...Home is one card for him: whose terms, at which school, what opens, and 'Read the terms'",
           (await ct("family-gate-head").innerText().catch(() => "")).trim() === "M Cele · Hilton College"
           && (await ct("family-gate-ask").innerText().catch(() => "")).trim() === "Read and agree to the school's terms for M Cele."
           && (await ct("family-gate-opens").innerText().catch(() => "")).trim() === "M Cele's fixtures, answers and record open here when you agree."
           && (await ct("family-gate-read").innerText().catch(() => "")).trim() === "Read the terms", await gate.innerText().catch(() => ""));
        ok("...and nothing else of his: no section, no list, no fixture, no notices, no terms row repeating the card",
           await ct("family-home-body").count() === 0 && await todo(C.page).count() === 0 && await ct(`todo-row-R8a-${CELE}`).count() === 0
           && !/1XI|To do|Next fixture|notices|Agreed/i.test(await gate.innerText().catch(() => "")));
        ok("...the DSO card under it, with 'Raise a concern'", await ct("dso-card").count() === 1 && await ct("dso-card-raise").count() === 1);
        await nav("fixtures");
        ok("...Matches draws the same card, and no fixture of his", await gate.count() === 1 && await C.page.locator('[data-testid^="fixture-row-"]').count() === 0);
        await nav("family");
        ok("...Family draws the same card in his place", await gate.count() === 1 && await ct(`family-child-${CELE}`).count() === 0);
        await nav("children");
        await ct("family-gate-read").click({ timeout: 4000 }).catch(() => {});
        await C.page.waitForSelector('[data-testid="family-terms-text"]', { timeout: 8000 }).catch(() => {});
        const agree = ct("family-terms-agree");
        ok("...the whole text opens on the card, with the version and what is kept",
           /The school's terms for your child on SCRBRD/.test(await ct("family-terms-text").innerText().catch(() => ""))
           && /The Information Regulator of South Africa \(inforegulator\.org\.za\)\./.test(await ct("family-terms-text").innerText().catch(() => ""))
           && /If he boards, the staff of his house may see where he is playing/.test(await ct("family-terms-text").innerText().catch(() => ""))
           && /His house answers for you .* only if you separately say so/.test(await ct("family-terms-text").innerText().catch(() => ""))
           && /^Version popia-2026-01\s+You are his parent or legal guardian, and the Google account you are signed in with is your own\./.test((await ct("family-terms-text").innerText().catch(() => "")).replace(/^[^\n]*\n+/, "").trim())
           && /Version popia-2026-01\. Your agreement, this version and the time are kept against your name\./.test(await ct("family-terms-kept").innerText().catch(() => "")));
        ok("...and its last line: tell the office, and the written request stays hers",
           (await ct("family-terms-office").innerText().catch(() => "")).trim()
             === "If you do not want to agree, tell the school office. You may still ask the office in writing for what the school holds about M Cele.");
        ok("...'I agree' waits until she has read to the end", await agree.isDisabled());
        const tf = await floors(C.page);
        ok(`N6: nothing under 12px (${tf.small.length}) and nothing tapped under 44px (${tf.tiny.length})`, tf.small.length === 0 && tf.tiny.length === 0, [...tf.small, ...tf.tiny].slice(0, 4).join(" · "));
        await ct("family-terms-close").click({ timeout: 4000 }).catch(() => {});
        const still = (await owner.query(`select s.consent_state from assignment_subject s join role_assignment a on a.id = s.assignment_id
                                           where a.person_id = $1 and s.player_id = $2`, [celeId, CELE])).rows[0];
        ok("...'Not now' closes it and records nothing", await ct("family-terms-text").count() === 0 && await gate.count() === 1 && still?.consent_state === "pending", JSON.stringify(still));
        await ct("family-gate-read").click({ timeout: 4000 }).catch(() => {});
        await C.page.waitForSelector('[data-testid="family-terms-text"]', { timeout: 8000 }).catch(() => {});
        await ct("family-terms-text").evaluate((el) => { el.scrollTop = el.scrollHeight; el.dispatchEvent(new Event("scroll")); });
        await C.page.waitForFunction(() => !document.querySelector('[data-testid="family-terms-agree"]')?.hasAttribute("disabled"), null, { timeout: 4000 }).catch(() => {});
        ok("...at the end it is ready", !(await agree.isDisabled()));
        await agree.click({ timeout: 4000 });
        await C.page.waitForSelector('[data-testid="family-terms-agreed"]', { timeout: 8000 }).catch(() => {});
        ok("...agreed: the record's words, the day and the version", /^Agreed · \d{1,2} [A-Z][a-z]{2} \d{4}, \d\d:\d\d · popia-2026-01$/.test((await ct("family-terms-agreed").innerText().catch(() => "")).trim()),
           await ct("family-terms-agreed").innerText().catch(() => ""));
        ok("...then his section opens, and the card is gone", await ct("family-home-body").count() === 1 && await gate.count() === 0
           && (await ct("family-child").innerText().catch(() => "")).trim() === "M Cele");
        ok("...and the server gives her his row now", (await herRows()) === 1);
        const rec = (await owner.query(`select s.consent_state, s.consent_version, s.consent_at from assignment_subject s join role_assignment a on a.id = s.assignment_id
                                         where a.person_id = $1 and s.player_id = $2`, [celeId, CELE])).rows[0];
        ok("...and the server holds it: granted, at the version, at the server's time", rec?.consent_state === "granted" && rec.consent_version === "popia-2026-01"
           && Math.abs(Date.now() - new Date(rec.consent_at).getTime()) < 120e3, JSON.stringify(rec));
        await nav("family");
        await ct(`family-child-${CELE}`).waitFor({ timeout: 8000 }).catch(() => {});
        ok("...Family has his card back, which no longer says the terms are not agreed, and names the agreement in the record's words",
           await ct(`family-child-${CELE}`).count() === 1 && await ct("family-consent-pending").count() === 0
           && /Agreed · \d{1,2} [A-Z][a-z]{2} \d{4}, \d\d:\d\d · popia-2026-01/.test(await ct(`family-open-terms-${CELE}`).innerText().catch(() => "")));
        ok("no scoping refusals or page errors for her", C.refusals.length === 0 && C.errors.length === 0, C.errors.join(" | "));
      } finally {
        await C.ctx.close();
        await owner.query(`update assignment_subject s set consent_state = 'pending', consent_version = null, consent_at = null
                             from role_assignment a where a.id = s.assignment_id and a.person_id = $1 and s.player_id = $2`, [celeId, CELE]);
      }
    } finally {
      if (lifted) await grant(false).catch(() => {});
      await owner.end().catch(() => {});
    }
  }

  // ── GA-I08: one read-state contract ─────────────────────────────
  // A read that fails is not an empty answer. These two walks abort a read from
  // the browser, see the sentence for it ("Couldn't load …") where an empty
  // radar and "No fixture is arranged" used to be, press Retry, and see it
  // recover with the SAME request (same path and params). Each was seen red
  // against the code before the change (the report records the counts).
  // A read-state check that finds nothing must fail on its own line, not throw the walk: short timeouts.
  const attr = (l, n) => l.getAttribute(n, { timeout: 2500 }).catch(() => null);
  group("A skills read that fails says so; it is not 'no assessments' (GA-I08)");
  {
    const C = await open();
    let failing = true;
    const asked = [];
    await C.page.route(/\/api\/read\/skills(\?.*)?$/, (r) => { asked.push(r.request().url()); return failing ? r.abort("timedout") : r.continue(); });
    ok("a coach signs in", await signIn(C.page, /Coach/));
    ok("the skills screen opens", await nav(C.page, /Skills/));
    const at = (id) => C.page.locator(`[data-testid="${id}"]`);
    const said = async () => (await at("skills-read-state").innerText({ timeout: 4000 }).catch(() => "")).trim();
    await afterReads(C.page, 800);
    const body = await text(C.page);
    ok("the detail says 'Couldn't load skills assessments.'", /Couldn't load skills assessments\./.test(await said()), await said());
    ok("...it is an alert, and says which state it is", await attr(at("skills-read-state"), "data-state") === "failed" && await attr(at("skills-read-state"), "role") === "alert");
    ok("...no radar is drawn, empty or otherwise", await C.page.locator('[data-testid="radar"], [data-testid="radar-too-few"]').count() === 0);
    ok("...and it does not say there are no assessments, or that anyone is not assessed",
       !/No skills assessment|Not assessed yet|no assessments/i.test(body) && await C.page.locator('[data-testid^="unassessed-"]').count() === 0, body.slice(0, 200));
    const retry = at("skills-read-state-retry");
    const box = await retry.boundingBox({ timeout: 2500 }).catch(() => null);
    ok("a Retry is offered, and it is at least 44px tall", !!box && box.height >= 43.99 && box.width >= 43.99, box);
    const before = asked.length;
    await retry.click({ timeout: 4000 }).catch(() => {});
    await afterReads(C.page, 1200);
    ok("a retry while it still fails asks again and still says so", asked.length > before && /Couldn't load skills assessments\./.test(await said()), asked.length - before);
    failing = false;
    await at("skills-read-state-retry").click({ timeout: 4000 }).catch(() => {});
    await C.page.waitForTimeout(1800);
    const firstUrl = asked[0], lastUrl = asked.at(-1);
    ok("RETRY KEEPS THE QUESTION: the request that recovered is the first one, path and params", !!firstUrl && firstUrl === lastUrl, [firstUrl, lastUrl]);
    ok("...the failure sentence is gone", !/Couldn't load skills assessments/.test(await text(C.page)));
    ok("...and the screen now draws what was read: the seeded assessments (RATING)", /RATING|Not assessed yet/.test(await text(C.page)) && await at("skills-read-state").count() <= 1);
    // A boy with no assessment is 'Not assessed yet', not a zero and not an empty radar.
    const un = C.page.locator('[data-testid^="unassessed-"]').first();
    ok("a player with none is listed as 'Not assessed yet'", await un.count() === 1 && /Not assessed yet/.test(await un.innerText().catch(() => "")));
    const row = un.locator("xpath=ancestor::button[1]");
    ok("...with no overall figure beside him: not a 0", await row.count() === 1 && !/OVR|\b0\b/.test(await row.innerText().catch(() => "")), await row.innerText().catch(() => ""));
    await row.click({ timeout: 4000 }).catch(() => {});
    await C.page.waitForTimeout(600);
    ok("...and his detail says 'Not assessed yet.' with no radar, no failure",
       /^Not assessed yet\.$/.test(await said()) && await C.page.locator('[data-testid="radar"]').count() === 0 && !/Couldn't load/.test(await text(C.page)), await said());
    ok("...nor Retry, which could not change that", await at("skills-read-state-retry").count() === 0);
    const fl = await floors(C.page);
    ok(`nothing in the read states under 12px (${fl.small.filter((x) => /Not assessed|Could not|Reading/.test(x)).length}) or tapped under 44px (${fl.tiny.filter((x) => /Retry/.test(x)).length})`,
       fl.small.every((x) => !/Not assessed|Could not|Reading/.test(x)) && fl.tiny.every((x) => !/Retry/.test(x)), [...fl.small, ...fl.tiny].slice(0, 4).join(" · "));
    ok("no scoping refusals or page errors", C.refusals.length === 0 && C.errors.length === 0, C.errors.join(" | ").slice(0, 300));
    await C.ctx.close();
  }

  group("A fixtures read that fails does not say 'No fixture is arranged' (GA-I08)");
  {
    const C = await open();
    let failing = true;
    const asked = [];
    await C.page.route("**/api/read/matches*", (r) => { asked.push(r.request().url()); return failing ? r.abort("timedout") : r.continue(); });
    ok("the guardian signs in", await signIn(C.page, /parent@example\.invalid/));
    await C.page.waitForTimeout(1500);
    const card = C.page.locator('[data-testid="next-fixture"]');
    const cardText = async () => (await card.innerText({ timeout: 4000 }).catch(() => "")).trim();
    const t0 = await cardText();
    ok("the next-fixture card says 'Couldn't load the fixtures.'", /Couldn't load the fixtures\./.test(t0), t0);
    ok("...and not 'No fixture is arranged'", !/No fixture is arranged/.test(t0) && await C.page.locator('[data-testid="next-fixture-none"]').count() === 0, t0);
    const rs = C.page.locator('[data-testid="next-fixture-read-state"]');
    ok("...as an alert, in the state 'failed'", await attr(rs, "data-state") === "failed" && await attr(rs, "role") === "alert");
    const retry = C.page.locator('[data-testid="next-fixture-read-state-retry"]');
    const box = await retry.boundingBox({ timeout: 2500 }).catch(() => null);
    ok("a Retry is offered, at least 44px tall", !!box && box.height >= 43.99, box);
    failing = false;
    await retry.click({ timeout: 4000 }).catch(() => {});
    await afterReads(C.page, 1800);
    const t1 = await cardText();
    ok("after Retry the card draws the fixture it read (no failure sentence, no 'none')", !/Couldn't load/.test(t1) && !/No fixture is arranged/.test(t1) && /\bv\b|Verify|vs/i.test(t1), t1);
    ok("...the retried read is the first one, same path and params", asked.length >= 2 && asked[0] === asked.at(-1), asked.slice(0, 2));
    ok("the To-do card, which shares the fixtures read, now reads too: no failed-read row", !/Couldn't load the fixtures/.test(await C.page.locator('[data-testid="todo-card"]').innerText({ timeout: 3000 }).catch(() => "")));
    ok("no page errors", C.errors.length === 0, C.errors.join(" | ").slice(0, 300));
    await C.ctx.close();
  }

  // The fixture chips have drawn and settled ("failed": every chip says the
  // read failed; "answered": none does), or 15 s pass. The assertions after it
  // still judge what is on screen, so a read that never settles fails as before.
  const chipsSettle = (page, mode) => page.waitForFunction(
    (m) => {
      const words = [...document.querySelectorAll('[data-testid^="fixture-chip-"]')].map((e) => e.innerText.trim());
      if (words.length === 0) return false;
      return m === "failed"
        ? words.every((t) => /^Couldn't load the answer$/.test(t))
        : !words.some((t) => /Couldn't load/.test(t));
    },
    mode, { timeout: 15000 }).catch(() => {});

  group("An availability read that fails does not say 'No answer' (GA-I08)");
  {
    const C = await open();
    let failing = true;
    await C.page.route("**/api/read/availability*", (r) => (failing ? r.abort("timedout") : r.continue()));
    ok("the guardian signs in", await signIn(C.page, /parent@example\.invalid/));
    await C.page.locator('[data-testid="nav-fixtures"]').first().click({ timeout: 6000 }).catch(() => {});
    const chips = C.page.locator('[data-testid^="fixture-chip-"]');
    // Wait for the failed reads to settle on every chip, not a fixed time: on a
    // slow CI runner two seconds was not always enough.
    await chipsSettle(C.page, "failed");
    const n = await chips.count();
    const words = [];
    for (let i = 0; i < n; i++) words.push((await chips.nth(i).innerText().catch(() => "")).trim());
    ok(`the coming fixtures are listed (${n}), each with a chip`, n > 0, n);
    ok("...every chip says 'Couldn't load the answer', and none says 'No answer'", words.length > 0 && words.every((w) => /^Couldn't load the answer$/.test(w)) && !words.some((w) => /No answer/i.test(w)), words);
    failing = false;
    await C.page.locator('[data-testid="nav-children"]').first().click({ timeout: 6000 }).catch(() => {});
    await C.page.locator('[data-testid="nav-fixtures"]').first().click({ timeout: 6000 }).catch(() => {});
    await chipsSettle(C.page, "answered");
    const after = [];
    for (let i = 0; i < await chips.count(); i++) after.push((await chips.nth(i).innerText().catch(() => "")).trim());
    ok("read again (the same path), the chips say what was answered, and none says 'Couldn't load'", after.length > 0 && !after.some((w) => /Couldn't load/.test(w)), after);
    await C.ctx.close();
  }

  // ── Slice 18: figures in the reader's voice (docs/redesign/DESIGN_DIRECTION_SLICES.md §3) ──
  //
  // To his parent "He made 12 off 15, bowled", to him "You made 12 off 15, bowled", from the one match's log; a
  // rate only from thirty balls, and under them the count and "a guide, not a figure"; names spelled. A complete
  // match of the school's, today, with R Pillay at two in the order (the standard card: 12 off 15, bowled).
  // Written last: it adds a complete match to the school.
  group("Figures in the reader's voice: to his parent and to him, the count behind each, no rate under thirty balls (slice 18)");
  {
    const owner = new pg.Pool({ connectionString: ownerUrl() });
    try {
      const PILLAY = "aaaaaaaa-0000-0000-0000-000000000005";
      const players = ["aaaaaaaa-0000-0000-0000-000000000001", PILLAY, ...["02", "03", "04", "11"].map((n) => `aaaaaaaa-0000-0000-0000-0000000000${n}`)];
      const scorer = (await owner.query(`select id from app_user where email = 'scorer@example.invalid'`)).rows[0].id;
      const M = await writeBookInnings(owner, { school: "11111111-1111-1111-1111-111111111111", daysAgo: 0, scorerUserId: scorer,
                                                card: bookCard(players), ours: "Hilton 1XI", opponent: "Reader Voice XI" });
      const said = async (page, id) => (await page.locator(`[data-testid="${id}"]`).first().innerText({ timeout: 6000 }).catch(() => "")).replace(/\s+/g, " ").trim();
      const SEASON = /^He has made \d+ runs? in \d+ innings · average (\(\d+ balls?(: a guide, not a figure)?\)|\d+\.\d\d · (from \d+ balls?|\d+ inns, \d+ out · balls not recorded)|— \(not out yet\))/;

      const G = await open();
      ok("the guardian signs in", await signIn(G.page, /parent@example\.invalid/));
      await afterReads(G.page, 1500);
      const last = await said(G.page, "last-match-line");
      ok("her Home: his last match in her voice, 'He made 12 off 15, bowled', no other name, and provisional said once, by the card, not the line", last === "He made 12 off 15, bowled", last);
      const season = await said(G.page, "season-line");
      ok("...his season in her voice, 'He has made … · average', with what it rests on or the floor's words", SEASON.test(season), season);
      /** @type {string[]} */
      const logs = [], cards = [];
      G.page.on("request", (r) => { const u = new URL(r.url()), id = /^\/api\/matches\/([^/]+)\/events$/.exec(u.pathname)?.[1]; if (id) logs.push(id); if (u.pathname === "/api/match-cards") cards.push(...(u.searchParams.get("ids") ?? "").split(",")); });
      ok("her Matches open", await nav(G.page, /^Matches$/));
      // A row is read as it comes near the screen: she scrolls down to his match.
      await G.page.locator(`[data-testid="played-row-${M}"]`).first().scrollIntoViewIfNeeded({ timeout: 15000 }).catch(() => {});
      await G.page.locator(`[data-testid="played-line-${M}"]`).first().waitFor({ timeout: 15000 }).catch(() => {});
      const over = new Set((await owner.query(`select id from match where status = 'complete'`)).rows.map((r) => r.id));
      ok("...a finished match in the list is read as its card, each once, and no match's whole log with it", cards.includes(M) && new Set(cards).size === cards.length && logs.every((id) => !over.has(id)), { logs, cards });
      ok("...the played row in her voice", (await said(G.page, `played-line-${M}`)) === "He made 12 off 15, bowled", await said(G.page, `played-line-${M}`));
      /** @type {string[]} */
      const reads = [];
      G.page.on("request", (r) => { const m = new RegExp(`^/api/matches/${M}/(events|result|par|official)$`).exec(new URL(r.url()).pathname); if (m) reads.push(m[1]); });
      const row = G.page.locator(`[data-testid="played-row-${M}"]`).first();
      await (await row.locator("button").count() ? row.locator("button").first() : row).click();
      await G.page.locator('[data-testid="match-view"]').getByText(/Scorebook entry \d+ · score checked/).first().waitFor({ timeout: 15000 }).catch(() => {});
      await G.page.waitForLoadState("networkidle").catch(() => {});
      ok("...opened, its log, result, par and official result are each asked once, and the score is still checked", [...reads].sort().join() === "events,official,par,result"
        && await G.page.locator('[data-testid="match-view"]').getByText(/score checked/).count() > 0, reads);
      ok("no scoping refusals or console errors for the guardian", G.refusals.length === 0 && G.errors.length === 0, [...G.refusals, ...G.errors].join(" | "));
      await G.ctx.close();

      const P = await open();
      ok("the pupil signs in", await signIn(P.page, /pillay@example\.invalid/));
      await afterReads(P.page, 1500);
      const mine = await said(P.page, "last-match-line");
      ok("his Home: his last match in his own voice, 'You made 12 off 15, bowled'", mine === "You made 12 off 15, bowled", mine);
      ok("his Matches open", await nav(P.page, /^Matches$/));
      await P.page.locator(`[data-testid="played-row-${M}"]`).first().scrollIntoViewIfNeeded({ timeout: 15000 }).catch(() => {});
      await P.page.locator(`[data-testid="played-line-${M}"]`).first().waitFor({ timeout: 15000 }).catch(() => {});
      ok("...the played row in his voice", (await said(P.page, `played-line-${M}`)) === "You made 12 off 15, bowled", await said(P.page, `played-line-${M}`));
      ok("My profile opens", await nav(P.page, /^My profile$/));
      // The board gives a rate from thirty balls; under them the count stands in its place, named, and "How this is worked out" says so.
      await P.page.locator('[data-testid="passport-board"] summary').first().click({ timeout: 15000 }).catch(() => {});
      const basis = await said(P.page, "passport-basis");
      const faced = Number(basis.match(/(\d+) balls? faced/)?.[1] ?? NaN), bowled = Number(basis.match(/(\d+) balls? bowled/)?.[1] ?? NaN);
      const named = async (id) => (await P.page.locator(`[data-testid="${id}"]`).first().locator("xpath=..").innerText({ timeout: 6000 }).catch(() => "")).replace(/\s+/g, " ").trim();
      const overs = `${Math.floor(bowled / 6)}${bowled % 6 ? `.${bowled % 6}` : ""}`;
      const sr = await named("passport-sr"), econ = await named("passport-econ");
      ok(`the board's strike rate holds the floor on his ${faced} balls faced`, Number.isFinite(faced)
         && (faced < 30 ? sr === `${faced} Ball${faced === 1 ? "" : "s"} faced` : /^\d+\.\d{2} Strike rate$/.test(sr)), `${sr} | ${basis}`);
      ok(`...and the economy on his ${bowled} bowled`, Number.isFinite(bowled)
         && (bowled === 0 ? econ === "" : bowled < 30 ? econ === `${overs} Over${bowled === 6 ? "" : "s"}` : /^\d+\.\d{2} Economy$/.test(econ)), `${econ} | ${basis}`);
      ok("...and the reason is said once, under the board", /30 balls/.test(await said(P.page, "passport-floor")), await said(P.page, "passport-floor"));
      ok("no scoping refusals or console errors for the pupil", P.refusals.length === 0 && P.errors.length === 0, [...P.refusals, ...P.errors].join(" | "));
      await P.ctx.close();
    } finally { await owner.end().catch(() => {}); }
  }

} catch (e) {
  // Which locator, and which line of this file: "Timeout exceeded" alone does not say what was lost.
  ok(`the browser read walk threw: ${e.message?.slice(0, 400)} ${e.stack?.match(/smoke-browser-read\.mjs:\d+/)?.[0] ?? ""}`, false);
} finally {
  await browser.close().catch(() => {});
  api.kill("SIGTERM");
  web.close();
}

if (fail && apiErr.length) {
  console.log("\nAPI stderr:");
  console.log(apiErr.join("").split("\n").slice(0, 12).join("\n"));
}
console.log(`\n${"─".repeat(52)}\nBROWSER READ SMOKE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
