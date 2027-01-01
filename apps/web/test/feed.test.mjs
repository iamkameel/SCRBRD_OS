#!/usr/bin/env node
/**
 * The newsfeed's arranger (lib/feed.js; docs/design/NEWSFEED.md §6, proofs 1 and 2, and §5.5, §5.6).
 *
 *   1. NOTHING IS ADDED: every item names a row that was in the input, and every name in its words is in that row's.
 *   2. THE NEVER LIST: one notice of every kind that may not be listed, and of every title that is somebody's work,
 *      and none of their words or counts is in any screen's feed.
 *   then: one match said once, a result's reason never said, quiet days, a read that failed, New, the year's turn.
 *
 * Every date is worked out from `now`, and the whole file runs at three: an ordinary day, just before midnight and
 * on 1 January.
 *
 *   node apps/web/test/feed.test.mjs
 */
import { KINDS, FEED_KINDS } from "@scrbrd/policy/notifications";
import { answersFor, answersLine, boardItems, busWords, changedItems, childCtx, childRows, comingItems, feedSays, groundItems, homeLine, honourItems, lastPost, leagueItems, liftWords, nextMine, NO_SIGNAL, NOTHING_NEW, openChildren, openItems, parentPosts, pickItems, platformItems, platformQuiet, postItems, resultIds, resultItems, resultSentence, SCREENS, seenStore, staffRows, wholeFeed, sinceLast, tripItems } from "../src/lib/feed.js";
import { saClock, saDate } from "../src/lib/saTime.js";

