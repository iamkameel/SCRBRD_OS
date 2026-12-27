/**
 * A whole Saturday on a bad signal, on the phones it is scored on: an Android's 412 x 682, a finger, three taps a ball
 * (Shot, Field, Runs), and the standby scorer's phone beside it. Two overs a side, from the gate to the umpire's word.
 *
 *   the gate    both phones open the fixture with signal; the standby's says who is scoring
 *   over 1      the signal goes between the place and the runs of a ball, and the over is scored without it
 *   over 2      the page is reloaded with none; more balls, a wicket, and a ball not yet sent undone. The signal comes
 *               back: every event reaches the server once, and the pad, SQL, the coach and the public say one score
 *   Back        on a sheet, on the runs, on the shots: then out, and in again, where he was
 *   the chase   the standby takes over; the server hangs, drops, answers 502 and, worst, takes a ball and loses its
 *               answer, while he scores in Basic Scoring; nothing is lost and nothing is doubled, and the pad never
 *               says Sent of a ball that is not
 *   the result  the coach confirms the match is finished, and the umpire the result
 *
 *   node tools/migrate.mjs --reset --seed
 *   pnpm build && node tools/smoke-browser-saturday-signal.mjs
 *   SATURDAY_SHOTS=<dir>   a picture at each step
 */
import { join } from "node:path";
import { HIL, BEKKER, PILLAY, BASE, M, now, begin, finish, ok, group, q, tid, until, seen, text, tap, shows, job, onPurpose } from "./saturday-kit.mjs";
import { afterReads } from "./walk-wait.mjs";

const SHOTS = process.env.SATURDAY_SHOTS ?? "";
let shotN = 0;
/** The phone as it stands. */
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, `p${String(++shotN).padStart(2, "0")}-${name}.png`) }); };

/** Everything in one of the page's own stores. */
const kept = (page, db, store) => page.evaluate(([name, at]) => new Promise((res) => {
  const r = indexedDB.open(name, 1);
  r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(at)) r.result.createObjectStore(at); };
  r.onerror = () => res([]);
  r.onsuccess = () => { const s = r.result.transaction(at).objectStore(at), k = s.getAllKeys(), v = s.getAll(); v.onsuccess = () => { r.result.close(); res(k.result.map((x, i) => [String(x), v.result[i]])); }; v.onerror = () => { r.result.close(); res([]); }; };
}), [db, store]);
/** The phone's own log of the match, by id, in order; and what of it waits to be sent. */
const logOf = async (page) => (((await kept(page, "scrbrd", "kv")).find(([k]) => k === `match:${M}`)?.[1]?.events) ?? []).flat();
const waiting = async (page) => (await kept(page, "scrbrd-outbox", "queue")).filter(([k]) => k.includes(":evt:")).length;
const server = async () => (await q(`select idempotency_key as id, innings, kind from ball_event where match_id = $1 order by seq`, [M]));
const sorted = (a) => [...a].sort().join();
const board = async (page) => `${(await tid(page, "board-total").innerText().catch(() => "?")).replace(/\s/g, "")} ${await tid(page, "board-overs").innerText().catch(() => "?")}`;
const pill = async (page) => (await page.locator('[aria-label^="Sync status:"]').first().getAttribute("aria-label").catch(() => ""))?.match(/^Sync status: ([^.]*)\./)?.[1] ?? "";
const banner = async (page) => (await tid(page, "sync-banner").first().innerText({ timeout: 600 }).catch(() => "")).replace(/\s+/g, " ");
const sheet = (page) => page.locator('[role="dialog"]');
/** A finger, on a key. It waits out the moment in which a second touch is the first one's bounce, as a person's next does. */
const touch = async (id, nth = 0) => { await tid(now.page, id).nth(nth).tap({ timeout: 8000 }); now.taps++; await now.page.waitForTimeout(450); };

