#!/usr/bin/env node
/**
 * The pad on a fixture that was called off (27 Nov 2026, the closed state of
 * padClosed.jsx), in a real browser against a real API and Postgres, at a
 * phone's 390 x 844. The rain walk covers only a Pilot Match's call-off on
 * the phone; this one opens the pad, then calls the fixture off in the
 * database, as a supervisor does, and reopens the pad on it:
 *
 *   A  the pad learns the match is closed from its claim on open, before any
 *      tap: the keys fieldset (pad-keys) is disabled and Undo is absent;
 *   B  the closed words are shown ("This match was called off. Scoring has
 *      closed."), with exactly one way out;
 *   C  nothing reaches the server's log, and there is no console error.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-pad-closed.mjs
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
import { todayAt } from "./walk-fixture.mjs";

const WEB_PORT = port(5381);
const API_PORT = port(8881);
const API = `http://127.0.0.1:${API_PORT}`;
const DB = ownerUrl();
const DIST = process.env.PAD_CLOSED_DIST || "apps/web/dist";
const MATCH = "77777777-0000-0000-0000-000000000002";   // 1XI v Michaelhouse: nothing scored in the seed
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d !== "" ? `— ${String(d).slice(0, 300)}` : ""); } };
const group = (t) => console.log("\n" + t);

const api = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-pad-closed-secret", WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
  stdio: ["ignore", "pipe", "pipe"],
});
const apiErr = [];
api.stderr.on("data", (d) => apiErr.push(d.toString()));

const web = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x").pathname;
  let body, type;
  try {
    const f = join(DIST, url === "/" ? "index.html" : url);
    body = await readFile(f);
    type = TYPES[extname(f)] ?? "application/octet-stream";
  } catch {
    body = await readFile(join(DIST, "index.html"));
    type = "text/html";
  }
  res.writeHead(200, { "content-type": type });
  res.end(body);
});
await new Promise((r) => web.listen(WEB_PORT, r));

const pool = new pg.Pool({ connectionString: DB });
const dbq = async (text, params) => (await pool.query(text, params)).rows;

const browser = await chromium.launch({ ...launchOptions() });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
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
const tid = (id) => page.locator(`[data-testid="${id}"]`);
const click = async (re, ms = 3000) => {
  const l = page.locator("button:not([disabled])", { hasText: re }).first();
  if (!(await l.count())) return false;
  try { await l.click({ timeout: ms }); } catch { return false; }
  await page.waitForTimeout(300);
  return true;
};
const until = async (fn, ms = 15000, step = 300) => {
  for (let t = 0; t < ms; t += step) { if (await fn()) return true; await page.waitForTimeout(step); }
  return !!(await fn());
};

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`${API}/api/health`); if ((await r.json()).db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  // Called off by a supervisor, in the database, before the scorer opens it.
  await dbq(`update match set starts_at = $2 where id = $1`, [MATCH, todayAt()]);
  await dbq(`insert into match_toss (match_id, school_id, won_by, decision)
             select id, school_id, 'home', 'bat' from match where id = $1 on conflict (match_id) do nothing`, [MATCH]);
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
  await click(/Get Started|Log In/, 5000);
  await page.waitForTimeout(600);
  await click(/Scorer/, 4000);
  await click(/^Sign In$/, 5000);
  await afterReads(page, 2200);
  ok("a seeded scorer gets in", (await page.locator('[data-testid="os-main"]').count()) > 0);
  await page.locator("nav button", { hasText: /Match Centre|^\s*Matches/ }).first().click({ timeout: 6000 }).catch(() => {});
  await afterReads(page, 1200);
  const opened = await page.evaluate(() => {
    const isBtn = (b) => /Start Scoring|Open Live Scorer|Resume Scoring/i.test(b.textContent || "");
    for (const b of [...document.querySelectorAll("button")].filter(isBtn)) {
      let card = b;
      while (card.parentElement && card.getAttribute("role") !== "listitem" && [...card.parentElement.querySelectorAll("button")].filter(isBtn).length === 1) card = card.parentElement;
      if (/Michaelhouse/i.test(card.textContent || "")) { b.click(); return true; }
    }
    return false;
  });
  ok("the live fixture offers the scorer", opened);
  await page.waitForTimeout(2500);
  ok("the pad opens, not yet closed", (await tid("pad-keys").count()) >= 1 && (await tid("pad-closed").count()) === 0);

  // A supervisor calls the match off (the list stops offering the scorer on a
  // called-off fixture, so the pad this phone already holds is what reopens).
  await dbq(`update match set status = 'abandoned' where id = $1`, [MATCH]);
  const [st] = await dbq(`select status from match where id = $1`, [MATCH]);
  ok("the fixture is called off in the database", st?.status === "abandoned", st?.status);
  await page.reload({ waitUntil: "networkidle" });
  await afterReads(page, 2200);
  // The reloaded pad has lost its token; it says so and offers the sign-in. A
  // fresh sign-in makes the claim again, and the server answers match_abandoned.
  if (!(await tid("pad-closed").count())) {
    await click(/^Sign in$/i, 4000);
    await page.waitForTimeout(500);
    if (await page.locator("#login-email").count()) {
      await page.fill("#login-email", "scorer@example.invalid");
      await click(/^Sign In$/, 4000);
    }
    await afterReads(page, 2500);
  }

  group("A. The keys are off and Undo is gone, before any tap");
  ok("the pad shows its closed state (the claim told it)", await until(async () => (await tid("pad-closed").count()) > 0), (await page.$eval("body", (e) => e.innerText)).slice(0, 300));
  ok("the closed state names the reason, called off", (await tid("pad-closed").first().getAttribute("data-reason").catch(() => null)) === "match_abandoned");
  const keys = tid("pad-keys");
  ok("the keys fieldset is there", (await keys.count()) >= 1);
  const states = await keys.evaluateAll((els) => els.map((e) => /** @type {HTMLFieldSetElement} */ (e).disabled));
  ok("...and every one is disabled", states.length > 0 && states.every(Boolean), JSON.stringify(states));
  ok("Undo is absent", (await page.getByRole("button", { name: /^undo\b/i }).count()) === 0
     && (await page.locator("button", { hasText: /^\s*Undo/i }).count()) === 0);

  group("B. The words and the one way out");
  const words = ((await tid("pad-closed-words").first().innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim();
  ok(`the closed words are shown (${words})`, /This match was called off\. Scoring has closed\./.test(words), words);
  ok("there is exactly one way-out button", (await tid("pad-closed-out").count()) === 1);
  const out = ((await tid("pad-closed-out").first().innerText().catch(() => "")) || "").trim();
  ok(`...and it says where it goes (${out})`, /^(Back to .+|Leave the scorer|See the scorecard)$/.test(out), out);

  group("C. Nothing reached the log");
  const [n] = await dbq(`select count(*)::int as n from ball_event where match_id = $1 and kind = 'ball'`, [MATCH]);
  ok("no ball was written to the server", n?.n === 0, n?.n);
  ok("no console error", errors.length === 0, errors.join(" | "));
} catch (e) {
  ok("the walk ran to the end", false, e?.stack ?? String(e));
} finally {
  await browser.close();
  web.close();
  api.kill();
  await pool.end();
}
if (fail) console.log(apiErr.join("").slice(-1500));
console.log(`\n${"─".repeat(52)}\nBROWSER PAD CLOSED: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