let failed = 0, passed = 0;
const ok = (/** @type {string} */ name, /** @type {any} */ cond, /** @type {unknown} */ detail = "") => {
  if (cond) passed++; else { failed++; console.log(`  ✗ ${name}${detail !== "" ? `\n      ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`); }
};
const DAY = 864e5, HOUR = 3600e3;

ok("the kinds the feed may show are three, and each is a kind", FEED_KINDS.length === 3 && FEED_KINDS.every((k) => KINDS.includes(k)), FEED_KINDS);
ok("no kind whose opening is logged, or that asks, or that is about an account, is one", !["injury", "welfare", "safeguarding", "compromise", "availability", "lift", "system"].some((k) => FEED_KINDS.includes(k)));

const A = "school-a", B = "school-b";
const NAV = ["dashboard", "matches", "news", "training", "competitions", "sponsors", "platform"];
/** @param {number} now @param {any} [o] */
const ctx = (now, o = {}) => ({ now, nav: NAV, reader: { schools: new Set([A]), sides: new Set([`${A}|1XI`]) }, names: new Map([[A, "Ashdown"]]), seenAt: null, ...o });
let seq = 0;
/** A fixture as asMatch() gives it. @param {number} at @param {any} [o] */
const fixture = (at, o = {}) => ({ id: `m${++seq}`, schoolId: A, homeTeam: "1XI", homeLabel: "Ashdown 1XI", awaySchoolId: B, awayTeamCode: "1XI", awayLabel: "Birchwood 1XI", awayTeam: "Birchwood 1XI", mySide: "home",
  status: "upcoming", calledOff: false, startsAt: new Date(at).toISOString(), date: saDate(at), time: saClock(at), result: null, competitionId: null, ...o });
const won = (/** @type {any} */ o = {}) => ({ result: { home: "Ashdown 1XI", away: "Birchwood 1XI", innings: [], result: { outcome: "win", winnerSide: "home", text: "Ashdown 1XI won by 4 wickets", decision: null, decidedBy: null, ...o } }, lines: null });
const notice = (/** @type {number} */ at, /** @type {any} */ o) => ({ id: `n${++seq}`, type: "fixture", title: "", body: "", tiered: false, time: new Date(at).toISOString(), read: false, team: "1XI", school: A, subjectKind: null, subjectId: null, subjectPerson: null, retracts: null, ...o });
const post = (/** @type {number} */ at, /** @type {any} */ o = {}) => ({ id: `p${++seq}`, scope: "school", schoolId: A, teamCode: null, schoolName: "Ashdown", title: "Nets open again", body: "From Monday.", at: new Date(at).toISOString(), draft: false, kind: "post", mine: false, authorName: null, ...o });

/** Everything at once: one of each, and everything that may never be listed. @param {number} now */
function world(now) {
  const matches = [fixture(now - 2 * DAY, { status: "complete" }), fixture(now - 20 * DAY, { status: "complete" }), fixture(now + 5 * DAY), fixture(now + 30 * DAY),
    fixture(now - HOUR, { status: "live", date: saDate(now), startsAt: new Date(now - 60e3).toISOString() }), fixture(now + 3 * DAY, { status: "complete", calledOff: true })];
  const cards = { [matches[0].id]: won(), [matches[1].id]: won({ winnerSide: "away", text: "Birchwood 1XI won by 12 runs" }) };
  const training = [{ id: "t1", title: "Nets", team: "1XI", school: A, date: saDate(now + 2 * DAY), time: "15:30", cancelled: false }, { id: "t2", title: "Nets", team: "1XI", school: A, date: saDate(now + 1 * DAY), time: "15:30", cancelled: true }];
  const secret = "Zachariah";
  const never = [
    ...["injury", "welfare", "safeguarding", "availability", "lift", "system", "compromise"].map((type) => notice(now - HOUR, { type, title: `${secret} ${type}`, body: `${secret} is hurt and 3 families have not agreed.`, tiered: type !== "system" })),
    // Right kind, but somebody's work, or his alone.
    notice(now - HOUR, { title: `${secret} v Birchwood is decided. Confirm the result.`, body: secret, subjectKind: "match", subjectId: matches[0].id }),
    notice(now - HOUR, { title: `Second account set aside · ${secret}`, body: secret }), notice(now - HOUR, { title: `Query cleared · ${secret}`, body: secret }), notice(now - HOUR, { title: `Not your match · ${secret}`, body: secret }),
    notice(now - HOUR, { type: "recognition", title: `Recorded as your decision: ${secret}`, body: secret }), notice(now - HOUR, { type: "recognition", title: `Player of the Match · ${secret}: the scorecard was corrected`, body: secret }),
    notice(now - HOUR, { type: "recognition", title: `${secret} passes 500 career runs`, body: secret }), notice(now - HOUR, { type: "recognition", title: `Fifty for ${secret}`, body: "52 · sealed by the scorer, 3 Mar" }),
    notice(now - HOUR, { type: "recognition", title: "A notice was withdrawn", body: `'${secret} passes 500 career runs' was withdrawn after the scorecard was corrected.`, retracts: "x" }),
    notice(now - HOUR, { type: "fixture", title: "Changed · 1XI v Birchwood 1XI", tiered: true, body: secret }),
  ];
  const notices = [...never,
    notice(now - HOUR, { title: "Changed · 1XI v Birchwood 1XI", body: `The result of ${secret} was corrected. 1XI v Birchwood 1XI has changed: it is now at 10:00.`, subjectKind: "match", subjectId: matches[3].id }),
    notice(now - 2 * HOUR, { type: "recognition", title: "Fifty for R Pillay", body: "Fifty against Birchwood.", subjectKind: "match", subjectId: matches[0].id }),
    notice(now - 2 * HOUR, { type: "recognition", title: "Player of the Match · Sat 2 Jan v Birchwood: R Pillay", body: "R Pillay is Player of the Match against Birchwood. Decided by the director of sport." })];
  const posts = [post(now - DAY), post(now - 2 * DAY, { title: "The plan", kind: "plan" }), post(now - 2 * DAY, { title: "Not sent", draft: true })];
  const ladder = [["a", A, "1XI", 2], ["b", B, "1XI", 1], ["c", "school-c", "1XI", 3]].map(([id, school, team, rank]) => ({ id, competition: "c1", school, team, name: `${school} 1XI`, rank, played: 4, points: 8, division: null }));
  const competitions = [{ id: "c1", name: "The Inland League" }];
  const deals = [{ id: "d1", placement: "fixture_list", running: true, sponsorName: "Oakfield Motors", endsOn: saDate(now + 30 * DAY) }];
  const log = [{ id: "l1", kind: "feature_flag", key: "analytics", at: new Date(now - 3 * HOUR).toISOString(), school: null, person: null, by: { mine: false, role: "superadmin" }, before: { enabled: false }, after: { enabled: true }, reason: `because ${secret}` },
    { id: "l2", kind: "standing", at: new Date(now - HOUR).toISOString(), school: { name: secret }, person: { role: "coach" }, by: {}, before: null, after: null }, { id: "l3", kind: "feature_flag", key: "x", at: new Date(now).toISOString(), by: { setup: true }, before: null, after: { enabled: false }, reason: secret }];
  const requests = [{ id: "r1", schoolName: "Northridge College", state: "added", decidedAt: new Date(now - 4 * HOUR).toISOString(), name: secret }, { id: "r2", schoolName: secret, state: "open", requestedAt: new Date(now).toISOString() }, { id: "r3", schoolName: secret, state: "declined", decidedAt: new Date(now).toISOString() }];
  const fixtures = [{ id: "o1", status: "complete", home: { label: "Corrie 1XI" }, away: { label: "Dunmore 1XI" }, result: "Corrie 1XI won by 12 runs", startsAt: new Date(now).toISOString() }];
  return { matches, cards, training, notices, posts, ladder, competitions, deals, log, requests, fixtures, secret };
}
/** @param {ReturnType<typeof world>} w @param {any} c @param {number} days */
const all = (w, c, days) => [...boardItems(w.deals, c), ...resultItems(w.matches, w.cards, c, days), ...comingItems({ matches: w.matches, training: w.training, cards: w.cards }, c, days), ...changedItems(w.notices, w.matches, c, days), ...honourItems(w.notices, c, days),
  ...postItems(w.posts, w.notices, c, days), ...leagueItems({ ladder: w.ladder, competitions: w.competitions, matches: w.matches }, c), ...platformItems(w, c, days, (r) => r), ...openItems(w.fixtures, c)];

const midnight = Date.parse(`${saDate(Date.now())}T23:58:00+02:00`);
const newYear = Date.parse(`${Number(saDate(Date.now())?.slice(0, 4)) + 1}-01-01T00:20:00+02:00`);
for (const [when, now] of /** @type {[string, number][]} */ ([["now", Date.now()], ["before midnight", midnight], ["1 January", newYear]])) {
  const w = world(now), c = ctx(now);
  const rows = /** @type {Record<string, any[]>} */ ({ matches: w.matches, training: w.training, notifications: w.notices, news: w.posts, league: w.ladder, competitions: w.competitions, sponsorships: w.deals, control_log: w.log, school_add_requests: w.requests, public_live: w.fixtures });
  for (const screen of /** @type {(keyof typeof SCREENS)[]} */ (Object.keys(SCREENS))) {
    for (const [how, got] of /** @type {[string, any[]][]} */ ([["first screen", pickItems(screen, all(w, c, 60), 3)], ["wide", pickItems(screen, all(w, c, 60), 6)], ["whole", wholeFeed(screen, all(w, c, 60))]])) {
      const at = `${when}, ${screen}, ${how}`;
      if (how !== "whole") ok(`${at}: something, and no more than fits`, got.length > 0 && got.length <= (how === "wide" ? 6 : 3), got.length);
      ok(`${at}: every item is a row that was sent`, got.every((i) => rows[i.from.read]?.some((r) => r.id === i.from.id)), got.map((i) => i.from));
      ok(`${at}: only its own lanes, in order`, got.every((i) => SCREENS[screen].order.includes(i.lane)) && got.every((i, n) => !n || SCREENS[screen].order.indexOf(got[n - 1].lane) <= SCREENS[screen].order.indexOf(i.lane)), got.map((i) => i.lane));
      ok(`${at}: an item once`, new Set(got.map((i) => i.key)).size === got.length);
      const words = JSON.stringify(got.map((i) => [i.kicker, i.word, i.text, i.under, i.by, i.age]));
      ok(`${at}: nothing of the never list`, !words.includes(w.secret) && !/hurt|injur|welfare|agreed|concern|families|because/i.test(words), words);
      // Every name in an item's words is in its own row's words.
      for (const i of got) {
        const row = JSON.stringify([rows[i.from.read].find((r) => r.id === i.from.id), i.match ? w.cards[i.match] : null, i.lane === "L" ? w.competitions : null]);
        for (const name of ["Pillay", "Birchwood", "Northridge", "Corrie", "Dunmore", "Oakfield", "Inland"]) if (i.text.includes(name)) ok(`${at}: ${name} is in the row it came from`, row.includes(name), i.text);
      }
      ok(`${at}: every item says who wrote it`, got.every((i) => i.by && (i.lane === "P" || i.by.startsWith("SCRBRD"))));
      ok(`${at}: a match is said once on a first screen`, how === "whole" || new Set(got.filter((i) => i.match).map((i) => i.match)).size === got.filter((i) => i.match).length);
    }
  }
  const staff = all(w, c, 60);
  const say = (/** @type {string} */ k) => staff.find((i) => i.key === k);
  ok(`${when}: a result in the scorecard's words`, say(`R:${w.matches[0].id}`)?.text === "Ashdown 1XI beat Birchwood 1XI by 4 wickets", say(`R:${w.matches[0].id}`));
  ok(`${when}: the older one is no line of the week`, say(`R:${w.matches[1].id}`)?.when === "old" && say(`R:${w.matches[1].id}`)?.text === "Birchwood 1XI beat Ashdown 1XI by 12 runs");
  ok(`${when}: playing now, with no score`, say(`U:${w.matches[4].id}`)?.word === "Playing now" && say(`U:${w.matches[4].id}`)?.text === "Ashdown 1XI v Birchwood 1XI");
  const ch = staff.find((i) => i.lane === "C" && i.word === "Changed");
  ok(`${when}: what changed, and not why`, ch?.text === "1XI v Birchwood 1XI has changed: it is now at 10:00.", ch);
  ok(`${when}: a match called off that nobody told him of says so itself`, say(`C:${w.matches[5].id}`)?.word === "Called off");
  ok(`${when}: a cancelled session is not coming up`, !say("U:t2") && say("U:t1")?.text === "1XI training · 15:30");
  ok(`${when}: who decided an award is its line`, staff.some((i) => i.lane === "H" && i.by === "SCRBRD · decided by the director of sport"));
  ok(`${when}: where his side stands`, staff.find((i) => i.lane === "L")?.text === "school-a 1XI are 2nd of 3 in The Inland League", staff.find((i) => i.lane === "L")?.text);
  ok(`${when}: the boards`, staff.find((i) => i.lane === "S")?.text.startsWith("1 of 4 boards sold · Oakfield Motors ends "));
  const x = staff.filter((i) => i.lane === "X").map((i) => i.text);
  ok(`${when}: the platform's lines: who joined and what was switched`, x.length === 2 && x[0] === "Northridge College joined" && /Off\s→\sOn$/.test(x[1]), x);

  // A quiet day: nothing in a week either way.
  const old = fixture(now - 13 * DAY, { status: "complete" }), next = fixture(now + 12 * DAY, { mySide: "away", schoolId: B, awaySchoolId: A });
  const q = { matches: [old, next, fixture(now + 20 * DAY)], cards: { [old.id]: won() } };
  const quiet = pickItems("staff", [...resultItems(q.matches, q.cards, c, 60), ...comingItems({ ...q, training: [{ id: "t9", team: "1XI", school: A, date: saDate(now + 11 * DAY), time: "15:30" }], answers: { match: next.id, rows: [..."yyyyyyyyynn"].map((s) => ({ status: s === "y" ? "available" : "unavailable" })).concat([{ status: null }, { status: null }, { status: "needs_reconfirming" }, { status: null }]) }, bus: { match: next.id, at: "07:15" } }, c, 60)], 3);
  ok(`${when}: a quiet day is last time out, next, and training`, quiet.map((i) => i.word).join() === "Last time out,Next,Training", quiet.map((i) => [i.word, i.text]));
  ok(`${when}: next says the day, where and how long`, /Ashdown 1XI v Birchwood 1XI · away · in 12 days$/.test(quiet[1]?.text ?? ""), quiet[1]?.text);
  ok(`${when}: and the answers so far, and the bus`, quiet[1]?.under === "9 yes · 2 no · 4 not yet · Bus 07:15", quiet[1]?.under);
  ok(`${when}: the cards asked for are last time out's, and no match's to come`, resultIds(q.matches, c, 7).join() === old.id && nextMine(q.matches, c)?.id === next.id);

  ok(`${when}: what the screen already shows is not said again`, !pickItems("staff", staff, 6, { drawn: new Set([w.matches[0].id, w.matches[4].id]) }).some((i) => "RU".includes(i.lane) && [w.matches[0].id, w.matches[4].id].includes(i.match)));
  ok(`${when}: the spectator's three headlines are three`, pickItems("fan", [...staff, ...postItems([post(now - DAY), post(now - 40 * DAY)], [], c, 60)], 3).filter((i) => i.lane === "P").length === 3);
}

// ── One child's block (slice 3): how it could go wrong, each with its test ──────────────────────────────────────────
/** His block, exactly as the screen arranges it: his share of the rows, his own reader, his lanes. @param {any} w @param {any} child @param {any} [o] */
const block = (w, child, { others = [], sealed = true, self = false, kicker = true, at = Date.now(), max = 6, how = null, drawn = new Set(), whole = false } = {}) => {
  const rows = childRows(child, others, w), k = childCtx(ctx(at), child, { kicker, sealed }), screen = self ? "pupil" : "family";
  const items = [...resultItems(rows.matches, w.cards ?? {}, k, 60), ...comingItems({ matches: rows.matches, training: rows.training, cards: w.cards ?? {}, how }, k, 60), ...changedItems(rows.notices, rows.matches, k, 60), ...honourItems(rows.notices, k, 60), ...postItems(rows.posts, rows.notices, k, 60)];
  return whole ? wholeFeed(screen, items) : pickItems(screen, items, max, { drawn });
};
const saying = (/** @type {any[]} */ xs) => JSON.stringify(xs.map((i) => [i.kicker, i.word, i.text, i.under, i.by]));
for (const [when, now] of /** @type {[string, number][]} */ ([["now", Date.now()], ["before midnight", midnight], ["1 January", newYear]])) {
  const rohan = { id: "kid-r", school: A, schoolName: "Ashdown", team: "1XI", name: "Rohan Pillay", consent: "granted" }, kea = { id: "kid-k", school: B, schoolName: "Birchwood", team: "1XI", name: "Kea Dlamini", consent: "granted" };
  const both = fixture(now - 2 * DAY, { status: "complete" }), onlyA = fixture(now + 3 * DAY, { awaySchoolId: "c", awayLabel: "Corrie 1XI", competitionId: "lg-a" }), onlyB = fixture(now + 2 * DAY, { schoolId: B, homeLabel: "Birchwood 1XI", awaySchoolId: "d", awayLabel: "Dunmore 1XI" }),
    second = fixture(now + DAY, { homeTeam: "2XI", homeLabel: "Ashdown 2XI", awaySchoolId: "e", awayTeamCode: "2XI", awayLabel: "Eastleigh 2XI" });
  const rec = (/** @type {any} */ o) => notice(now - HOUR, { type: "recognition", subjectKind: "match", subjectId: both.id, ...o });
  const sealedR = rec({ title: "Rohan's first fifty", body: `63 v Birchwood 1XI · sealed by the scorer, 3 Mar`, subjectPerson: rohan.id }), sealedK = rec({ title: "K Dlamini's five-for", body: "5 wickets v Ashdown 1XI · sealed by the scorer, 3 Mar", school: B, subjectPerson: kea.id });
  const w = { matches: [both, onlyA, onlyB, second], cards: { [both.id]: won() },
    training: [{ id: "ta", team: "1XI", school: A, date: saDate(now + 2 * DAY), time: "15:30" }, { id: "tb", team: "1XI", school: B, date: saDate(now + 2 * DAY), time: "16:45" }, { id: "tc", team: "2XI", school: A, date: saDate(now + 2 * DAY), time: "14:15" }],
    notices: [sealedR, sealedK, rec({ title: "Fifty for R Pillay", body: "Fifty (63) against Birchwood.", subjectPerson: rohan.id }), rec({ title: "Five-for for K Dlamini", body: "Five-for.", school: B, subjectPerson: kea.id }), rec({ title: "Hundred for S Mokoena", body: "Hundred.", subjectPerson: "mate" }), rec({ title: "Hundred for T Second", body: "Hundred.", team: "2XI", subjectPerson: "other-side" }),
      notice(now - HOUR, { title: "Changed · 1XI v Dunmore 1XI", body: "1XI v Dunmore 1XI has changed: it is now at 11:00.", school: B, subjectKind: "match", subjectId: onlyB.id })],
    posts: [post(now - DAY, { title: "Ashdown nets" }), post(now - DAY, { title: "Birchwood tour", schoolId: B, schoolName: "Birchwood" }), post(now - DAY, { title: "Second side only", scope: "team", teamCode: "2XI" }), post(now - DAY, { title: "Ashdown league note", scope: "competition", schoolId: null, competitionId: "lg-a", competitionName: "The Inland League" }), post(now - DAY, { title: "Somebody's league", scope: "competition", schoolId: null, competitionId: "lg-z" })] };
  const r = block(w, rohan, { others: [kea.id], at: now, whole: true }), k = block(w, kea, { others: [rohan.id], at: now, whole: true });
  const rp = childRows(rohan, [kea.id], w).posts.map((p) => p.title), kp = childRows(kea, [rohan.id], w).posts.map((p) => p.title);
  // 1 · one child's news in another's block.
  ok(`${when}: two children: no item draws on both, but the match their schools played each other`, r.filter((i) => k.some((j) => j.key === i.key)).map((i) => i.key).join() === `R:${both.id}`, [r.map((i) => i.key), k.map((i) => i.key)]);
  ok(`${when}: each block says its own school and side, and no other`, r.length > 3 && r.every((i) => i.kicker === "1XI · Ashdown") && k.length > 3 && k.every((i) => i.kicker === "1XI · Birchwood"), [saying(r), saying(k)]);
  ok(`${when}: the other boy's name, match, training and change are not in his`, !/Dlamini|Dunmore|16:45/.test(saying(r)) && !/Pillay|Rohan|Corrie|15:30/.test(saying(k)), [saying(r), saying(k)]);
  ok(`${when}: each is at his own end of it`, r.find((i) => i.key === `U:${onlyA.id}`)?.text.includes("home") && block({ matches: [fixture(now + DAY)] }, kea, { at: now })[0].text.includes("away"));
  ok(`${when}: the posts to his side, his school and his league, and no others`, rp.join() === "Ashdown nets,Ashdown league note" && kp.join() === "Birchwood tour", [rp, kp]);
  ok(`${when}: one school: nothing says which`, block(w, rohan, { kicker: false, at: now }).every((i) => i.kicker === null || i.lane === "P"));
  const twin = { ...kea, id: "kid-t", school: A, schoolName: "Ashdown" };
  ok(`${when}: brothers on one side: each one's honour is in his own block`, !saying(block({ ...w, notices: [rec({ title: "Fifty for K Dlamini", body: "Fifty.", subjectPerson: twin.id })] }, rohan, { others: [twin.id], at: now, whole: true })).includes("Dlamini"));
  // 3 · the sealed notice: hers alone, once, and never where it is not hers to read.
  const h = r.filter((i) => i.lane === "H");
  ok(`${when}: her sealed notice, once, his own first, then his side's`, h.map((i) => i.text).join("|") === "Rohan's first fifty|Hundred for S Mokoena" && h[0].under === "63 v Birchwood 1XI" && h[0].by === "SCRBRD · sealed by the scorer", h);
  ok(`${when}: a parent who was not sent it has the side's own line`, block({ ...w, notices: w.notices.filter((n) => n !== sealedR) }, rohan, { at: now, whole: true }).some((i) => i.text === "Fifty for R Pillay"));
  ok(`${when}: on his own Home, and on a coach's, a sealed notice is no line`, !saying(block(w, rohan, { self: true, sealed: false, at: now, whole: true })).includes("sealed") && !saying(honourItems(w.notices, ctx(now), 60)).includes("sealed"));
  const gone = rec({ title: "A notice was withdrawn", body: "The first fifty noticed for Rohan was withdrawn after the scorecard was corrected.", retracts: sealedR.id, subjectPerson: rohan.id });
  ok(`${when}: taken back, it says so to her and to nobody else`, block({ ...w, notices: [gone] }, rohan, { at: now, whole: true }).some((i) => i.word === "Withdrawn" && i.text === gone.body) && !honourItems([gone], ctx(now), 60).length && !honourItems([gone], childCtx(ctx(now), rohan, {}), 60).length);
  // 4 · one of every kind a parent or a boy is really sent, and none of it a line.
  const secret = "Zachariah";
  const real = [...KINDS.filter((t) => !FEED_KINDS.includes(t)).map((type) => notice(now - HOUR, { type, title: `${secret} ${type}`, body: secret, subjectPerson: rohan.id })), ...KINDS.map((type) => notice(now - HOUR, { type, title: `Lift confirmed · ${secret}`, body: `${secret} drives.`, subjectPerson: rohan.id })),
    ...[`Is ${secret} available on Saturday?`, `${secret} was marked absent`, `Your lift · ${secret}`, `A concern about ${secret}`, `${secret} is hurt`, `Confirm you agree · ${secret}`, `Your name was corrected · ${secret}`].flatMap((title) => FEED_KINDS.map((type) => notice(now - HOUR, { type, title, body: secret, subjectPerson: rohan.id }))),
    ...["500 career runs", "50 caps", "100 career wickets"].map((x) => rec({ title: `${secret}'s ${x}`, body: "v Birchwood · sealed by the scorer, 3 Mar", subjectPerson: rohan.id })), rec({ title: "A notice was withdrawn", body: `The mark of 500 career runs noticed for ${secret} was withdrawn after the scorecard was corrected.`, retracts: "x", subjectPerson: rohan.id }),
    rec({ title: "A notice was withdrawn", body: `'${secret} is hurt' was withdrawn.`, retracts: "y", subjectPerson: rohan.id })];
  for (const self of [false, true]) ok(`${when}: nothing sent to ${self ? "a boy" : "his parent"} alone is a line`, block({ notices: real }, rohan, { self, sealed: !self, at: now, whole: true }).length === 0, saying(block({ notices: real }, rohan, { self, sealed: !self, at: now, whole: true })));
  // 5 · how he gets there.
  const offers = [{ leg: "out", driverName: secret, vehicle: secret, state: "open", mySeats: [{ playerId: rohan.id, status: "confirmed", name: "Rohan" }, { playerId: "x", status: "confirmed", name: secret }] }];
  const trip = { matchId: onlyA.id, state: "scheduled", departAt: `${saDate(now + 3 * DAY)}T07:15:00+02:00`, driverName: secret, driverPhone: "083", pickup: secret };
  ok(`${when}: the lift in two words, for his own confirmed seat alone`, liftWords(offers, rohan.id) === "Lift confirmed" && liftWords(offers, kea.id) === null && liftWords([{ ...offers[0], awaitingDriver: true }], rohan.id) === null && liftWords([{ ...offers[0], mySeats: [{ playerId: rohan.id, status: "requested" }] }], rohan.id) === null && liftWords([{ ...offers[0], leg: "back" }], rohan.id) === "Lift home confirmed" && liftWords("off", rohan.id) === null && liftWords([{ ...offers[0], mySeats: [{ playerId: rohan.id, status: "confirmed", needsYes: true }] }], rohan.id) === null);
  ok(`${when}: the bus is a time and nobody's name`, busWords(trip) === "Bus 07:15" && busWords({ ...trip, state: "cancelled" }) === null && busWords(null) === null);
  const there = block(w, rohan, { at: now, how: { match: onlyA.id, words: [busWords(trip), liftWords(offers, rohan.id)].join(" · ") } }).find((i) => i.match === onlyA.id);
  ok(`${when}: and it is under his next match`, there?.under === "Bus 07:15 · Lift confirmed" && !JSON.stringify(there).includes(secret), there);
  // 6 · names: his own and his side's as sent; no other side's; no opponent's child.
  ok(`${when}: another side's honour at his school is not his news`, !saying(r).includes("T Second"));
  // 7 · over his shoulder: his own page has every line hers has but the sealed notice, and she has every line of his.
  const mine = block(w, rohan, { self: true, sealed: false, at: now, whole: true }), keys = (/** @type {any[]} */ xs) => new Set(xs.map((i) => i.key));
  const sideLine = w.notices.find((n) => n.title === "Fifty for R Pillay")?.id;
  ok(`${when}: nothing of his she cannot see, and nothing of hers he cannot, but her own notice`, [...keys(r)].filter((x) => !keys(mine).has(x)).join() === `H:${sealedR.id}` && [...keys(mine)].filter((x) => !keys(r).has(x)).join() === `H:${sideLine}`, [[...keys(r)], [...keys(mine)]]);
  // 9 · a shot or an area is in no line.
  ok(`${when}: no line says a shot or an area`, !/shot|drive|pull|cover|mid-?wicket|wagon|zone|area/i.test(saying([...r, ...k, ...mine])));
  // 2 · a school she knows only as a parent is not on a coach's Today; one he works at is.
  const as = [{ role: "coach", school: A, team: "1XI" }, { role: "guardian", school: A }, { role: "guardian", school: B }];
  const cut = staffRows(as, w);
  ok(`${when}: a coach's own news holds nothing of the school only his child is at`, cut.matches.map((m) => m.id).join() === [both, onlyA, second].map((m) => m.id).join() && !JSON.stringify([cut.training, cut.notices, cut.posts]).includes(B), cut);
  ok(`${when}: a parent alone, or the platform, has nothing taken out`, [[{ role: "guardian", school: B }], [{ role: "superadmin", school: null }, { role: "guardian", school: B }], [{ role: "coach", school: A }]].every((x) => staffRows(x, w).matches.length === w.matches.length));
}

const now = Date.now(), c = ctx(now);
const m = fixture(now - DAY, { status: "complete" });
ok("a result somebody decided says what, and never why", resultSentence(m, won({ decision: { kind: "awarded", reason: "a player was unwell" }, text: "Ashdown 1XI awarded the match (a player was unwell)" }).result) === "Ashdown 1XI were awarded the match against Birchwood 1XI");
ok("a tie is the scorecard's own word", resultSentence(m, won({ outcome: "tie", winnerSide: null, text: "Match tied" }).result) === "Ashdown 1XI v Birchwood 1XI · Match tied");
ok("a match over whose card says no result sends him to its page", resultItems([m], {}, c, 7)[0].text.endsWith("the result is on the match page"));
const live = fixture(now - 60e3, { status: "live" });
ok("decided on the pad and not confirmed: provisional, once", resultItems([live], { [live.id]: won() }, c, 7)[0]?.word === "Provisional" && comingItems({ matches: [live], cards: { [live.id]: won() } }, c, 7).length === 0);
const put = won(); put.lines = /** @type {any} */ ({ innings: [], correctedAt: now });
ok("a corrected result says when, and nothing else", resultItems([m], { [m.id]: put }, c, 7)[0].age === `Yesterday · Updated ${saClock(now)}`, resultItems([m], { [m.id]: put }, c, 7)[0].age);
{
  // Taken back (§6, proof 3): what the next read no longer holds is not remembered, and the withdrawal is a line of its own.
  const told = notice(now - HOUR, { type: "recognition", title: "Fifty for R Pillay", body: "Fifty against Birchwood.", subjectKind: "match", subjectId: m.id });
  const gone = notice(now, { type: "recognition", title: "A notice was withdrawn", body: "'Fifty for R Pillay' was withdrawn after the scorecard was corrected.", retracts: told.id, subjectKind: "match", subjectId: m.id });
  const was = honourItems([told], c, 7), is = honourItems([gone], c, 7);
  ok("an honour taken back: its line goes, and its withdrawal is said once", was[0]?.text === told.title && !was[0].word && is.length === 1 && is[0].word === "Withdrawn" && is[0].text === gone.body, [was, is]);
  const first = resultItems([m], { [m.id]: won() }, c, 7), then = resultItems([m], { [m.id]: won({ winnerSide: "away", text: "Birchwood 1XI won by 3 runs" }) }, c, 7);
  ok("a result corrected: the same line, in the new scorecard's words", first[0].key === then[0].key && then[0].text === "Birchwood 1XI beat Ashdown 1XI by 3 runs", then);
  const p = post(now - HOUR);
  ok("a post taken back is a draft again, and no line", postItems([p], [], c, 7).length === 1 && postItems([{ ...p, draft: true }], [], c, 7).length === 0);
}
{
  const his = fixture(now + 12 * DAY), other = fixture(now + 3 * DAY, { homeTeam: "2XI" });
  ok("the answers asked for are his next match's, and nobody's when the school plays sooner", answersFor([his], c)?.id === his.id && answersFor([his, other], c) === null && answersFor([], c) === null);
}
ok("answers in doubt are not 'not yet'", answersLine([{ status: "doubtful" }, { status: null }]) === "0 yes · 0 no · 1 doubtful · 1 not yet" && answersLine([]) === null);
ok("a page his menu has not is a sentence and no door", resultItems([m], { [m.id]: won() }, ctx(now, { nav: [] }), 7)[0].door === null);
ok("one school: no kicker; two: its name", resultItems([m], {}, c, 7)[0].kicker === null && resultItems([m], {}, ctx(now, { names: new Map([[A, "Ashdown"], ["z", "Zeta"]]) }), 7)[0].kicker === "Ashdown");
const p = post(now - HOUR);
ok("a post is New until it is read, here or in Notices", postItems([p], [], c, 7)[0].fresh && !postItems([p], [], ctx(now, { opened: new Set([p.id]) }), 7)[0].fresh && !postItems([p], [notice(now, { type: "notice", subjectKind: "news", subjectId: p.id, read: true })], c, 7)[0].fresh);
ok("a result is New until the feed is opened after it", resultItems([m], {}, c, 7)[0].fresh && !resultItems([m], {}, ctx(now, { seenAt: now }), 7)[0].fresh);

ok("every read answered and nothing there: the one sentence", feedSays({ items: [], reads: [{ what: "the results", state: "empty" }] }).quiet === NOTHING_NEW);
const lost = feedSays({ items: [], reads: [{ what: "the results", state: "failed" }, { what: "the posts", state: "empty" }] });
ok("a read that failed is said, and then 'Nothing new' is not", lost.failed === "The results could not be read just now" && lost.quiet === null, lost);
ok("the lanes that answered are drawn with it", feedSays({ items: postItems([p], [], c, 7), reads: [{ what: "the results", state: "failed" }] }).items.length === 1);
ok("no signal says so", feedSays({ items: [], reads: [{ what: "the results", state: "failed" }], offline: true }).failed === NO_SIGNAL);
ok("a read that is out keeps the grey rows; one he may not make is no lane", feedSays({ items: [], reads: [{ what: "a", state: "loading" }] }).state === "loading" && feedSays({ items: [], reads: [{ what: "a", state: "forbidden" }, { what: "b", state: "disabled" }] }).quiet === NOTHING_NEW);
ok("the platform's quiet sentence is of the reads that are his", platformQuiet({ log: [], requests: [] }, now) === "No school joined and nothing was switched yet." && platformQuiet({ log: [], requests: null }, now) === "Nothing was switched yet." && /^No school joined since /.test(platformQuiet({ log: null, requests: [{ state: "added", decidedAt: new Date(now - 90 * DAY).toISOString() }] }, now)));
const box = /** @type {any} */ ({ v: {}, getItem(/** @type {string} */ k) { return this.v[k] ?? null; }, setItem(/** @type {string} */ k, /** @type {string} */ v) { this.v[k] = v; } });
seenStore("me", box).mark(now);
ok("one time is kept on the device, and nothing else", seenStore("me", box).load() === now && seenStore("you", box).load() === null && Object.values(box.v).join() === String(now) && seenStore("me", null).load() === null);

// ── A parent's News page and the coach's one line to Home (slice 3) ──
{
  const kid = (/** @type {any} */ o) => ({ id: "k1", name: "Rohan Vale", knownAs: null, school: A, team: "1XI", verification: "verified", consent: "granted", standing: "enrolled", ...o });
  const gone = Object.entries({ "her terms are not agreed": { consent: "pending" }, "he has left the school": { standing: "left" } });
  const first = (/** @type {string} */ n) => n.split(" ")[0];
  ok("one child: his news is on Home", homeLine([kid({})], first)?.words === "Rohan's news is on Home" && homeLine([kid({})], first)?.child === "k1");
  ok("two: both are named; three: none is", homeLine([kid({}), kid({ id: "k2", name: "Theo Vale", school: B })], first)?.words === "Rohan's and Theo's news is on Home"
    && homeLine([kid({}), kid({ id: "k2", name: "Theo Vale" }), kid({ id: "k3", name: "Sam Vale" })], first)?.words === "Your children's news is on Home");
  ok("no child: no line", homeLine([], first) === null && homeLine(/** @type {any} */ (null), first) === null);
  for (const [why, o] of gone) ok(`${why}: no line and no block`, homeLine([kid(o)], first) === null && openChildren([kid(o)]).length === 0);
  const mine = { role: "guardian", school: A, team: null }, his = { role: "guardian", school: B, team: null };
  const a = post(Date.now()), b = post(Date.now(), { schoolId: B }), side = post(Date.now(), { schoolId: B, scope: "team", teamCode: "U14A" }), l = post(Date.now(), { schoolId: null, scope: "league" }), all = [a, b, side, l];
  const reads = (/** @type {any[]} */ as, /** @type {any[]} */ kids) => parentPosts(all, as, kids).map((p) => p.id).join();
  const both = [kid({}), kid({ id: "k2", school: B, team: "U14A" })];
  ok("two live links: both schools' posts", reads([mine, his], both) === all.map((p) => p.id).join());
  ok("the second's terms are not agreed: nothing from his school, and the league's stays", reads([mine, his], [both[0], { ...both[1], consent: "pending" }]) === [a.id, l.id].join());
  ok("the second link waits, so he is not among her children: the same", reads([mine, his], [both[0]]) === [a.id, l.id].join());
  ok("one brother's terms are not agreed: his side's post is not hers, the school's is", reads([his], [kid({ school: B, team: "1XI" }), { ...both[1], consent: "pending" }]) === [a.id, b.id, l.id].join());
  ok("she works at that school: her own posts stand", reads([mine, his, { role: "coach", school: B, team: "1XI" }], [both[0]]) === all.map((p) => p.id).join());
  ok("nobody's parent: the page is as it was", reads([{ role: "coach", school: A, team: "1XI" }], []) === all.map((p) => p.id).join());
}

// ── The days and the door (slice 4): the ground, the road, the scorer, nobody's school ──
for (const now of [Date.parse("2027-03-10T10:00:00+02:00"), Date.parse("2027-03-10T23:58:00+02:00"), Date.parse("2028-01-01T00:20:00+02:00")]) {
  const c = ctx(now), g = { id: "g1", name: "Field 1", school: A }, g2 = { id: "g2", name: "Field 2", school: A }, on = (/** @type {number} */ d, /** @type {any} */ o = {}) => fixture(now + d * DAY, { groundId: "g1", ...o });
  const near = on(1), wet = on(3), ms4 = [near, wet, on(4, { groundId: "g2" }), on(2, { calledOff: true }), on(2, { groundId: "elsewhere" }), on(9), on(-1)];
  const sky = [{ matchId: wet.id, rainChancePct: 70, forecast: "R Pillay hurt" }, { matchId: near.id, rainChancePct: 50 }, { matchId: "other", rainChancePct: 99 }];
  const day = new Date(now + 3 * DAY).toLocaleDateString("en-GB", { weekday: "short", timeZone: "Africa/Johannesburg" });
  const week = groundItems({ matches: ms4, grounds: [g, g2], weather: sky }, c);
  ok("the week on his fields, and the rain the forecast gives: not a match elsewhere, off, past or next week's", week.length === 1 && week[0].text === "3 matches on your fields this week" && week[0].under === `Rain likely ${day}, 70 in 100`, week);
  ok("no forecast of rain: no word of it, and the line is the fixture list's", groundItems({ matches: [near], grounds: [g] }, c)[0].under === null && groundItems({ matches: [near], grounds: [g] }, c)[0].text === "1 match on your fields this week" && /fixture list$/.test(groundItems({ matches: [near], grounds: [g] }, c)[0].by));
  ok("one day's two wet matches are one day", groundItems({ matches: [wet, on(3)], grounds: [g], weather: [{ matchId: wet.id, rainChancePct: 60 }] }, c)[0].under === `Rain likely ${day}, 60 in 100`);
  const shut = (/** @type {number} */ from, /** @type {number} */ to) => ({ g2: [{ id: "c1", from: new Date(now + from * DAY).toISOString(), to: new Date(now + to * DAY).toISOString(), reason: "K Dlamini was hurt here" }] });
  const closed = groundItems({ matches: [], grounds: [g, g2], closures: shut(-2, 2) }, c);
  ok("a ground closed since before today: its name and the day, and never why", closed.length === 1 && /^Field 2 can't be played on since \w{3} \d+ \w{3}( \d{4})?$/.test(closed[0].text) && !/hurt|Dlamini/.test(JSON.stringify(closed)), closed);
  const off = on(2, { calledOff: true }), busy = pickItems("grounds", [...groundItems({ matches: ms4, grounds: [g, g2, { ...g2, id: "g3" }], weather: sky, closures: { ...shut(-2, 2), g3: shut(-3, 2).g2.map((x) => ({ ...x, id: "c3" })) } }, c), ...changedItems([], [off], c, 7), ...comingItems({ matches: [near] }, c, 7)], 3);
  ok("the week and a closed ground lead, and a match called off on his fields is not pushed out by them", busy.map((i) => i.lane).join() === "G,G,C" && busy[0].key === "G:week", busy);
  ok("one closed today, over, or to come is not that", [shut(0, 1), shut(-3, -1), shut(1, 2)].every((x) => groundItems({ matches: [], grounds: [g, g2], closures: x }, c).length === 0));
  ok("a ground he does not keep says nothing", groundItems({ matches: ms4, grounds: [], closures: shut(-2, 2), weather: sky }, c).length === 0);

  const trip = (/** @type {number} */ d, /** @type {any} */ o = {}) => ({ id: `t${++seq}`, state: "scheduled", departAt: new Date(now + d * DAY).toISOString(), driverName: "D Ndlovu", notes: "R Pillay sits at the front", pickup: "The gate", ...o });
  const his = tripItems([trip(3), trip(5), trip(4), trip(-1), trip(9), trip(2, { state: "cancelled" }), trip(0.0001, { state: "out" })], c);
  ok("a driver's week: how many, and when the first leaves, and nobody on it", his.length === 1 && his[0].text === `3 trips this week · first leaves ${day} ${saClock(now + 3 * DAY)}` && !/Pillay|Ndlovu|gate/.test(JSON.stringify(his)), his);
  ok("one trip is on his day already, and none is none", tripItems([trip(3)], c).length === 0 && tripItems([], c).length === 0);

  const old = postItems([post(now - 40 * DAY)], [], ctx(now, { opened: new Set([`p${seq}`]) }), 60);
  ok("the school's last post stands on a quiet day, read or not", old[0].when === "old" && pickItems("driver", old, 3).length === 0 && pickItems("driver", lastPost(old), 3).length === 1 && pickItems("grounds", lastPost(old), 3).length === 1);
  const two = postItems([post(now - 40 * DAY), post(now - 30 * DAY)], [], c, 60).map((i) => ({ ...i, when: /** @type {const} */ ("old") }));
  ok("the last one alone", pickItems("driver", lastPost(two), 3).map((i) => i.key).join() === two[1].key);

  const s = ctx(now, { confirms: true }), m = fixture(now - 2 * DAY, { status: "complete" }), far = fixture(now - 20 * DAY, { status: "complete" });
  ok("a scorer is told it is confirmed, and only where the result says so", resultItems([m], { [m.id]: won() }, s, 7)[0].word === "Confirmed" && resultItems([m], {}, s, 7)[0].word === "Result");
  const quietDay = sinceLast(resultItems([far], { [far.id]: won() }, s, 7), now);
  ok("a scorer's quiet day says since when, and repeats nothing", pickItems("scorer", quietDay.items, 3).length === 0 && /^Nothing new since \w{3} \d+ \w{3}( \d{4})?\.$/.test(quietDay.quiet) && sinceLast([], now).quiet === NOTHING_NEW, quietDay);
  ok("with nobody's school: the public page's matches, and nobody in them", openItems([{ id: "o1", status: "complete", startsAt: new Date(now).toISOString(), home: { label: "Ashdown 1XI" }, away: { label: "Birchwood 1XI" }, result: "Ashdown 1XI won by 12 runs", striker: "R Pillay" }], c).every((i) => i.text === "Ashdown 1XI v Birchwood 1XI · Ashdown 1XI won by 12 runs" && !/Pillay/.test(JSON.stringify(i))));
  // Every kind of notice, on every day screen: none of their words.
  const sent = KINDS.flatMap((k) => ["R Pillay is out", "Your lift · R Pillay", "Called in", "Fifty for R Pillay"].map((title) => notice(now - HOUR, { type: k, title, body: "R Pillay is hurt", subjectKind: "match", subjectId: near.id })));
  for (const screen of /** @type {const} */ (["scorer", "driver", "grounds", "open"])) ok(`${screen}: no notice of any kind about a boy is a line`, pickItems(screen, [...changedItems(sent, [near], c, 60), ...honourItems(sent, c, 60), ...groundItems({ matches: [near], grounds: [g] }, c), ...tripItems([trip(1), trip(2)], c)], 9).every((i) => !/Pillay|hurt|lift/i.test(JSON.stringify([i.text, i.under, i.by]))));
}

console.log(failed ? `\n${failed} failed, ${passed} passed` : `\n${passed} passed`);
process.exit(failed ? 1 : 0);