/** What the pad asks, answered: the toss, two openers, a bowler, the next batter. */
async function answer() {
  const { page } = now;
  for (let i = 0; i < 14 && await sheet(page).count(); i++) {
    await page.waitForTimeout(450);
    if (await tid(page, "innings-review").count()) return;
    if (await tid(page, "toss-sheet").count()) { await touch("toss-won-home"); await touch("toss-decision-bat"); await touch("toss-confirm"); continue; }
    const pick = page.locator('[data-testid="bowler-choice"]:not([disabled]), [data-testid="batter-choice"]:not([disabled])');
    if (await pick.count()) { await pick.first().tap(); continue; }
    // The other side's names are not on this phone: typed as they come in.
    const name = page.locator("input[aria-label='Bowler name'], input[aria-label='Player name']").first();
    if (await name.count()) { await name.fill(`K ${["Ames", "Bell", "Cope", "Dunn", "Eady", "Ford"][typed++ % 6]}`); await name.press("Enter"); }
  }
  ok(`${now.who}: the pad asks nothing more`, await until(async () => (await sheet(page).count()) === 0, 3000), await text(page));
}
let typed = 0, code = "";

/** The score as it should be. */
const book = { runs: 0, wkts: 0, balls: 0 };
const want = () => `${book.runs}/${book.wkts} ${Math.floor(book.balls / 6)}.${book.balls % 6}`;
/** After a ball: the board has it, once. */
const scored = async (runs, what) => { book.runs += runs; book.balls++; ok(`${now.who}: ${what}: ${want()}`, await until(async () => (await board(now.page)) === want(), 4000), await board(now.page)); };
const SPOT = { drive: [0.3, 0.75], cut: [0.15, 0.4], pull: [0.85, 0.62], flick: [0.8, 0.5] };
const onStep = async (n) => until(async () => (await tid(now.page, "one-pad").getAttribute("data-step").catch(() => "")) === String(n), 4000);
/** The shot and the place, then the runs. */
const chosen = async (shotId) => {
  await touch(`shot-${shotId}`);
  const f = tid(now.page, "wagon-capture").first(), b = await f.boundingBox(), [x, y] = SPOT[shotId];
  await now.page.touchscreen.tap(b.x + b.width * x, b.y + b.height * y); now.taps++;
  await now.page.waitForTimeout(450);
  ok(`${now.who}: the shot and the place bring the runs`, await onStep(3));
};
const three = async (shotId, r) => { await chosen(shotId); await touch(r ? `run-${r}` : "key-dot"); await scored(r, `${shotId}, ${r}`); };
/** One tap a ball. */
const one = async (r) => { await touch(r ? `run-${r}` : "key-dot"); await scored(r, `${r}`); };

