#!/usr/bin/env node
/**
 * The talking pad (SCRBRD-043), in a real browser at a phone's 390 × 844, with
 * the browser's speech replaced by one that writes down what it is told.
 *
 *   A  A practice match. Off until switched on: a ball is scored and nothing
 *      is said, not a word, and nothing is kept on the phone. The switch,
 *      "Say each ball" in the pad's menu, says a sample. A whole over with an
 *      undo and a wicket: what was said, word for word. Undo twice. Mute, one
 *      tap from the scoring screen, moves no key and stops it. While it talks
 *      the screen reader's own score line is not announced too. No name.
 *   B  A voice that throws records the ball all the same; a phone with only
 *      network voices says so in the menu, and its switch stays off.
 *   C  A real fixture, tried for a lie: a log read back on a reload is silent
 *      until the next ball; with no signal it says the same; a refused ball
 *      taken out from under a later one is "Corrected".
 *   D  A handover: the phone taking over, its switch already on, says nothing
 *      as the server's log arrives, and its first ball is said from that log.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-talking-pad.mjs
 *   BROWSER_TALK_SHOTS=/some/dir node tools/smoke-browser-talking-pad.mjs
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { deriveInnings, fromRow } from "@scrbrd/scoring";
import { EVENT_COLUMNS } from "../services/api/write/events-api.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdir, readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";

const WEB_PORT = port(5483);
const API_PORT = port(9234);
const API = `http://127.0.0.1:${API_PORT}`;
const SHOTS = process.env.BROWSER_TALK_SHOTS || null;
const MATCH = "77777777-0000-0000-0000-000000000002";   // 1XI v Michaelhouse: nothing scored in the seed
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".map": "application/json" };

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 400)}` : ""); } };
const group = (t) => console.log("\n" + t);

const api = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-talking-pad-secret", WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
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
  } catch { body = await readFile("apps/web/dist/index.html"); type = "text/html"; }
  res.writeHead(200, { "content-type": type });
  res.end(body);
});
await new Promise((r) => web.listen(WEB_PORT, r));
const pool = new pg.Pool({ connectionString: ownerUrl() });
const dbq = async (text, params) => (await pool.query(text, params)).rows;
const browser = await chromium.launch({ ...launchOptions() });

/** The browser's speech, replaced: every utterance kept, with the voice it asked for. `__talk` drives it. */
const stubSpeech = () => {
  const V = (name, lang, localService) => ({ name, lang, localService, voiceURI: name, default: false });
  const talk = window.__talk = { said: [], cancels: 0, broken: false, now: null,
    voices: [V("Cloud ZA", "en-ZA", false), V("Phone US", "en-US", true), V("Phone GB", "en-GB", true)] };
  const heard = new EventTarget();
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; this.volume = 1; } };
  Object.defineProperty(window, "speechSynthesis", { configurable: true, value: {
    getVoices: () => talk.voices,
    get speaking() { return !!talk.now; }, pending: false,
    speak(u) { if (talk.broken) throw new Error("the voice is broken"); talk.now = u; talk.said.push({ text: u.text, volume: u.volume, voice: u.voice?.name ?? null }); },
    cancel() { if (talk.now) talk.cancels += 1; talk.now = null; },
    addEventListener: (...a) => heard.addEventListener(...a), removeEventListener: (...a) => heard.removeEventListener(...a),
  } });
  talk.setVoices = (v) => { talk.voices = v; heard.dispatchEvent(new Event("voiceschanged")); };
};

