#!/usr/bin/env node
/**
 * Team invite links, from a browser (docs/design/INVITE_LINKS.md §3, §7, §10; db/196; the API is tools/smoke-invite.mjs).
 *
 * The server runs with FIREBASE_TEST_KEYS and the client is the walk's own build (tools/web-test-build.mjs), as
 * tools/smoke-browser-signup.mjs has it: the walk is its own "Google". Every person and boy is invented. What it proves:
 *
 *   1. A COACH makes his side's link on Squad, Invite parents, and sees the QR, the link, its state and counts; Copy
 *      link says so; Share to WhatsApp is a wa.me/?text= address carrying the message and the link.
 *   2. SIGNED OUT, /j/<token> shows the school's name, the side and Sign in with Google, and nothing else: no boy, no
 *      coach, no count. It asks the server for nothing but the link. An ended link reads the plain sentence.
 *   3. A PARENT THE SCHOOL LISTED signs in through it, the form has the school chosen, her request goes with
 *      `invite`, and she is linked at once.
 *   4. A PARENT NOT ON THE LIST waits; the coach sees her under his link, picks a boy on his side and Confirms; he is
 *      offered no decline.
 *   5. A PARENT cannot reach the share screen (no entry on her shell; the API refuses).
 *   6. THE OFFICE: Invite parents on Management for any side; its Requests line says "via the ... link"; Decline
 *      everything from this link, one tap with a day.
 *   7. The floors (12px, 44px) at 390 and 1366, in both themes, with no sideways scroll and no page errors.
 *   8. A PARENT ALREADY SIGNED IN who taps /j/<token> has the token kept at boot, and the join form has the school.
 *
 *   node tools/migrate.mjs --reset --seed
 *   node tools/smoke-browser-invite.mjs
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { buildWebForWalk, WEB_TEST_ROOT } from "./web-test-build.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, extname } from "node:path";
import { generateKeyPairSync, createSign } from "node:crypto";
import pg from "pg";
import { appUrl, ownerUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { boyAction, destLocator } from "./walk-nav.mjs";

const WEB_PORT = port(4396);
const API_PORT = port(8996);
const API = `http://127.0.0.1:${API_PORT}`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };
const PHONE = { width: 390, height: 844 }, DESK = { width: 1366, height: 900 };
const HIL = "11111111-1111-1111-1111-111111111111";
const PROJECT = "scrbrd-os-test";
const RUN = Date.now().toString(36);
const SIDE = "U16E";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${String(d).slice(0, 300)}`); } };
const group = (t) => console.log("\n" + t);

const dir = await mkdtemp(join(tmpdir(), "scrbrd-invite-browser-"));
const keyFile = join(dir, "keys.json");
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
await writeFile(keyFile, JSON.stringify({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "walk-1", alg: "RS256", use: "sig" }] }));
const b64 = (s) => Buffer.from(s).toString("base64url");
const idToken = (uid, email, name = "Walk Parent") => {
  const t = Math.floor(Date.now() / 1000);
  const payload = { iss: `https://securetoken.google.com/${PROJECT}`, aud: PROJECT, sub: uid, email, email_verified: true, name,
    iat: t - 5, exp: t + 3600, auth_time: t - 5, firebase: { sign_in_provider: "google.com" } };
  const input = `${b64(JSON.stringify({ alg: "RS256", kid: "walk-1", typ: "JWT" }))}.${b64(JSON.stringify(payload))}`;
  const s = createSign("RSA-SHA256"); s.update(input);
  return `${input}.${s.sign(privateKey).toString("base64url")}`;
};

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development", ALLOW_DEV_LOGIN: "1",
         SESSION_SECRET: "browser-invite-secret", WEB_ORIGIN: `http://localhost:${WEB_PORT}`, FIREBASE_TEST_KEYS: keyFile, PUBLIC_TRUST_PROXY_HOPS: "0" },
  stdio: ["ignore", "pipe", "pipe"],
});
const apiErr = [];
apiProc.stderr.on("data", (d) => apiErr.push(d.toString()));

const built = buildWebForWalk();
ok("the walk's own build is made", built.ok, built.out);
const web = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x").pathname;
  let body, type;
  try { const f = join(WEB_TEST_ROOT, url === "/" ? "index.html" : url); body = await readFile(f); type = TYPES[extname(f)] ?? "application/octet-stream"; }
  catch { body = await readFile(join(WEB_TEST_ROOT, "index.html")); type = "text/html"; }
  res.writeHead(200, { "content-type": type });
  res.end(body);
});
await new Promise((r) => web.listen(WEB_PORT, r));
const browser = await chromium.launch({ ...launchOptions() });

const call = async (path, { method = "GET", token, body } = {}) => {
  const res = await fetch(API + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const pool = new pg.Pool({ connectionString: ownerUrl() });
const q = async (t, p) => (await pool.query(t, p)).rows;
const login = async (email) => (await call("/api/auth/dev-login", { method: "POST", body: { email, deviceId: "device-invite-browser" } })).body?.token;

/** A fresh context, with the walk's Google wired in: set `h.next` before pressing the button. */
async function open(path, { viewport = DESK, scheme = "light" } = {}) {
  const ctx = await browser.newContext({ viewport, colorScheme: scheme, permissions: ["clipboard-read", "clipboard-write"], ...(viewport.width < 500 ? { isMobile: true, hasTouch: true } : {}) });
  await offline(ctx);
  const h = { ctx, next: null, requests: [], errors: [], posts: [] };
  await ctx.exposeFunction("__walkGoogle", () => h.next ? { idToken: h.next, email: JSON.parse(Buffer.from(h.next.split(".")[1], "base64url").toString()).email } : null);
  const page = await ctx.newPage();
  watchReads(page);
  h.page = page;
  page.on("pageerror", (e) => h.errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) h.errors.push(m.text()); });
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (u.origin === API) h.requests.push(`${r.method()} ${u.pathname}`);
    if (r.method() === "POST" && ["/api/requests", "/api/pupil/claim"].includes(u.pathname)) { try { h.posts.push(JSON.parse(r.postData() ?? "{}")); } catch { /* not json */ } }
  });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)}; window.__SCRBRD_TEST_GOOGLE__ = () => window.__walkGoogle();`);
  await page.goto(`http://localhost:${WEB_PORT}${path}`, { waitUntil: "networkidle" });
  return h;
}
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const text = (page) => page.$eval("body", (el) => el.innerText);
const click = async (page, id, ms = 5000) => { try { await tid(page, id).click({ timeout: ms }); } catch (e) { return false; } await page.waitForTimeout(300); return true; };
async function devSignIn(h, email) {
  await h.page.getByRole("button", { name: /Get Started|Log In/ }).first().click({ timeout: 4000 }).catch(() => {});
  await h.page.waitForSelector("#login-email", { timeout: 8000 });
  await h.page.locator("#login-email").fill(email);
  await h.page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().click({ timeout: 5000 });
  await afterReads(h.page, 2500);
  return (await tid(h.page, "os-main").count()) === 1 || (await tid(h.page, "persona-bar").count()) === 1;
}
async function go(page, key) {
  const l = await destLocator(page, key);
  if (!(await l.count())) return false;
  try { await l.click({ timeout: 6000 }); } catch { return false; }
  await afterReads(page, 1500);
  return true;
}
/** Nothing read under 12px, nothing tapped under 44px, no sideways scroll, inside `region`. */
async function floors(page, region) {
  return page.evaluate((region) => {
    const small = [], tiny = [];
    const root = document.querySelector(region);
    if (!root) return { small: ["no such region " + region], tiny: [], wide: false };
    for (const n of [root, ...root.querySelectorAll("*")]) {
      if (n.closest("svg")) continue;
      const cs = getComputedStyle(n);
      const own = [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
      if (own && cs.display !== "none" && cs.visibility !== "hidden" && parseFloat(cs.fontSize) < 12) small.push(`${n.tagName} ${cs.fontSize} "${n.textContent.trim().slice(0, 30)}"`);
      if (/^(BUTTON|SELECT|TEXTAREA)$/.test(n.tagName) || (n.tagName === "INPUT" && !["checkbox", "radio"].includes(n.type)) || (n.tagName === "A" && n.getAttribute("data-testid") === "invite-whatsapp")) {
        const r = n.getBoundingClientRect();
        if (r.height && r.height < 43.5) tiny.push(`${n.tagName} ${Math.round(r.height)}px "${(n.textContent || n.id).trim().slice(0, 30)}"`);
      }
    }
    return { small, tiny, wide: document.documentElement.scrollWidth > window.innerWidth + 1 };
  }, region);
}

const mumEmail = `walk.invite.mum.${RUN}@example.invalid`;
const dadEmail = `walk.invite.dad.${RUN}@example.invalid`;
const gran = `walk.invite.gran.${RUN}@example.invalid`;
const coachEmail = `walk.invite.coach.${RUN}@example.invalid`;
const OFFICE = "registrar@example.invalid";
const boy = async (tag) => (await q(
  `insert into player (school_id, team_code, full_name, surname, squad_no, playing_role, born)
   values ($1, $2, $3, 'Inviteui', 197, 'batter', (sa_today() - make_interval(years => 15, days => 40))::date) returning id, full_name, born::text as born`,
  [HIL, SIDE, `Walk ${tag} Inviteui ${RUN}`]))[0];

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await call("/api/health"); if (r.body?.db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  await q(`update team_invite set withdrawn_at = now(), withdrawn_by = made_by, withdrawn_why = 'withdrawn' where school_id = $1 and team_code = $2 and withdrawn_at is null`, [HIL, SIDE]);
  const [cu] = await q(`insert into app_user (school_id, email, name, role) values ($1, $2, 'Walk Coach', 'coach') returning id`, [HIL, coachEmail]);
  await q(`insert into role_assignment (person_id, role, school_id, team_code, valid_from) values ($1, 'coach', $2, $3, sa_today() - 30)`, [cu.id, HIL, SIDE]);
  const A = await boy("A"), B = await boy("B");
  await q(`delete from feature_grant where key = 'family_list_links' and school_id = $1`, [HIL]);
  await q(`insert into feature_grant (key, school_id, granted, note) values ('family_list_links', $1, true, 'smoke-browser-invite')`, [HIL]);
  const office = await login(OFFICE);
  const listed = await call(`/api/family-list/${HIL}`, { method: "POST", token: office, body: { commit: true, rows: [{ playerId: A.id, email: mumEmail, kind: "guardian", relationship: "mother" }] } });
  ok("the office lists mum's address for boy A", listed.status === 200 && listed.body?.ok === true, listed.body);

  group("1. The coach makes his side's link, and sees it");
  let TOK = null, INV = null;
  {
    const c = await open("/");
    ok("the coach signs in", await devSignIn(c, coachEmail));
    ok("he opens Squad", await go(c.page, "squad"));
    await tid(c.page, "squad-invite").waitFor({ timeout: 8000 }).catch(() => {});
    ok("Invite parents is on his side's page", (await tid(c.page, "squad-invite").count()) === 1, await text(c.page));
    ok("...and nothing is read of the link until it is opened", !c.requests.some((r) => /\/invites/.test(r)));
    ok("he opens it", await click(c.page, "squad-invite-open"));
    await afterReads(c.page, 1500);
    ok("a side with no link says so", (await tid(c.page, "invite-none").count()) === 1, await text(c.page));
    ok("he makes the link", await click(c.page, "invite-make"));
    await tid(c.page, "invite-qr").waitFor({ timeout: 8000 }).catch(() => {});
    const url = (await tid(c.page, "invite-url").innerText().catch(() => "")).trim();
    TOK = /\/j\/([A-Za-z0-9_-]{22})$/.exec(url)?.[1] ?? null;
    ok("the link is /j/<token> on this site", !!TOK && url.startsWith(`http://localhost:${WEB_PORT}/j/`), url);
    const row = (await q(`select id, team_code, token from team_invite where token = $1`, [TOK]))[0];
    INV = row?.id;
    ok("it is the side's, in the database", row?.team_code === SIDE, row);
    ok("the QR is drawn", (await tid(c.page, "invite-qr").locator("path").first().getAttribute("d").catch(() => ""))?.length > 200);
    ok("its state, end date and counts are shown", /Live/.test(await tid(c.page, "invite-state").innerText()) && /ends \d+ \w{3} \d{4}/.test(await tid(c.page, "invite-ends").innerText())
       && /0 requests · 0 waiting · 0 pupil claims · 0 follows/.test(await tid(c.page, "invite-counts").innerText()));
    ok("Copy link says it is copied", (await click(c.page, "invite-copy")) && /Copied/.test(await tid(c.page, "invite-copy").innerText()));
    ok("...and the clipboard holds the link", (await c.page.evaluate(() => navigator.clipboard.readText()).catch(() => "")) === url);
    const wa = (await tid(c.page, "invite-whatsapp").getAttribute("href")) ?? "";
    ok("Share to WhatsApp is wa.me/?text= with the message and the link", wa.startsWith("https://wa.me/?text=") && decodeURIComponent(wa).includes(url) && /U16E/.test(decodeURIComponent(wa)), wa);
    const fl = await floors(c.page, '[data-testid="squad-invite"]');
    ok("the share screen: 12px, 44px, no sideways scroll (1366)", !fl.small.length && !fl.tiny.length && !fl.wide, [...fl.small, ...fl.tiny].join(" | "));
    ok("no page errors", c.errors.length === 0, c.errors.join(" | "));
    await c.ctx.close();
  }

  group("2. Signed out: the school, the side and Sign in with Google, and nothing else");
  {
    const s = await open(`/j/${TOK}`);
    await tid(s.page, "join-link-school").waitFor({ timeout: 8000 }).catch(() => {});
    const t = await text(s.page);
    ok("the school's name and the side", /Hilton College/.test(await tid(s.page, "join-link-school").innerText()) && (await tid(s.page, "join-link-side").innerText()).trim() === SIDE, t);
    ok("Sign in with Google", /Sign in with Google/.test(await tid(s.page, "join-link-google").innerText()));
    ok("no boy, no coach, no count", !/Inviteui|Walk Coach|requests|waiting|follows/i.test(t), t);
    // Staying signed in asks whether it is on (/api/health): no person's session and no data.
    ok("it asked the server for the link, whether staying signed in is on, and nothing else",
       s.requests.filter((r) => r === `GET /api/join/${TOK}`).length === 1 && s.requests.every((r) => r === `GET /api/join/${TOK}` || r === "GET /api/health"), s.requests.join(" | "));
    const fl = await floors(s.page, '[data-testid="join-link"]');
    ok("12px and 44px", !fl.small.length && !fl.tiny.length && !fl.wide, [...fl.small, ...fl.tiny].join(" | "));
    await s.ctx.close();
    const p = await open(`/j/${TOK}`, { viewport: PHONE, scheme: "dark" });
    await tid(p.page, "join-link-school").waitFor({ timeout: 8000 }).catch(() => {});
    const fp = await floors(p.page, '[data-testid="join-link"]');
    ok("at 390, in the dark: 12px, 44px, no sideways scroll", !fp.small.length && !fp.tiny.length && !fp.wide, [...fp.small, ...fp.tiny].join(" | "));
    await p.ctx.close();
    const e = await open("/j/AAAAAAAAAAAAAAAAAAAAAA");
    await tid(e.page, "join-link-words").waitFor({ timeout: 8000 }).catch(() => {});
    ok("an unknown link reads as an ended one, in plain words", /This link has ended\.?\s+Ask your coach for a new one\./.test(await text(e.page)) && (await tid(e.page, "join-link-google").count()) === 0);
    // No signal: the page says so, and Try again asks for the link once more.
    let down = true;
    await e.page.route(`**/api/join/${TOK}`, (r) => (down ? r.abort() : r.continue()));
    await e.page.goto(e.page.url().replace(/\/j\/.*$/, `/j/${TOK}`));
    await tid(e.page, "join-link-again").waitFor({ timeout: 8000 }).catch(() => {});
    ok("no signal: it says so and offers Try again", /Could not reach SCRBRD/.test(await text(e.page)) && (await tid(e.page, "join-link-again").count()) === 1);
    down = false;
    ok("Try again opens the invitation", (await click(e.page, "join-link-again")) && await tid(e.page, "join-link-school").waitFor({ timeout: 8000 }).then(() => true, () => false));
    await e.ctx.close();
  }

  group("3. A parent the school listed: linked at once");
  {
    const m = await open(`/j/${TOK}`);
    await tid(m.page, "join-link-google").waitFor({ timeout: 8000 });
    m.next = idToken(`walk-invite-mum-${RUN}`, mumEmail, "Walk Mum");
    ok("she presses Sign in with Google", await click(m.page, "join-link-google"));
    await tid(m.page, "join-invite").waitFor({ timeout: 10000 }).catch(() => {});
    const t = await text(m.page);
    ok("the form has the school chosen, and the side, and no list of schools", (await tid(m.page, "join-invite").innerText()).includes("Hilton College") && /U16E/.test(await tid(m.page, "join-invite").innerText()) && (await m.page.locator('[data-testid^="join-school-"]').count()) === 0, t);
    ok("...and no staff door, only where staff go", (await tid(m.page, "join-kind-staff").count()) === 0 && (await tid(m.page, "join-invite-staff").count()) === 1);
    ok("she says she is a parent", await click(m.page, "join-kind-parent"));
    await tid(m.page, "join-child").fill(A.full_name);
    await m.page.selectOption('[data-testid="join-relationship"]', "Mother");
    await tid(m.page, "join-born").fill(A.born);
    ok("she sends it", await click(m.page, "join-send"));
    await tid(m.page, "join-linked").waitFor({ timeout: 10000 }).catch(() => {});
    ok("it goes with the link, and she is linked at once", m.posts.at(-1)?.invite === TOK && (await tid(m.page, "join-linked").count()) === 1, JSON.stringify(m.posts.at(-1)));
    const link = (await q(`select g.verification_state, g.consent_state from role_assignment a join assignment_subject g on g.assignment_id = a.id join app_user u on u.id = a.person_id where u.email = $1 and a.role = 'guardian' and a.active and g.player_id = $2`, [mumEmail, A.id]))[0];
    ok("her link to boy A is in the database, consent pending", !!link && link.consent_state === "pending", link);
    const tagged = (await q(`select invite_id from role_request r join app_user u on u.id = r.person_id where u.email = $1`, [mumEmail]))[0];
    ok("her request is tagged with the link", tagged?.invite_id === INV, tagged);
    ok("the kept token is gone", (await m.page.evaluate(() => sessionStorage.getItem("scrbrd:invite"))) === null);
    ok("no page errors", m.errors.length === 0, m.errors.join(" | "));
    await m.ctx.close();
  }

  group("4. A parent not on the list waits; the coach confirms her for a boy of his side");
  let dadRequest = null;
  {
    const d = await open(`/j/${TOK}`);
    await tid(d.page, "join-link-google").waitFor({ timeout: 8000 });
    d.next = idToken(`walk-invite-dad-${RUN}`, dadEmail, "Walk Dad");
    await click(d.page, "join-link-google");
    await tid(d.page, "join-invite").waitFor({ timeout: 10000 }).catch(() => {});
    await click(d.page, "join-kind-parent");
    await tid(d.page, "join-child").fill(B.full_name);
    await d.page.selectOption('[data-testid="join-relationship"]', "Father");
    await click(d.page, "join-send");
    await tid(d.page, "join-sent").waitFor({ timeout: 10000 }).catch(() => {});
    ok("his request is sent, and waits", (await tid(d.page, "join-sent").count()) === 1 && (await tid(d.page, "join-linked").count()) === 0);
    dadRequest = (await q(`select r.id from role_request r join app_user u on u.id = r.person_id where u.email = $1`, [dadEmail]))[0]?.id;
    await d.ctx.close();
    const g = await open(`/j/${TOK}`);
    await tid(g.page, "join-link-google").waitFor({ timeout: 8000 });
    g.next = idToken(`walk-invite-gran-${RUN}`, gran, "Walk Gran");
    await click(g.page, "join-link-google");
    await tid(g.page, "join-invite").waitFor({ timeout: 10000 }).catch(() => {});
    await click(g.page, "join-kind-follower");
    ok("she only follows", await click(g.page, "join-follow"));
    await tid(g.page, "join-followed").waitFor({ timeout: 10000 }).catch(() => {});
    ok("...and the link counts one follow, naming nobody", (await q(`select follows from team_invite where id = $1`, [INV]))[0]?.follows === 1);
    await g.ctx.close();

    const c = await open("/");
    await devSignIn(c, coachEmail);
    await go(c.page, "squad");
    await click(c.page, "squad-invite-open");
    await tid(c.page, "invite-waiting").waitFor({ timeout: 10000 }).catch(() => {});
    ok("he sees her waiting under his link", (await tid(c.page, `invite-request-${dadRequest}`).count()) === 1, await text(c.page));
    ok("the counts say one waiting", /1 waiting/.test(await tid(c.page, "invite-counts").innerText()) && /1 follows/.test(await tid(c.page, "invite-counts").innerText()), await tid(c.page, "invite-counts").innerText());
    ok("he is offered Confirm and no decline", (await tid(c.page, `invite-confirm-${dadRequest}`).count()) === 1 && !/Decline/i.test(await tid(c.page, "invite-waiting").innerText()));
    ok("Confirm waits for a boy", await tid(c.page, `invite-confirm-${dadRequest}`).isDisabled());
    await c.page.selectOption(`[data-testid="invite-pick-${dadRequest}"]`, B.id);
    ok("he picks boy B and confirms", await click(c.page, `invite-confirm-${dadRequest}`));
    await afterReads(c.page, 1500);
    ok("it says linked, consent still to come", /Linked\. The family's consent is still to come\./.test(await text(c.page)));
    const link = (await q(`select g.verification_state, g.consent_state, g.verified_by from role_assignment a join assignment_subject g on g.assignment_id = a.id join app_user u on u.id = a.person_id where u.email = $1 and g.player_id = $2`, [dadEmail, B.id]))[0];
    ok("verified by the coach, consent pending", link?.verification_state === "verified" && link?.consent_state === "pending" && link?.verified_by === cu.id, link);
    await c.ctx.close();
  }

  group("5. A parent cannot reach the share screen");
  {
    const p = await open("/");
    await p.page.getByRole("button", { name: /Get Started|Log In/ }).first().click({ timeout: 4000 }).catch(() => {});
    await p.page.waitForSelector('[data-testid="google-button"]', { timeout: 8000 });
    p.next = idToken(`walk-invite-mum-${RUN}`, mumEmail, "Walk Mum");
    await click(p.page, "google-button");
    await p.page.waitForTimeout(2500);
    await afterReads(p.page, 1500);
    ok("she is in the family's shell", (await tid(p.page, "os-main").count()) === 1 || (await tid(p.page, "persona-bar").count()) === 1);
    ok("no Invite parents anywhere, and no way to Squad's", (await tid(p.page, "squad-invite").count()) === 0 && (await tid(p.page, "squad-invite-open").count()) === 0 && (await tid(p.page, "mgmt-tab-invites").count()) === 0);
    const tokMum = (await call("/api/auth/firebase", { method: "POST", body: { idToken: idToken(`walk-invite-mum-${RUN}`, mumEmail, "Walk Mum"), deviceId: "device-invite-browser" } })).body?.token;
    const make = await call("/api/invites", { method: "POST", token: tokMum, body: { schoolId: HIL, teamCode: SIDE } });
    const list = await call(`/api/schools/${HIL}/invites`, { token: tokMum });
    ok("the server refuses her a link, and lists her none", make.status === 403 && list.status === 200 && list.body?.rows?.length === 0, JSON.stringify([make.status, list.body]));
    await p.ctx.close();
  }

  group("6. The office: any side, 'via the link', one tap to decline everything");
  {
    const g = await open(`/j/${TOK}`);
    await tid(g.page, "join-link-google").waitFor({ timeout: 8000 });
    const eve = `walk.invite.eve.${RUN}@example.invalid`;
    g.next = idToken(`walk-invite-eve-${RUN}`, eve, "Walk Eve");
    await click(g.page, "join-link-google");
    await tid(g.page, "join-invite").waitFor({ timeout: 10000 }).catch(() => {});
    await click(g.page, "join-kind-parent");
    await tid(g.page, "join-child").fill("Somebody Else");
    await g.page.selectOption('[data-testid="join-relationship"]', "Guardian");
    await click(g.page, "join-send");
    await tid(g.page, "join-sent").waitFor({ timeout: 10000 }).catch(() => {});
    const eveReq = (await q(`select r.id from role_request r join app_user u on u.id = r.person_id where u.email = $1`, [eve]))[0]?.id;
    await g.ctx.close();

    const o = await open("/");
    ok("the office signs in", await devSignIn(o, OFFICE));
    ok("it opens Management", await go(o.page, "management"));
    await tid(o.page, "requests-panel").waitFor({ timeout: 10000 }).catch(() => {});
    ok("a request's line says which link it came through", /via the U16E link, made /.test(await tid(o.page, `request-via-link-${eveReq}`).innerText().catch(() => "")), await tid(o.page, "requests-panel").innerText().catch(() => "no panel"));
    ok("it has an Invite parents tab", await click(o.page, "mgmt-tab-invites"));
    await afterReads(o.page, 1500);
    await o.page.selectOption('[data-testid="invite-side"]', SIDE).catch(() => {});
    await tid(o.page, "invite-card").waitFor({ timeout: 8000 }).catch(() => {});
    ok("it sees the side's link, any side", (await tid(o.page, "invite-card").getAttribute("data-team")) === SIDE && (await tid(o.page, "invite-qr").count()) === 1, await text(o.page));
    ok("the office has Decline everything, and the coach's Confirm list is not its own", (await tid(o.page, "invite-decline-open").count()) === 1 && (await tid(o.page, "invite-waiting").count()) === 0);
    await click(o.page, "invite-decline-open");
    ok("it asks from when", (await tid(o.page, "invite-decline-since").count()) === 1);
    await tid(o.page, "invite-decline-since").fill(new Date(Date.now() - 86400000).toISOString().slice(0, 10));
    ok("it declines them", await click(o.page, "invite-decline-yes"));
    await afterReads(o.page, 1500);
    ok("it says how many", /Declined \d+ requests and \d+ pupil claims\./.test(await text(o.page)), await text(o.page));
    ok("the waiting request is declined in the database", (await q(`select state from role_request where id = $1`, [eveReq]))[0]?.state === "declined");
    ok("Withdraw asks first, then the link reads ended", await (async () => {
      await click(o.page, "invite-withdraw");
      if (!(await tid(o.page, "invite-withdraw-ask").count())) return false;
      await click(o.page, "invite-withdraw-yes");
      await afterReads(o.page, 1500);
      return (await tid(o.page, "invite-none").count()) === 1 && (await call(`/api/join/${TOK}`)).body?.state === "ended";
    })());
    const fl = await floors(o.page, '[data-testid="invite-panel"]');
    ok("the office's screen: 12px, 44px", !fl.small.length && !fl.tiny.length && !fl.wide, [...fl.small, ...fl.tiny].join(" | "));
    ok("no page errors", o.errors.length === 0, o.errors.join(" | "));
    await o.ctx.close();
    const late = await open(`/j/${TOK}`);
    await tid(late.page, "join-link-words").waitFor({ timeout: 8000 }).catch(() => {});
    ok("the withdrawn link reads the ended sentence", /This link has ended/.test(await text(late.page)));
    await late.ctx.close();
  }

  group("7. The coach's side at 390, in the dark");
  let TOK2 = null;
  {
    const c = await open("/", { viewport: PHONE, scheme: "dark" });
    await devSignIn(c, coachEmail);
    await go(c.page, "squad");
    await click(c.page, "squad-invite-open");
    await afterReads(c.page, 1500);
    ok("a new link is made again", await click(c.page, "invite-make"));
    await tid(c.page, "invite-qr").waitFor({ timeout: 8000 }).catch(() => {});
    TOK2 = /\/j\/([A-Za-z0-9_-]{22})$/.exec((await tid(c.page, "invite-url").innerText().catch(() => "")).trim())?.[1] ?? null;
    const fl = await floors(c.page, '[data-testid="squad-invite"]');
    ok("12px, 44px, no sideways scroll at 390", !fl.small.length && !fl.tiny.length && !fl.wide, [...fl.small, ...fl.tiny].join(" | "));
    ok("no page errors", c.errors.length === 0, c.errors.join(" | "));
    await c.ctx.close();
  }

  group("8. A parent already signed in taps the link: the token is kept at boot");
  {
    const aunt = `walk.invite.aunt.${RUN}@example.invalid`;
    const a = await open("/");
    await a.page.getByRole("button", { name: /Get Started|Log In/ }).first().click({ timeout: 4000 }).catch(() => {});
    await a.page.waitForSelector('[data-testid="google-button"]', { timeout: 8000 });
    a.next = idToken(`walk-invite-aunt-${RUN}`, aunt, "Walk Aunt");
    await click(a.page, "google-button");
    await a.page.waitForTimeout(2500);
    await afterReads(a.page, 1500);
    ok("she is signed in, before any link", (await a.page.evaluate(() => sessionStorage.getItem("scrbrd:invite"))) === null
       && (await tid(a.page, "join-link").count()) === 0, await text(a.page));
    ok("the coach's new link was read", !!TOK2);
    // The tap opens a fresh page load: SCRBRD drops the session token on a reload (lib/api.js) and restores her
    // saved shell, which is not the sign-in page, so the join page never draws. The token is kept all the same.
    await a.page.goto(`http://localhost:${WEB_PORT}/j/${TOK2}`, { waitUntil: "networkidle" });
    await afterReads(a.page, 1500);
    ok("the token is kept though she was signed in", (await a.page.evaluate(() => sessionStorage.getItem("scrbrd:invite"))) === TOK2);
    await click(a.page, "no-school-sign-in-again");
    a.next = idToken(`walk-invite-aunt-${RUN}`, aunt, "Walk Aunt");
    await a.page.locator('[data-testid="join-link-google"], [data-testid="google-button"]').first().click({ timeout: 8000 }).catch(() => {});
    await tid(a.page, "join-invite").waitFor({ timeout: 10000 }).catch(() => {});
    ok("...and the join form has the school and the side", /Hilton College/.test(await tid(a.page, "join-invite").innerText().catch(() => "")) && /U16E/.test(await tid(a.page, "join-invite").innerText().catch(() => "")), await text(a.page));
    ok("no page errors", a.errors.length === 0, a.errors.join(" | "));
    await a.ctx.close();
  }

  // db/216. The same acts in each theme at 390: the office marks a boy, his list row waits, the coach's Confirm goes
  // to the office, the decide screen says why to the office alone, and the principal reads and signs the week.
  for (const [n, scheme] of ["light", "dark"].entries()) {
    group(`9.${n + 1} Linked by the office only, at 390, ${scheme}`);
    const M = await boy(`Marked ${scheme}`);
    const at = { viewport: PHONE, scheme };
    const o = await open("/", at);
    ok("the office signs in", await devSignIn(o, OFFICE));
    await go(o.page, "squad");
    await tid(o.page, `squad-team-${SIDE}`).click({ timeout: 8000 }).catch(() => {});
    await afterReads(o.page, 800);
    await tid(o.page, `squad-open-${M.id}`).click({ timeout: 8000 }).catch(() => {});
    await afterReads(o.page, 1200);
    await boyAction(o.page, "edit-profile").first().click({ timeout: 8000 }).catch(() => {});
    await tid(o.page, "office-only").waitFor({ timeout: 10000 }).catch(() => {});
    ok("his Family part says it is off, and what it does", /Off\./.test(await tid(o.page, "office-only").innerText().catch(() => "")) && /The office links each parent by hand/.test(await tid(o.page, "office-only").innerText().catch(() => "")));
    await click(o.page, "office-only-ask");
    ok("she is asked first, of which boy: his side and his year of birth", new RegExp(`${M.full_name}, U1\\d[A-Z], born 20\\d\\d\\?`).test(await tid(o.page, "office-only").innerText().catch(() => "")), await tid(o.page, "office-only").innerText().catch(() => ""));
    if (process.env.WALK_SHOTS) await tid(o.page, "office-only").screenshot({ path: `${process.env.WALK_SHOTS}/mark-${scheme}.png` });
    ok("she sets it", await click(o.page, "office-only-yes"));
    await tid(o.page, "office-only-said").waitFor({ timeout: 8000 }).catch(() => {});
    ok("it says who and when, and asks for no reason", (await tid(o.page, "office-only").getAttribute("data-on").catch(() => null)) === "yes" && /On since .*, set by /.test(await tid(o.page, "office-only-state").innerText().catch(() => ""))
       && (await tid(o.page, "office-only").locator("textarea, input").count()) === 0);
    let fl = await floors(o.page, '[data-testid="office-only"]');
    ok("12px, 44px, no sideways scroll", !fl.small.length && !fl.tiny.length && !fl.wide, [...fl.small, ...fl.tiny].join(" | "));

    // A parent on the family list, with his right date of birth: sent, not linked.
    const her = `walk.invite.marked${n}.${RUN}@example.invalid`;
    await q(`insert into family_register (school_id, player_id, email, kind, relationship, valid_until, uploaded_by, upload_id)
             select $1, $2, $3, 'guardian', 'parent', sa_today() + 30, u.id, gen_random_uuid() from app_user u where u.email = $4`, [HIL, M.id, her, OFFICE]);
    const p = await open(`/j/${TOK2}`, at);
    p.next = idToken(`walk-invite-marked${n}-${RUN}`, her, "Walk Marked Mum");
    await tid(p.page, "join-link-google").waitFor({ timeout: 8000 }).catch(() => {});
    await click(p.page, "join-link-google");
    await tid(p.page, "join-invite").waitFor({ timeout: 10000 }).catch(() => {});
    await click(p.page, "join-kind-parent");
    await tid(p.page, "join-child").fill(M.full_name);
    await p.page.selectOption('[data-testid="join-relationship"]', "Mother");
    await tid(p.page, "join-born").fill(M.born);
    await click(p.page, "join-send");
    await tid(p.page, "join-sent").waitFor({ timeout: 10000 }).catch(() => {});
    ok("the list links nobody, and she is told it was sent, and no more", (await tid(p.page, "join-sent").count()) === 1 && (await tid(p.page, "join-linked").count()) === 0 && !/office only/i.test(await text(p.page)));
    const req = (await q(`select r.id from role_request r join app_user u on u.id = r.person_id where u.email = $1`, [her]))[0]?.id;
    await p.ctx.close();

    const c = await open("/", at);
    await devSignIn(c, coachEmail);
    await go(c.page, "squad");
    await click(c.page, "squad-invite-open");
    await tid(c.page, `invite-pick-${req}`).waitFor({ timeout: 8000 }).catch(() => {});
    await c.page.selectOption(`[data-testid="invite-pick-${req}"]`, M.id).catch(() => {});
    await click(c.page, `invite-confirm-${req}`);
    await c.page.waitForTimeout(600);
    const coachReads = await text(c.page);
    ok("the coach reads that the office finishes this one, and not why", /The school office finishes this one\./.test(coachReads) && !/office only|on the family list/i.test(coachReads), coachReads.slice(-400));
    ok("...and nobody is linked", (await q(`select 1 from assignment_subject g where g.player_id = $1`, [M.id])).length === 0);
    await c.ctx.close();

    ok("the office opens Management", await go(o.page, "management"));
    await tid(o.page, `request-link-note-${req}`).waitFor({ timeout: 10000 }).catch(() => {});
    ok("the request says he is linked by the office only", /^Linked by the office only\./.test(await tid(o.page, `request-link-note-${req}`).innerText().catch(() => "")));
    ok("no page errors", o.errors.length === 0, o.errors.join(" | "));
    await o.ctx.close();

    await q(`delete from guardian_link_reading where school_id = $1`, [HIL]);   // the round before signed them
    const h = await open("/", at);
    ok("the principal signs in", await devSignIn(h, "principal@example.invalid"));
    ok("he opens People", await go(h.page, "staff"));
    await tid(h.page, "week-links-sign").waitFor({ timeout: 10000 }).catch(() => {});
    const week = await tid(h.page, "week-links").innerText().catch(() => "");
    ok("it names the parent, the whole address, the boy, the door and the coach", /Walk B Inviteui/.test(week) && /· walk\.invite\.\S+@example\.invalid/.test(week) && /by the coach's Confirm/.test(week), week.slice(0, 600));
    fl = await floors(h.page, '[data-testid="week-links"]');
    ok("12px, 44px, no sideways scroll", !fl.small.length && !fl.tiny.length && !fl.wide, [...fl.small, ...fl.tiny].join(" | "));
    if (process.env.WALK_SHOTS) await tid(h.page, "week-links").screenshot({ path: `${process.env.WALK_SHOTS}/links-${scheme}.png` });
    ok("he signs", await click(h.page, "week-links-sign"));
    await tid(h.page, "week-links-said").waitFor({ timeout: 8000 }).catch(() => {});
    ok("there is nothing left to read, or to sign", /Nothing to read\./.test(await tid(h.page, "week-links-count").innerText().catch(() => "")) && (await tid(h.page, "week-link").count()) === 0 && (await tid(h.page, "week-links-sign").count()) === 0, await tid(h.page, "week-links").innerText().catch(() => ""));
    ok("he looks back at the week", await click(h.page, "week-links-look"));
    await tid(h.page, "week-links-dates").waitFor({ timeout: 8000 }).catch(() => {});
    ok("...and each link says who read it", (await tid(h.page, "week-link-back").count()) > 0 && (await tid(h.page, "week-links").locator('[data-read="no"]').count()) === 0, await tid(h.page, "week-links").innerText().catch(() => ""));
    fl = await floors(h.page, '[data-testid="week-links"]');
    ok("12px, 44px, no sideways scroll there either", !fl.small.length && !fl.tiny.length && !fl.wide, [...fl.small, ...fl.tiny].join(" | "));
    ok("no page errors", h.errors.length === 0, h.errors.join(" | "));
    await h.ctx.close();
  }
} catch (e) {
  fail++; console.log("\n  ✗ the walk threw:", e.message, e.stack?.split("\n").slice(1, 3).join(" | "));
  if (apiErr.length) console.log(apiErr.join("").slice(-1200));
} finally {
  await q(`delete from feature_grant where key = 'family_list_links' and school_id = $1`, [HIL]).catch(() => {});
  await pool.end().catch(() => {});
  await browser.close().catch(() => {});
  web.close(); apiProc.kill();
  await rm(dir, { recursive: true, force: true }).catch(() => {});
  console.log("\n" + "─".repeat(52));
  console.log(`INVITE BROWSER SMOKE: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