/** The coach's phone and a stranger's, on the match. @type {any} */
let coachPage = null, publicPage = null;
const line = async (page) => ((await tid(page, "mc-scores").first().innerText({ timeout: 1500 }).catch(() => "")) || "").replace(/\s+/g, " ");
/** Everything is with the server, once, and everyone who reads the score reads the pad's. */
async function agree(when, inn, everyone = true) {
  const { page } = now;
  ok(`${when}: nothing waits on the phone`, await until(async () => (await waiting(page)) === 0, 40000), `${await waiting(page)} waiting, "${await pill(page)}", ${await banner(page)}`);
  const mine = (await logOf(page)).map((e) => e.id), theirs = (await server()).map((e) => e.id);
  ok(`${when}: the server has every event the phone has, once, and no other`, mine.length > 0 && sorted(mine) === sorted(theirs) && new Set(theirs).size === theirs.length, JSON.stringify({ phone: mine.filter((i) => !theirs.includes(i)), there: theirs.filter((i) => !mine.includes(i)), n: [mine.length, theirs.length] }));
  ok(`${when}: none is held for review`, (await q(`select count(*)::int n from ball_event_quarantine where match_id = $1`, [M]))[0].n === 0);
  const [l] = await q(`select runs::int, wickets::int, legal_balls::int from match_live_score where match_id = $1 and innings = $2`, [M, inn]);
  ok(`${when}: the server's score is the pad's (${want()})`, l && `${l.runs}/${l.wickets} ${Math.floor(l.legal_balls / 6)}.${l.legal_balls % 6}` === want() && (await board(page)) === want(), JSON.stringify({ l, board: await board(page) }));
  ok(`${when}: the pad says Sent, and no banner`, await until(async () => (await pill(page)) === "Sent" && !(await banner(page)), 8000), `"${await pill(page)}" ${await banner(page)}`);
  if (everyone) for (const [who, p] of [["the coach", coachPage], ["the public page", publicPage]])
    ok(`${when}: ${who} reads ${book.runs}/${book.wkts}`, await until(async () => (await line(p)).includes(`${book.runs}/${book.wkts}`), 45000), await line(p));
}
/** With no signal: the phone has them all, the server none of the new ones, and the words say how many. */
async function saysItWaits(when, before) {
  const { page } = now, n = await waiting(page);
  ok(`${when}: what was scored is on the phone, and not on the server`, n > 0 && (await server()).length === before && (await logOf(page)).length === before + n, `${n} waiting, ${(await server()).length} there, ${before} before`);
  ok(`${when}: the pad says so, and how many`, await until(async () => new RegExp(`\\b${n} to send`).test(await pill(page)), 5000), `${n}: "${await pill(page)}"`);
  ok(`${when}: ...and why`, await until(async () => /No signal|Could not reach the server/.test(await banner(page)), 8000), await banner(page));
}
const phone = async (page) => { await page.setViewportSize({ width: 412, height: 682 }); };
const onPad = async (page) => (await tid(page, "one-pad").count()) + (await tid(page, "basic-pad").count()) > 0;
/** The way of scoring, by the pad's own menu. */
const way = async (id) => {
  if (await tid(now.page, id).count()) return;
  await touch("pad-menu"); await touch("pad-basic-scoring");
  if (await tid(now.page, "pad-menu-panel").count()) await now.page.goBack();   // the phone's Back, as he would
  ok(`${now.who}: the pad is his way of scoring`, await seen(now.page, id, 4000));
};

const post = async (path, body, token = "") => (await fetch(`${BASE}${path}`, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) })).json();

