#!/usr/bin/env node
/**
 * The talking pad (SCRBRD-043), in a real browser at a phone's 390 × 844, with
 * no speech of its own: the recordings that sounded, read back as words
 * (pad-ears.mjs), each one really in the file and at its gap from the last.
 *
 *   A  A practice match. Off until switched on: a ball is scored and nothing
 *      is said, no tap sounds, nothing is kept on the phone and no recording
 *      is fetched; the button says "Sound is off" once. The switch, "Say each
 *      ball" in the pad's menu, downloads the voice, says so meanwhile, and
 *      plays a sample. A whole over with an undo and a wicket: what was said,
 *      word for word. Undo twice. The speaker button opens Off, Taps, Taps and
 *      voice, with test buttons that say what happened; a browser that holds
 *      the sound back is said on the button; the taps, counted, in each way of
 *      scoring; the same choice in Settings. While it talks the screen reader's
 *      own score line is not announced too. No name.
 *   B  A sound that throws records the ball all the same. A phone with no
 *      signal the first time: said plainly, the switch stays on, the taps
 *      sound, and the voice comes by itself with the signal.
 *   C  A real fixture, tried for a lie: nothing is said as it is set up; a
 *      refused ball taken out from under a later one is "Corrected"; with no
 *      signal it says the same, and undoing a ball the server has is "Undone".
 *   D  A handover: the phone taking over, its switch already on, says nothing
 *      as the server's log arrives, and its first ball is said from that log.
 *   E  A reload: the whole log read back in silence, then the next ball. Again
 *      with no signal at all: the voice is this phone's own copy.
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-talking-pad.mjs
 *   BROWSER_TALK_SHOTS=/some/dir node tools/smoke-browser-talking-pad.mjs
 */
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { earsOn, linesHeard } from "./pad-ears.mjs";
import { deriveInnings, fromRow } from "@scrbrd/scoring";
import { EVENT_COLUMNS } from "../services/api/write/events-api.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdir, readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { padOpensOn } from "./walk-fixture.mjs";

// The pad opens 30 minutes before the match (db/253), and the seed's are days ahead.
await padOpensOn("77777777-0000-0000-0000-000000000002");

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
/** The recordings: how often each phone's browser has asked for them, and how the ground's signal answers. */
const voice = { asked: 0, signal: "ok" };
const web = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x").pathname;
  if (/^\/assets\/pad-.*\.(mp3|json)$/.test(url)) {
    voice.asked += 1;
    if (voice.signal === "none") { req.socket.destroy(); return; }
    if (voice.signal === "slow") await new Promise((r) => setTimeout(r, 2500));
  }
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

/** The taps: the real Web Audio, each oscillator written down by how long it lasts (tapSound.js SOUNDS). */
const tapsOn = () => {
  const taps = window.__taps = [];
  const start = OscillatorNode.prototype.start, stop = OscillatorNode.prototype.stop;
  OscillatorNode.prototype.start = function (t) { this.__t = t; window.__ears.ctx = this.context; return start.call(this, t); };
  OscillatorNode.prototype.stop = function (t) { const ms = Math.round((t - this.__t) * 1000); taps.push({ 40: "ball", 78: "boundary", 190: "wicket", 70: "undo" }[ms] ?? `${ms} ms`); return stop.call(this, t); };
};