const errors = [];
/** One phone: its own storage, its own speech. `on` starts it with the switch already on. */
async function phone({ on = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|net::ERR/.test(m.text())) errors.push(`console.error: ${m.text()}`); });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await page.addInitScript(stubSpeech);
  if (on) await page.addInitScript(() => localStorage.setItem("scrbrd:say", "on"));
  await page.goto(`http://localhost:${WEB_PORT}/`, { waitUntil: "networkidle" });
  const tid = (id) => page.locator(`[data-testid="${id}"]`);
  const p = {
    ctx, page, tid,
    text: () => page.$eval("body", (el) => el.innerText),
    has: async (id) => (await tid(id).count()) > 0,
    tap: async (id, ms = 5000) => { await tid(id).first().click({ timeout: ms }); await page.waitForTimeout(250); },
    click: async (re, ms = 4000) => {
      const l = page.locator("button:not([disabled])", { hasText: re }).first();
      if (!(await l.count())) return false;
      try { await l.click({ timeout: ms }); } catch { return false; }
      await page.waitForTimeout(300);
      return true;
    },
    /** The score line the screen reader reads, announced or not. */
    board: async () => ((await page.locator('[role="status"][aria-atomic="true"]').filter({ hasText: / for \d+, / }).first().textContent({ timeout: 1500 }).catch(() => "")) || "").trim(),
    live: () => page.locator('[role="status"][aria-atomic="true"]').filter({ hasText: / for \d+, / }).first().getAttribute("aria-live"),
    /** Everything said aloud (the silent first touch apart). */
    said: () => page.evaluate(() => window.__talk.said.filter((u) => u.text && u.volume > 0).map((u) => u.text)),
    all: () => page.evaluate(() => window.__talk.said),
    shot: async (name) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`) }); },
    signIn: async (who) => {
      await p.click(/Get Started|Log In/, 5000); await page.waitForTimeout(600);
      await p.click(who); await p.click(/^Sign In$/, 5000);
      await afterReads(page, 2200);
      await page.locator("nav button", { hasText: /Match Centre|^\s*Matches/ }).first().click({ timeout: 6000 });
      await afterReads(page, 1200);
    },
    narrow: async () => { await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(400); },
    basic: async () => { if (!(await p.has("basic-pad"))) { await p.tap("pad-menu"); await p.tap("pad-basic-scoring"); } },
    /** `act`, and what it made the pad say: only that. */
    hears: async (act) => { const n = (await p.said()).length; await act(); await page.waitForTimeout(300); return (await p.said()).slice(n); },
    run: (n) => p.tap(n === 0 ? "key-dot" : `run-${n}`),
    openMichaelhouse: async () => {
      await page.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => /Start Scoring|Open Live Scorer|Resume Scoring/i.test(b.textContent || "")), null, { timeout: 10000 }).catch(() => null);
      return page.evaluate(() => {
        const isBtn = (b) => /Start Scoring|Open Live Scorer|Resume Scoring/i.test(b.textContent || "");
        for (const b of [...document.querySelectorAll("button")].filter(isBtn)) {
          let card = b;
          while (card.parentElement && [...card.parentElement.querySelectorAll("button")].filter(isBtn).length === 1) card = card.parentElement;
          if (/Michaelhouse/i.test(card.textContent || "")) { b.click(); return true; }
        }
        return false;
      });
    },
    /** Until the pad asks for nothing: the openers, and A Nel to open the bowling. */
    ready: async () => {
      for (let i = 0; i < 12; i++) {
        const sheet = (await page.locator('[role="dialog"]').count()) > 0;
        const next = page.locator("button:not([disabled])", { hasText: /Next\s*$/i });
        if (sheet && await next.count()) { await next.first().click({ timeout: 2000 }).catch(() => {}); await page.waitForTimeout(500); continue; }
        const field = page.locator("input[aria-label='Bowler name']").first();
        if (sheet && await field.count()) { await field.fill("A Nel"); await p.click(/^Go$/); await page.waitForTimeout(400); continue; }
        if (!sheet && await p.has("scoring-blocked-fix")) { await p.tap("scoring-blocked-fix"); await page.waitForTimeout(400); continue; }
        if (!sheet && !(await p.has("scoring-blocked")) && (await p.has("pad-titlebar"))) return true;
        await page.waitForTimeout(500);
      }
      return false;
    },
  };
  return p;
}
const are = (name, got, want) => ok(`${name}: ${want.join(" / ") || "nothing"}`, JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got));

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`${API}/api/health`); if ((await r.json()).db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  if (SHOTS) await mkdir(SHOTS, { recursive: true });
  await dbq(`insert into match_toss (match_id, school_id, won_by, decision)
             select id, school_id, 'home', 'bat' from match where id = $1 on conflict (match_id) do nothing`, [MATCH]);

  const a = await phone();
  await a.signIn(/Scorer/);

  group("A. A practice match: off until switched on");
  await a.click(/Practice match/, 6000);
  await a.page.waitForTimeout(1500);
  await a.narrow();
  await a.tap("start-practice");
  for (const [i, school] of [[0, "Hilton"], [1, "Kearsney"]]) {
    await a.tid(`practice-school-${i}`).fill(school);
    await a.tid(`practice-division-${i}`).selectOption("U15");
    await a.tap(`practice-class-${i}-A`);
  }
  await a.tap("practice-next");
  const squad = (who) => Array.from({ length: 11 }, (_, i) => `${who} ${"ABCDEFGHIJK"[i]}`);
  for (const [i, who] of [[0, "Quagga"], [1, "Zorilla"]]) { await a.tid(`practice-paste-${i}`).fill(squad(who).join("\n")); await a.tap(`practice-add-${i}`); }
  await a.tap("practice-next");
  await a.page.locator("button[role=radio]", { hasText: "Hilton U15A" }).first().click();
  await a.page.locator("button[role=radio]", { hasText: /^Bat$/ }).first().click();
  await a.tap("toss-confirm");
  await a.click(/Quagga A/); await a.click(/Quagga B/);
  await a.tap("openers-next");
  await a.click(/Zorilla A/);
  await a.tap("setup-start");
  await a.page.waitForTimeout(1000);
  await a.basic();

  await a.run(1);
  ok("a ball is scored", (await a.board()) === "1 for 0, 0.1 overs", await a.board());
  are("...and with the switch off nothing is said, not even silently", (await a.all()).map((u) => u.text), []);
  ok("...the screen reader's score line is announced, as ever", (await a.live()) === "polite");
  ok("...nothing is kept on the phone, and there is nothing to mute",
     (await a.page.evaluate(() => localStorage.getItem("scrbrd:say"))) === null && !(await a.has("pad-mute")));

  await a.tap("pad-menu");
  const sw = a.tid("pad-say");
  ok("the menu has the switch, off", (await sw.getAttribute("role")) === "switch" && (await sw.getAttribute("aria-checked")) === "false" && /Say each ball/.test(await sw.innerText()));
  await sw.scrollIntoViewIfNeeded();
  await a.shot("01-menu-off");
  const at = async (id) => a.tid(id).first().boundingBox();
  const keysAt = async () => JSON.stringify(await Promise.all(["run-1", "key-dot", "key-wicket", "key-undo"].map(at)));
  are("switching it on says a sample, at the score", await a.hears(() => sw.click()), ["This is how it will sound. One for nought."]);
  ok("...the switch reads on, and it is kept on this phone", (await sw.getAttribute("aria-checked")) === "true" && (await a.page.evaluate(() => localStorage.getItem("scrbrd:say"))) === "on");
  ok("...in the phone's own voice, not the network's South African one", (await a.all()).at(-1).voice === "Phone GB", JSON.stringify((await a.all()).at(-1)));
  await a.shot("02-menu-on");
  await a.page.keyboard.press("Escape");
  await a.page.waitForTimeout(200);

  group("An over, with an undo and a wicket: what was said");
  const heard = [];
  const next = async (act) => heard.push(...await a.hears(act));
  await next(() => a.run(4));
  ok("while it talks the score line is not announced as well, and still reads right", (await a.live()) === "off" && (await a.board()) === "5 for 0, 0.2 overs", `${await a.live()} ${await a.board()}`);
  ok("...nor is the four a second time", (await a.tid("pad-moment").textContent()) === "", await a.tid("pad-moment").textContent());
  await next(() => a.run(0));
  await next(() => a.run(6));
  await next(() => a.tap("key-undo"));
  await next(() => a.tap("key-undo"));
  await next(() => a.run(2));
  await next(async () => { await a.tap("key-wide"); await a.tap("extra-run-0"); });
  await next(async () => { await a.tap("key-wicket"); await a.tap("wicket-mode-bowled"); await a.tap("wicket-confirm"); });
  await next(async () => { await a.tid("batter-choice").first().click(); await a.page.waitForTimeout(400); });
  await next(() => a.run(1));
  await next(() => a.run(3));
  are("the over", heard, ["Four. Five for nought.", "Dot ball. Five for nought.", "Six. Eleven for nought.", "Undone. Five for nought.", "Undone. Five for nought.",
    "Two runs. Seven for nought.", "Wide. Eight for nought.", "Wicket. Eight for one.", "One run. Nine for one.", "Three runs. End of over. Twelve for one."]);
  ok("...and the board agrees with the last of it", (await a.board()) === "12 for 1, 1.0 overs", await a.board());
  ok("...each cut off the words before it: never a queue", (await a.page.evaluate(() => window.__talk.cancels)) >= heard.length - 1);
  ok("...no name of anybody in the match", !/quagga|zorilla|hilton|kearsney/i.test((await a.said()).join(" ")));
  const bowler = a.page.locator('[data-testid="bowler-choice"][data-id="Zorilla B"]');
  are("the next bowler is chosen without a word", await a.hears(async () => { await bowler.first().click(); await a.page.waitForTimeout(300); }), []);

  group("Mute, from the scoring screen");
  const mute = await at("pad-mute");
  const word = await a.tid("pad-mute").locator("span").evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  ok("one key, 44 by 44 or more, its word 12px or more", mute.width >= 44 && mute.height >= 44 && word >= 12, JSON.stringify([mute, word]));
  ok("...named for a screen reader", (await a.tid("pad-mute").getAttribute("aria-label")) === "Mute: stop saying each ball");
  const roomy = () => a.page.evaluate(() => {
    const m = document.querySelector('[data-testid="pad-mute"]').getBoundingClientRect(), pill = document.querySelector('[data-testid="pad-state"] [aria-label^="Sync status"]').getBoundingClientRect();
    return document.documentElement.scrollWidth <= window.innerWidth && m.right <= window.innerWidth && pill.right <= m.left;
  });
  ok("...nothing over the edge or under it at 390", await roomy());
  await a.shot("03-pad-talking");
  await a.page.emulateMedia({ colorScheme: "dark" }); await a.page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
  await a.shot("04-pad-talking-dark");
  await a.page.setViewportSize({ width: 320, height: 700 }); await a.page.waitForTimeout(300);
  ok("...nor at 320", await roomy());
  await a.shot("05-pad-talking-320");
  await a.narrow();
  await a.run(4);
  const keys0 = await keysAt();
  await a.tap("pad-mute");
  ok("no key moves as it goes", (await keysAt()) === keys0, `${await keysAt()} / ${keys0}`);
  ok("one tap stops it mid-word", (await a.page.evaluate(() => window.__talk.now)) === null && !(await a.has("pad-mute")));
  are("...the next ball is silent", await a.hears(() => a.run(1)), []);
  ok("...recorded all the same, and announced as before", (await a.board()) === "17 for 1, 1.2 overs" && (await a.live()) === "polite", `${await a.board()} ${await a.live()}`);
  ok("...and nothing is left on the phone", (await a.page.evaluate(() => localStorage.getItem("scrbrd:say"))) === null);

  group("B. A voice that is broken, or not the phone's own");
  await a.tap("pad-menu"); await a.tap("pad-say"); await a.page.keyboard.press("Escape");
  await a.page.evaluate(() => { window.__talk.broken = true; });
  are("a voice that throws says nothing", await a.hears(() => a.run(2)), []);
  ok("...and the ball is in the book, with nothing on the screen about it", (await a.board()) === "19 for 1, 1.3 overs", await a.board());
  ok("...and the screen reader is told again", (await a.live()) === "polite");
  await a.page.evaluate(() => { window.__talk.broken = false; });
  are("...the next ball after it is well", await a.hears(() => a.run(0)), ["Dot ball. Nineteen for one."]);
  await a.page.evaluate(() => window.__talk.setVoices(window.__talk.voices.filter((v) => !v.localService)));
  are("only network voices left: silent, never one of those", await a.hears(() => a.run(1)), []);
  ok("...the ball is recorded", (await a.board()) === "20 for 1, 1.5 overs", await a.board());
  await a.tap("pad-menu");
  await a.tid("pad-say").click({ force: true });
  ok("...the switch says so and stays off", (await a.tid("pad-say").getAttribute("aria-checked")) === "false"
     && /no English voice of its own/.test(await a.tid("pad-say").innerText()), await a.tid("pad-say").innerText());
  await a.shot("06-menu-no-voice");
  await a.ctx.close();

  group("C. A real fixture: a reload, no signal, a ball the server refused");
  const b = await phone({ on: true });
  await b.signIn(/Scorer/);
  ok("the fixture opens", await b.openMichaelhouse());
  await b.page.waitForTimeout(2000);
  ok("the pad is ready", await b.ready());
  await b.narrow();
  await b.basic();
  are("nothing is said as it is set up", await b.said(), []);
  ok("...but the first tap was the touch a phone wants, said at no volume", (await b.all()).length === 1 && (await b.all())[0].volume === 0, JSON.stringify(await b.all()));
  are("a four", await b.hears(() => b.run(4)), ["Four. Four for nought."]);
  // The server refuses the next ball: its answer is the real one with that ball taken out of what it is sent.
  let refuse = null;
  await b.page.route("**/api/matches/*/events", async (route) => {
    const req = route.request();
    if (req.method() !== "POST") return route.continue();
    const body = req.postDataJSON();
    refuse ??= body.events.find((e) => e.payload?.kind === "ball" && Number(e.payload.value) === 6)?.idempotencyKey ?? null;
    if (!refuse || !body.events.some((e) => e.idempotencyKey === refuse)) return route.continue();
    const rest = body.events.filter((e) => e.idempotencyKey !== refuse);
    const res = await route.fetch({ postData: JSON.stringify({ ...body, events: rest }) });
    const { error: _none, ...out } = await res.json();   // with nothing left to send, the server's answer is an error
    return route.fulfill({ response: res, status: 200, json: { ...out, refused: [...(out.refused ?? []), { idempotencyKey: refuse, reason: "over_complete" }] } });
  });
  are("a six", await b.hears(() => b.run(6)), ["Six. Ten for nought."]);
  await b.tid("held-open").waitFor({ timeout: 15000 });
  are("a single after it", await b.hears(() => b.run(1)), ["One run. Eleven for nought."]);
  await b.shot("07-refused-and-mute");
  const said = await b.hears(async () => {
    await b.tap("held-open");
    await b.tid("held-item").locator('[data-testid^="held-discard-"]').filter({ hasText: /^Discard$/ }).first().click();
    if (await b.has("held-confirm-yes")) await b.tap("held-confirm-yes");
    await b.page.waitForTimeout(600);
  });
  are("the refused six, discarded from under it", said, ["Corrected. Five for nought."]);
  ok("...as the board has it", (await b.board()) === "5 for 0, 0.2 overs", await b.board());
  await b.page.unroute("**/api/matches/*/events");
  if (await b.page.locator('[role="dialog"]').count()) await b.page.keyboard.press("Escape");
  await b.page.waitForTimeout(400);

  await b.ctx.setOffline(true);
  are("no signal: a ball, and an undo that cuts it from the log", await b.hears(async () => { await b.run(3); await b.tap("key-undo"); await b.page.waitForTimeout(500); }),
      ["Three runs. Eight for nought.", "Undone. Five for nought."]);
  are("...undo again, of a ball the server has: a void", await b.hears(() => b.tap("key-undo")), ["Undone. Four for nought."]);
  await b.ctx.setOffline(false);
  await b.page.waitForTimeout(3500);
  are("...and nothing more when the signal is back", (await b.said()).slice(-1), ["Undone. Four for nought."]);

  await b.page.reload({ waitUntil: "networkidle" });
  await afterReads(b.page, 3500);
  const signIn = b.tid("sync-signin");
  if (await signIn.count()) { await signIn.first().click(); await b.page.waitForTimeout(800); await b.click(/Scorer/); await b.click(/^Sign In$/, 5000); await afterReads(b.page, 3000); }
  ok("a reload brings the pad back", (await b.board()) === "4 for 0, 0.1 overs", await b.board());
  are("...reading the whole log in silence", await b.said(), []);
  await b.basic();
  are("...then the next ball, on that log", await b.hears(() => b.run(2)), ["Two runs. Six for nought."]);
  await b.page.waitForTimeout(3000);

  group("D. A handover: the phone that takes over");
  await b.page.setViewportSize({ width: 1280, height: 800 });
  await b.tap("open-handover");
  await b.tap("handover-arm");
  await b.tid("handover-code").waitFor({ timeout: 8000 });
  const code = (await b.tid("handover-code").innerText()).trim();
  const quiet = (await b.said()).length;
  const c = await phone({ on: true });
  await c.signIn(/Director of Sport/);
  ok("the second phone opens the match", await c.openMichaelhouse());
  await c.tid("other-phone-code").click({ timeout: 10000 });
  await c.tid("handover-code-entry").fill(code);
  await c.tap("handover-claim");
  for (const [k, v] of [["runs", 6], ["wickets", 0], ["overs", 0], ["balls", 2]]) await c.tid(`handover-verify-${k}`).fill(String(v));
  await c.tap("handover-verify-confirm");
  await c.page.waitForTimeout(2500);
  ok("it holds the match, at the server's score", (await c.board()) === "6 for 0, 0.2 overs", await c.board());
  are("...taken over in silence", await c.said(), []);
  await afterReads(b.page, 6000);
  ok("the first phone has handed over, and said nothing of it", /Handed over/i.test(await b.text()) && (await b.said()).length === quiet);
  await c.basic();
  are("the first ball on the second phone is said from the server's log", await c.hears(() => c.run(4)), ["Four. Ten for nought."]);
  await c.page.waitForTimeout(3500);
  const evs = (await dbq(`select ${EVENT_COLUMNS} from ball_event where match_id = $1 order by seq`, [MATCH])).map(fromRow).filter((e) => (e.innings ?? 0) === 0);
  const inn = deriveInnings(evs);
  ok("...and the server's log agrees with everything that was said", inn.runs === 10 && inn.wickets === 0 && inn.balls === 3, `${inn.runs} for ${inn.wickets}, ${inn.balls}`);

  ok("no console errors", errors.length === 0, errors.slice(0, 3).join(" | "));
} catch (e) {
  ok(`the walk threw: ${e.message?.slice(0, 200)}`, false);
  console.log(e.stack?.split("\n").slice(0, 8).join("\n"));
  if (SHOTS) for (const [i, p] of browser.contexts().flatMap((x) => x.pages()).entries()) await p.screenshot({ path: join(SHOTS, `threw-${i}.png`) }).catch(() => {});
} finally {
  await browser.close().catch(() => {});
  web.close();
  api.kill("SIGTERM");
  await pool.end();
}

if (fail && apiErr.length) console.log("\nAPI stderr:\n" + apiErr.join("").split("\n").slice(0, 12).join("\n"));
console.log(`\n${"─".repeat(52)}\nBROWSER TALKING PAD SMOKE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