let threw = null;
try {
  const S = await begin();
  await q(`update match set overs = 2, starts_at = now() where id = $1`, [M]);
  const james = (await q(`select id from player where full_name = 'James Whitfield' and school_id = $1`, [HIL]))[0].id;
  const side = [BEKKER, PILLAY, james, ...S.boys.slice(0, 8)];
  await q(`insert into match_squad (match_id, player_id, side, batting_no) select $1, p, 'home', n from unnest($2::uuid[]) with ordinality as t(p, n)`, [M, side]);
  const standby = (await q(`insert into app_user (school_id, email, name, role) values ($1, 'saturday.standby@example.invalid', 'Zanele Mbatha', 'scorer') returning id`, [HIL]))[0].id;
  await q(`insert into role_assignment (person_id, role, school_id) values ($1, 'scorer', $2)`, [standby, HIL]);

  group("At the gate, with signal");
  await job("coach", "has the match open", async (page) => { await tap("Matches"); await tap(`#mc-open-${M}`); ok("coach: the match is open", await seen(page, "match-view")); coachPage = page; });
  const token = (await post("/api/auth/dev-login", { email: "sarah@example.invalid", deviceId: "saturday-signal" })).token;
  const out = await post(`/api/matches/${M}/publication`, { side: "home", published: true }, token);
  ok("the home side is published", !out.error, JSON.stringify(out));
  publicPage = await coachPage.context().browser().newPage();
  await publicPage.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(BASE)};`);
  await publicPage.goto(`${BASE}/live/${M}`);

  /** @type {any} */ let standbyPage = null;
  await job("scorer", "opens the fixture, and answers the toss", async (page) => {
    await phone(page);
    await tap("Start scoring");
    ok("scorer: the pad asks the toss", await seen(page, "toss-sheet"));
    await shot(page, "toss");
    await answer();
    await way("one-pad");
    await shot(page, "ready");
  });
  await job("standby", "opens it beside him, and leaves it open", async (page) => {
    standbyPage = page;
    await phone(page);
    await tap(/Start scoring|Score this match|Open|Continue/);
    ok("standby: his phone says another is scoring, and has no keys", await seen(page, "other-phone") && !(await onPad(page)), await text(page));
    await shows("one phone scores, and how he takes over", /is scoring this match on another phone.*hand over.*six-digit code/);
    await shot(page, "standby");
  });

  await job("scorer", "scores the first innings, the signal coming and going", async (page) => {

    group("The signal goes in the middle of a ball");
    await three("drive", 4); await three("cut", 0);
    ok("scorer: two balls are with the server", await until(async () => (await waiting(page)) === 0 && (await server()).filter((e) => e.kind === "ball").length === 2, 15000));
    const before = (await server()).length;
    await chosen("pull");
    await page.context().setOffline(true);
    await touch("run-2"); await scored(2, "the ball the signal went in");
    await saysItWaits("one ball later", before);
    await shot(page, "no-signal");
    await three("flick", 1); await three("cut", 1); await three("drive", 0);
    await answer();   // the next over's bowler, named with no signal
    await saysItWaits("the over up", before);
    await shot(page, "over-two-no-signal");

    // The standby's phone, at the same ground.
    await standbyPage.context().setOffline(true);
    await tid(standbyPage, "other-phone-check").tap(); await afterReads(standbyPage, 1500);
    ok("the standby's phone, with no signal, is still no pad", await tid(standbyPage, "other-phone").count() === 1 && !(await onPad(standbyPage)), await text(standbyPage));
    ok("...and says the server did not answer", /No answer from the server\. This is what it last said\./.test(await text(standbyPage)), await text(standbyPage));
    await shot(standbyPage, "standby-no-signal");
    // Reloaded, it asks nobody and has nobody signed in: it opens on what it last knew, not on an empty pad (lib/lastHeld.js).
    await standbyPage.reload({ waitUntil: "domcontentloaded" });
    ok("the standby's phone reloaded with no signal: still \"Someone is scoring\", and no keys", await until(async () => await tid(standbyPage, "other-phone").count() === 1, 15000) && !(await onPad(standbyPage)), await text(standbyPage));
    await shot(standbyPage, "standby-reloaded-no-signal");

    group("The page reloaded with no signal; a wicket; a ball undone before it was sent");
    await page.reload({ waitUntil: "domcontentloaded" });
    ok("scorer: the pad opens again by itself, with the score", await until(async () => (await board(page)) === want(), 15000), await text(page));
    ok("scorer: ...in his way of scoring", await seen(page, "one-pad", 4000));
    await shot(page, "reloaded-no-signal");
    await saysItWaits("reloaded", before);
    await three("pull", 1);
    await touch("step-3"); await touch("run-6"); await scored(6, "a six keyed by mistake");
    const undone = (await logOf(page)).at(-1)?.id;
    await touch("key-undo"); book.runs -= 6; book.balls -= 1;
    ok("scorer: Undo takes the ball back", await until(async () => (await board(page)) === want(), 4000), await board(page));
    await touch("step-3"); await page.locator("button:visible", { hasText: /^\s*Wicket/ }).first().tap(); await page.waitForTimeout(450);
    await shot(page, "wicket-sheet");
    await touch("wicket-confirm"); book.wkts++; book.balls++;
    await shot(page, "next-batter");
    await answer();
    ok(`scorer: bowled, and the next batter is in: ${want()}`, await until(async () => (await board(page)) === want(), 4000), await board(page));
    await saysItWaits("the wicket down", before);

    group("The signal back");
    await page.context().setOffline(false);
    await agree("the signal back", 0);
    ok("the six he took back was never sent as a ball that stands", !(await server()).some((e) => e.id === undone) || (await server()).some((e) => /undo|void|correct/i.test(e.kind)), undone);
    await shot(page, "sent");

    group("The phone's Back");
    const before2 = (await server()).length;
    await touch("pad-menu"); await touch("pad-penalty"); await page.goBack();
    ok("scorer: Back closes a sheet, and he is on the pad", await until(async () => (await sheet(page).count()) === 0 && await onPad(page), 3000), await text(page));
    await chosen("cut");
    await page.goBack(); ok("scorer: ...then the runs", await onStep(2));
    await page.goBack(); ok("scorer: ...then the field", await onStep(1));
    await page.goBack(); ok("scorer: ...then out", await until(async () => !(await onPad(page)), 4000), await text(page));
    await shot(page, "out");
    await tap(/Continue scoring|Resume|Start scoring|Carry on/);
    ok("scorer: he opens it again where he was", await until(async () => (await board(page)) === want(), 15000), await text(page));
    ok("...and nothing was recorded by any of it", (await server()).length === before2 && (await logOf(page)).length === before2);
    await way("one-pad");
    await three("drive", 2);
    await three("flick", 1); await three("cut", 0);
    await agree("back on the pad", 0);

    group("The handover, one ball from the end of the innings");
    await touch("pad-menu"); await touch("open-handover"); await touch("handover-arm");
    // The page was reloaded: it sends by the pad's own key, and nobody is signed in on it.
    await shows("he is told to sign in, and why", /Sign in first\. This page has been reopened since you signed in/);
    onPurpose.push(/scorer: 401 POST .*handover\/arm/);
    await shot(page, "arm-signed-out");
    await touch("handover-signin");
    await page.locator("#login-email").fill("saturday.scorer@example.invalid");
    await page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().tap();
    ok("scorer: signed in, he is back on the pad at his score", await until(async () => (await board(page)) === want(), 15000), await text(page));
    ok("scorer: ...with nothing waiting", await until(async () => (await pill(page)) === "Sent", 15000), await pill(page));
    await touch("pad-menu"); await touch("open-handover"); await touch("handover-arm");
    ok("scorer: a code to read out", await until(async () => /^\d{6}$/.test(code = (await tid(page, "handover-code").innerText().catch(() => "")).trim()), 8000), await text(page));
    await shot(page, "code");
    await page.goBack();
    ok("scorer: Back closes the code, and he is on the pad", await until(async () => (await sheet(page).count()) === 0 && await onPad(page), 3000));
    await page.context().setOffline(true);
  }, { stay: true });

  await job("standby", "takes over, and ends the innings", async (page) => {
    await page.context().setOffline(false);
    // Reloaded, nobody is signed in on it: with a signal that is what it offers first.
    ok("standby: with a signal, his phone offers Sign in", await seen(page, "other-phone-signin", 15000), await text(page));
    await touch("other-phone-signin");
    await page.locator("#login-email").fill("saturday.standby@example.invalid");
    await page.locator("button:not([disabled])", { hasText: /^Sign In$/ }).first().tap();
    ok("standby: with a signal, his phone finds the handover waiting", await until(async () => {
      if ((await tid(page, "other-phone").getAttribute("data-kind")) === "handover") return true;
      await tid(page, "other-phone-check").tap({ timeout: 500 }).catch(() => {});
      return false;
    }, 15000), await text(page));
    await shot(page, "standby-handover");
    await touch("other-phone-code");
    await tid(page, "handover-code-entry").fill(code); await touch("handover-claim");
    ok("standby: the code is taken, and he is asked the board", await seen(page, "handover-verify-runs"), await text(page));
    for (const [k, v] of [["runs", book.runs], ["wickets", book.wkts], ["overs", Math.floor(book.balls / 6)], ["balls", book.balls % 6]]) await tid(page, `handover-verify-${k}`).fill(String(v));
    await shot(page, "verify");
    await touch("handover-verify-confirm");
    ok("standby: he has the pad, at the same score", await until(async () => (await board(page)) === want(), 12000), await text(page));
    if (await sheet(page).count()) await answer();
    await way("basic-pad");
    await shot(page, "standby-pad");
    await one(4);
    ok("standby: the innings is over, and he is asked to check it", await seen(page, "innings-review", 8000), await text(page));
    await shot(page, "innings-review");
    await agree("the first innings", 0);
    await touch("review-confirm");
  }, { stay: true });

  await job("scorer", "gets his signal back, and finds the match gone from his phone", async (page) => {
    await page.context().setOffline(false);
    ok("scorer: his phone says he handed it over", await until(async () => /You handed this match over/.test(await page.evaluate(() => document.body.innerText)), 25000), await text(page));
    console.log("  · the scorer reads:", await banner(page), "|", await pill(page));
    await shot(page, "scorer-after");
    onPurpose.push(/scorer: 401 POST .*heartbeat .*token_moved/);   // the key of a phone that no longer has the match
    ok("scorer: ...as a note, with no key to take it back by mistake", !/Another device has taken over/.test(await text(page)) && await page.locator('[data-testid="sync-score-here"]').count() === 0 && /Handed over/.test(await pill(page)), await text(page));
    ok("scorer: nothing of his is lost: all of it was sent", await waiting(page) === 0, await waiting(page));
  }, { stay: true });

  group("The chase, the server answering when it likes");
  await job("standby", "scores the chase to the end", async (page) => {
    Object.assign(book, { runs: 0, wkts: 0, balls: 0 });
    await page.locator("button:not([disabled])", { hasText: /Start 2nd Innings/ }).first().tap(); await page.waitForTimeout(450);
    await answer();
    ok("standby: the chase is ready", await until(async () => (await board(page)) === want(), 6000), await text(page));
    await shot(page, "chase");
    // Every way a sleeping server or a weak signal answers a ball sent: late, not at all, a gateway's 502, and the ball
    // taken but the answer lost, which must not be a second ball when it is sent again.
    onPurpose.push(/: 502 POST /);
    const turn = ["lost", "502", "late", "drop", "ok"], met = {}, said = new Set(), lies = [];
    let n = 0;
    await page.context().route(/\/api\/matches\/[^/]+\/events$/, async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      const t = turn[n++ % turn.length]; met[t] = (met[t] ?? 0) + 1;
      if (t === "502") return route.fulfill({ status: 502, contentType: "text/html", body: "<h1>Bad gateway</h1>" });
      if (t === "drop") return route.abort("connectionreset");
      if (t === "lost") { await route.fetch(); return route.abort("connectionreset"); }
      if (t === "late") await new Promise((r) => setTimeout(r, 2500));
      return route.continue().catch(() => {});
    });
    const look = async () => {
      const before = await waiting(page), p = await pill(page), after = await waiting(page);
      said.add(`${p.replace(/\d+/g, "N")}${await banner(page) ? ` / ${(await banner(page)).replace(/\d+/g, "N").slice(0, 90)}` : ""}`);
      if (before > 0 && after >= before && p === "Sent") lies.push(`${before} waiting`);
    };
    for (const r of [6, 1, 0, 2, 1, 4]) { await one(r); await look(); }
    await answer();
    await one(1); await look();
    await shot(page, "chase-bad-signal");
    ok("standby: the server hung, dropped, refused and lost its answers while he scored", await until(async () => ["lost", "502", "late", "drop"].every((t) => met[t]), 60000), JSON.stringify(met));
    ok("standby: the pad never said Sent of a ball that was not", lies.length === 0, lies.join());
    console.log("  · said while it was bad:", [...said].join(" || "));
    await agree("the bad signal over", 1);
    await page.context().unroute(/\/api\/matches\/[^/]+\/events$/);
    await one(2);
    await shows("the target is reached, and he checks it before it is closed", /check before closing.*17\/0.*Target reached/i);
    await shot(page, "won");
    await touch("review-confirm");
    await shows("the match is won", /Match Complete|won by/i);
    await shot(page, "result");
    ok("standby: every ball is with the server, once", await until(async () => (await waiting(page)) === 0, 30000) && sorted((await logOf(page)).map((e) => e.id)) === sorted((await server()).map((e) => e.id)));
  }, { stay: true });

  group("The result");
  await job("coach", "confirms the match is finished", async (page) => {
    await shows("the result, still provisional", /Kearsney.*won by.*provisional/);
    await tap("Confirm the result"); await tap("Confirm the result");
    ok("the match is finished", await until(async () => (await q(`select status from match where id = $1`, [M]))[0].status === "complete"), await text(page));
  });
  await job("umpire", "confirms the result", async (page) => {
    await tap("Confirm the result"); await tap("#mc-official-confirm"); await tap("#mc-official-confirm-go");
    ok("it is confirmed", await until(async () => (await q(`select count(*)::int n from match_result_confirmation where match_id = $1`, [M]))[0].n === 1), await text(page));
  });
} catch (e) { threw = e; }
await finish(threw);