const errors = [];
/** One phone: its own storage, its own copy of the voice. `on` starts it with the switch already on. */
async function phone({ on = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|net::ERR/.test(m.text())) errors.push(`console.error: ${m.text()}`); });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  await page.addInitScript(earsOn);
  await page.addInitScript(tapsOn);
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
    /** Everything said aloud, in words. */
    said: async () => (await linesHeard(page)).map((l) => l.words),
    lines: () => linesHeard(page),
    /** The browser's own sound: held asleep, as after a lock, or broken; and let go. */
    sound: (how) => page.evaluate(async (h) => { const e = window.__ears; e.hold = h === "held"; e.broken = h === "broken"; if (e.hold) await e.ctx?.suspend(); }, how),
    /** Every tap sound started, by name. */
    taps: () => page.evaluate(() => window.__taps),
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
          while (card.parentElement && card.getAttribute("role") !== "listitem" && [...card.parentElement.querySelectorAll("button")].filter(isBtn).length === 1) card = card.parentElement;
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
  await a.tid("pad-sound").waitFor({ timeout: 5000 });
  ok("the first pad on this phone says so in passing: Sound is off", (await a.tid("pad-sound").innerText()).trim() === "Sound is off", await a.tid("pad-sound").innerText());
  await a.shot("00-sound-is-off");
  await a.page.waitForTimeout(6300);
  ok("...then the button alone, and it is not said again", (await a.tid("pad-sound").innerText()).trim() === "Off" && (await a.page.evaluate(() => localStorage.getItem("scrbrd:sound-told"))) === "1"
     && (await a.tid("pad-sound").getAttribute("aria-label")) === "Sound: off. Change it");
  await a.basic();

  await a.run(1);
  ok("a ball is scored", (await a.board()) === "1 for 0, 0.1 overs", await a.board());
  are("...and with the switch off nothing is said", await a.said(), []);
  ok("...and no recording is fetched", voice.asked === 0, voice.asked);
  ok("...the screen reader's score line is announced, as ever", (await a.live()) === "polite");
  ok("...nothing is kept on the phone, and no tap sounded",
     (await a.page.evaluate(() => localStorage.getItem("scrbrd:say"))) === null && (await a.taps()).length === 0);

  await a.tap("pad-menu");
  const sw = a.tid("pad-say");
  ok("the menu has the switch, off", (await sw.getAttribute("role")) === "switch" && (await sw.getAttribute("aria-checked")) === "false" && /Say each ball/.test(await sw.innerText()));
  await sw.scrollIntoViewIfNeeded();
  await a.shot("01-menu-off");
  const at = async (id) => a.tid(id).first().boundingBox();
  const keysAt = async () => JSON.stringify(await Promise.all(["run-1", "key-dot", "key-wicket", "key-undo"].map(at)));
  voice.signal = "slow";
  are("switching it on: nothing yet, while the voice is downloaded", await a.hears(() => sw.click()), []);
  ok("...the menu says so, and the switch is on, not grey", /Downloading the voice\. The taps sound meanwhile\./.test(await sw.innerText()) && (await sw.getAttribute("aria-checked")) === "true" && await sw.isEnabled(), await sw.innerText());
  ok("...the button says so too", (await a.tid("pad-sound").innerText()).trim() === "Voice coming" && (await a.tid("pad-sound").getAttribute("aria-label")) === "Sound: taps. Downloading the voice. Change it", await a.tid("pad-sound").innerText());
  await a.shot("01b-downloading");
  await a.page.waitForFunction(() => window.__ears.lines.length > 0, null, { timeout: 15000 });
  are("...then the sample, at the score", await a.said(), ["This is how it will sound. One for nought."]);
  voice.signal = "ok";
  ok("...one recording and its table, fetched once", voice.asked === 2, voice.asked);
  ok("...the switch reads on, and it is kept on this phone", (await sw.getAttribute("aria-checked")) === "true" && (await a.page.evaluate(() => localStorage.getItem("scrbrd:say"))) === "on");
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
  ok("...each cut off the words before it: never a queue", (await a.lines()).slice(1, -1).every((l) => l.cut));
  ok("...and every one of them sounded, at its gap: no silence, no click", (await a.lines()).every((l) => !l.fault), (await a.lines()).map((l) => l.fault).filter(Boolean).join(" / "));
  ok("...no name of anybody in the match", !/quagga|zorilla|hilton|kearsney/i.test((await a.said()).join(" ")));
  const bowler = a.page.locator('[data-testid="bowler-choice"][data-id="Zorilla B"]');
  are("the next bowler is chosen without a word", await a.hears(async () => { await bowler.first().click(); await a.page.waitForTimeout(300); }), []);

  group("The speaker button, on the scoring screen");
  const mute = await at("pad-sound");
  const word = await a.tid("pad-sound").locator("span").first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  ok("one key, 44 by 44 or more, its word 12px or more", mute.width >= 43.99 && mute.height >= 43.99 && word >= 12, JSON.stringify([mute, word]));
  ok("...named for a screen reader", (await a.tid("pad-sound").getAttribute("aria-label")) === "Sound: taps and voice. Change it");
  const roomy = () => a.page.evaluate(() => {
    const m = document.querySelector('[data-testid="pad-sound"]').getBoundingClientRect(), pill = document.querySelector('[data-testid="pad-state"] [aria-label^="Sync status"]').getBoundingClientRect();
    // Beside the sound button, or, where the bar takes two lines (320), under it: never over it.
    return document.documentElement.scrollWidth <= window.innerWidth && m.right <= window.innerWidth && pill.right <= window.innerWidth && (pill.right <= m.left || pill.top >= m.bottom - 1);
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
  await a.tap("pad-sound");
  ok("one tap opens the three, and stops it mid-word", (await a.lines()).at(-1).cut
     && (await a.tid("sound-choice").locator('[role="radio"]').allInnerTexts()).map((t) => t.split("\n")[0]).join() === "Off,Taps,Taps and voice"
     && (await a.tid("sound-voice").getAttribute("aria-checked")) === "true", await a.tid("sound-choice").innerText());
  ok("...the media volume, not the ringer, in one line", /media volume, not the ringer\. Kept on this phone/.test(await a.tid("pad-sound-sheet").innerText()));
  ok("...and the voice is on this phone", (await a.tid("sound-can").innerText()) === "The voice is on this phone. It needs no signal.", await a.tid("sound-can").innerText());
  await a.shot("08-sound-sheet");
  await a.tap("sound-test-voice"); await a.page.waitForTimeout(700);
  ok("Say something: one line, and what happened", (await a.said()).at(-1) === "Four. Twelve for one." && (await a.tid("sound-said").innerText()) === "Said: Four. Twelve for one. Heard nothing? Turn up the media volume, not the ringer. Then check the browser has not muted this site (its Settings, Site settings, Sound).", await a.tid("sound-said").innerText());
  let n0 = (await a.taps()).length;
  await a.tap("sound-test-taps"); await a.page.waitForTimeout(3200);
  are("Play a test sound: the four", (await a.taps()).slice(n0), ["ball", "boundary", "wicket", "undo"]);
  ok("...and it says so, and what to do if nothing was heard", /^Played four.*Heard nothing\? Turn up the media volume, not the ringer/.test(await a.tid("sound-said").innerText()), await a.tid("sound-said").innerText());
  await a.shot("09-sound-played");
  await a.sound("held");
  await a.tap("sound-test-voice"); await a.page.waitForTimeout(1800);
  ok("a browser that holds the sound back, in plain words", /would not play a sound/.test(await a.tid("sound-said").innerText()), await a.tid("sound-said").innerText());
  await a.page.keyboard.press("Escape"); await a.page.waitForTimeout(300);

  group("A phone whose sound never wakes");
  are("the ball's words are not said", await a.hears(async () => { await a.run(1); await a.page.waitForTimeout(1800); }), []);
  ok("...then the button says so, and a screen reader is told", /^No voice: test/.test(await a.tid("pad-sound").innerText()) && /This phone is not saying the balls aloud/.test(await a.tid("pad-sound").locator('[role="status"]').textContent()), await a.tid("pad-sound").innerText());
  ok("...moving no key, nothing over the edge", (await keysAt()) === keys0 && await roomy());
  ok("...the ball is in the book, and the score line is announced again", (await a.board()) === "17 for 1, 1.2 overs" && (await a.live()) === "polite", `${await a.board()} ${await a.live()}`);
  await a.shot("15-no-voice-test");
  await a.tap("pad-sound");
  ok("...one tap from there to why, and the tests", /last ball was not said aloud\. The browser would not play a sound/.test(await a.tid("sound-trouble").innerText()) && (await a.has("sound-test-voice")));
  await a.sound("well");
  await a.tap("sound-off"); await a.page.keyboard.press("Escape"); await a.page.waitForTimeout(300);
  ok("no key moves whichever it says", (await keysAt()) === keys0, `${await keysAt()} / ${keys0}`);
  await a.tap("key-undo");
  n0 = (await a.taps()).length;
  are("off: the next ball is silent", await a.hears(() => a.run(1)), []);
  ok("...recorded all the same, and announced as before", (await a.board()) === "17 for 1, 1.2 overs" && (await a.live()) === "polite", `${await a.board()} ${await a.live()}`);
  ok("...not a tap either, and nothing is left on the phone", (await a.taps()).length === n0 && (await a.page.evaluate(() => localStorage.getItem("scrbrd:say"))) === null);

  group("B. A sound that is broken, and a phone with no signal the first time");
  await a.tap("pad-menu"); await a.tap("pad-say"); await a.page.keyboard.press("Escape");
  await a.sound("broken");
  are("a sound that throws says nothing", await a.hears(() => a.run(2)), []);
  ok("...and the ball is in the book, with nothing on the screen about it", (await a.board()) === "19 for 1, 1.3 overs", await a.board());
  ok("...and the screen reader is told again", (await a.live()) === "polite");
  await a.sound("well");
  are("...the next ball after it is well", await a.hears(() => a.run(0)), ["Dot ball. Nineteen for one."]);
  await a.run(1);   // twenty for one

  group("The taps, in each way of scoring");
  await a.tap("pad-sound"); await a.tap("sound-taps"); await a.page.keyboard.press("Escape"); await a.page.waitForTimeout(300);
  ok("Taps is kept on this phone, and the button says it", (await a.page.evaluate(() => localStorage.getItem("scrbrd:say"))) === "taps" && (await a.tid("pad-sound").getAttribute("aria-label")) === "Sound: taps. Change it");
  /** `act`, and the taps it started: only those. */
  const sounds = async (act) => { const n = (await a.taps()).length; await act(); await a.page.waitForTimeout(400); return (await a.taps()).slice(n); };
  // The over ends with the next ball, and asks for a bowler.
  are("the last ball of an over", await sounds(() => a.run(0)), ["ball"]);
  await a.page.locator('[data-testid="bowler-choice"][data-id="Zorilla A"]').first().click(); await a.page.waitForTimeout(500);
  are("basic: a dot, an undo, a four, an undo", await sounds(async () => { await a.run(0); await a.tap("key-undo"); await a.run(4); await a.tap("key-undo"); }), ["ball", "undo", "boundary", "undo"]);
  // The phone was locked: the browser has put the sound to sleep. The next tap wakes it.
  await a.page.evaluate(() => window.__ears.ctx.suspend());
  are("...after a lock, the next ball sounds", await sounds(() => a.run(2)), ["ball"]);
  are("...a wicket, its own", await sounds(async () => { await a.tap("key-wicket"); await a.tap("wicket-mode-bowled"); await a.tap("wicket-confirm"); }), ["wicket"]);
  await a.tid("batter-choice").first().click(); await a.page.waitForTimeout(400);
  const face = async () => { const b = await at("pad-sound"), vw = a.page.viewportSize(); return !!b && b.width >= 43.99 && b.height >= 43.99 && b.x >= 0 && b.x + b.width <= vw.width && b.y >= 0 && b.y + b.height <= vw.height; };
  ok("basic: the button is on the pad's face", await face());
  await a.tap("pad-menu"); await a.tap("pad-basic-scoring"); await a.page.keyboard.press("Escape"); await a.page.waitForTimeout(300);
  ok("focus (Shot, Area, Outcome): the button is there", await face());
  await a.shot("10-focus");
  await a.tap("pad-menu"); await a.tap("pad-pro-mode"); await a.page.waitForTimeout(500);
  ok("full capture on the phone: the button is there", await face());
  await a.shot("11-full");
  for (const [w, h, name] of [[844, 390, "a phone held sideways"], [820, 1180, "a tablet upright"], [1180, 820, "a tablet on its side"]]) {
    await a.page.setViewportSize({ width: w, height: h }); await a.page.waitForTimeout(400);
    ok(`full capture, ${name}: the button is there`, await face(), JSON.stringify(await at("pad-sound")));
    if (w !== 844) await a.shot(`12-full-${w}`);
  }
  await a.tap("pad-menu"); await a.tap("pad-pro-mode"); await a.page.waitForTimeout(400);
  await a.basic(); await a.page.keyboard.press("Escape"); await a.page.waitForTimeout(300);
  ok("a tablet, one tap a ball: the button is there", await face());
  are("...and a six is heard there", await sounds(() => a.run(6)), ["boundary"]);
  await a.shot("13-tablet");

  group("Settings has the same choice");
  await a.narrow();
  await a.tap("exit-scorer"); await a.page.waitForTimeout(1200);
  await a.tap("header-account");
  await a.tid("nav-settings").last().click({ timeout: 5000 });
  await a.page.waitForTimeout(800);
  await a.click(/Sound on the scoring pad/, 6000);
  await a.tid("sound-choice").waitFor({ timeout: 6000 });
  ok("Taps, as the pad left it", (await a.tid("sound-taps").getAttribute("aria-checked")) === "true");
  const m0 = (await a.taps()).length;
  await a.tap("sound-test-taps"); await a.page.waitForTimeout(3200);
  are("...the test plays the four here too", (await a.taps()).slice(m0), ["ball", "boundary", "wicket", "undo"]);
  ok("...and says so", /^Played four/.test(await a.tid("sound-said").innerText()), await a.tid("sound-said").innerText());
  ok("...within 390, every button 44 or more", await a.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('[data-testid="sound-choice"] button')].every((b) => b.getBoundingClientRect().height >= 43.99)));
  await a.shot("14-settings");
  ok("...and the voice can be fetched here, on the wifi before the match", /on this phone\. It needs no signal/.test(await a.tid("sound-can").innerText()), await a.tid("sound-can").innerText());
  await a.tap("sound-off");
  ok("...Off here is off on the pad", (await a.page.evaluate(() => localStorage.getItem("scrbrd:say"))) === null);
  await a.ctx.close();

  group("C. A real fixture: no signal, and a ball the server refused");
  voice.signal = "none";
  const b = await phone({ on: true });
  await b.signIn(/Scorer/);
  ok("the fixture opens", await b.openMichaelhouse());
  await b.page.waitForTimeout(2000);
  ok("the pad is ready", await b.ready());
  await b.narrow();
  await b.basic();
  are("nothing is said as it is set up", await b.said(), []);
  ok("the voice was chosen, and there was no signal to fetch it: the button says so", /^No voice: test/.test(await b.tid("pad-sound").innerText()), await b.tid("pad-sound").innerText());
  await b.tap("pad-menu");
  ok("...the switch stays on, never grey, and says why", (await b.tid("pad-say").getAttribute("aria-checked")) === "true" && await b.tid("pad-say").isEnabled()
     && /could not be downloaded\. It needs the internet once, and is tried again by itself\. The taps still sound\./.test(await b.tid("pad-say").innerText()), await b.tid("pad-say").innerText());
  await b.shot("06-menu-no-voice");
  await b.page.keyboard.press("Escape"); await b.page.waitForTimeout(200);
  voice.signal = "ok";
  await b.page.evaluate(() => window.dispatchEvent(new Event("online")));
  await b.page.waitForFunction(() => document.querySelector('[data-testid="pad-sound"]').innerText.trim() === "Voice", null, { timeout: 10000 }).catch(() => null);
  ok("...the signal is back: the voice comes by itself, and says nothing until a ball", (await b.tid("pad-sound").innerText()).trim() === "Voice" && (await b.said()).length === 0, await b.tid("pad-sound").innerText());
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

  group("D. A handover: the phone that takes over");
  await b.page.setViewportSize({ width: 1280, height: 800 });
  await b.tap("pad-menu"); await b.tap("open-handover");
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
  for (const [k, v] of [["runs", 4], ["wickets", 0], ["overs", 0], ["balls", 1]]) await c.tid(`handover-verify-${k}`).fill(String(v));
  await c.tap("handover-verify-confirm");
  await c.page.waitForTimeout(2500);
  ok("it holds the match, at the server's score", (await c.board()) === "4 for 0, 0.1 overs", await c.board());
  are("...taken over in silence", await c.said(), []);
  await afterReads(b.page, 6000);
  ok("the first phone has handed over, and said nothing of it", /Handed over/i.test(await b.text()) && (await b.said()).length === quiet);
  await c.basic();
  are("the first ball on the second phone is said from the server's log", await c.hears(() => c.run(4)), ["Four. Eight for nought."]);
  await c.page.waitForTimeout(3000);

  group("E. A reload reads the whole log again");
  await c.page.reload({ waitUntil: "networkidle" });
  for (let i = 0; i < 40 && !(await c.board()); i++) await c.page.waitForTimeout(300);
  await afterReads(c.page, 3000);
  ok("the pad comes back", (await c.board()) === "8 for 0, 0.2 overs", await c.board());
  are("...in silence", await c.said(), []);
  await c.basic();
  are("...then the next ball, on that log", await c.hears(() => c.run(2)), ["Two runs. Ten for nought."]);
  await c.page.waitForTimeout(3500);

  group("...and again with no signal at all");
  const fetched = voice.asked;
  await c.ctx.setOffline(true);
  await c.page.reload({ waitUntil: "domcontentloaded" });
  for (let i = 0; i < 40 && !(await c.board()); i++) await c.page.waitForTimeout(300);
  await c.basic();
  are("the next ball is said, from this phone's own copy", await c.hears(() => c.run(1)), ["One run. Eleven for nought."]);
  ok("...nothing was asked of the network for it", voice.asked === fetched && !(await c.lines()).some((l) => l.fault), `${voice.asked} ${fetched}`);
  await c.tap("key-undo");
  await c.ctx.setOffline(false);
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
